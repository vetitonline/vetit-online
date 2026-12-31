import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as H from '../src/lib/buyer/return-history.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),other=id(2),order=id(3),at='2026-12-31T01:02:03.123456Z',base='https://isolated-test.example.invalid',token='test.header.signature';
const row=n=>({requestId:id(100+n),orderId:order,orderItemId:id(200+n),quantity:1,reason:'damaged',requestedAt:at});
const page={state:'available',accountId:actor,rows:Array.from({length:20},(_,i)=>row(25-i)),more:true},initial={p_before_at:null,p_before_id:null};
const auth={state:'authenticated',user:{id:actor}},get=(q='',who=actor)=>new Request(base+'/api/buyer/return-history'+q,{headers:{'x-vetit-expected-user':who}});
test('only exact Test and all history prerequisites enable owner history',()=>{
 const flags=[TEST_SUPABASE_ORIGIN,'true','true','true','true'];assert.equal(H.returnHistoryEnabled(...flags),true);
 for(let i=0;i<flags.length;i++){const a=[...flags];a[i]='false';assert.equal(H.returnHistoryEnabled(...a),false);}
});
test('strict cursor, full UTC microseconds and deterministic page order',()=>{
 const p=H.normalizeReturnHistory(page,actor,initial),next=H.returnHistoryNext(p);
 assert.deepEqual(H.returnHistoryQuery(H.returnHistoryParams(next)),next);
 assert.deepEqual(H.returnHistoryQuery(new URLSearchParams()),initial);
 for(const query of ['beforeAt='+at,'beforeId='+id(7),'actor='+other,'beforeAt='+at+'&beforeAt='+at+'&beforeId='+id(7),'beforeAt=2026-02-30T01:00:00.000000Z&beforeId='+id(7),'beforeAt=2026-12-31T01:00:00Z&beforeId='+id(7)])assert.throws(()=>H.returnHistoryQuery(new URLSearchParams(query)));
 for(const v of [{...page,accountId:other},{...page,rows:[row(5)],more:true},{...page,rows:[row(6),row(6)],more:false},{...page,rows:[row(6),row(7)],more:false},{...page,rows:[{...row(7),requestedAt:'2026-02-30T00:00:00.000000Z'}],more:false}])assert.throws(()=>H.normalizeReturnHistory(v,actor,initial));
 assert.throws(()=>H.normalizeReturnHistory(page,actor,next));
 const older={state:'available',accountId:actor,rows:[row(5)],more:false};assert.equal(H.returnHistoryNext(H.normalizeReturnHistory(older,actor,next)),null);
});
test('history projection strips internal references; inspection is not a refund',()=>{
 const r={...row(5),review:{disposition:'refer_for_return_validation',reviewedAt:at},decision:{outcome:'arrange_return',reason:'policy_eligible',decidedAt:at},arrangement:{method:'dropoff_instructions',recordedAt:at},inspection:{quantityReceived:1,recordedAt:at},inspectionReference:'SECRET',decisionPolicyReference:'PRIVATE',refundMinor:123};
 const p=H.normalizeReturnHistory({...page,rows:[r],more:false},actor,initial);
 assert.doesNotMatch(JSON.stringify(p),/SECRET|PRIVATE|refundMinor/);
 assert.match(H.returnHistoryRowCopy(p.rows[0],'en').status,/refund has not been approved/);
 assert.ok(H.returnHistoryRowCopy(p.rows[0],'hi').status.length>0);
});
test('read-only API rejects wrong account, invalid query, POST and disabled before RPC',async()=>{
 let calls=0;const invoke=async q=>{calls++;assert.deepEqual(q,initial);return {data:page};};
 for(const [req,identity,enabled,status] of [[get(),auth,false,404],[get(),{state:'unavailable'},true,503],[get(),{state:'unauthenticated'},true,401],[get('',other),auth,true,401],[get('?customer='+other),auth,true,400],[new Request(base+'/api/buyer/return-history',{method:'POST',headers:{'x-vetit-expected-user':actor}}),auth,true,405]]){
  const r=await H.returnHistoryResponse(req,identity,enabled,invoke);assert.equal(r.status,status);assert.equal(r.headers.get('cache-control'),'private, no-store');
 }
 assert.equal(calls,0);const r=await H.returnHistoryResponse(get(),auth,true,invoke);assert.deepEqual(await r.json(),{apiVersion:1,data:page});assert.equal(calls,1);
 assert.equal((await H.returnHistoryResponse(get(),auth,true,async()=>({data:{...page,accountId:other}}))).status,503);
});
test('native-compatible client requires bearer and exact Test API origin and returns validated owner data',async()=>{
 let calls=0;const fetchImpl=async(url,init)=>{calls++;assert.equal(url,base+'/api/buyer/return-history');assert.equal(init.credentials,'omit');assert.equal(init.headers.authorization,'Bearer '+token);return H.returnHistoryResponse(new Request(url,init),auth,true,async()=>({data:page}));};
 const opts={baseUrl:base,testApiOrigin:base,expectedUserId:actor,accessToken:token,fetchImpl};
 assert.deepEqual(await H.requestReturnHistory(opts),page);
 for(const bad of [{accessToken:undefined},{accessToken:'bad token'},{testApiOrigin:'https://different.invalid'},{baseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}])await assert.rejects(()=>H.requestReturnHistory({...opts,...bad}));
 assert.equal(calls,1);
});
test('database and web contracts preserve the owner boundary and default-off, read-only operation',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8'),sql=read('supabase/test-project/customer-return-history.proposal.sql');
 assert.match(sql,/where r.customer_profile_id=auth.uid\(\)/);
 assert.match(sql,/limit 21/);assert.match(sql,/row_security=on/);assert.doesNotMatch(sql,/insert into|delete from|update [^\n]+ set/i);
 assert.match(sql,/revoke all on function public.vetit_my_return_history\(timestamptz,uuid\) from public,anon,authenticated,service_role/);
 const web=read('src/pages/orders/returns.astro');assert.match(web,/Cache-Control','private, no-store'/);assert.match(web,/auth\?\.state/);assert.match(web,/normalizeReturnHistory\(data,auth.user.id,cursor\)/);assert.match(web,/orderId:row.orderId/);
 assert.match(read('src/pages/account.astro'),/returnHistoryEnabled.*VETIT_TEST_RETURN_HISTORY/);
 assert.match(read('src/lib/api/native-test-boundary.ts'),/\['\/api\/buyer\/return-history',\['GET'\]\]/);
});
test('actual API route and SSR page call the same account-bound RPC; gated and malformed responses fail closed',async()=>{
 const ts=(await import('typescript')).default;
 const compile=code=>ts.transpileModule(code.replaceAll('import.meta.env','env'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const env={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_RETURN_INTAKE:'true',VETIT_TEST_RETURN_DECISIONS:'true',VETIT_TEST_RETURN_PROGRESS:'true',VETIT_TEST_RETURN_HISTORY:'true'};
 let identity={...auth,supabase:{}},data=page,calls=0,authCalls=0;
 const deps=name=>name.endsWith('/return-history.js')?H:name.endsWith('/api-auth')?{authenticateApiRequest:async()=>{authCalls++;return identity;}}:name.endsWith('/proposed-commerce-rpc')?{callProposedCommerceRpc:async(db,name,cursor)=>{assert.equal(db,identity.supabase);assert.equal(name,'vetit_my_return_history');assert.deepEqual(cursor,initial);calls++;return {data};}}:{};
 const exports={};new Function('require','exports','env',compile(read('src/pages/api/buyer/return-history.ts')))(deps,exports,env);
 assert.deepEqual(await (await exports.GET({request:get(),cookies:{}})).json(),{apiVersion:1,data:page});
 const front=compile(read('src/pages/orders/returns.astro').match(/^---\n([\s\S]*?)\n---/)[1]),AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 const run=async flags=>{const req=new Request(base+'/orders/returns'),Astro={request:req,url:new URL(req.url),cookies:{},response:{status:200,headers:new Headers()}};
  const result=await new AsyncFunction('require','exports','Astro','env',front+';return {page,next};')(deps,{},Astro,flags);return {result,status:Astro.response.status,headers:Astro.response.headers};};
 const ok=await run(env);assert.deepEqual(ok.result.page,page);assert.equal(ok.status,200);assert.equal(ok.headers.get('cache-control'),'private, no-store');assert.equal(calls,2);
 data={...page,accountId:other};assert.equal((await run(env)).status,503);
 identity={state:'unauthenticated'};assert.equal((await run(env)).result.page,null);assert.equal(calls,3);
 const before=authCalls;assert.equal((await run({...env,VETIT_TEST_RETURN_HISTORY:'false'})).status,404);assert.equal(authCalls,before);
});
