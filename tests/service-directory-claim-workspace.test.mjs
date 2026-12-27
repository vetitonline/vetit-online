import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDirectoryClaimWorkspace} from '../src/lib/services/directory-claim-workspace.js';
import {bindDirectoryClaimPanel} from '../src/lib/services/directory-claim-browser.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),claim=id(2),business=id(3),other=id(4),intake=id(5),decision=id(6),evidence=id(7);
const base={claimId:claim,businessId:business};
const accept={...base,action:'accept',confirmed:true};
const offer={...base,action:'offer',intakeId:intake,claimantId:other,confirmed:true};
const decide={claimId:claim,action:'decide',decisionId:decision,outcome:'associated',reason:'ownership-confirmed',evidenceRef:evidence,ownershipChecked:true,identityChecked:true,conflictsChecked:true,confirmed:true};
const receipt=(status='offered')=>({scope:'private-claim-coordination',claimId:claim,businessId:business,status,expiresAt:'2027-01-10T12:00:00Z',
 acceptedAt:['offered','expired'].includes(status)?null:'2026-12-27T12:00:00Z',decidedAt:['associated','rejected'].includes(status)?'2026-12-27T13:00:00Z':null,
 published:false,providerVerified:false,bookingEnabled:false,feesActivated:false});
test('owner reads exact offered claim, reviews, cancels or explicitly confirms one write',async()=>{
 const calls=[];let finish;
 const work=createDirectoryClaimWorkspace({mode:'owner',actorId:actor,request:async c=>{calls.push(c);return c.action==='read'?receipt():new Promise(r=>{finish=r;});}});
 assert.equal(work.prepare(accept),false);assert.equal(calls.length,0);
 await work.read(base);assert.equal(work.snapshot().phase,'ready');
 assert.equal(work.prepare({...accept,claimId:other}),false);assert.equal(work.prepare(accept),true);assert.equal(calls.length,1);
 work.cancel();assert.equal(work.snapshot().phase,'ready');assert.equal(work.prepare(accept),true);
 const p=work.confirm();await work.confirm();assert.equal(calls.length,2);assert.equal(calls[1].expectedActor,actor);finish(receipt('awaiting-review'));await p;
 assert.equal(work.snapshot().phase,'confirmed');assert.equal(work.snapshot().receipt.status,'awaiting-review');assert.equal(work.prepare(accept),false);
});
test('uncertain mutation retains the exact references and cannot be replaced or automatically retried',async()=>{
 const calls=[];let attempt=0;
 const work=createDirectoryClaimWorkspace({mode:'admin',actorId:actor,request:async c=>{calls.push(c);if(++attempt===1)throw Error('lost');return receipt();}});
 assert.equal(work.prepare(offer),true);assert.equal(calls.length,0);
 await work.confirm();assert.equal(work.snapshot().phase,'uncertain');assert.equal(calls.length,1);
 assert.equal(work.reset(),false);work.cancel();assert.equal(work.prepare({...offer,claimId:other}),false);await work.read({claimId:other});assert.equal(calls.length,1);
 await work.confirm();assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);assert.equal(work.snapshot().phase,'confirmed');
});
test('independent reviewer must read the exact eligible claim and all approval checks',async()=>{
 const calls=[];let current='offered';
 const work=createDirectoryClaimWorkspace({mode:'admin',actorId:actor,request:async c=>{calls.push(c);return receipt(c.action==='read'?current:'associated');}});
 assert.equal(work.prepare(decide),false);
 await work.read({claimId:claim});assert.equal(work.prepare(decide),false);
 current='awaiting-review';await work.read({claimId:claim});assert.equal(work.prepare({...decide,claimId:other}),false);assert.equal(work.prepare({...decide,ownershipChecked:false}),false);
 assert.equal(work.prepare(decide),true);assert.equal(calls.length,2);await work.confirm();assert.equal(calls.length,3);assert.equal(work.snapshot().receipt.status,'associated');
});
test('disposed workspace suppresses late response and aborts active request',async()=>{
 let complete,signal;const states=[];
 const w=createDirectoryClaimWorkspace({mode:'owner',actorId:actor,render:s=>states.push(s),request:async(c,s)=>{signal=s;return new Promise(r=>complete=r);}});
 const p=w.read(base);w.dispose();assert.equal(signal.aborted,true);complete(receipt());await p;assert.equal(states.at(-1).phase,'loading');
});
test('actual browser binding displays plain-text review, blocks edits and preserves uncertain request',async()=>{
 const nodes=new Map(),q=k=>{if(!nodes.has(k))nodes.set(k,{value:'',textContent:'',checked:false,hidden:false,disabled:false,handlers:{},addEventListener(e,fn){this.handlers[e]=fn;},focus(){}});return nodes.get(k);};
 const panel={dataset:{mode:'owner',action:'accept',actor,business},querySelector:q};q('[data-field="claimId"]').value=claim;
 const calls=[];let write=0;const work=bindDirectoryClaimPanel(panel,{send:async({command})=>{calls.push(command);if(command.action==='read')return receipt();if(++write===1)throw Error('lost');return receipt('awaiting-review');}});
 q('[data-claim-prepare]').handlers.click();assert.equal(calls.length,0);
 q('[data-claim-read]').handlers.click();await new Promise(r=>setImmediate(r));q('[data-claim-prepare]').handlers.click();
 assert.equal(q('[data-claim-fields]').disabled,true);assert.match(q('[data-claim-summary]').textContent,/claimId:/);
 q('[data-claim-confirm]').handlers.click();await new Promise(r=>setImmediate(r));assert.equal(work.snapshot().phase,'uncertain');assert.equal(q('[data-claim-cancel]').hidden,true);
 q('[data-field="claimId"]').value=other;q('[data-claim-confirm]').handlers.click();await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls[1],calls[2]);assert.equal(work.snapshot().phase,'confirmed');assert.match(q('[data-claim-status]').textContent,/independently read back/);assert.equal(q('[data-claim-next]').hidden,false);
});
test('web screens are server-gated, no form fallback and link from the existing workspaces',()=>{
 const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const admin=source('src/pages/admin/service-directory-claims.astro'),seller=source('src/pages/seller/directory-claim.astro');
 for(const page of [admin,seller]){
  assert.match(page,/directoryClaimsEnabled/);assert.match(page,/private, no-store/);assert.match(page,/authenticateApiRequest/);assert.match(page,/bindDirectoryClaimPanel/);assert.doesNotMatch(page,/<form\b/);
 }
 assert.match(admin,/app_metadata\?\.vetit_admin===true/);assert.match(seller,/loadSellerOnboarding/);assert.match(seller,/data-business=\{owner.business.id\}/);
 assert.match(source('src/pages/admin/service-directory-intake.astro'),/directoryClaimsEnabled[^\n]+href="\/admin\/service-directory-claims"/);
 assert.match(source('src/pages/seller/provider.astro'),/directoryClaimsEnabled[^\n]+href="\/seller\/directory-claim"/);
});
