import test from 'node:test';
import assert from 'node:assert/strict';
import {runTestSellerScreening} from '../src/lib/moderation/test-screening-provider.server.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const target={caseId:id(1),businessId:id(2),policyId:id(3),revision:'a'.repeat(64),policyVersion:'TEST-PILOT-SYNTHETIC-v1'};
const config={enabled:true,approvedOrigin:'https://screening.example.com',issuer:'test_synthetic_gateway',
  checks:{content:{path:'/v1/content',token:'synthetic-content-token'},legal:{path:'/v1/legal',token:'synthetic-legal-token'}}};
const context={...target,kind:'seller',subjectId:target.businessId,market:'IN',classification:'ordinary',
  requiresCredentials:false,images:[],text:'Synthetic example seller',version:3};
function receipt(payload,extras={}){
  const {text,...binding}=payload;
  return Response.json({...binding,status:'passed',evidenceRef:'synthetic_evidence_id',validUntil:new Date(Date.now()+60000).toISOString(),...extras});
}
function fixture({override={},reply=receipt}={}){
  const calls=[],requests=[];
  let version=context.version;
  const client={supabaseUrl:TEST_SUPABASE_ORIGIN,rpc:async(name,args)=>{
    calls.push({name,args});
    if(name==='moderation_screening_context')return {data:{...context,...override}};
    if(name==='moderation_attest')return {data:{caseId:target.caseId,version:++version,state:'screened'}};
    throw Error('Unexpected RPC');
  }};
  const fetchImpl=async(url,init)=>{
    const payload=JSON.parse(init.body);
    requests.push({url,init,payload});
    return reply(payload,{},init);
  };
  return {calls,requests,client,options:{projectUrl:TEST_SUPABASE_ORIGIN,client,target,config,fetchImpl}};
}
const attest=f=>f.calls.filter(c=>c.name==='moderation_attest');

test('real provider contract correlates separate receipts with exact audit request IDs, sends minimal data and never approves',async()=>{
  const f=fixture();
  const result=await runTestSellerScreening(f.options);
  assert.deepEqual(result,{state:'recorded',checks:[{check:'content',status:'passed'},{check:'legal',status:'passed'}]});
  assert.equal(f.requests.length,2);
  assert.deepEqual(f.calls.map(c=>c.name),['moderation_screening_context','moderation_attest','moderation_attest']);
  const [content,legal]=f.requests;
  assert.equal(content.payload.text,context.text);
  assert.equal(legal.payload.text,undefined);
  for(const req of f.requests){
    const check=req.payload.check;
    assert.equal(req.url,config.approvedOrigin+config.checks[check].path);
    assert.equal(req.init.headers.authorization,'Bearer '+config.checks[check].token);
    assert.equal(req.init.redirect,'error');
    assert.equal(req.init.credentials,'omit');
    assert.equal(req.payload.revision,target.revision);
    assert.equal(req.payload.policyId,target.policyId);
    assert.equal(req.payload.businessId,target.businessId);
    assert.equal(req.payload.caseId,target.caseId);
    assert.equal(req.payload.requestId,attest(f).find(c=>c.args.p_check===check).args.p_request);
    assert.ok(!JSON.stringify(req.payload).includes('token'));
    assert.ok(!JSON.stringify(req.payload).includes('email'));
  }
  assert.notEqual(content.payload.requestId,legal.payload.requestId);
  assert.ok(attest(f).every(c=>c.args.p_issuer===config.issuer&&c.args.p_status==='passed'));
});
test('no unapproved outbound requests or database access from absent, disabled, malformed or wrong-project config',async()=>{
  const badConfigs=[undefined,{...config,enabled:false},{...config,approvedOrigin:'http://screening.example.com'},
    {...config,approvedOrigin:'https://127.0.0.1'},{...config,approvedOrigin:'https://screening.example.com/path'},
    {...config,approvedOrigin:'https://vetit.online'},{...config,approvedOrigin:'https://user:secret@screening.example.com'},
    {...config,checks:{...config.checks,legal:{path:'//other.example.com',token:'synthetic-token-1234'}}},
    {...config,checks:{...config.checks,legal:{...config.checks.legal,path:config.checks.content.path}}},
    {...config,checks:{content:config.checks.content}},{...config,issuer:'production_gateway'}];
  for(const value of badConfigs){
    const f=fixture();
    await assert.rejects(runTestSellerScreening({...f.options,config:value}));
    assert.equal(f.calls.length,0);assert.equal(f.requests.length,0);
  }
  for(const url of ['https://production.example.com',TEST_SUPABASE_ORIGIN+'/']){
    const f=fixture();await assert.rejects(runTestSellerScreening({...f.options,projectUrl:url}));
    assert.equal(f.calls.length,0);
  }
  const f=fixture();f.client.supabaseUrl='https://production.example.com';
  await assert.rejects(runTestSellerScreening(f.options));assert.equal(f.calls.length,0);
});
test('existing case must be the exact expected ordinary Test seller before any external calls or writes',async()=>{
  for(const override of [{caseId:id(10)},{businessId:id(10)},{policyId:id(10)},{kind:'product'},
    {revision:'b'.repeat(64)},{market:'GB'},{classification:'regulated'},{requiresCredentials:true},
    {images:[{}]},{policyVersion:'previous'},{subjectId:id(10)},{text:''}]){
    const f=fixture({override});await assert.rejects(runTestSellerScreening(f.options));
    assert.equal(f.requests.length,0);assert.equal(attest(f).length,0);
  }
});
test('malformed, stale, redirected, oversized or untrusted receipts cannot record a pass',async()=>{
  const cases=[
    p=>receipt(p,{requestId:id(23)}),p=>receipt(p,{check:'images'}),p=>receipt(p,{caseId:id(90)}),
    p=>receipt(p,{revision:'c'.repeat(64)}),p=>receipt(p,{policyId:id(90)}),p=>receipt(p,{policyVersion:'other'}),
    p=>receipt(p,{status:'approved'}),p=>receipt(p,{validUntil:'2000-01-01T00:00:00Z'}),
    p=>receipt(p,{validUntil:new Date(Date.now()+25*3600000).toISOString()}),
    p=>receipt(p,{evidenceRef:''}),()=>new Response('bad json',{headers:{'content-type':'application/json'}}),
    ()=>new Response('x'.repeat(8193),{headers:{'content-type':'application/json'}}),
    ()=>new Response('unavailable',{status:503}),
    ()=>new Response('',{status:302,headers:{location:'https://other.example.com'}}),
    ()=>{throw Error('private gateway secret');}
  ];
  for(const reply of cases){
    const f=fixture({reply});
    const result=await runTestSellerScreening(f.options);
    assert.ok(result.checks.every(c=>c.status==='unavailable'));
    assert.ok(attest(f).every(c=>c.args.p_status==='unavailable'));
    assert.ok(!JSON.stringify(result).includes('secret'));
  }
});
test('actual negative or uncertain evidence is preserved; no retries or moderation decision',async()=>{
  for(const status of ['failed','uncertain','unavailable']){
    const f=fixture({reply:p=>receipt(p,{status:p.check==='legal'?status:'passed'})});
    const result=await runTestSellerScreening(f.options);
    assert.deepEqual(result.checks,[{check:'content',status:'passed'},{check:'legal',status}]);
    assert.equal(f.requests.length,2);
    assert.equal(attest(f)[1].args.p_status,status);
  }
});
test('stops on database conflict without calling the other provider or retrying',async()=>{
  const f=fixture();const rpc=f.client.rpc;
  f.client.rpc=async(name,args)=>name==='moderation_attest'?{error:{code:'40001'}}:rpc(name,args);
  await assert.rejects(runTestSellerScreening(f.options),e=>e.status===409);
  assert.equal(f.requests.length,1);
});

test('one-shot runner requires explicit approval, exact Test project and dedicated server-only credentials',async()=>{
  const {runApprovedTestScreening}=await import('../scripts/run-test-seller-screening.mjs');
  const jwtPart=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const syntheticLegacyKey=[jwtPart({alg:'none'}),jwtPart({role:'service_role',ref:new URL(TEST_SUPABASE_ORIGIN).hostname.split('.')[0]}),'not-a-real-signature'].join('.');
  const env={
    VETIT_TEST_SCREENING_RUN_APPROVED:'YES',VETIT_TEST_SUPABASE_URL:TEST_SUPABASE_ORIGIN,
    VETIT_TEST_SUPABASE_SERVICE_ROLE_KEY:syntheticLegacyKey,
    VETIT_TEST_SCREENING_CASE_ID:target.caseId,VETIT_TEST_SCREENING_BUSINESS_ID:target.businessId,
    VETIT_TEST_SCREENING_POLICY_ID:target.policyId,VETIT_TEST_SCREENING_POLICY_VERSION:target.policyVersion,
    VETIT_TEST_SCREENING_REVISION:target.revision,VETIT_TEST_SCREENING_APPROVED_ORIGIN:config.approvedOrigin,
    VETIT_TEST_SCREENING_ISSUER:config.issuer,VETIT_TEST_SCREENING_CONTENT_PATH:config.checks.content.path,
    VETIT_TEST_SCREENING_CONTENT_TOKEN:config.checks.content.token,VETIT_TEST_SCREENING_LEGAL_PATH:config.checks.legal.path,
    VETIT_TEST_SCREENING_LEGAL_TOKEN:config.checks.legal.token
  };
  const f=fixture();let created=0;
  const createClient=(url,key,options)=>{
    created++;assert.equal(url,TEST_SUPABASE_ORIGIN);assert.equal(key,env.VETIT_TEST_SUPABASE_SERVICE_ROLE_KEY);
    assert.deepEqual(options.auth,{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false});
    return f.client;
  };
  for(const change of [{VETIT_TEST_SCREENING_RUN_APPROVED:'no'},{VETIT_TEST_SUPABASE_URL:'https://prod.example.com'},
    {VETIT_TEST_SUPABASE_SERVICE_ROLE_KEY:'public_key'},{VETIT_TEST_SCREENING_LEGAL_TOKEN:''}]){
    await assert.rejects(runApprovedTestScreening({...env,...change},{createClient,fetchImpl:f.options.fetchImpl}));
  }
  assert.equal(created,0);assert.equal(f.calls.length,0);
  const result=await runApprovedTestScreening(env,{createClient,fetchImpl:f.options.fetchImpl});
  assert.equal(created,1);assert.equal(result.checks.length,2);
  assert.ok(result.checks.every(c=>c.status==='passed'));
  assert.ok(!JSON.stringify(result).includes(syntheticLegacyKey));
});
