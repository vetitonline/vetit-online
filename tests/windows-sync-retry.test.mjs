import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchWithRetry } from '../scripts/vetit-windows-sync.mjs';

test('an intermittent GitHub DNS failure retries and never prints raw Git output', async () => {
  let calls=0;
  const waits=[], messages=[];
  const failure=await fetchWithRetry(()=>{
    if(++calls===1)throw {stderr:'Could not resolve host: github.com; hidden diagnostic'};
  }, ms=>waits.push(ms), message=>messages.push(message));
  assert.equal(failure,undefined);
  assert.equal(calls,2);
  assert.deepEqual(waits,[10_000]);
  assert.match(messages[0],/DNS lookup failed/);
  assert.ok(!messages[0].includes('hidden diagnostic'));
});

test('network retries are bounded and authentication failures are never retried', async () => {
  for(const [error,expected] of [[{code:'ETIMEDOUT'},[10_000,30_000]], [{stderr:'Authentication failed'},[]]]) {
    const waits=[];
    let calls=0;
    const failure=await fetchWithRetry(()=>{calls++;throw error;},ms=>waits.push(ms),()=>{});
    assert.deepEqual(waits,expected);
    assert.equal(calls,expected.length+1);
    assert.equal(failure.retry,Boolean(expected.length));
  }
});
