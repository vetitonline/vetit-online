import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { verifyTestTarget } from '../tests/seller-test-support.mjs';
import { assertTestSupabaseUrl, resolveMobileApiBase } from '../src/lib/supabase/test-endpoints.js';

const roles = ['administrator', 'reviewer', 'seller', 'provider', 'buyer'];

export function testIdentityAttributes(role, mailbox) {
  if (!roles.includes(role)) throw new Error('Choose an approved Test identity role.');
  const email = mailbox?.trim() ?? '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Supply the dedicated Test mailbox through local secret configuration.');
  }
  const app_metadata = { vetit_test_fixture_role: role };
  if (role === 'administrator') app_metadata.vetit_admin = true;
  if (role === 'reviewer') app_metadata.vetit_reviewer = true;
  return { email, email_confirm: false, app_metadata };
}

export async function provisionTestIdentity(role, env, verify = verifyTestTarget, clientFactory = createClient) {
  const attributes = testIdentityAttributes(role, env.VETIT_TEST_IDENTITY_EMAIL);
  const target = await verify(env);
  if (target.mode !== 'verified-cloud-test' || !target.authenticated) {
    throw new Error('Dedicated identity provisioning requires authenticated hosted Test verification.');
  }
  const secret = env.VETIT_TEST_AUTH_SECRET_KEY;
  if (!secret?.startsWith('sb_secret_')) throw new Error('A private Vetit Test Auth secret key is required.');
  const client = clientFactory(target.url, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.auth.admin.createUser(attributes);
  if (error || !data?.user) throw new Error('Test identity creation was not confirmed. Check Test Auth before retrying.');
  const metadata = data.user.app_metadata;
  if (Object.entries(attributes.app_metadata).some(([key, value]) => metadata?.[key] !== value)) {
    throw new Error('Test identity was created but role metadata did not match. Inspect the Test record before retrying.');
  }
  return role;
}

export async function requestTestAdministratorOtp(env, verify = verifyTestTarget, clientFactory = createClient) {
  const { email } = testIdentityAttributes('administrator', env.VETIT_TEST_IDENTITY_EMAIL);
  const target = await verify(env);
  if (target.mode !== 'verified-cloud-test' || !target.authenticated) {
    throw new Error('Dedicated OTP delivery requires authenticated hosted Test verification.');
  }
  assertTestSupabaseUrl(env.PUBLIC_SUPABASE_URL);
  const key = env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!key?.startsWith('sb_publishable_')) throw new Error('A Test publishable key is required for the OTP pilot.');
  const configuredOrigin = env.VETIT_TEST_OTP_ORIGIN;
  const origin = resolveMobileApiBase(configuredOrigin, configuredOrigin);
  if (new URL(origin).protocol !== 'https:') throw new Error('Dedicated OTP delivery requires a reachable HTTPS Test web origin.');
  const callback = new URL('/auth/callback?next=%2Fadmin%2Flogin', origin);
  const client = clientFactory(target.url, key, {
    auth: { persistSession:false, autoRefreshToken:false, detectSessionInUrl:false },
  });
  const { error } = await client.auth.signInWithOtp({
    email, options: { shouldCreateUser:false, emailRedirectTo:callback.href },
  });
  if (!error) return {accepted:true};
  const code = /^[a-z][a-z0-9_]{0,79}$/.test(error.code ?? '') ? error.code : 'unknown';
  return {accepted:false, code, status:Number.isInteger(error.status) ? error.status : 0};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === '--pilot-otp') {
      const outcome = await requestTestAdministratorOtp(process.env);
      if (outcome.accepted) console.log('Test accepted the administrator OTP request. Inbox delivery is not yet confirmed.');
      else {
        console.error(`Test OTP rejected (HTTP ${outcome.status}, ${outcome.code}).`);
        process.exitCode = 1;
      }
    } else {
      const role = await provisionTestIdentity(process.argv[2], process.env);
      console.log(`Dedicated Test ${role} identity created. Use the normal Test sign-in flow to verify the mailbox.`);
    }
  } catch (error) {
    const message = error instanceof Error && /^(Choose |Supply |Dedicated |A private |A Test publishable |Test identity |Cloud |Seller integration |Local integration |Could not verify |The authenticated )/.test(error.message)
      ? error.message : 'Test identity provisioning failed. Check Test Auth before retrying.';
    console.error(message);
    process.exitCode = 1;
  }
}
