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
const actor=id(1),business=id(2),variant=id(3),stockId=id(4),other=id(5),origin='https://test.example.invalid';
const time='2026-12-24T10:00:00.123456Z',newTime='2026-12-24T10:00:00.123457Z';
const row={id:stockId,business_id:business,business_name:'Shop',product_variant_id:variant,seller_sku:'FOOD',stock_location:null,quantity_on_hand:10,quantity_reserved:3,updated_at:time};
const command=stock.prepareInventoryReview(row,actor,8);
const receipt={stockId,businessId:business,productVariantId:variant,stockLocation:null,quantityOnHand:8,quantityReserved:3,updatedAt:newTime};
const dashboard=(r=row,enabled=true)=>({apiVersion:1,inventoryActions:enabled,forwardActions:false,inventory:{state:'available',rows:[r],more:false},fulfilments:{state:'available',rows:[],more:false}});
const updated={...row,quantity_on_hand:8,updated_at:newTime};
test('review uses exact row, variant, business and reserved stock; feature default is Test-only',()=>{
 assert.equal(stock.allowTestInventoryActions(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const origin of [undefined,'https://aaqnglzqcfdytythqzju.supabase.co',TEST_SUPABASE_ORIGIN+'/'])assert.equal(stock.allowTestInventoryActions(origin,'true'),false);
 assert.equal(stock.allowTestInventoryActions(TEST_SUPABASE_ORIGIN,'false'),false);
 for(const count of [-1,2,10,1.5,10000001])assert.throws(()=>stock.prepareInventoryReview(row,actor,count));
 for(const value of ['','1.5','1e2','-1',' 5','01','10000001'])assert.equal(stock.stockCountInput(value),null);
 assert.equal(stock.stockCountInput('0'),0);assert.equal(stock.stockCountInput('10000000'),10000000);
 assert.equal(stock.reviewedInventory(dashboard(),command),true);
 for(const r of [{...row,quantity_on_hand:9},{...row,quantity_reserved:4},{...row,updated_at:newTime},{...row,stock_location:'another branch'},{...row,business_id:other},{...row,product_variant_id:other}])assert.equal(stock.reviewedInventory(dashboard(r),command),false);
 assert.equal(stock.reviewedInventory(dashboard(row,false),command),false);
 assert.equal(normalizeSellerOperations(dashboard({...row,updated_at:undefined})).inventory.rows[0].updated_at,null);
});
test('receipt and readback require the exact changed quantity, original reservation and microsecond revision',()=>{
 assert.deepEqual(stock.normalizeInventoryReceipt(receipt,command),receipt);
 assert.equal(stock.verifiedInventoryOutcome(dashboard(updated),command,receipt),true);
 assert.equal(stock.verifiedInventoryOutcome(dashboard({...updated,updated_at:'2026-12-24T15:30:00.123457+05:30'}),command,receipt),true);
 for(const bad of [{...receipt,stockId:other},{...receipt,quantityReserved:4},{...receipt,quantityOnHand:9},{...receipt,updatedAt:time},{...receipt,updatedAt:'2026-12-24T10:00:00.123455Z'}])assert.throws(()=>stock.normalizeInventoryReceipt(bad,command));
 for(const r of [{...updated,quantity_reserved:4},{...updated,quantity_on_hand:9},{...updated,updated_at:time},{...updated,product_variant_id:other}])assert.equal(stock.verifiedInventoryOutcome(dashboard(r),command,receipt),false);
});
test('server executes only guarded RPC with review arguments and maps conflicts without leaking diagnostics',async()=>{
 let calls=0;
 const run=(overrides={})=>stock.executeInventoryAdjustment({input:command,actorId:actor,enabled:true,invoke:async args=>{calls++;assert.deepEqual(args,{p_stock_id:stockId,p_business_id:business,p_variant_id:variant,p_stock_location:null,p_expected_on_hand:10,p_expected_reserved:3,p_expected_updated_at:time,p_quantity_on_hand:8});return{data:receipt,error:null};},...overrides});
 assert.equal((await run()).status,200);assert.equal((await run({enabled:false})).status,503);assert.equal((await run({actorId:other})).status,401);assert.equal((await run({input:{...command,confirmed:false}})).status,400);
 assert.equal(calls,1);
 for(const [code,status] of [['40001',409],['23514',409],['42501',403],['P0002',403],['UNKNOWN',503]]){
  const result=await run({invoke:async()=>({data:null,error:{code,message:'private'}})});assert.equal(result.status,status);assert.doesNotMatch(JSON.stringify(result),/private/);
 }
 assert.equal((await run({invoke:async()=>({data:{...receipt,stockId:other},error:null})})).status,503);
});
test('actual Test inventory HTTP route checks same origin, exact flag and verified expected actor',async()=>{
 const ts=(await import('typescript')).default;
 const code=readFileSync(new URL('../src/pages/api/seller/inventory.ts',import.meta.url),'utf8').replaceAll('import.meta.env','env');
 const output=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 let writes=0,who=actor,authenticated=true;const env={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_INVENTORY_ACTIONS:'true'},exports={};
 const modules={'../../../lib/seller/initial-stock.js':initial,'../../../lib/seller/inventory-actions.js':stock,'../../../lib/api/json-body.js':{readJsonBody},'../../../lib/api/request-security.js':{isSameOriginMutation},'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>authenticated?{state:'authenticated',user:{id:who},supabase:{}}:{state:'unauthenticated'}},'../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(_client,name,args)=>{writes++;assert.equal(name,'adjust_reviewed_seller_inventory');assert.equal(args.p_stock_id,stockId);return{data:receipt,error:null};}}};
 new Function('require','exports','env',output)(name=>modules[name],exports,env);
 const post=(body=command,headers={},path='/api/seller/inventory')=>exports.POST({request:new Request(origin+path,{method:'POST',headers:{'content-type':'application/json','x-vetit-expected-user':actor,origin,...headers},body:JSON.stringify(body)}),cookies:{}});
 assert.equal((await post()).status,200);
 assert.equal((await post(command,{origin:'https://wrong.example.invalid'})).status,403);
 assert.equal((await post(command,{},'/api/seller/inventory?stock='+stockId)).status,400);
 assert.equal((await post({...command,expectedActorId:other})).status,401);
 who=other;assert.equal((await post()).status,401);who=actor;
 env.VETIT_TEST_INVENTORY_ACTIONS='false';assert.equal((await post()).status,503);env.VETIT_TEST_INVENTORY_ACTIONS='true';
 authenticated=false;assert.equal((await post()).status,401);assert.equal(writes,1);
});
test('stock client sends bearer or same-origin cookies, expected user and exact receipt without automatic retry',async()=>{
 for(const accessToken of [undefined,'synthetic-token']){
  let calls=0;const result=await stock.requestInventoryAdjustment(command,{baseUrl:origin,accessToken,fetchImpl:async(url,opts)=>{calls++;assert.equal(url,origin+'/api/seller/inventory');assert.equal(opts.headers['x-vetit-expected-user'],actor);assert.equal(opts.credentials,accessToken?'omit':'same-origin');assert.equal(opts.redirect,'error');return Response.json({apiVersion:1,state:'updated',receipt});}});assert.deepEqual(result,receipt);assert.equal(calls,1);
 }
 await assert.rejects(stock.requestInventoryAdjustment(command,{baseUrl:'https://vetit.online',fetchImpl:()=>{throw Error('must not call');}}));
});
function session(){return{snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'test-token'}),subscribe:()=>()=>{}};}
test('native adjustment requires fresh review, serializes writes and verifies exact outcome',async()=>{
 for(const mode of ['success','preflight','postflight','disabled','unknown-receipt']){
  let reads=0,writes=0;const states=[];
  const host=createNativeSellerOperations({session:session(),apiBaseUrl:origin,testApiOrigin:origin,render:s=>states.push(s),read:async()=>{reads++;return reads===1?dashboard(row,mode!=='disabled'):reads===2?dashboard(mode==='preflight'?{...row,quantity_reserved:4}:row):dashboard(mode==='postflight'?{...updated,updated_at:time}:updated);},writeInventory:async input=>{writes++;assert.deepEqual(input,command);return mode==='unknown-receipt'?undefined:receipt;}});
  await host.load();const pending=host.adjustStock({reviewedRow:row,quantityOnHand:8});await host.adjustStock({reviewedRow:row,quantityOnHand:8});await pending;
  assert.equal(writes,['success','postflight','unknown-receipt'].includes(mode)?1:0,mode);
  assert.equal(states.at(-1).phase,['success','disabled'].includes(mode)?'ready':'uncertain',mode);host.dispose();
 }
});
test('actual native adjustment component reviews exact counts and allows back without dispatch',()=>{
 const changes=[];const ui=mountNativeComponent('NativeInventoryAdjustment.tsx','NativeInventoryAdjustment',{row,language:'en',onConfirm:n=>changes.push(n)},{'../../src/lib/seller/inventory-actions.js':stock});
 ui.button('Adjust stock').props.onPress();ui.render();ui.input('New total on-hand quantity','2');assert.equal(ui.button('Review stock adjustment').props.disabled,true);ui.input('New total on-hand quantity','8');
 ui.button('Review stock adjustment').props.onPress();ui.render();assert.match(ui.text(),/Confirm stock adjustment/);assert.deepEqual(changes,[]);
 ui.button('Back to edit').props.onPress();ui.render();ui.button('Review stock adjustment').props.onPress();ui.render();ui.button('Apply stock adjustment').props.onPress();ui.render();assert.deepEqual(changes,[8]);ui.unmount();
});
test('actual shared seller screen only exposes stock adjustment when feature and revision are present',async()=>{
 for(const [enabled,revision] of [[true,time],[true,null],[false,time]]){
  const ui=mountNativeComponent('NativeSellerOperations.tsx','NativeSellerOperations',{session:session(),apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'./seller-operations.js':{createNativeSellerOperations:options=>createNativeSellerOperations({...options,read:async()=>dashboard({...row,updated_at:revision},enabled)})},'./NativeFulfilmentAction':{NativeFulfilmentAction:'NativeFulfilmentAction'}});
  await drainNativeTasks();ui.render();assert.equal(ui.nodes().some(n=>n.type==='NativeInventoryAdjustment'),enabled&&Boolean(revision));ui.unmount();
 }
});
test('reviewed SQL candidate locks authorization and row, preserves reservations and atomically audits stock delta',()=>{
 const sql=readFileSync(new URL('../supabase/test-project/seller-inventory-review.proposal.sql',import.meta.url),'utf8');
 assert.match(sql,/for share of v,l[\s\S]*for share[\s\S]*for update/);assert.match(sql,/stock.quantity_on_hand is distinct from p_expected_on_hand[\s\S]*stock.quantity_reserved is distinct from p_expected_reserved[\s\S]*stock.updated_at is distinct from p_expected_updated_at/);
 assert.match(sql,/update public.inventory_levels[\s\S]*insert into public.inventory_movements/);assert.doesNotMatch(sql,/insert into public.inventory_levels|set quantity_reserved/);
 assert.match(sql,/revoke all on function[\s\S]*from public,anon,authenticated;\s*grant execute[\s\S]*to authenticated;/);
 const env=readFileSync(new URL('../.env.example',import.meta.url),'utf8');assert.match(env,/VETIT_TEST_INVENTORY_ACTIONS=false/);
});
test('actual web stock form requires review and only reloads after matched readback',async()=>{
 const ts=(await import('typescript')).default;
 const code=readFileSync(new URL('../src/components/seller/InventoryAdjustment.astro',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0];
 const output=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const element=(values={})=>({...values,events:{},addEventListener(name,fn){this.events[name]=fn;},emit(name){return this.events[name]({preventDefault(){}});}});
 for(const mode of ['success','preflight','postflight']){
  const input=element({value:'2'}),review=element(),apply=element(),back=element(),panel=element(),summary=element(),result=element(),refresh=element({hidden:true});
  const nodes={'[data-review]':review,'[data-apply]':apply,'[data-back]':back,'[data-confirmation]':panel,'[data-summary]':summary,'[data-result]':result,'[data-refresh]':refresh};
  const form=element({dataset:{stock:JSON.stringify(row),actor},elements:{namedItem:()=>input},querySelector:key=>nodes[key],querySelectorAll:()=>[review,apply,back]});
  let reads=0,writes=0,reloads=0;
  const modules={'../../lib/seller/inventory-actions.js':{...stock,requestInventoryAdjustment:async c=>{writes++;assert.deepEqual(c,command);return receipt;}},'../../lib/seller/operations-client.js':{requestSellerOperations:async()=>{reads++;return reads===1?dashboard(mode==='preflight'?{...row,quantity_reserved:4}:row):dashboard(mode==='postflight'?{...updated,updated_at:time}:updated);}}};
  new Function('require','exports','document','location',output)(name=>modules[name],{},{querySelectorAll:()=>[form]},{origin,reload:()=>reloads++});
  await form.emit('submit');assert.equal(writes,0);
  review.emit('click');assert.equal(panel.hidden,true);assert.match(result.textContent,/whole-number/);
  input.value='8';input.emit('input');review.emit('click');assert.equal(panel.hidden,false);assert.match(summary.textContent,/10 → 8.*Reserved: 3.*New unreserved: 5/);
  back.emit('click');assert.equal(panel.hidden,true);await form.emit('submit');assert.equal(writes,0);
  review.emit('click');const task=form.emit('submit');await form.emit('submit');await task;
  assert.equal(writes,mode==='preflight'?0:1,mode);assert.equal(reloads,mode==='success'?1:0,mode);
  assert.equal(refresh.hidden,mode==='success',mode);
  if(mode!=='success'){await form.emit('submit');assert.equal(writes,mode==='preflight'?0:1);}
 }
});
