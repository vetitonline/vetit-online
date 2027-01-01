import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as initial from '../src/lib/seller/initial-stock.js';
import * as stock from '../src/lib/seller/inventory-actions.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {normalizeSellerOperations} from '../src/lib/seller/operations-contract.js';
import {createNativeSellerOperations} from '../mobile/src/seller-operations.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import {readJsonBody} from '../src/lib/api/json-body.js';
import {isSameOriginMutation} from '../src/lib/api/request-security.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),businessId=id(2),variantId=id(3),stockId=id(4),other=id(5),origin='https://test.example.invalid';
const candidate={businessId,variantId,title:'Dog food',sku:'FOOD',businessName:'Shop'};
const command=initial.prepareInitialStock(candidate,actor,10);
const stamp='2026-12-24T10:00:00.123456Z';
const receipt={stockId,businessId,productVariantId:variantId,stockLocation:null,quantityOnHand:10,quantityReserved:0,updatedAt:stamp};
const row={id:stockId,business_id:businessId,business_name:'Shop',product_variant_id:variantId,seller_sku:'FOOD',stock_location:null,quantity_on_hand:10,quantity_reserved:0,updated_at:stamp};
const available=rows=>({state:'available',rows,more:false});
const before={apiVersion:1,inventoryActions:true,forwardActions:false,inventory:available([]),fulfilments:available([]),initialStock:available([candidate])};
const after={...before,inventory:available([row]),initialStock:available([])};
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('initial stock has separate Test flag, explicit zero or positive quantity and assigned variant identity',()=>{
 assert.equal(initial.allowTestInitialStock(TEST_SUPABASE_ORIGIN,'true'),true);
 assert.equal(initial.allowTestInitialStock(TEST_SUPABASE_ORIGIN,'false'),false);
 assert.equal(initial.allowTestInitialStock('https://aaqnglzqcfdytythqzju.supabase.co','true'),false);
 assert.equal(initial.prepareInitialStock(candidate,actor,0).quantityOnHand,0);
 for(const n of [null,undefined,-1,0.5,10000001,'0','10'])assert.throws(()=>initial.prepareInitialStock(candidate,actor,n));
 assert.throws(()=>initial.prepareInitialStock({...candidate,businessId:'bad'},actor,10));
 assert.equal(initial.reviewedInitialStock(before,command),true);
 assert.equal(initial.reviewedInitialStock({...before,initialStock:available([{...candidate,businessId:other}])},command),false);
 assert.equal(initial.reviewedInitialStock(after,command),false);
 assert.equal(normalizeSellerOperations({...before,initialStock:undefined}).initialStock,undefined);
 assert.throws(()=>normalizeSellerOperations({...before,initialStock:available([candidate,candidate])}));
});
test('candidate read requires eligible role scope, exact unique IDs and bounded result',async()=>{
 let calls=0;
 const client=data=>({rpc:async name=>{calls++;assert.equal(name,'list_seller_initial_stock_candidates');return{data,error:null};}});
 assert.equal((await initial.readInitialStockCandidates(client([candidate]),[])).state,'restricted');assert.equal(calls,0);
 const all=Array.from({length:26},(_,i)=>({...candidate,variantId:id(i+10)}));const result=await initial.readInitialStockCandidates(client(all),[businessId]);
 assert.equal(result.rows.length,25);assert.equal(result.more,true);
 for(const bad of [[{...candidate,businessId:other}],[candidate,candidate],[...all,candidate],null])assert.equal((await initial.readInitialStockCandidates(client(bad),[businessId])).state,'unavailable');
});
test('initial stock receipt and readback match exact row, default location and zero reserves',()=>{
 assert.deepEqual(initial.normalizeInitialStockReceipt(receipt,command),receipt);
 assert.equal(initial.verifiedInitialStock(after,command,receipt),true);
 for(const bad of [{...receipt,stockLocation:'Store'},{...receipt,quantityReserved:1},{...receipt,quantityOnHand:9},{...receipt,productVariantId:other},{...receipt,updatedAt:'invalid'}])assert.throws(()=>initial.normalizeInitialStockReceipt(bad,command));
 for(const bad of [{...row,id:other},{...row,stock_location:'Store'},{...row,quantity_reserved:1},{...row,updated_at:'2026-12-24T10:00:00.123457Z'}])assert.equal(initial.verifiedInitialStock({...after,inventory:available([bad])},command,receipt),false);
});
test('initial stock HTTP route only calls create RPC with separate flag and verified actor',async()=>{
 const ts=(await import('typescript')).default;
 const output=ts.transpileModule(source('src/pages/api/seller/inventory.ts').replaceAll('import.meta.env','env'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const env={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_INITIAL_STOCK_ACTIONS:'true',VETIT_TEST_INVENTORY_ACTIONS:'false'},exports={};let writes=0,code=null,who=actor,expected=command;
 const mods={'../../../lib/seller/initial-stock.js':initial,'../../../lib/seller/inventory-actions.js':stock,'../../../lib/api/json-body.js':{readJsonBody},'../../../lib/api/request-security.js':{isSameOriginMutation},'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>({state:'authenticated',user:{id:who},supabase:{}})},'../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(_client,name,args)=>{writes++;assert.equal(name,'initialize_seller_inventory');assert.deepEqual(args,{p_business_id:businessId,p_variant_id:variantId,p_quantity_on_hand:expected.quantityOnHand});return code?{error:{code,message:'private'},data:null}:{error:null,data:{...receipt,quantityOnHand:expected.quantityOnHand}};}}};
 new Function('require','exports','env',output)(name=>mods[name],exports,env);
 const post=(body=command,headers={})=>exports.POST({request:new Request(origin+'/api/seller/inventory',{method:'POST',headers:{origin,'content-type':'application/json','x-vetit-expected-user':actor,...headers},body:JSON.stringify(body)}),cookies:{}});
 const res=await post();assert.equal(res.status,200);assert.deepEqual((await res.json()).receipt,receipt);
 expected=initial.prepareInitialStock(candidate,actor,0);const zero=await post(expected);assert.equal(zero.status,200);assert.equal((await zero.json()).receipt.quantityOnHand,0);
 expected=command;code='23505';const conflict=await post();assert.equal(conflict.status,409);assert.doesNotMatch(await conflict.text(),/private/);
 assert.equal((await post({...command,expectedActorId:other})).status,401);
 assert.equal((await post(command,{origin:'https://wrong.example.invalid'})).status,403);
 env.VETIT_TEST_INITIAL_STOCK_ACTIONS='false';env.VETIT_TEST_INVENTORY_ACTIONS='true';assert.equal((await post()).status,503);
 who=other;assert.equal((await post()).status,401);assert.equal(writes,3);
});
test('initial stock transport is account-bound and never retries conflict',async()=>{
 let calls=0;const options={baseUrl:origin,accessToken:'signed-token',fetchImpl:async(url,opts)=>{calls++;assert.equal(url,origin+'/api/seller/inventory');assert.equal(opts.headers['x-vetit-expected-user'],actor);assert.equal(opts.credentials,'omit');assert.deepEqual(JSON.parse(opts.body),command);return Response.json({apiVersion:1,state:'initialized',receipt});}};
 assert.deepEqual(await initial.requestInitialStock(command,options),receipt);assert.equal(calls,1);
 await assert.rejects(initial.requestInitialStock(command,{...options,baseUrl:'https://vetit.online'}));assert.equal(calls,1);
 await assert.rejects(initial.requestInitialStock(command,{...options,fetchImpl:async()=>{calls++;return new Response(null,{status:409});}}));assert.equal(calls,2);
});
test('shared native controller checks current eligibility, serializes and verifies creation',async()=>{
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'token'}),subscribe:()=>()=>{}};
 for(const mode of ['success','conflict','unverified','disabled']){
  let reads=0,writes=0;const states=[];
  const host=createNativeSellerOperations({session,apiBaseUrl:origin,testApiOrigin:origin,render:s=>states.push(s),read:async()=>++reads===1?(mode==='disabled'?{...before,initialStock:undefined}:before):reads===2?(mode==='conflict'?after:before):mode==='unverified'?before:after,writeInitialStock:async c=>{writes++;assert.deepEqual(c,command);return receipt;}});
  await host.load();const pending=host.initializeStock({candidate,quantityOnHand:10});await host.initializeStock({candidate,quantityOnHand:10});await pending;
  assert.equal(writes,['success','unverified'].includes(mode)?1:0);assert.equal(states.at(-1).phase,['success','disabled'].includes(mode)?'ready':'uncertain');host.dispose();
 }
});
test('actual native form requires an explicit quantity, review and confirmation on iOS and Android',()=>{
 for(const OS of ['ios','android']){
 const changes=[];const ui=mountNativeComponent('NativeInitialStock.tsx','NativeInitialStock',{candidate,language:'en',onConfirm:n=>changes.push(n)},{'../../src/lib/seller/inventory-actions.js':stock},{Platform:{OS}});
 for(const invalid of ['', '-1', '0.5']){ui.input('Initial stock quantity',invalid);assert.equal(ui.button('Review initial stock').props.disabled,true);}
 ui.input('Initial stock quantity','0');assert.equal(ui.button('Review initial stock').props.disabled,false);ui.button('Review initial stock').props.onPress();ui.render();assert.match(ui.text(),/out of stock/);assert.deepEqual(changes,[]);ui.button('Create stock record').props.onPress();ui.render();assert.deepEqual(changes,[0]);
 ui.input('Initial stock quantity','10');ui.button('Review initial stock').props.onPress();ui.render();assert.match(ui.text(),/Confirm new default stock/);assert.deepEqual(changes,[0]);
 ui.button('Back to edit').props.onPress();ui.render();ui.button('Review initial stock').props.onPress();ui.render();ui.button('Create stock record').props.onPress();ui.render();assert.deepEqual(changes,[0,10]);ui.unmount();
 }
});
test('actual web form does not write before review; stale candidates and wrong readback require refresh',async()=>{
 const ts=(await import('typescript')).default;
 const code=source('src/components/seller/InitialStock.astro').split('<script>')[1].split('</script>')[0];
 const output=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const element=(values={})=>({...values,events:{},addEventListener(name,fn){this.events[name]=fn;},emit(name){return this.events[name]({preventDefault(){}});}});
 for(const mode of ['success','stale','unverified','zero']){
  const quantity=mode==='zero'?0:10,expected=initial.prepareInitialStock(candidate,actor,quantity),expectedReceipt={...receipt,quantityOnHand:quantity},expectedAfter={...after,inventory:available([{...row,quantity_on_hand:quantity}])};
  const input=element({value:''}),review=element(),apply=element(),back=element(),panel=element(),summary=element(),result=element(),refresh=element({hidden:true});
  const nodes={'[data-review]':review,'[data-apply]':apply,'[data-back]':back,'[data-confirmation]':panel,'[data-summary]':summary,'[data-result]':result,'[data-refresh]':refresh};
  const form=element({dataset:{candidate:JSON.stringify(candidate),actor},elements:{namedItem:()=>input},querySelector:key=>nodes[key],querySelectorAll:()=>[review,apply,back]});
  let reads=0,writes=0,reloads=0;
  const mods={'../../lib/seller/inventory-actions.js':stock,'../../lib/seller/initial-stock.js':{...initial,requestInitialStock:async c=>{writes++;assert.deepEqual(c,expected);return expectedReceipt;}},'../../lib/seller/operations-client.js':{requestSellerOperations:async()=>++reads===1?(mode==='stale'?expectedAfter:before):mode==='unverified'?before:expectedAfter}};
  new Function('require','exports','document','location',output)(name=>mods[name],{},{querySelectorAll:()=>[form],documentElement:{dataset:{}}},{origin,reload:()=>reloads++});
  await form.emit('submit');assert.equal(writes,0);review.emit('click');assert.equal(panel.hidden,true);
  input.value=String(quantity);input.emit('input');review.emit('click');assert.equal(panel.hidden,false);assert.match(summary.textContent,new RegExp(quantity+' on hand'));if(quantity===0)assert.match(summary.textContent,/out of stock/);back.emit('click');await form.emit('submit');assert.equal(writes,0);
  review.emit('click');let task=form.emit('submit');await form.emit('submit');await task;assert.equal(writes,mode==='stale'?0:1);assert.equal(reloads,['success','zero'].includes(mode)?1:0);assert.equal(refresh.hidden,['success','zero'].includes(mode));
 }
});
test('SQL candidate only lists eligible missing default rows and inserts atomically without updating existing stock',()=>{
 const sql=source('supabase/test-project/seller-initial-stock.proposal.sql');
 assert.match(sql,/not exists\(select 1 from public.inventory_levels[\s\S]*stock_location is null/);
 assert.match(sql,/limit 26/);assert.match(sql,/membership_status='active' and m.member_role in \('owner','admin','fulfillment_manager'\)/);
 assert.match(sql,/on conflict \(business_id,product_variant_id,stock_location\) do nothing returning \* into stock;[\s\S]*23505[\s\S]*insert into public.inventory_movements/);
 assert.doesNotMatch(sql,/update public.inventory_levels|delete from public.inventory_levels/);
 assert.match(sql,/revoke all on function public.initialize_seller_inventory[^;]+from public,anon,authenticated,service_role;[\s\S]*grant execute on function public.initialize_seller_inventory[^;]+to authenticated;/);
 assert.match(sql,/if p_quantity_on_hand=0 then[\s\S]*insert into vetit_initial_stock\.zero_initializations[\s\S]*else[\s\S]*insert into public.inventory_movements/);
 assert.match(sql,/alter table vetit_initial_stock\.zero_initializations enable row level security/);
 assert.match(sql,/revoke all on table vetit_initial_stock\.zero_initializations from public,anon,authenticated,service_role/);
 assert.match(source('.env.example'),/VETIT_TEST_INITIAL_STOCK_ACTIONS=false/);
});
test('actual shared seller screen renders creation only for server-provided eligible variants',async()=>{
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'token'}),subscribe:()=>()=>{}};
 for(const data of [before,{...before,initialStock:undefined},{...before,initialStock:{state:'unavailable',rows:[],more:false}}]){
  const ui=mountNativeComponent('NativeSellerOperations.tsx','NativeSellerOperations',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'./seller-operations.js':{createNativeSellerOperations:options=>createNativeSellerOperations({...options,read:async()=>data})},'./NativeFulfilmentAction':{NativeFulfilmentAction:'NativeFulfilmentAction'}});
  await drainNativeTasks();ui.render();assert.equal(ui.nodes().filter(n=>n.type==='NativeInitialStock').length,data===before?1:0);ui.unmount();
 }
});
test('operations response forwards the separate flag only after verifying the expected account',async()=>{
 const {sellerOperationsResponse}=await import('../src/lib/seller/operations-api.js');
 let calls=0,seen;
 const auth={state:'authenticated',user:{id:actor},supabase:{}};
 const load=async(_client,owner,flag)=>{calls++;assert.equal(owner,actor);seen=flag;return flag?before:{...before,initialStock:undefined};};
 const url=origin+'/api/seller/operations';
 const request=expected=>new Request(url,{headers:{'x-vetit-expected-user':expected}});
 assert.equal((await sellerOperationsResponse(request(other),auth,false,load,false,true)).status,401);assert.equal(calls,0);
 let res=await sellerOperationsResponse(request(actor),auth,false,load,true,true);assert.equal(seen,true);assert.deepEqual((await res.json()).initialStock,before.initialStock);
 res=await sellerOperationsResponse(request(actor),auth,false,load,true,false);assert.equal(seen,false);assert.equal((await res.json()).initialStock,undefined);
});

test('zero initial stock through the existing native controller requires exact zero receipt and current readback',async()=>{
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'token'}),subscribe:()=>()=>{}};
 const zero=initial.prepareInitialStock(candidate,actor,0),zeroReceipt={...receipt,quantityOnHand:0},zeroAfter={...after,inventory:available([{...row,quantity_on_hand:0}])};
 for(const mode of ['success','wrong_receipt','wrong_readback']){
  let reads=0,writes=0;const states=[];
  const host=createNativeSellerOperations({session,apiBaseUrl:origin,testApiOrigin:origin,render:s=>states.push(s),read:async()=>++reads<=2?before:mode==='wrong_readback'?after:zeroAfter,writeInitialStock:async c=>{writes++;assert.deepEqual(c,zero);return mode==='wrong_receipt'?receipt:zeroReceipt;}});
  await host.load();await host.initializeStock({candidate,quantityOnHand:0});
  assert.equal(writes,1);assert.equal(states.at(-1).phase,mode==='success'?'ready':'uncertain');host.dispose();
 }
});
