import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { verifyTestTarget } from '../tests/seller-test-support.mjs';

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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const role = await provisionTestIdentity(process.argv[2], process.env);
    console.log(`Dedicated Test ${role} identity created. Use the normal Test sign-in flow to verify the mailbox.`);
  } catch (error) {
    const message = error instanceof Error && /^(Choose |Supply |Dedicated |A private |Test identity |Cloud |Seller integration |Local integration |Could not verify |The authenticated )/.test(error.message)
      ? error.message : 'Test identity provisioning failed. Check Test Auth before retrying.';
    console.error(message);
    process.exitCode = 1;
  }
}
