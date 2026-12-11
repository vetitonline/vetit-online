import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { provisionTestIdentity, testIdentityAttributes } from '../scripts/provision-test-identity.mjs';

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
