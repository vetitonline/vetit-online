import test from 'node:test';import assert from 'node:assert/strict';
import {parcelSupportTarget,parcelSupportHref,parseParcelSupportFragment,verifyParcelSupportReference} from '../src/lib/support/parcel-context.js';
import * as parcelSupport from '../src/lib/support/parcel-context.js';
import * as support from '../src/lib/support/intake.js';
import {createNativeBuyerOrders} from '../mobile/src/buyer-orders.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),owner=id(1),other=id(2),order={id:id(3),market_code:'IN',order_status:'confirmed',currency_code:'INR',subtotal_minor:1000,delivery_minor:0,tax_minor:0,total_minor:1000,created_at:'2026-12-27T10:00:00Z'},parcel={id:id(4),business_id:id(5),status:'shipped',carrier:'Synthetic Carrier',tracking_reference:'private-example',shipped_at:null,delivered_at:null,contents:{state:'unallocated',items:[]}},target={orderId:order.id,parcelId:parcel.id},detail={order,items:[],fulfilments:[parcel],truncated:false};
const origin='http://localhost:4321',auth=async()=>({userId:owner,accessToken:'synthetic-token'}),prefix='Order '+order.id+'; parcel '+parcel.id+'; ';
test('parcel support handoff carries only exact order and parcel IDs in fragment, not tracking information',()=>{
 assert.deepEqual(parcelSupportTarget(order,parcel),target);assert.deepEqual(parseParcelSupportFragment(parcelSupportHref(target).split('#')[1]),target);
 assert.equal(parcelSupportTarget(order,{...parcel,status:'cancelled'}),null);assert.equal(parcelSupportTarget({...order,market_code:'GB'},parcel),null);
 for(const hash of ['#orderId=bad','#orderId='+order.id+'&parcelId='+parcel.id+'&message=hello','#orderId='+order.id+'&orderId='+order.id+'&parcelId='+parcel.id])assert.equal(parseParcelSupportFragment(hash),null);
 assert.doesNotMatch(parcelSupportHref(target),/private-example|Synthetic/);
});
test('read-only verification uses current verified account and excludes mismatched, missing, truncated or cancelled records',async()=>{
 let called=0;const read=async args=>{called++;assert.equal(args.orderId,order.id);assert.equal(args.expectedUserId,owner);assert.equal(args.accessToken,'synthetic-token');return detail;};
 assert.equal(await verifyParcelSupportReference({target,expectedUserId:owner,baseUrl:origin,getIdentity:auth,read}),prefix);assert.equal(called,1);
 for(const patch of [{truncated:true},{order:{...order,id:other}},{fulfilments:[]},{fulfilments:[parcel,parcel]},{fulfilments:[{...parcel,status:'cancelled'}]}])await assert.rejects(verifyParcelSupportReference({target,expectedUserId:owner,baseUrl:origin,getIdentity:auth,read:async()=>({...detail,...patch})}));
 let checks=0;await assert.rejects(verifyParcelSupportReference({target,expectedUserId:owner,baseUrl:origin,getIdentity:async()=>({userId:++checks===1?owner:other}),read:async()=>detail}));
 const abort=new AbortController();await assert.rejects(verifyParcelSupportReference({target,expectedUserId:owner,baseUrl:origin,getIdentity:auth,signal:abort.signal,read:async()=>{abort.abort();return detail;}}));
});
function session(){let actor=owner;const listeners=new Set();return {snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'synthetic-token'}),subscribe:cb=>{listeners.add(cb);return()=>listeners.delete(cb);},change:id=>{actor=id;for(const cb of listeners)cb({userId:actor});}};}
for(const OS of ['ios','android'])test('native order detail hands off the exact parcel only for the current owner on '+OS,async()=>{
 const s=session(),opens=[],props={session:s,apiBaseUrl:origin,testApiOrigin:origin,initialOrderId:order.id,onParcelSupport:t=>opens.push(t)};
 const ui=mountNativeComponent('NativeBuyerOrders.tsx','NativeBuyerOrders',props,{'./buyer-orders.js':{createNativeBuyerOrders:o=>createNativeBuyerOrders({...o,read:async()=>detail})}},{Platform:{OS}});
 try{await drainNativeTasks();ui.render();const button=ui.button('Report a problem with this parcel');assert.ok(button);button.props.onPress();assert.deepEqual(opens,[target]);s.change(other);button.props.onPress();assert.equal(opens.length,1);ui.render();assert.equal(ui.button('Report a problem with this parcel'),undefined);}finally{ui.unmount();}
});
test('native support verifies reference only on explicit action, pre-fills delivery draft but does not submit',async()=>{
 const s=session(),calls=[];let verifies=0;
 const ui=mountNativeComponent('NativeSupport.tsx','NativeSupport',{session:s,apiBaseUrl:origin,testApiOrigin:origin,requestId:()=>id(7),parcelTarget:target},{
  '../../src/lib/support/intake.js':{...support,createSupportWorkspace:o=>support.createSupportWorkspace({...o,request:async args=>{calls.push(args.command);return {state:'available',accountId:owner,rows:[]};}})},
  '../../src/lib/support/parcel-context.js':{...parcelSupport,verifyParcelSupportReference:async args=>{verifies++;return verifyParcelSupportReference({...args,read:async()=>detail});}}
 });
 try{await drainNativeTasks();ui.render();assert.equal(verifies,0);ui.button('Verify parcel reference').props.onPress();await drainNativeTasks();ui.render();assert.equal(verifies,1);assert.equal(ui.nodes().find(n=>n.type==='TextInput').props.value,prefix);assert.equal(ui.button('Send request')?.props.disabled??true,true);assert.ok(calls.every(v=>v===undefined));s.change(other);ui.render();assert.equal(ui.nodes().find(n=>n.type==='TextInput'),undefined);}finally{ui.unmount();}
});
