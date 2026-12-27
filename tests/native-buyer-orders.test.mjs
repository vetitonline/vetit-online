import test from 'node:test';import assert from 'node:assert/strict';
import {createNativeBuyerOrders} from '../mobile/src/buyer-orders.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const order={id,market_code:'IN',order_status:'confirmed',currency_code:'INR',subtotal_minor:10000,delivery_minor:0,tax_minor:0,total_minor:10000,created_at:'2026-10-20T10:00:00Z'};
function session(){let owner=id;const listeners=new Set();return{snapshot:()=>owner?{userId:owner,reviewerHint:false}:null,getSession:async()=>{if(!owner)throw Object.assign(Error('Synthetic signout'),{status:401});return{userId:owner,accessToken:'synthetic-token'};},subscribe:callback=>{listeners.add(callback);return()=>listeners.delete(callback);},change:value=>{owner=value;for(const callback of listeners)callback(owner?{userId:owner,reviewerHint:false}:null);}};}
const options={apiBaseUrl:'http://localhost:4321',testApiOrigin:'http://localhost:4321'};
const history={apiVersion:1,state:'available',orders:[order],nextCursor:null};
test('native orders use verified bearer identity and shared bounded list/detail states without exposing tokens',async()=>{
 const s=session(),states=[],calls=[];const host=createNativeBuyerOrders({...options,session:s,render:value=>states.push(value),read:async input=>{calls.push(input);return input.orderId?{order,items:[],fulfilments:[],truncated:false}:history;}});
 await host.load();assert.equal(states.at(-1).phase,'ready');assert.equal(calls[0].accessToken,'synthetic-token');assert.equal(calls[0].baseUrl,options.apiBaseUrl);assert.ok(!JSON.stringify(states).includes('synthetic-token'));
 await host.load({orderId:id});assert.equal(states.at(-1).mode,'detail');host.dispose();
});
test('account changes abort private results and expired sessions clear saved orders',async()=>{
 const s=session(),states=[];let finish;
 const host=createNativeBuyerOrders({...options,session:s,render:value=>states.push(value),read:()=>new Promise(resolve=>{finish=resolve;})});
 const pending=host.load();await drainNativeTasks();s.change(other);finish(history);await pending;assert.equal(states.at(-1).phase,'signin');assert.deepEqual(states.at(-1).orders,[]);
 s.change(null);await host.load();assert.equal(states.at(-1).phase,'signin');host.dispose();
});
test('native order origin rejects production before session or order access',()=>{
 let accesses=0;assert.throws(()=>createNativeBuyerOrders({...options,apiBaseUrl:'https://vetit.online',session:{snapshot:()=>{accesses++;}},render(){}}));assert.equal(accesses,0);
});
test('detail failure retries the same order and account changes forget its identifier',async()=>{
 const s=session(),queries=[],states=[];let fail=true;const host=createNativeBuyerOrders({...options,session:s,render:value=>states.push(value),read:async input=>{queries.push(input);if(fail){fail=false;throw Object.assign(Error('Synthetic unavailable'),{status:503});}return input.orderId?{order,items:[],fulfilments:[],truncated:false}:history;}});
 await host.load({orderId:id});assert.equal(states.at(-1).phase,'error');await host.retry();assert.equal(queries[1].orderId,id);
 s.change(other);await host.retry();assert.equal(queries.at(-1).orderId,undefined);host.dispose();
});
test('actual native order component supports details, language fallback and background clearing',async()=>{
 const s=session();const read=async input=>input.orderId?{order,items:[{id,title_snapshot:'Synthetic pet food',quantity:2,unit_price_minor:5000,currency_code:'INR'}],fulfilments:[],truncated:false}:history;
 const ui=mountNativeComponent('NativeBuyerOrders.tsx','NativeBuyerOrders',{...options,session:s,language:'ta'}, {'./buyer-orders.js':{createNativeBuyerOrders:input=>createNativeBuyerOrders({...input,read})}});
 await drainNativeTasks();ui.render();assert.match(ui.text(),/Your orders/);ui.button('View order').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/Synthetic pet food/);assert.match(ui.text(),/No fulfilment updates/);
 ui.appState('background');assert.ok(!ui.text().includes('Synthetic pet food'));assert.match(ui.text(),/Sign in/);ui.unmount();
});

test('native order detail shows recorded payment separately from order state and clears on background',async()=>{
 const s=session(),read=async input=>input.orderId?{order,payment:{state:'recorded',orderId:id,status:'authorized'},items:[],fulfilments:[],truncated:false}:history;
 const ui=mountNativeComponent('NativeBuyerOrders.tsx','NativeBuyerOrders',{...options,session:s,language:'en'},{'./buyer-orders.js':{createNativeBuyerOrders:input=>createNativeBuyerOrders({...input,read})}});
 await drainNativeTasks();ui.render();ui.button('View order').props.onPress();await drainNativeTasks();ui.render();
 assert.match(ui.text(),/Recorded payment status/);assert.match(ui.text(),/Authorised/);assert.match(ui.text(),/not a live payment check/);assert.ok(!ui.text().includes('Captured'));
 ui.appState('background');assert.ok(!ui.text().includes('Authorised'));ui.unmount();
});

for(const OS of ['ios','android'])test('native order detail exposes a return form only for recorded delivered items or an existing request on '+OS,async()=>{
 const s=session(),item='10000000-0000-4000-8000-000000000011',pending='10000000-0000-4000-8000-000000000012';
 const line={id:item,title_snapshot:'Bedding',quantity:3,unit_price_minor:100,currency_code:'INR'},otherLine={...line,id:pending,title_snapshot:'Not delivered'};
 const read=async input=>input.orderId?{order,items:[line,otherLine],fulfilments:[],truncated:false,returns:{state:'available',orderId:id,rows:[{orderItemId:item,recordedDeliveredQuantity:2,request:null},{orderItemId:pending,recordedDeliveredQuantity:0,request:null}]}}:history;
 const ui=mountNativeComponent('NativeBuyerOrders.tsx','NativeBuyerOrders',{...options,session:s,language:'en'},{'./buyer-orders.js':{createNativeBuyerOrders:input=>createNativeBuyerOrders({...input,read})}},{Platform:{OS}});
 await drainNativeTasks();ui.render();ui.button('View order').props.onPress();await drainNativeTasks();ui.render();
 const forms=ui.nodes().filter(n=>n.type==='NativeReturnIntake');assert.equal(forms.length,1);assert.equal(forms[0].props.row.orderItemId,item);assert.equal(forms[0].props.title,'Bedding');assert.equal(forms[0].props.orderId,id);
 s.change(other);ui.render();assert.equal(ui.nodes().filter(n=>n.type==='NativeReturnIntake').length,0);ui.unmount();
});

for(const OS of ['ios','android'])test('buy again opens only the prior public product/option, not a cart or payment command on '+OS,async()=>{
 const s=session(),line={id,listing_id:other,product_variant_id:id,title_snapshot:'Old product',quantity:4,unit_price_minor:2500,currency_code:'INR'};
 const opens=[],read=async input=>input.orderId?{order,items:[line],fulfilments:[],truncated:false}:history;
 const ui=mountNativeComponent('NativeBuyerOrders.tsx','NativeBuyerOrders',{...options,session:s,language:'en',onBuyAgain:t=>opens.push(t)},{'./buyer-orders.js':{createNativeBuyerOrders:input=>createNativeBuyerOrders({...input,read})}},{Platform:{OS}});
 await drainNativeTasks();ui.render();ui.button('View order').props.onPress();await drainNativeTasks();ui.render();
 const action=ui.button('Buy again');assert.ok(action);action.props.onPress();assert.deepEqual(opens,[{listingId:other,variantId:id}]);
 s.change(other);action.props.onPress();assert.equal(opens.length,1);ui.render();assert.equal(ui.button('Buy again'),undefined);ui.unmount();
});

test('native order detail offers both individual and complete-order review, and omits whole order for truncated history',async()=>{
 const s=session(),line={id,listing_id:other,product_variant_id:id,title_snapshot:'Old product',quantity:4,unit_price_minor:2500,currency_code:'INR'};
 let truncated=false;const read=async input=>input.orderId?{order,items:[line],fulfilments:[],truncated}:history;
 const ui=mountNativeComponent('NativeBuyerOrders.tsx','NativeBuyerOrders',{...options,session:s,language:'en',onBuyAgain:()=>{},onAddWholeOrder:()=>true},{'./buyer-orders.js':{createNativeBuyerOrders:input=>createNativeBuyerOrders({...input,read})}});
 await drainNativeTasks();ui.render();ui.button('View order').props.onPress();await drainNativeTasks();ui.render();
 assert.ok(ui.button('Buy again'));const panel=ui.nodes().find(n=>n.type==='NativeRepeatBasket');assert.ok(panel);assert.deepEqual(panel.props.lines,[{listingId:other,variantId:id,quantity:4}]);assert.equal(panel.props.actorId,id);
 truncated=true;ui.button('Refresh').props.onPress();await drainNativeTasks();ui.render();assert.equal(ui.nodes().find(n=>n.type==='NativeRepeatBasket'),undefined);assert.ok(ui.button('Buy again'));ui.unmount();
});

for(const OS of ['ios','android'])test('new order summary share is explicit and old session or background gate prevents export '+OS,async()=>{
 const s=session(),shared=[];const line={id,listing_id:other,business_id:other,product_variant_id:null,title_snapshot:'Synthetic pet food',quantity:2,unit_price_minor:5000,currency_code:'INR'};
 const detail={apiVersion:1,state:'available',order,items:[line],fulfilments:[],truncated:false};
 const read=async input=>input.orderId?detail:history;
 const ui=mountNativeComponent('NativeBuyerOrders.tsx','NativeBuyerOrders',{...options,session:s,language:'en'},{'./buyer-orders.js':{createNativeBuyerOrders:input=>createNativeBuyerOrders({...input,read})}},{Platform:{OS},Share:{share:async value=>{shared.push(value);}}});
 await drainNativeTasks();ui.render();assert.equal(ui.button('Share order summary'),undefined);
 ui.button('View order').props.onPress();await drainNativeTasks();ui.render();
 const button=ui.button('Share order summary');assert.ok(button);assert.equal(shared.length,0);
 button.props.onPress();await drainNativeTasks();assert.equal(shared.length,1);assert.match(shared[0].message,/Not a tax invoice/);
 ui.appState('background');button.props.onPress();await drainNativeTasks();assert.equal(shared.length,1);
 s.change(other);button.props.onPress();await drainNativeTasks();assert.equal(shared.length,1);ui.unmount();
});
