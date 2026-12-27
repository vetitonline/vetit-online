import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {prepareDirectoryCandidates} from '../src/lib/services/directory-candidates.js';
const asOf='2026-12-27';
const candidate=(changes={})=>({name:'Synthetic Vet Clinic',category:'veterinary-clinic',city:'Chennai',state:'Tamil Nadu',businessPhone:'+91 11111 11111',website:'https://example.invalid/',sourceUrl:'https://example.invalid/contact',sourceType:'business-website',checkedOn:asOf,publicContactConfirmed:true,reuseBasis:'not-reviewed',...changes});
test('directory research preparation preserves source and normalized contact but never publishes, verifies or enables bookings',()=>{
 const batch=prepareDirectoryCandidates([candidate(),candidate({name:'Synthetic Groomer',category:'grooming',businessPhone:null,website:'https://groomer.invalid/',sourceUrl:'https://groomer.invalid/contact'})],{asOf});
 assert.equal(batch.scope,'private-research-only');assert.equal(batch.count,2);
 assert.equal(batch.candidates[0].businessPhone,'+911111111111');
 assert.equal(batch.candidates[0].sourceUrl,'https://example.invalid/contact');
 for(const row of batch.candidates){assert.equal(row.reviewState,'research-only');assert.equal(row.published,false);assert.equal(row.verified,false);assert.equal(row.bookingEnabled,false);assert.ok(!('price' in row));}
});
test('directory candidates reject approval flags, unknown fields, unconfirmed contact, bad dates, and unsafe source data',()=>{
 for(const changes of [{published:true},{bookingEnabled:true},{verified:true},{price:100},{privatePhone:'+911111111111'},{publicContactConfirmed:false},{state:'London'},{businessPhone:'+441234567890'},{sourceUrl:'http://example.invalid/'},{sourceUrl:'https://user:pass@example.invalid/'},{sourceUrl:'https://example.invalid/?token=secret'},{checkedOn:'2026-12-28'},{checkedOn:'2026-02-30'},{sourceType:'directory-discovery',reuseBasis:'license-reviewed'}]){
  assert.throws(()=>prepareDirectoryCandidates([candidate(changes)],{asOf}),error=>/^Invalid directory row 1:/.test(error.message)&&!error.message.includes('secret'));
 }
 assert.throws(()=>prepareDirectoryCandidates(Array.from({length:501},()=>candidate()),{asOf}));
 assert.throws(()=>prepareDirectoryCandidates([candidate(),candidate({name:''})],{asOf}),/row 2/);
});
test('possible duplicate contacts across cities and name variants are flagged, never silently merged',()=>{
 const batch=prepareDirectoryCandidates([candidate(),candidate({city:'Bengaluru',state:'Karnataka',website:'https://branch.invalid/'}),candidate({name:'SYNTHETIC  VET-CLINIC',businessPhone:'+91 22222 22222',website:'https://another.invalid/'}),candidate({name:'Synthetic Day Care',category:'daycare',businessPhone:'+91 33333 33333',website:'https://unrelated.invalid/'})],{asOf});
 assert.equal(batch.count,4);
 assert.deepEqual(batch.candidates.map(r=>r.possibleDuplicateRows),[[2,3],[1],[1],[]]);
});
test('offline preparation CLI writes a private output once, refuses overwrite and never prints research data',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'vetit-directory-'));
 try{
  const input=join(dir,'research.json'),output=join(dir,'review.json');
  await writeFile(input,JSON.stringify([candidate()]));
  const run=()=>spawnSync(process.execPath,['scripts/prepare-service-directory.mjs',input,output,asOf],{encoding:'utf8'});
  const first=run();assert.equal(first.status,0,first.stderr);assert.match(first.stdout,/Prepared 1 private/);assert.doesNotMatch(first.stdout,/Synthetic Vet|11111/);
  const original=await readFile(output,'utf8');assert.equal(JSON.parse(original).candidates[0].published,false);
  if(process.platform!=='win32')assert.equal((await stat(output)).mode&0o777,0o600);
  const second=run();assert.equal(second.status,1);assert.equal(await readFile(output,'utf8'),original);assert.doesNotMatch(second.stderr,/Synthetic Vet|11111/);
  const invalid=join(dir,'invalid.json');await writeFile(input,JSON.stringify([candidate({verified:true})]));
  const bad=spawnSync(process.execPath,['scripts/prepare-service-directory.mjs',input,invalid,asOf],{encoding:'utf8'});
  assert.equal(bad.status,1);await assert.rejects(stat(invalid),{code:'ENOENT'});
 }finally{await rm(dir,{recursive:true,force:true});}
});
