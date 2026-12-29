import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyBrowserFormReferrerPolicy } from '../src/lib/api/form-document-security.js';
import { isSameOriginFormMutation } from '../src/lib/api/request-security.js';

const chromium = process.env.VETIT_FORM_TEST_CHROMIUM;
const listen = async server => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
};

test('real Chromium HTML forms: old privacy header fails, corrected form passes, foreign form fails', {skip: !chromium, timeout: 60000}, async () => {
  let resolveReceipt;
  let sourceOrigin, otherOrigin;
  const receive = (req, res, origin) => {
    // The harness never connects to a database or accepts actual account data.
    const headers = new Headers();
    for (const key of ['origin','sec-fetch-site','referer']) if (typeof req.headers[key] === 'string') headers.set(key, req.headers[key]);
    const allowed = isSameOriginFormMutation(new Request(origin + '/submit', { method:'POST',headers }));
    req.resume();
    res.writeHead(allowed?200:403,{'content-type':'text/html'}).end('<!doctype html><p>Probe complete</p>');
    resolveReceipt?.({origin:headers.get('origin'),referer:headers.get('referer'),allowed});
  };
  const other = createServer((req,res) => receive(req,res,otherOrigin));
  const source = createServer((req,res)=>{
    const url = new URL(req.url, sourceOrigin);
    if (req.method === 'POST') return receive(req,res,sourceOrigin);
    if (url.pathname !== '/seller/onboarding') return res.writeHead(404).end();
    const mode = url.searchParams.get('mode');
    const headers = new Headers({'content-type':'text/html','referrer-policy':'no-referrer'});
    if (mode !== 'old') applyBrowserFormReferrerPolicy(url.pathname,headers);
    const target = mode === 'foreign' ? otherOrigin + '/submit' : '/submit';
    res.writeHead(200,Object.fromEntries(headers)).end('<!doctype html><form method="post" action="'+target+'"><input name="probe" value="fictional"></form><script>document.forms[0].submit()</script>');
  });
  try {
    otherOrigin = await listen(other);
    sourceOrigin = await listen(source);
    for (const mode of ['old','fixed','foreign']) {
      const profile = await mkdtemp(join(tmpdir(),'vetit-form-browser-'));
      const receipt = new Promise(resolve=>{resolveReceipt=resolve;});
      const child = spawn(chromium,['--headless','--no-sandbox','--disable-dev-shm-usage','--no-first-run','--disable-background-networking','--disable-component-update','--disable-sync','--no-default-browser-check','--user-data-dir='+profile,'--dump-dom','--virtual-time-budget=3000',sourceOrigin+'/seller/onboarding?mode='+mode],{stdio:'ignore'});
      const exited = new Promise(resolve=>child.once('close',resolve));
      const failure = new Promise((_,reject)=>child.once('error',reject));
      let timer;
      try {
        const actual = await Promise.race([receipt,failure,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Browser did not submit '+mode)),12000)})]);
        if (mode === 'fixed') {assert.equal(actual.origin,sourceOrigin);assert.equal(actual.allowed,true);}
        else {assert.equal(actual.origin,'null');assert.equal(actual.allowed,false);assert.equal(actual.referer,null);}
      } finally {
        clearTimeout(timer);
        resolveReceipt = undefined;
        child.kill('SIGKILL');
        await exited;
        await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
      }
    }
  } finally {
    source.closeAllConnections();other.closeAllConnections();
    await Promise.all([new Promise(r=>source.close(r)),new Promise(r=>other.close(r))]);
  }
});
