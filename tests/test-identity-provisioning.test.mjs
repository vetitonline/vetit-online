import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { provisionTestIdentity, requestTestAdministratorOtp, testIdentityAttributes } from '../scripts/provision-test-identity.mjs';
import { isSameOriginFormMutation } from '../src/lib/api/request-security.js';
import { safeNextPath } from '../src/lib/auth/navigation.js';

const env = {
  VETIT_TEST_IDENTITY_EMAIL: 'dedicated-test@example.invalid',
  VETIT_TEST_AUTH_SECRET_KEY: 'sb_secret_synthetic_fixture',
};
const verify = async () => ({mode:'verified-cloud-test', authenticated:true, url:'https://apfyfmokcynqiaxqvvxx.supabase.co'});

test('only administrator and reviewer get their separate trusted role claims', () => {
  for (const role of ['administrator','reviewer','seller','provider','buyer']) {
    const attributes = testIdentityAttributes(role, env.VETIT_TEST_IDENTITY_EMAIL);
    assert.equal(attributes.email_confirm, false);
    assert.equal(attributes.app_metadata.vetit_admin, role === 'administrator' ? true : undefined);
    assert.equal(attributes.app_metadata.vetit_reviewer, role === 'reviewer' ? true : undefined);
    assert.equal(attributes.app_metadata.vetit_test_fixture_role, role);
    assert.ok(!('password' in attributes));
  }
});

test('Auth provisioning requires verified hosted Test and never modifies a duplicate identity', async () => {
  let attempts = 0;
  const clientFactory = (url, secret) => {
    assert.equal(url,'https://apfyfmokcynqiaxqvvxx.supabase.co');
    assert.equal(secret,env.VETIT_TEST_AUTH_SECRET_KEY);
    return {auth:{admin:{createUser:async attributes => {
      attempts++;
      return attempts === 1 ? {data:{user:{app_metadata:attributes.app_metadata}}} : {error:{message:'duplicate private mailbox'}};
    }}}};
  };
  await assert.rejects(provisionTestIdentity('buyer', env, async()=>({mode:'local-disposable'}), clientFactory), /requires authenticated hosted Test/);
  await assert.rejects(provisionTestIdentity('buyer', { ...env, SUPABASE_URL:'https://aaqnglzqcfdytythqzju.supabase.co' }, undefined, clientFactory), /restricted/);
  assert.equal(attempts,0);
  assert.equal(await provisionTestIdentity('buyer', env, verify, clientFactory),'buyer');
  await assert.rejects(provisionTestIdentity('buyer', env, verify, clientFactory), {
    message:'Test identity creation was not confirmed. Check Test Auth before retrying.',
  });
  assert.equal(attempts,2);
});

test('staff OTP disables account creation for both contact methods', async () => {
  const source = readFileSync(new URL('../src/lib/auth/otp.ts', import.meta.url), 'utf8');
  const {outputText} = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS}});
  const exports = {};
  new Function('exports', outputText)(exports);
  const options = [];
  const client = {auth:{signInWithOtp:async request=>{options.push(request.options);}}};
  await exports.sendEmailOtp(client,'staff@example.invalid','http://localhost/auth/callback',false);
  await exports.sendIndianPhoneOtp(client,'9876543210',false);
  await exports.sendEmailOtp(client,'buyer@example.invalid');
  assert.deepEqual(options.map(option=>option.shouldCreateUser),[false,false,true]);
});

test('the administrator delivery pilot uses Test publishable Auth and cannot create an account', async () => {
  const settings = {
    ...env,
    PUBLIC_SUPABASE_URL:'https://apfyfmokcynqiaxqvvxx.supabase.co',
    PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic_fixture',
    VETIT_TEST_OTP_ORIGIN:'https://vetit-test.example.invalid',
  };
  const calls = [];
  const clientFactory = (url, key) => {
    assert.equal(url, settings.PUBLIC_SUPABASE_URL);
    assert.equal(key, settings.PUBLIC_SUPABASE_PUBLISHABLE_KEY);
    return {auth:{signInWithOtp: async input=>{
      calls.push(input);
      return {error:{status:400,code:'email_address_not_authorized',message:'private contact'}};
    }}};
  };
  await assert.rejects(requestTestAdministratorOtp({...settings,VETIT_TEST_OTP_ORIGIN:'https://vetit.online'}, verify, clientFactory), /production is forbidden/);
  await assert.rejects(requestTestAdministratorOtp({...settings,VETIT_TEST_OTP_ORIGIN:'http://localhost:3000'}, verify, clientFactory), /reachable HTTPS Test/);
  const result = await requestTestAdministratorOtp(settings, verify, clientFactory);
  assert.deepEqual(result, {accepted:false,status:400,code:'email_address_not_authorized'});
  assert.deepEqual(calls,[{email:env.VETIT_TEST_IDENTITY_EMAIL,options:{
    shouldCreateUser:false,emailRedirectTo:'https://vetit-test.example.invalid/auth/callback?next=%2Fadmin%2Flogin',
  }}]);
});

test('same-origin staff OTP uses the server cookie client and blocks cross-site requests', async () => {
  const source = readFileSync(new URL('../src/pages/api/auth/otp.ts', import.meta.url), 'utf8');
  const {outputText} = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS}});
  const exports = {};
  const bounded = {};
  const boundedSource = readFileSync(new URL('../src/lib/api/read-bounded-body.ts', import.meta.url), 'utf8');
  new Function('exports', ts.transpileModule(boundedSource, {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(bounded);
  const sent = [];
  const cookies = {};
  let providerStatus;
  const recovery = [];
  const imports = {
    '../../../lib/api/read-bounded-body': bounded,
    '../../../lib/api/request-security.js': {isSameOriginFormMutation},
    '../../../lib/auth/navigation.js': {safeNextPath},
    '../../../lib/auth/otp': {sendEmailOtp: async (...args)=>{sent.push(args);return {error:providerStatus ? {status:providerStatus,message:'private diagnostic'} : null};}},
    '../../../lib/supabase/server': {createSupabaseServerClient: options=>{
      assert.equal(options.cookies,cookies);
      if(new URL(options.request.url).protocol==='http:') return 'cookie-client';
      return {auth:{
        resetPasswordForEmail: async (_email,options)=>{recovery.push(options.redirectTo);return {error:{status:404}};},
        signInWithPassword: async credentials=>({data:{session:credentials.password==='fixture password' ? {} : null},error:null}),
      }};
    }},
  };
  new Function('require','exports',outputText)(name=>imports[name],exports);
  const post = (origin, extra = '') => exports.POST({cookies,request:new Request('http://localhost/api/auth/otp',{
    method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({action:'send',method:'email',contact:'staff@example.invalid',next:'/admin/login',extra}),
  })});
  assert.equal((await post('https://foreign.invalid')).status,403);
  assert.equal((await post('http://localhost', 'x'.repeat(4096))).status,413);
  assert.equal(sent.length,0);
  const result = await post('http://localhost');
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(sent,[['cookie-client','staff@example.invalid','http://localhost/auth/callback?next=%2Fadmin%2Flogin',false]]);
  providerStatus = 503;
  const unavailable = await post('http://localhost');
  assert.equal(unavailable.status,503);
  assert.doesNotMatch(await unavailable.text(), /private diagnostic/);
  const passwordPost = (base,action,password) => exports.POST({cookies,request:new Request(`${base}/api/auth/otp`,{
    method:'POST',headers:{origin:base,'content-type':'application/json'},
    body:JSON.stringify({action,method:'email',contact:'staff@example.invalid',password}),
  })});
  assert.equal((await passwordPost('http://localhost','recover')).status,400);
  assert.deepEqual(recovery,[]);
  const secure='https://vetit-test.example.invalid';
  assert.equal((await passwordPost(secure,'recover')).status,200);
  assert.deepEqual(recovery,[`${secure}/auth/confirm`]);
  assert.equal((await passwordPost(secure,'password','fixture password')).status,200);
  assert.equal((await passwordPost(secure,'password','wrong')).status,400);
});
