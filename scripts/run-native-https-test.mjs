import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import {cleanCheckoutRevision} from './test-build-revision.mjs';
import { assertTestSupabaseUrl } from '../src/lib/supabase/test-endpoints.js';

const apiOrigin = 'https://vetit-native-test-api.vercel.app';
const webOrigin = 'https://vetit-online-git-codex-development-readiness-9fafef-vetitonline.vercel.app';
const mobile = new URL('../mobile/', import.meta.url);
const config = parseEnv(readFileSync(new URL('../.env.development.local', import.meta.url), 'utf8'));
assertTestSupabaseUrl(config.PUBLIC_SUPABASE_URL);
if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '')) {
  throw new Error('Configure the Test publishable key in the ignored web development environment.');
}

const requireMobile = createRequire(new URL('package.json', mobile));
const expoCli = join(requireMobile.resolve('expo/package.json'), '..', 'bin', 'cli');
const command = process.argv.slice(2);
let revision='';
try { revision=cleanCheckoutRevision(); }
catch { console.warn('Test bundle source revision unverified (working checkout is not clean).'); }
const result = spawnSync(process.execPath, [expoCli, ...(command.length ? command : ['start', '--tunnel'])], {
  cwd: fileURLToPath(mobile),
  stdio: 'inherit',
  env: {
    ...process.env,
    EXPO_PUBLIC_VETIT_TEST_BUILD: '1',
    EXPO_PUBLIC_VETIT_TEST_BUILD_REVISION: revision,
    EXPO_PUBLIC_VETIT_API_BASE_URL: apiOrigin,
    EXPO_PUBLIC_VETIT_TEST_API_ORIGIN: apiOrigin,
    EXPO_PUBLIC_VETIT_TEST_WEB_ORIGIN: webOrigin,
    EXPO_PUBLIC_VETIT_TEST_NATIVE_AUTH: 'true',
    EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL: config.PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_VETIT_TEST_SUPABASE_PUBLISHABLE_KEY: config.PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
