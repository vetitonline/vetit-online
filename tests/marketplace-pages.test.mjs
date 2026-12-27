import test from 'node:test';
import {languagePreference,readBrowserLanguage} from '../src/lib/i18n/language-preference.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {createRepeatBasketReview} from '../src/lib/buyer/order-repeat-basket.js';
import {createWebBuyerOrders} from '../src/lib/buyer/order-workspace.js';
import {requestBuyerOrders} from '../src/lib/buyer/orders-client.js';
import {createReturnIntake} from '../src/lib/buyer/return-intake.js';
import {createCancellationIntake} from '../src/lib/buyer/cancellation-intake.js';
import {workspaceCopy,orderStatusLabel,formatWorkspaceMoney,recordedPaymentCopy} from '../src/lib/marketplace/workspace-copy.js';
import {requestCheckoutQuote,QuoteClientError} from '../src/lib/commerce/quote-client.js';
const id='10000000-0000-4000-8000-000000000001';
const order={id,market_code:'IN',order_status:'processing',currency_code:'INR',subtotal_minor:12550,delivery_minor:0,tax_minor:0,total_minor:12550,created_at:'2026-10-18T10:00:00Z'};
class Element {
  constructor(tag='div') {this.tagName=tag.toUpperCase();this.children=[];this.listeners={};this.value='';this.hidden=false;this.disabled=false;this.attributes={};this.text='';}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return this.text+this.children.map(child=>child.textContent).join(' ');}
  set innerHTML(_){throw Error('Unsafe HTML rendering attempted');}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.text='';this.children=children;}
  setAttribute(name,value){this.attributes[name]=value;}
  addEventListener(name,callback){(this.listeners[name]??=[]).push(callback);}
  async emit(name,event={}){for(const callback of this.listeners[name]??[])await callback(event);}
}
async function mount(file,dependencies,query='',saved='[]',options={}) {
  const source=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
  const elements=new Map();
  for(const match of source.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)\b([^<>]*\bid="([^"]+)"[^<>]*)>/g)){
    const element=new Element(match[1]);element.hidden=/\bhidden\b/.test(match[2]);element.disabled=/\bdisabled\b/.test(match[2]);elements.set(match[3],element);
  }
  if(options.supportPilot&&elements.has('orders-content'))elements.get('orders-content').dataset={supportPilot:'true'};
  const events={};
  const document={documentElement:{lang:'en'},hidden:false,getElementById:id=>elements.get(id),createElement:tag=>new Element(tag),addEventListener(name,callback){events[name]=callback;}};const url=new URL('http://localhost:4321/'+file.split('/').at(-1).replace('.astro','')+query);
  const location={href:url.href,origin:url.origin,pathname:url.pathname,search:url.search,hash:url.hash};
  const dispatched=[];let cartStorage=saved;const storage={getItem(){return cartStorage;},setItem(_key,value){cartStorage=value;}};
  const window={localStorage:storage,setTimeout,clearTimeout,dispatchEvent(event){dispatched.push(event);return true;},addEventListener(name,callback){events[name]=callback;}};
  // Resolve the actual script imports instead of stripping them. A newly
  // added renderer helper must run here just as it does in the browser;
  // replace only the explicitly injected network/session dependencies.
  const script=[...source.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match=>match[1]).join('\n');
  const ast=ts.createSourceFile(file+'.ts',script,ts.ScriptTarget.ES2022,true,ts.ScriptKind.TS);
  const modules=new Map();
  for(const statement of ast.statements){
    if(!ts.isImportDeclaration(statement)||statement.importClause?.isTypeOnly)continue;
    const specifier=statement.moduleSpecifier.text;
    assert.ok(specifier.startsWith('.'),'Expected a repository-local page script import');
    const module=await import(new URL(specifier,new URL('../'+file,import.meta.url)).href);
    modules.set(specifier,Object.fromEntries(Object.entries(module).map(([name,value])=>[name,Object.hasOwn(dependencies,name)?dependencies[name]:value])));
  }
  const code=ts.transpileModule(script,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  vm.runInNewContext(code,{require:specifier=>{assert.ok(modules.has(specifier),'Unresolved page script import: '+specifier);return modules.get(specifier);},exports:{},document,window,location,history:{replaceState(_state,_title,url){location.href=url.href;location.search=url.search;}},localStorage:storage,URL,URLSearchParams,AbortController,CustomEvent,Intl,Date,console,setTimeout,clearTimeout,fetch:options.fetch,crypto:options.crypto},{filename:file});
  const flush=async()=>{await new Promise(setImmediate);await new Promise(setImmediate);};
  await flush();
  return {elements,document,events,flush,dispatched,storage};
}
function orderDependencies(fetchImpl,savedLanguage='en'){return{createWebBuyerOrders:options=>createWebBuyerOrders({...options,getIdentity:async()=>({userId:id}),read:input=>requestBuyerOrders({...input,baseUrl:'http://localhost:4321',fetchImpl})}),workspaceCopy,orderStatusLabel,formatWorkspaceMoney,recordedPaymentCopy,languagePreference,readBrowserLanguage:()=>readBrowserLanguage({getItem:()=>savedLanguage})};}
test('actual order-page script renders list, switches language without refetch and builds safe detail links',async()=>{
  let calls=0;
  const page=await mount('src/pages/orders.astro',orderDependencies(async()=>{calls++;return new Response(JSON.stringify({apiVersion:1,state:'available',orders:[order],nextCursor:null}));}));
  assert.match(page.elements.get('orders-content').textContent,/125\.50/);
  const link=page.elements.get('orders-content').children[0].children.at(-1);assert.equal(new URL(link.href,'http://localhost').pathname,'/orders');
  page.elements.get('orders-language').value='hi';await page.elements.get('orders-language').emit('change');
  assert.equal(page.document.documentElement.lang,'hi');assert.equal(page.elements.get('orders-title').textContent,'आपके ऑर्डर');assert.equal(calls,1);
});
test('actual order detail renders untrusted titles and tracking as text only',async()=>{
  const detail={apiVersion:1,state:'available',order,items:[{id,listing_id:id,business_id:id,product_variant_id:null,title_snapshot:'<script>SYNTHETIC</script>',quantity:1,unit_price_minor:12550,currency_code:'INR'}],fulfilments:[{id,business_id:id,status:'shipped',carrier:'Synthetic carrier',tracking_reference:'javascript:synthetic',shipped_at:'2026-10-18T11:00:00Z',delivered_at:null}],truncated:true};
  const page=await mount('src/pages/orders.astro',orderDependencies(async()=>new Response(JSON.stringify(detail))),'?orderId='+id);
  const content=page.elements.get('orders-content');assert.equal(page.elements.get('orders-status').textContent,'');assert.match(content.textContent,/<script>SYNTHETIC<\/script>/);assert.match(content.textContent,/javascript:synthetic/);assert.match(content.textContent,/more records/);assert.match(content.textContent,/Parcel contents could not be verified|Parcel contents are unavailable|Parcel contents not available|contents.*unavailable/i);
  const walk=node=>[node,...node.children.flatMap(walk)],nodes=walk(content);assert.equal(nodes.some(node=>node.tagName==='SCRIPT'),false);
  const links=nodes.filter(node=>node.tagName==='A');assert.equal(links.length,1);assert.equal(links[0].href,'/products/'+id+'?buyAgain=standard');assert.equal(links[0].rel,'noreferrer');assert.equal(links[0].textContent,'Buy again');
});

test('actual order detail displays verified split parcel quantities with text-only product labels',async()=>{
  const seller='10000000-0000-4000-8000-000000000002',itemId='10000000-0000-4000-8000-000000000003';
  const item={id:itemId,listing_id:id,business_id:seller,product_variant_id:null,title_snapshot:'<img src=synthetic>',quantity:2,unit_price_minor:6275,currency_code:'INR'};
  const parcel=(index,otherSeller)=>({id:'10000000-0000-4000-8000-00000000000'+index,business_id:otherSeller??seller,status:'shipped',carrier:'Synthetic carrier',tracking_reference:'javascript:synthetic',shipped_at:'2026-10-18T11:00:00Z',delivered_at:null,contents:{state:'available',items:[{id:'20000000-0000-4000-8000-00000000000'+index,orderItemId:itemId,quantity:1}]}});
  const detail={apiVersion:1,state:'available',order,items:[item],fulfilments:[parcel(4),parcel(5,'10000000-0000-4000-8000-000000000006')],truncated:false};
  const page=await mount('src/pages/orders.astro',orderDependencies(async()=>Response.json(detail)),'?orderId='+id);
  const content=page.elements.get('orders-content');
  assert.equal(page.elements.get('orders-status').textContent,'');
  const walk=node=>[node,...node.children.flatMap(walk)],nodes=walk(content);
  assert.equal(nodes.filter(node=>node.tagName==='LI').length,1);
  assert.match(nodes.find(node=>node.tagName==='LI').textContent,/<img src=synthetic> · Quantity: 1/);
  assert.match(content.textContent,/Parcel contents unavailable/);
  assert.equal(nodes.some(node=>node.tagName==='IMG'),false);
  const links=nodes.filter(node=>node.tagName==='A');assert.equal(links.length,1);assert.equal(links[0].href,'/products/'+id+'?buyAgain=standard');assert.equal(links[0].rel,'noreferrer');assert.equal(links[0].textContent,'Buy again');
});
test('actual web buy-again link contains only the public listing and option and clears with private history',async()=>{
 const listing='10000000-0000-4000-8000-000000000012',variant='10000000-0000-4000-8000-000000000013',item='10000000-0000-4000-8000-000000000014';
 const line={id:item,listing_id:listing,business_id:id,product_variant_id:variant,title_snapshot:'Old price snapshot',quantity:1,unit_price_minor:12550,currency_code:'INR'};
 let calls=0;const detail={apiVersion:1,state:'available',order,items:[line],fulfilments:[],truncated:false};
 const page=await mount('src/pages/orders.astro',orderDependencies(async()=>{calls++;return Response.json(detail);}), '?orderId='+id);
 const content=page.elements.get('orders-content'),walk=node=>[node,...node.children.flatMap(walk)],links=()=>walk(content).filter(n=>n.tagName==='A');
 assert.equal(links().length,1);assert.equal(links()[0].href,'/products/'+listing+'?buyAgain='+variant);assert.equal(links()[0].rel,'noreferrer');assert.equal(calls,1);
 page.elements.get('orders-language').value='hi';await page.elements.get('orders-language').emit('change');assert.equal(links()[0].textContent,'फिर से खरीदें');
 page.document.hidden=true;page.events.visibilitychange();assert.equal(links().length,0);
 const pending=await mount('src/pages/orders.astro',orderDependencies(async()=>Response.json({...detail,order:{...order,order_status:'pending'}})), '?orderId='+id);
 assert.equal(walk(pending.elements.get('orders-content')).filter(n=>n.tagName==='A').length,0);
});
test('actual whole-order web review quotes all previous quantities, adds once after confirmation and preserves the cart',async()=>{
 const listing='10000000-0000-4000-8000-000000000012',variant='10000000-0000-4000-8000-000000000013',item='10000000-0000-4000-8000-000000000014';
 const line={id:item,listing_id:listing,business_id:id,product_variant_id:variant,title_snapshot:'Old price snapshot',quantity:2,unit_price_minor:12550,currency_code:'INR'};
 const detail={apiVersion:1,state:'available',order,items:[line],fulfilments:[],truncated:false};
 const original=[{id:listing,variantId:variant,title:'Original product',quantity:1,pricePaise:10}];let quotes=0;
 const dependencies={...orderDependencies(async()=>Response.json(detail)),createRepeatBasketReview:options=>createRepeatBasketReview({...options,getIdentity:async()=>({userId:id}),request:async(input,auth)=>{quotes++;assert.equal(auth.expectedUserId,id);assert.deepEqual(input,[{listingId:listing,variantId:variant,quantity:2}]);return {apiVersion:1,state:'quote_only',marketCode:'IN',currencyCode:'INR',checkoutEnabled:false,deliveryMinor:null,feesMinor:null,totalMinor:null,subtotalMinor:600,lines:[{...input[0],title:'Fresh current product',category:'Food',sellerName:'Shop',variantLabel:'Current option',unitAmountMinor:300,lineAmountMinor:600,currencyCode:'INR',stockAvailability:'available'}]};}})};
 const page=await mount('src/pages/orders.astro',dependencies,'?orderId='+id,JSON.stringify(original));
 const content=page.elements.get('orders-content'),walk=node=>[node,...node.children.flatMap(walk)],button=label=>walk(content).find(n=>n.tagName==='BUTTON'&&n.textContent===label);
 assert.ok(button('Review whole order'));assert.equal(button('Add whole order to cart'),undefined);assert.equal(quotes,0);
 await button('Review whole order').emit('click');await page.flush();assert.equal(quotes,1);assert.match(content.textContent,/Fresh current product/);assert.deepEqual(JSON.parse(page.storage.getItem()),original);
 const confirm=button('Add whole order to cart');assert.ok(confirm);await confirm.emit('click');await page.flush();assert.match(content.textContent,/All reviewed items were added/);
 const rows=JSON.parse(page.storage.getItem());assert.equal(rows.length,1);assert.equal(rows[0].quantity,3);assert.equal(rows[0].pricePaise,300);
 await confirm.emit('click');await page.flush();assert.deepEqual(JSON.parse(page.storage.getItem()),rows);
 page.document.hidden=true;page.events.visibilitychange();assert.doesNotMatch(content.textContent,/Fresh current product/);
});
test('actual web order detail requires explicit cancellation confirmation and renders readback',async()=>{
 const detail={apiVersion:1,state:'available',order,items:[],fulfilments:[],truncated:false,cancellation:{state:'eligible',orderId:id}};
 const receipt={state:'requested',orderId:id,requestId:'10000000-0000-4000-8000-000000000008',reason:'changed_mind',requestedAt:'2026-12-25T12:00:00Z'};
 let calls=[];
 const dependencies={...orderDependencies(async()=>Response.json(detail)),createCancellationIntake:options=>createCancellationIntake({...options,getIdentity:async()=>({userId:id}),request:async input=>{calls.push(input);return receipt;}})};
 const page=await mount('src/pages/orders.astro',dependencies,'?orderId='+id);
 const content=page.elements.get('orders-content'),walk=node=>[node,...node.children.flatMap(walk)],nodes=walk(content);
 const select=nodes.find(n=>n.tagName==='SELECT'),checkbox=nodes.find(n=>n.tagName==='INPUT'&&n.type==='checkbox'),button=nodes.find(n=>n.tagName==='BUTTON'&&n.textContent==='Send cancellation request');
 assert.ok(select&&checkbox&&button);assert.equal(button.disabled,true);assert.equal(calls.length,0);
 select.value='changed_mind';await select.emit('change');assert.equal(button.disabled,true);
 checkbox.checked=true;await checkbox.emit('change');assert.equal(button.disabled,false);
 await button.emit('click');await page.flush();assert.equal(calls.length,2);assert.equal(calls[0].reason,'changed_mind');assert.equal(calls[1].reason,undefined);assert.equal(button.disabled,true);
 assert.match(content.textContent,/Request received. Awaiting review./);assert.match(content.textContent,/Your order is not cancelled/);
 page.document.hidden=true;page.events.visibilitychange();assert.doesNotMatch(content.textContent,/Request received/);
});
test('actual web order return form validates delivered quantity and receives exact readback',async()=>{
 const item='10000000-0000-4000-8000-000000000023',requestId='10000000-0000-4000-8000-000000000024';
 const line={id:item,listing_id:id,business_id:id,product_variant_id:id,title_snapshot:'Synthetic bedding',quantity:3,unit_price_minor:100,currency_code:'INR'};
 const receipt={requestId,orderId:id,orderItemId:item,quantity:2,reason:'damaged',requestedAt:'2026-12-26T10:00:00Z'};
 const returns=request=>({state:'available',orderId:id,rows:[{orderItemId:item,recordedDeliveredQuantity:2,request}]});
 const detail={apiVersion:1,state:'available',order,items:[line],fulfilments:[],truncated:false,returns:returns(null)};
 const calls=[];
 const page=await mount('src/pages/orders.astro',{...orderDependencies(async()=>Response.json(detail)),createReturnIntake:options=>createReturnIntake({...options,getIdentity:async()=>({userId:id}),request:async p=>{calls.push(p);return p.command?receipt:returns(receipt);}})},'?orderId='+id);
 const content=page.elements.get('orders-content'),walk=node=>[node,...node.children.flatMap(walk)],nodes=walk(content);
 const quantity=nodes.find(n=>n.type==='number'),select=nodes.find(n=>n.tagName==='SELECT'),checkbox=nodes.find(n=>n.type==='checkbox'),button=nodes.find(n=>n.tagName==='BUTTON'&&n.textContent==='Send return request');
 assert.ok(quantity&&select&&checkbox&&button);assert.equal(button.disabled,true);
 quantity.value='3';await quantity.emit('input');select.value='damaged';await select.emit('change');checkbox.checked=true;await checkbox.emit('change');assert.equal(button.disabled,true);
 quantity.value='2';await quantity.emit('input');checkbox.checked=true;await checkbox.emit('change');assert.equal(button.disabled,false);
 await button.emit('click');await page.flush();assert.equal(calls.length,2);assert.equal(calls[0].command.quantity,2);assert.equal(calls[0].command.orderItemId,item);assert.equal(calls[1].command,undefined);
 assert.match(content.textContent,/Request received. Awaiting review/);assert.match(content.textContent,new RegExp(requestId));assert.match(content.textContent,/not return or refund approval/);
 page.document.hidden=true;page.events.visibilitychange();assert.doesNotMatch(content.textContent,/Request received/);
});
test('actual web order status displays staff review without claiming approval or enabling a new request',async()=>{
 const detail={apiVersion:1,state:'available',order,items:[],fulfilments:[],truncated:false,cancellation:{state:'requested',orderId:id,requestId:'10000000-0000-4000-8000-000000000008',reason:'changed_mind',requestedAt:'2026-12-25T12:00:00Z',review:{disposition:'refer_for_validation',reviewedAt:'2026-12-25T12:01:00Z',reviewerProfileId:'PRIVATE_REVIEWER'}}};
 const page=await mount('src/pages/orders.astro',orderDependencies(async()=>Response.json(detail)),'?orderId='+id);
 const content=page.elements.get('orders-content'),walk=node=>[node,...node.children.flatMap(walk)];
 assert.match(content.textContent,/Reviewed: cancellation and payment checks are pending/);assert.match(content.textContent,/Your order has not been cancelled by this request/);assert.doesNotMatch(content.textContent,/PRIVATE_REVIEWER/);
 assert.equal(walk(content).some(n=>n.tagName==='BUTTON'&&n.textContent==='Send cancellation request'),false);
});
test('actual order page distinguishes empty, sign-in, not-found and unavailable UI',async()=>{
  for(const [status,message,signin] of [[200,'No orders yet.',false],[401,'Sign in',true],[404,'Order not found',false],[503,'temporarily unavailable',false]]){
    const page=await mount('src/pages/orders.astro',orderDependencies(async()=>new Response(status===200?JSON.stringify({apiVersion:1,state:'available',orders:[],nextCursor:null}):'SYNTHETIC_PRIVATE',{status})));
    assert.ok(page.elements.get('orders-status').textContent.includes(message));assert.equal(page.elements.get('orders-signin').hidden,!signin);assert.equal(page.elements.get('orders-content').textContent.includes('SYNTHETIC_PRIVATE'),false);
  }
});
function quoteDependencies(fetchImpl){return{requestCheckoutQuote:(lines,options)=>requestCheckoutQuote(lines,{...options,baseUrl:'http://localhost:4321',fetchImpl}),QuoteClientError,formatWorkspaceMoney};}
test('actual checkout page makes no request for an empty browser cart',async()=>{
  let calls=0;const page=await mount('src/pages/checkout.astro',quoteDependencies(async()=>{calls++;throw Error();}));
  await page.elements.get('quote-refresh').emit('click');assert.equal(calls,0);assert.match(page.elements.get('quote-status').textContent,/empty/);assert.equal(page.elements.get('quote-payment').disabled,true);
});
test('actual checkout renders current server prices, keeps payment disabled and invalidates changed cart',async()=>{
  const body={apiVersion:1,state:'quote_only',marketCode:'IN',currencyCode:'INR',checkoutEnabled:false,deliveryMinor:null,feesMinor:null,totalMinor:null,subtotalMinor:12550,lines:[{listingId:id,quantity:1,title:'<b>synthetic</b>',category:'Food',sellerName:'Seller',unitAmountMinor:12550,lineAmountMinor:12550,currencyCode:'INR'}]};
  const page=await mount('src/pages/checkout.astro',quoteDependencies(async()=>new Response(JSON.stringify(body))),'',JSON.stringify([{id,quantity:1,pricePaise:1}]));
  await page.elements.get('quote-refresh').emit('click');assert.match(page.elements.get('quote-subtotal').textContent,/125\.50/);assert.match(page.elements.get('quote-lines').textContent,/<b>synthetic<\/b>/);assert.equal(page.elements.get('quote-payment').disabled,true);
  assert.equal(page.dispatched.at(-1).type,'vetit-checkout-quote');assert.equal(page.dispatched.at(-1).detail.subtotalMinor,12550);
  page.events.storage({key:'vetit-cart-v1'});assert.equal(page.dispatched.at(-1).detail,null);assert.equal(page.elements.get('quote-subtotal').textContent,'');assert.match(page.elements.get('quote-status').textContent,/cart changed/);
});

test('actual checkout reviews the selected variant and advisory stock, then clears the hold quote when cart changes',async()=>{
  const variantId='10000000-0000-4000-8000-000000000002';let submitted;
  const body={apiVersion:1,state:'quote_only',marketCode:'IN',currencyCode:'INR',checkoutEnabled:false,deliveryMinor:null,feesMinor:null,totalMinor:null,subtotalMinor:15000,holdReviewOwnerId:id,lines:[{listingId:id,variantId,variantLabel:'Large',quantity:2,title:'Bowl',category:'Feeding',sellerName:'Seller',unitAmountMinor:7500,lineAmountMinor:15000,currencyCode:'INR',stockAvailability:'insufficient'}]};
  const page=await mount('src/pages/checkout.astro',quoteDependencies(async(_url,init)=>{submitted=JSON.parse(init.body);return Response.json(body);}), '',JSON.stringify([{id,variantId,quantity:2,pricePaise:1}]));
  await page.elements.get('quote-refresh').emit('click');
  assert.deepEqual(submitted.lines,[{listingId:id,variantId,quantity:2}]);
  assert.match(page.elements.get('quote-lines').textContent,/Bowl · Large/);
  assert.match(page.elements.get('quote-lines').textContent,/Not enough stock/);
  assert.equal(page.elements.get('quote-payment').disabled,true);
  assert.equal(page.dispatched.at(-1).detail.holdReviewOwnerId,id);
  page.document.hidden=true;page.events.visibilitychange();
  assert.equal(page.dispatched.at(-1).detail,null);
  assert.equal(page.elements.get('quote-lines').textContent,'');
});
test('actual checkout exposes sign-in state without raw server error disclosure',async()=>{
  const page=await mount('src/pages/checkout.astro',quoteDependencies(async()=>new Response('SYNTHETIC_PRIVATE',{status:401})),'',JSON.stringify([{id,quantity:1}]));
  await page.elements.get('quote-refresh').emit('click');assert.equal(page.elements.get('quote-signin').hidden,false);assert.equal(page.elements.get('quote-refresh').disabled,false);assert.equal(page.elements.get('quote-status').textContent.includes('SYNTHETIC_PRIVATE'),false);
});

 test('actual order page uses device preference and labels untranslated fallback while respecting explicit override',async()=>{
 const fetchImpl=async()=>Response.json({apiVersion:1,state:'available',orders:[order],nextCursor:null});
 const hindi=await mount('src/pages/orders.astro',orderDependencies(fetchImpl,'hi-IN'));
 assert.equal(hindi.document.documentElement.lang,'hi');
 const fallback=await mount('src/pages/orders.astro',orderDependencies(fetchImpl,'ja-JP'));
 assert.equal(fallback.document.documentElement.lang,'en');assert.equal(fallback.elements.get('orders-language-note').hidden,false);
 const override=await mount('src/pages/orders.astro',orderDependencies(fetchImpl,'hi-IN'),'?lang=en');
 assert.equal(override.document.documentElement.lang,'en');assert.equal(override.elements.get('orders-language-note').hidden,true);
});

test('actual web return decision displays next steps, not another submit or private policy evidence',async()=>{
 const item='10000000-0000-4000-8000-000000000025',requestId='10000000-0000-4000-8000-000000000026';
 const line={id:item,business_id:id,listing_id:'10000000-0000-4000-8000-000000000027',product_variant_id:'10000000-0000-4000-8000-000000000028',title_snapshot:'Animal bedding',quantity:2,unit_price_minor:6275,currency_code:'INR'};
 const approvedProgress={method:'dropoff_instructions',recordedAt:'2026-12-26T10:30:00Z'};
 for(const [outcome,reason,pattern,progress={}] of [
  ['arrange_return','policy_eligible',/Approved to arrange your return.*refund has not been approved/],
  ['declined','policy_ineligible',/Return request declined.*customer support/],
  ['arrange_return','policy_eligible',/recorded issuing return drop-off instructions/,{arrangement:approvedProgress,instructionReference:'PRIVATE_POLICY'}],
  ['arrange_return','policy_eligible',/recorded as received and inspected.*refund has not been approved/,{arrangement:approvedProgress,inspection:{quantityReceived:2,recordedAt:'2026-12-26T10:40:00Z'},inspectionReference:'PRIVATE_POLICY'}]
 ]){
  const request={requestId,orderId:id,orderItemId:item,quantity:2,reason:'damaged',requestedAt:'2026-12-26T10:00:00Z',review:{disposition:'refer_for_return_validation',reviewedAt:'2026-12-26T10:10:00Z'},decision:{outcome,reason,decidedAt:'2026-12-26T10:20:00Z',decisionActor:'PRIVATE_ACTOR'},decisionPolicyReference:'PRIVATE_POLICY',...progress};
  const detail={apiVersion:1,state:'available',order,items:[line],fulfilments:[],truncated:false,returns:{state:'available',orderId:id,rows:[{orderItemId:item,recordedDeliveredQuantity:2,request}]}};
  const page=await mount('src/pages/orders.astro',orderDependencies(async()=>Response.json(detail)),'?orderId='+id);
  const content=page.elements.get('orders-content');
  assert.match(content.textContent,pattern);assert.doesNotMatch(content.textContent,/Send return request|PRIVATE_ACTOR|PRIVATE_POLICY/);
  page.document.hidden=true;page.events.visibilitychange();assert.doesNotMatch(content.textContent,pattern);
 }
});

test('web checkout renders released disclosure as text only and clears it on cart change',async()=>{
 const variantId='10000000-0000-4000-8000-000000000002',terms='<b>Synthetic terms only</b>';
 const body={apiVersion:1,state:'quote_only',marketCode:'IN',currencyCode:'INR',lines:[{listingId:id,variantId,variantLabel:'Synthetic option',quantity:1,title:'Product',category:'Toys',sellerName:'Seller',unitAmountMinor:12550,lineAmountMinor:12550,currencyCode:'INR',returnPolicyPreview:{state:'released',releaseId:'10000000-0000-4000-8000-000000000003',policyRevision:'RETURN-10000000-0000-4000-8000-000000000004',locale:'en-IN',disclosureText:terms,disclosureDigest:'a'.repeat(64)}}],subtotalMinor:12550,deliveryMinor:null,feesMinor:null,totalMinor:null,checkoutEnabled:false};
 const page=await mount('src/pages/checkout.astro',quoteDependencies(async()=>Response.json(body)),'',JSON.stringify([{id,variantId,quantity:1}]));
 await page.elements.get('quote-refresh').emit('click');assert.ok(page.elements.get('quote-lines').textContent.includes(terms));assert.match(page.elements.get('quote-lines').textContent,/No purchase acceptance/);assert.equal(page.elements.get('quote-payment').disabled,true);
 page.events.storage({key:'vetit-cart-v1'});assert.equal(page.elements.get('quote-lines').textContent,'');
});

test('actual web order page exposes exact parcel support link only for enabled Test intake',async()=>{
 const parcelId='10000000-0000-4000-8000-000000000002',detail={apiVersion:1,state:'available',order,items:[],fulfilments:[{id:parcelId,business_id:id,status:'shipped',carrier:'Synthetic carrier',tracking_reference:'private-tracking',shipped_at:null,delivered_at:null}],truncated:false};
 for(const enabled of [false,true]){
  const page=await mount('src/pages/orders.astro',orderDependencies(async()=>Response.json(detail)),'?orderId='+id,'[]',{supportPilot:enabled});
  const walk=node=>[node,...node.children.flatMap(walk)],links=walk(page.elements.get('orders-content')).filter(n=>n.tagName==='A'&&n.href?.startsWith('/support#'));
  assert.equal(links.length,enabled?1:0);if(enabled){assert.equal(links[0].href,'/support#orderId='+id+'&parcelId='+parcelId);assert.doesNotMatch(links[0].href,/private-tracking/);}
 }
});
test('actual web support page verifies parcel only on click and prefills without sending',async()=>{
 const support=await import('../src/lib/support/intake.js'),parcelId='10000000-0000-4000-8000-000000000002',calls=[],verifications=[];
 const page=await mount('src/pages/support.astro',{createSupportWorkspace:o=>support.createSupportWorkspace({...o,request:async args=>{calls.push(args.command);return{state:'available',accountId:id,rows:[]};}}),verifyParcelSupportReference:async args=>{verifications.push(args.target);return 'Order '+id+'; parcel '+parcelId+'; ';}},'#orderId='+id+'&parcelId='+parcelId,'[]',{fetch:async()=>Response.json({apiVersion:1,state:'available',userId:id}),crypto:{randomUUID:()=>id}});
 assert.equal(verifications.length,0);assert.equal(page.elements.get('parcel-support-verify').hidden,false);await page.elements.get('parcel-support-verify').emit('click');
 assert.deepEqual(verifications,[{orderId:id,parcelId}]);assert.equal(page.elements.get('support-topic').value,'delivery');assert.equal(page.elements.get('support-confirm').checked,false);assert.equal(page.elements.get('support-submit').disabled,true);assert.ok(calls.every(v=>v===undefined));
});

test('new order summary web download is explicit and rechecks the verified identity',async()=>{
 const line={id,listing_id:id,business_id:id,product_variant_id:null,title_snapshot:'Test item',quantity:1,unit_price_minor:12550,currency_code:'INR'};
 const detail={apiVersion:1,state:'available',order,items:[line],fulfilments:[],truncated:false};
 let actor=id;const saved=[];
 const page=await mount('src/pages/orders.astro',{...orderDependencies(async()=>Response.json(detail)),downloadOrderSummary:value=>{saved.push(value);}},'?orderId='+id,'[]',{fetch:async()=>Response.json({apiVersion:1,state:'available',userId:actor})});
 const find=(node)=>node.tagName==='BUTTON'&&node.textContent==='Save order summary'?node:node.children.map(find).find(Boolean);
 const button=find(page.elements.get('orders-content'));assert.ok(button);assert.equal(saved.length,0);
 await button.emit('click');assert.equal(saved.length,1);assert.match(saved[0].text,/Not a tax invoice/);
 actor='10000000-0000-4000-8000-000000000002';await button.emit('click');assert.equal(saved.length,1);
 page.document.hidden=true;page.events.visibilitychange();await button.emit('click');assert.equal(saved.length,1);
});
