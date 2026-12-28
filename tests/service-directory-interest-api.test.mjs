import test from 'node:test';
import assert from 'node:assert/strict';
import {handleDirectoryInterest,directoryInterestEnabled} from '../src/lib/services/directory-interest.server.js';
import {requestDirectoryInterest} from '../src/lib/services/directory-interest-client.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),requestId=id(2),directoryId=id(3),other=id(4),evidence=id(5),decision=id(6),claimId=id(7),intakeId=id(8);
const origin='https://test.invalid',token='synthetic.header.signature',provider={state:'authenticated',user:{id:actor,app_metadata:{}}},staff={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}};
const submit={action:'submit',expectedActor:actor,requestId,directoryId,confirmed:true},withdraw={action:'withdraw',expectedActor:actor,requestId,decisionId:decision,confirmed:true},resolve={action:'resolve',expectedActor:actor,requestId,decisionId:decision,evidenceRef:evidence,outcome:'claim-linked',reason:'claim-coordinated',claimId,reviewed:true,confirmed:true},queue={action:'queue',expectedActor:actor,afterAt:null,afterId:null,limit:2};
const item=(status='pending')=>({scope:'private-provider-interest',requestId,directoryId,status,reason:status==='pending'?null:status==='closed'?'requester-withdrew':'claim-coordinated',claimId:status==='claim-linked'?claimId:null,submittedAt:'2026-12-28T12:00:00.000001+00:00',resolvedAt:status==='pending'?null:'2026-12-28T12:00:01Z',ownershipVerified:false,providerVerified:false,bookingEnabled:false,feesActivated:false});
function harness({mode='provider',enabled=true,auth,results=[{state:'available',item:item()},{state:'available',item:item()}]}={}){
 let i=0;const calls=[];const session=auth??[mode==='admin'?staff:provider,mode==='admin'?staff:provider];
 const config={mode,enabled,authenticate:async()=>session[i++],invoke:async(a,name,args)=>{calls.push({name,args});return {data:results[calls.length-1],error:null};}};
 const run=async(command,headers={},suffix='')=>{const response=await handleDirectoryInterest(new Request(origin+'/api/services/directory-interest'+suffix,{method:'POST',headers:{origin,'content-type':'application/json','x-vetit-expected-user':actor,...headers},body:JSON.stringify(command)}),config);return{status:response.status,body:await response.json(),headers:response.headers};};
 return{run,calls,config};
}
test('voluntary interest, opt-out and independent claim handoff dispatch only exact RPCs then read back',async()=>{
 const a=harness(),saved=await a.run(submit);assert.equal(saved.status,200);assert.deepEqual(saved.body.item,item());assert.equal(saved.headers.get('cache-control'),'private, no-store');
 assert.deepEqual(a.calls,[{name:'vetit_submit_directory_interest',args:{p_expected_actor:actor,p_request:requestId,p_public:directoryId,p_confirmed:true}},{name:'vetit_directory_interest',args:{p_request:requestId}}]);
 const b=harness({results:[{state:'available',item:item('closed')},{state:'available',item:item('closed')}]});assert.equal((await b.run(withdraw)).body.item.reason,'requester-withdrew');
 assert.deepEqual(b.calls[0],{name:'vetit_withdraw_directory_interest',args:{p_expected_actor:actor,p_request:requestId,p_decision:decision,p_confirmed:true}});
 const c=harness({mode:'admin',results:[{state:'available',item:item('claim-linked')},{state:'available',item:item('claim-linked')}]});assert.equal((await c.run(resolve)).body.item.claimId,claimId);
 assert.deepEqual(c.calls[0],{name:'vetit_admin_resolve_directory_interest',args:{p_expected_actor:actor,p_request:requestId,p_decision:decision,p_evidence:evidence,p_outcome:'claim-linked',p_reason:'claim-coordinated',p_claim:claimId,p_reviewed:true,p_confirmed:true}});
});
test('feature gate, role separation, exact body and actor binding reject before any RPC',async()=>{
 assert.equal(directoryInterestEnabled(TEST_SUPABASE_ORIGIN,'true'),true);assert.equal(directoryInterestEnabled('https://vetit.online','true'),false);
 for(const [h,c,headers,suffix,status] of [
 [harness({enabled:false}),submit,{},'',404],[harness({auth:[{state:'unauthenticated'}]}),submit,{},'',401],
 [harness(),submit,{origin:'https://wrong.invalid'},'',403],[harness(),submit,{'sec-fetch-site':'cross-site'},'',403],
 [harness(),submit,{'x-vetit-expected-user':other},'',403],[harness(),{...submit,expectedActor:other},{},'',403],
 [harness(),{...submit,businessId:other},{},'',400],[harness(),{...submit,contact:'private phone'},{},'',400],[harness(),{...submit,confirmed:false},{},'',400],
 [harness(),submit,{},'?directoryId='+directoryId,400],[harness(),resolve,{},'',400],
 [harness({mode:'admin',auth:[provider]}),queue,{},'',403],[harness({mode:'admin'}),queue,{authorization:'Bearer '+token},'',403],
 [harness({mode:'admin'}),{...resolve,claimId:null},{},'',400],[harness({mode:'admin'}),{...resolve,outcome:'closed',reason:'requester-withdrew',claimId:null},{},'',400],
 [harness({auth:[staff]}),submit,{},'',403],[harness({mode:'admin'}),{...queue,limit:21},{},'',400]
 ]){assert.equal((await h.run(c,headers,suffix)).status,status);assert.equal(h.calls.length,0);}
});
test('provider receipts never contain private staff identifiers, evidence or enabled commercial flags',async()=>{
 for(const bad of [{...item(),requesterId:actor},{...item(),intakeId},{...item(),evidenceRef:evidence},{...item(),feesActivated:true},{...item(),ownershipVerified:true},{...item(),claimId}]){const x=await harness({results:[{state:'available',item:bad}]}).run(submit);assert.equal(x.status,503);assert.equal(x.body.state,'confirmation_required');assert.equal(x.body.item,undefined);}
 const badLink={...item('claim-linked'),claimId:other};assert.equal((await harness({mode:'admin',results:[{state:'available',item:badLink}]}).run(resolve)).status,503);
 const changed=await harness({auth:[provider,{...provider,user:{id:other,app_metadata:{}}}]}).run(submit);assert.equal(changed.body.state,'confirmation_required');
 const late=await harness({results:[{state:'available',item:item()},{state:'available',item:item('closed')}]}).run(submit);assert.equal(late.body.state,'confirmation_required');
 const mismatchedWithdrawal=await harness({results:[{state:'available',item:{...item('closed'),reason:'not-interested'}}]}).run(withdraw);assert.equal(mismatchedWithdrawal.body.state,'confirmation_required');
});
test('staff queue includes only requester/intake references with strictly ordered bounded pages',async()=>{
 const first={...item(),requesterId:other,intakeId},second={...first,requestId:id(9),submittedAt:'2026-12-28T12:00:00.000002+00:00'};
 const a=harness({mode:'admin',results:[{state:'available',items:[first,second],hasMore:true}]});assert.deepEqual((await a.run(queue)).body.items,[first,second]);
 const b=harness({mode:'admin',results:[{state:'available',items:[second],hasMore:false}]});assert.equal((await b.run({...queue,afterAt:first.submittedAt,afterId:first.requestId})).status,200);
 for(const items of [[second,first],[first,first],[{...first,evidenceRef:evidence}],[item()]])assert.equal((await harness({mode:'admin',results:[{state:'available',items,hasMore:false}]}).run(queue)).status,503);
});
test('explicit states distinguish quota, pending duplicates and missing authorized claim',async()=>{
 for(const [state,status] of [['duplicate_pending',409],['rate_limited',429],['restricted',403],['conflict',409]]){const x=await harness({results:[{state}]}).run(submit);assert.equal(x.status,status);assert.equal(x.body.state,state);}
 const x=await harness({mode:'admin',results:[{state:'claim_required'}]}).run(resolve);assert.equal(x.status,409);assert.equal(x.body.state,'claim_required');
});
test('shared client allows native Test provider bearer only; gateway rejects unrelated methods and admin path',async()=>{
 let called=0;const fetchImpl=async(url,init)=>{called++;assert.equal(url,origin+'/api/services/directory-interest');assert.equal(init.credentials,'omit');assert.equal(init.headers.authorization,'Bearer '+token);assert.equal(init.redirect,'error');return Response.json({apiVersion:1,state:'available',item:item()});};
 assert.deepEqual(await requestDirectoryInterest({command:submit,apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,fetchImpl}),item());
 await assert.rejects(requestDirectoryInterest({command:submit,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online',accessToken:token,fetchImpl}));
 await assert.rejects(requestDirectoryInterest({mode:'admin',command:queue,apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,fetchImpl}));assert.equal(called,1);
 await assert.rejects(requestDirectoryInterest({command:submit,fetchImpl:async()=>Response.json({apiVersion:1,state:'rate_limited'},{status:429})}),{state:'rate_limited'});
 const path='/api/services/directory-interest',check=(p,method='POST',headers={authorization:'Bearer '+token})=>nativeTestApiRejection(new Request(origin+p,{method,headers}))?.status;
 assert.equal(check(path),undefined);assert.equal(check(path,'POST',{}),401);assert.equal(check(path,'GET'),404);assert.equal(check(path+'?id='+requestId),400);assert.equal(check('/api/admin/service-directory-interest'),404);
});
