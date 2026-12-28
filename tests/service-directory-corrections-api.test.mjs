import test from 'node:test';
import assert from 'node:assert/strict';
import {handleDirectoryCorrection,directoryCorrectionsEnabled} from '../src/lib/services/directory-corrections.server.js';
import {requestDirectoryCorrection} from '../src/lib/services/directory-corrections-client.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),requestId=id(2),directoryId=id(3),other=id(4),evidence=id(5),decision=id(6);
const origin='https://test.invalid',token='synthetic.header.signature',reporter={state:'authenticated',user:{id:actor,app_metadata:{}}},staff={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}};
const submit={action:'submit',expectedActor:actor,requestId,directoryId,requestType:'remove',reason:'privacy',confirmed:true},resolve={action:'resolve',expectedActor:actor,requestId,decisionId:decision,evidenceRef:evidence,outcome:'withdrawn',reviewed:true,confirmed:true},queue={action:'queue',expectedActor:actor,afterAt:null,afterId:null,limit:2};
const item=(status='pending')=>({scope:'private-directory-correction',requestId,directoryId,requestType:'remove',reason:'privacy',status,submittedAt:'2026-12-28T12:00:00.000001+00:00',resolvedAt:status==='pending'?null:'2026-12-28T12:00:01Z',publicationChangedByRequest:false,providerVerified:false,bookingEnabled:false});
function harness({mode='reporter',enabled=true,auth,results=[{state:'available',item:item()},{state:'available',item:item()}]}={}){
 let i=0;const calls=[];const session=auth??[mode==='admin'?staff:reporter,mode==='admin'?staff:reporter];
 const config={mode,enabled,authenticate:async()=>session[i++],invoke:async(a,name,args)=>{calls.push({name,args});return {data:results[calls.length-1],error:null};}};
 const run=async(command,headers={},suffix='')=>{const response=await handleDirectoryCorrection(new Request(origin+'/api/services/directory-correction'+suffix,{method:'POST',headers:{origin,'content-type':'application/json','x-vetit-expected-user':actor,...headers},body:JSON.stringify(command)}),config);return{status:response.status,body:await response.json(),headers:response.headers};};
 return{run,calls,config};
}
test('signed reports and staff decisions invoke only correct RPCs and confirm with a fresh session',async()=>{
 const a=harness();const saved=await a.run(submit);assert.equal(saved.status,200);assert.deepEqual(saved.body.item,item());assert.equal(saved.headers.get('cache-control'),'private, no-store');
 assert.deepEqual(a.calls,[{name:'vetit_submit_directory_correction',args:{p_expected_actor:actor,p_request:requestId,p_public:directoryId,p_type:'remove',p_reason:'privacy',p_confirmed:true}},{name:'vetit_directory_correction',args:{p_request:requestId}}]);
 const b=harness({mode:'admin',results:[{state:'available',item:item('withdrawn')},{state:'available',item:item('withdrawn')}]});
 assert.equal((await b.run(resolve)).body.item.status,'withdrawn');
 assert.deepEqual(b.calls[0],{name:'vetit_admin_resolve_directory_correction',args:{p_expected_actor:actor,p_request:requestId,p_decision:decision,p_evidence:evidence,p_outcome:'withdrawn',p_reviewed:true,p_confirmed:true}});
});
test('feature flag, expected account, strict body and staff-only cookie scope block before RPC',async()=>{
 assert.equal(directoryCorrectionsEnabled(TEST_SUPABASE_ORIGIN,'true'),true);assert.equal(directoryCorrectionsEnabled('https://production.invalid','true'),false);
 for(const [h,c,headers,suffix,status] of [
 [harness({enabled:false}),submit,{},'',404],[harness({auth:[{state:'unauthenticated'}]}),submit,{},'',401],
 [harness(),submit,{origin:'https://wrong.invalid'},'',403],[harness(),submit,{'sec-fetch-site':'cross-site'},'',403],
 [harness(),submit,{'x-vetit-expected-user':other},'',403],[harness(),{...submit,expectedActor:other},{},'',403],
 [harness(),{...submit,contact:'private phone'},{},'',400],[harness(),{...submit,confirmed:false},{},'',400],
 [harness(),submit,{},'?directoryId='+directoryId,400],[harness(),resolve,{},'',400],
 [harness({mode:'admin',auth:[reporter]}),queue,{},'',403],[harness({mode:'admin'}),queue,{authorization:'Bearer '+token},'',403],
 [harness({auth:[staff]}),submit,{},'',403],[harness({mode:'admin'}),{...queue,limit:21},{},'',400]
 ]){assert.equal((await h.run(c,headers,suffix)).status,status);assert.equal(h.calls.length,0);}
});
test('private receipt rejects leaked evidence or commerce fields, changed session, and ambiguous readback',async()=>{
 for(const h of [
 harness({results:[{state:'available',item:{...item(),evidenceRef:evidence}}]}),
 harness({results:[{state:'available',item:{...item(),bookingEnabled:true}}]}),
 harness({auth:[reporter,{...reporter,user:{id:other,app_metadata:{}}}]}),
 harness({results:[{state:'available',item:item()},{state:'available',item:item('withdrawn')}]})
 ]){const x=await h.run(submit);assert.equal(x.status,503);assert.equal(x.body.state,'confirmation_required');assert.equal(x.body.requestId,requestId);}
 for(const [state,status] of [['duplicate_pending',409],['rate_limited',429],['restricted',403],['conflict',409]]){const x=await harness({results:[{state}]}).run(submit);assert.equal(x.status,status);assert.equal(x.body.state,state);}
 const x=await harness({mode:'admin',results:[{state:'withdrawal_required'}]}).run(resolve);assert.equal(x.status,409);assert.equal(x.body.state,'withdrawal_required');
});
test('staff queue preserves microsecond cursor, denies repeated IDs, wrong order or resolved rows',async()=>{
 const second={...item(),requestId:other,submittedAt:'2026-12-28T12:00:00.000002+00:00'};
 const page={state:'available',items:[item(),second],hasMore:true};
 const a=harness({mode:'admin',results:[page]});assert.deepEqual((await a.run(queue)).body.items,page.items);
 const b=harness({mode:'admin',results:[{state:'available',items:[second],hasMore:false}]});assert.equal((await b.run({...queue,afterAt:item().submittedAt,afterId:requestId})).status,200);assert.equal(b.calls[0].args.p_after_at,item().submittedAt);
 for(const items of [[second,item()],[item(),item()],[item('withdrawn')]])assert.equal((await harness({mode:'admin',results:[{state:'available',items,hasMore:false}]}).run(queue)).status,503);
});
test('shared client uses scoped Test native bearer with no cookies, blocks production and preserves explicit errors',async()=>{
 let called=0;const fetchImpl=async(url,init)=>{called++;assert.equal(url,origin+'/api/services/directory-correction');assert.equal(init.credentials,'omit');assert.equal(init.headers.authorization,'Bearer '+token);assert.equal(init.redirect,'error');return Response.json({apiVersion:1,state:'available',item:item()});};
 assert.deepEqual(await requestDirectoryCorrection({command:submit,apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,fetchImpl}),item());
 await assert.rejects(requestDirectoryCorrection({command:submit,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online',accessToken:token,fetchImpl}));
 await assert.rejects(requestDirectoryCorrection({mode:'admin',command:queue,apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,fetchImpl}));assert.equal(called,1);
 await assert.rejects(requestDirectoryCorrection({command:submit,fetchImpl:async()=>Response.json({apiVersion:1,state:'rate_limited'},{status:429})}),{state:'rate_limited'});
 await assert.rejects(requestDirectoryCorrection({command:submit,fetchImpl:async()=>Response.json({apiVersion:1,state:'available',item:{...item(),evidenceRef:evidence}})}),{state:'confirmation_required'});
});
test('device-facing gateway only permits bearer POST without query on reporter path; staff never admitted',()=>{
 const path='/api/services/directory-correction',check=(p,method='POST',headers={authorization:'Bearer '+token})=>nativeTestApiRejection(new Request(origin+p,{method,headers}))?.status;
 assert.equal(check(path),undefined);assert.equal(check(path,'POST',{}),401);assert.equal(check(path,'GET'),404);assert.equal(check(path+'?id='+requestId),400);assert.equal(check('/api/admin/service-directory-correction'),404);
});
