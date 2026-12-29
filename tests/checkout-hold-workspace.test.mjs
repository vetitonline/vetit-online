import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as workspace from '../src/lib/commerce/checkout-hold-workspace.js';
import * as contract from '../src/lib/commerce/checkout-hold.js';
import {requestCheckoutQuote} from '../src/lib/commerce/quote-client.js';
import * as stock from '../src/lib/commerce/stock-review.js';
import * as returnPolicyPreview from '../src/lib/commerce/return-policy-preview.js';
import * as quoteContract from '../src/lib/commerce/checkout-quote.js';
import * as selections from '../src/lib/commerce/selection-quote.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {resolveMobileApiBase} from '../src/lib/supabase/test-endpoints.js';
import {formatWorkspaceMoney} from '../src/lib/marketplace/workspace-copy.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),attempt=id(2),listing=id(3),variant=id(4),other=id(5),origin='https://test.example.invalid';
const line={listingId:listing,variantId:variant,quantity:2,title:'Puppy food',category:'Food',sellerName:'Shop',variantLabel:'Small',unitAmountMinor:500,lineAmountMinor:1000,currencyCode:'INR',stockAvailability:'available'};
const quote={apiVersion:1,state:'quote_only',checkoutEnabled:false,marketCode:'IN',currencyCode:'INR',subtotalMinor:1000,deliveryMinor:null,feesMinor:null,totalMinor:null,holdReviewOwnerId:owner,lines:[line]};
const held={state:'held',attemptId:attempt,expiresAt:'2026-12-24T16:00:00.123456Z',lines:[{listingId:listing,variantId:variant,quantity:2,unitAmountMinor:500}],subtotalMinor:1000};
const none={state:'none'},released={...held,state:'released'};
function fixture({initial=none,fresh=quote,dispatch,readStatus,timeoutMs=1000}={}){
 let actor=owner,current=initial,writes=0,quotes=0;const states=[],commands=[];
 const host=workspace.createCheckoutHoldWorkspace({baseUrl:origin,timeoutMs,makeAttemptId:()=>attempt,getIdentity:async()=>{if(!actor)throw Object.assign(Error('signed out'),{status:401});return{userId:actor,accessToken:'token'};},
  render:s=>states.push(s),readQuote:async(_lines,opts)=>{quotes++;assert.equal(opts.expectedUserId,actor);return fresh;},
  read:async c=>{commands.push(c);if(c.action==='status')return readStatus?readStatus(c,current):c.attemptId===null&&current.state==='released'?none:current;if(c.action==='reserve'){writes++;current=held;}else{writes++;current=released;}if(dispatch)return dispatch(c,current);return current;}});
 return{host,states,commands,current:()=>current,writes:()=>writes,quotes:()=>quotes,setActor:a=>actor=a,setCurrent:r=>current=r,last:()=>states.at(-1)};
}
test('workspace requires authenticated quote owner, explicit review and verifies exact mutation after readback',async()=>{
 const f=fixture();await f.host.load();assert.equal(f.last().canReserve,false);
 f.host.setQuote({...quote,holdReviewOwnerId:other});assert.equal(f.last().canReserve,false);
 f.host.setQuote(quote);assert.equal(f.last().canReserve,true);
 f.host.stageReserve();assert.equal(f.last().phase,'review_reserve');assert.equal(f.writes(),0);
 f.host.back();await f.host.confirm();assert.equal(f.writes(),0);
 f.host.stageReserve();const first=f.host.confirm();await f.host.confirm();await first;
 assert.equal(f.writes(),1);assert.equal(f.quotes(),1);assert.equal(f.last().receipt.state,'held');
 assert.deepEqual(f.commands.map(c=>c.action),['status','status','reserve','status']);
 f.host.stageRelease();assert.equal(f.last().phase,'review_release');await f.host.confirm();assert.equal(f.last().receipt.state,'released');assert.equal(f.writes(),2);f.host.dispose();
});
test('changing quote or account invalidates review with no mutation',async()=>{
 const f=fixture();await f.host.load();f.host.setQuote(quote);f.host.stageReserve();f.host.setQuote(null);await f.host.confirm();assert.equal(f.writes(),0);
 f.host.setQuote(quote);f.host.stageReserve();f.setActor(other);await f.host.confirm();assert.equal(f.last().phase,'signin');assert.equal(f.writes(),0);assert.equal(f.last().receipt,null);f.host.dispose();
});
test('fresh price, stock or another active reservation conflict stops before write',async()=>{
 for(const fresh of [{...quote,lines:[{...line,unitAmountMinor:600,lineAmountMinor:1200}],subtotalMinor:1200},{...quote,lines:[{...line,stockAvailability:'insufficient'}]},{...quote,holdReviewOwnerId:other}]){
  const f=fixture({fresh});await f.host.load();f.host.setQuote(quote);f.host.stageReserve();await f.host.confirm();assert.equal(f.writes(),0);assert.equal(f.last().phase,'uncertain');f.host.dispose();
 }
 const f=fixture();await f.host.load();f.host.setQuote(quote);f.host.stageReserve();f.setCurrent(held);await f.host.confirm();assert.equal(f.writes(),0);assert.equal(f.last().receipt.state,'held');f.host.dispose();
});
test('lost create response requires status recovery rather than replay; exact pending attempt re-read',async()=>{
 const f=fixture({dispatch:()=>{throw Error('transport interrupted');}});await f.host.load();f.host.setQuote(quote);f.host.stageReserve();await f.host.confirm();
 assert.equal(f.writes(),1);assert.equal(f.last().phase,'uncertain');await f.host.confirm();assert.equal(f.writes(),1);
 await f.host.load();assert.equal(f.commands.at(-1).action,'status');assert.equal(f.commands.at(-1).attemptId,attempt);assert.equal(f.last().receipt.state,'held');assert.equal(f.writes(),1);f.host.dispose();
});
test('changed release receipt cannot be reported as confirmed; expiry recovery works with no cart',async()=>{
 let releaseSent=false;const f=fixture({initial:{...held,state:'expired'},dispatch:(_c,r)=>{releaseSent=true;return r;},readStatus:(_c,current)=>releaseSent?{...current,subtotalMinor:1001}:current});
 await f.host.load();assert.equal(f.last().receipt.state,'expired');f.host.stageRelease();await f.host.confirm();assert.equal(f.last().phase,'uncertain');assert.equal(f.writes(),1);f.host.dispose();
});
test('abort during preflight suppresses late dispatch; disabled and signed-out states hide details',async()=>{
 let resolve;const pending=new Promise(r=>resolve=r);let reads=0,writes=0;const states=[];
 const host=workspace.createCheckoutHoldWorkspace({baseUrl:origin,makeAttemptId:()=>attempt,getIdentity:async()=>({userId:owner}),render:s=>states.push(s),read:async c=>{if(c.action==='status')return ++reads===1?none:pending;writes++;return held;},readQuote:async()=>quote});
 await host.load();host.setQuote(quote);host.stageReserve();const task=host.confirm();await Promise.resolve();await Promise.resolve();host.clear();resolve(none);await task;assert.equal(writes,0);assert.equal(states.at(-1).phase,'idle');assert.equal(states.at(-1).receipt,null);host.dispose();
 const disabled=workspace.createCheckoutHoldWorkspace({baseUrl:origin,makeAttemptId:()=>attempt,getIdentity:async()=>({userId:owner}),render:s=>states.push(s),read:async()=>{throw new contract.HoldClientError(503,true);}});await disabled.load();assert.equal(states.at(-1).phase,'disabled');disabled.dispose();
});
test('actual quote handler binds optional hold review owner only under the exact enabled Test flag',async()=>{
 const code=source('src/pages/api/checkout/quote.ts').replaceAll('import.meta.env','env');
 const output=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const env={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_CHECKOUT_HOLD:'true',VETIT_TEST_CHECKOUT_STOCK_REVIEW:'true'},exports={};
 const modules={'../../../lib/api/read-bounded-body':{readBoundedBody:r=>r.text()},'../../../lib/commerce/checkout-quote.js':quoteContract,'../../../lib/commerce/selection-quote.js':selections,'../../../lib/commerce/stock-review.js':stock,'../../../lib/commerce/return-policy-preview.js':returnPolicyPreview,'../../../lib/commerce/checkout-hold.js':contract,'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>({state:'authenticated',user:{id:owner},supabase:{}})},'../../../lib/marketplace/featured-products':{getMarketplaceProducts:async()=>({state:'available',products:[{id:listing,title:line.title,category:'Food',sellerName:'Shop',priceMinor:500,priceIsFrom:true,currencyCode:'INR',variants:[{id:variant,label:'Small',priceMinor:500,currencyCode:'INR',active:true}]}]})},'../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async()=>({data:[{listingId:listing,variantId:variant,quantity:2,state:'available'}],error:null})}};
 new Function('require','exports','env',output)(n=>modules[n],exports,env);
 const fetchImpl=(url,init)=>exports.POST({request:new Request(url,init),cookies:{}});
 const lines=[{listingId:listing,variantId:variant,quantity:2}];
 assert.equal((await requestCheckoutQuote(lines,{baseUrl:origin,expectedUserId:owner,fetchImpl})).holdReviewOwnerId,owner);
 await assert.rejects(requestCheckoutQuote(lines,{baseUrl:origin,expectedUserId:other,fetchImpl}),{status:401});
 env.VETIT_TEST_CHECKOUT_HOLD='false';assert.equal((await requestCheckoutQuote(lines,{baseUrl:origin,expectedUserId:owner,fetchImpl})).holdReviewOwnerId,undefined);
 await assert.rejects(requestCheckoutQuote(lines,{baseUrl:origin,expectedUserId:owner,fetchImpl:async()=>Response.json({...quote,holdReviewOwnerId:other})}),{status:503});
});
test('actual shared native hold component explicitly confirms and recovers a hold with empty cart',async()=>{
 let current=held,writes=0;const props={session:{snapshot:()=>({userId:owner}),getSession:async()=>({userId:owner,accessToken:'token'}),subscribe:()=>()=>{}},apiBaseUrl:origin,testApiOrigin:origin,quote:null,language:'en'};
 const ui=mountNativeComponent('NativeCheckoutHold.tsx','NativeCheckoutHold',props,{'expo-crypto':{randomUUID:()=>attempt},'../../src/lib/supabase/test-endpoints.js':{resolveMobileApiBase},'../../src/lib/commerce/checkout-hold-workspace.js':{createCheckoutHoldWorkspace:opts=>workspace.createCheckoutHoldWorkspace({...opts,read:async c=>{if(c.action==='release'){writes++;current=released;}return current;},readQuote:async()=>quote})}});
 await drainNativeTasks();ui.render();assert.match(ui.text(),/Stock held temporarily/);assert.equal(ui.button('Review stock hold'),undefined);
 ui.button('Review release').props.onPress();ui.render();assert.match(ui.text(),/Confirm release of held stock/);assert.equal(writes,0);ui.button('Confirm release').props.onPress();await drainNativeTasks();ui.render();assert.equal(writes,1);assert.match(ui.text(),/Stock released/);
 ui.appState('background');ui.render();assert.doesNotMatch(ui.text(),/Stock released/);ui.unmount();
});
test('native checkout stays mounted after cart is cleared and web holds are gated',()=>{
 const app=source('mobile/App.tsx'),cart=app.slice(app.indexOf('const renderCart'),app.indexOf('const renderServices'));
 assert.ok(cart.indexOf('</>}')<cart.indexOf('<NativeCheckoutReview'));assert.match(source('src/pages/checkout.astro'),/\{holdEnabled&&<CheckoutHoldReview\/>\}/);
});
test('actual web reservation section requires explicit confirmation and refuses changed local cart',async()=>{
 const code=source('src/components/CheckoutHoldReview.astro').split('<script>')[1].split('</script>')[0];
 const output=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const el=()=>({children:[],textContent:'',events:{},replaceChildren(){this.children=[];},append(...nodes){this.children.push(...nodes);},addEventListener(name,fn){this.events[name]=fn;}});
 for(const changed of [false,true]){
  const nodes=new Map(['status','details','check','reserve','release','review','confirm-title','review-lines','confirm','back','signin'].map(k=>[k,el()]));
  const root={querySelector:key=>nodes.get(key.slice(11,-1))},doc={hidden:false,getElementById:()=>root,createElement:el,addEventListener(){}};
  const win={events:{},addEventListener(name,fn){this.events[name]=fn;}};
  let qty=2,current=none,writes=0,host;
  const modules={'../lib/commerce/checkout-hold-workspace.js':{createCheckoutHoldWorkspace:opts=>(host=workspace.createCheckoutHoldWorkspace({...opts,read:async c=>{if(c.action==='reserve'){writes++;current=held;}return current;},readQuote:async()=>quote}))},'../lib/commerce/selection-quote.js':selections,'../lib/marketplace/workspace-copy.js':{formatWorkspaceMoney}};
  new Function('require','exports','document','window','localStorage','location','crypto','fetch',output)(n=>modules[n],{},doc,win,{getItem:()=>JSON.stringify([{id:listing,variantId:variant,quantity:qty}])},{origin},{randomUUID:()=>attempt},async()=>Response.json({apiVersion:1,state:'available',userId:owner}));
  await drainNativeTasks();win.events['vetit-checkout-quote']({detail:quote});
  assert.equal(nodes.get('reserve').hidden,false);nodes.get('reserve').events.click();assert.equal(nodes.get('review').hidden,false);assert.equal(writes,0);
  if(changed)qty=3;
  nodes.get('confirm').events.click();await drainNativeTasks();await new Promise(resolve=>setImmediate(resolve));await drainNativeTasks();
  assert.equal(writes,changed?0:1);if(!changed)assert.match(nodes.get('details').children[0].textContent,/Stock held temporarily/);
  else assert.equal(nodes.get('review').hidden,true);
  host.dispose();
 }
});
test('disabled HTTP receipt is distinct from an uncertain backend failure',async()=>{
 const c=contract.normalizeHoldCommand({action:'status',expectedActorId:owner});
 await assert.rejects(contract.requestCheckoutHold(c,{baseUrl:origin,fetchImpl:async()=>Response.json({state:'disabled'},{status:503})}),{disabled:true,status:503});
 await assert.rejects(contract.requestCheckoutHold(c,{baseUrl:origin,fetchImpl:async()=>Response.json({state:'unavailable'},{status:503})}),{disabled:false,status:503});
});
