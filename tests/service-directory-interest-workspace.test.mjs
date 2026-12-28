import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDirectoryInterestWorkspace} from '../src/lib/services/directory-interest-workspace.js';
import {bindDirectoryInterestPanel} from '../src/lib/services/directory-interest-browser.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),requestId=id(2),directoryId=id(3),decisionId=id(4),evidenceRef=id(5),claimId=id(6),requesterId=id(7),intakeId=id(8);
const item=(status='pending')=>({scope:'private-provider-interest',requestId,directoryId,status,reason:status==='pending'?null:status==='closed'?'requester-withdrew':'claim-coordinated',claimId:status==='claim-linked'?claimId:null,submittedAt:'2026-12-28T12:00:00.000001Z',resolvedAt:status==='pending'?null:'2026-12-28T12:00:01Z',ownershipVerified:false,providerVerified:false,bookingEnabled:false,feesActivated:false});
const submit={action:'submit',requestId,directoryId,confirmed:true},withdraw={action:'withdraw',requestId,decisionId,confirmed:true},resolve={action:'resolve',requestId,decisionId,evidenceRef,outcome:'claim-linked',reason:'claim-coordinated',claimId,reviewed:true,confirmed:true};
test('provider interest needs explicit review and preserves exact action after lost response',async()=>{
 const calls=[];let attempts=0;const w=createDirectoryInterestWorkspace({mode:'provider',actorId:actor,request:async c=>{calls.push(c);if(++attempts===1)throw Error('lost');return item();}});
 assert.equal(w.prepare({...submit,confirmed:false}),false);assert.equal(w.prepare(submit),true);assert.equal(calls.length,0);w.cancel();assert.equal(w.prepare(submit),true);
 await w.confirm();assert.equal(w.snapshot().phase,'uncertain');assert.equal(w.reset(),false);assert.equal(w.prepare({...submit,requestId:id(9)}),false);await w.read(id(9));assert.equal(calls.length,1);
 await w.confirm();assert.deepEqual(calls[0],calls[1]);assert.equal(w.snapshot().phase,'confirmed');
});
test('opt-out demands a read pending request for exact reference, not a linked claim',async()=>{
 const calls=[],w=createDirectoryInterestWorkspace({mode:'provider',actorId:actor,request:async c=>{calls.push(c);return c.action==='read'?item():item('closed');}});
 assert.equal(w.prepare(withdraw),false);await w.read(requestId);assert.equal(w.prepare({...withdraw,requestId:id(9)}),false);assert.equal(w.prepare(withdraw),true);assert.equal(calls.length,1);await w.confirm();assert.equal(w.snapshot().receipt.reason,'requester-withdrew');
 const linked=createDirectoryInterestWorkspace({mode:'provider',actorId:actor,request:async()=>item('claim-linked')});await linked.read(requestId);assert.equal(linked.prepare(withdraw),false);
});
test('staff queue selection must be separately read before documented claim handoff',async()=>{
 const calls=[],w=createDirectoryInterestWorkspace({mode:'admin',actorId:actor,request:async c=>{calls.push(c);return c.action==='queue'?{items:[{...item(),requesterId,intakeId}],hasMore:false}:c.action==='read'?item():item('claim-linked');}});
 await w.page();assert.equal(w.snapshot().queue.items[0].requesterId,requesterId);assert.equal(w.prepare(resolve),false);await w.read(requestId);assert.equal(w.prepare({...resolve,claimId:null}),false);assert.equal(w.prepare(resolve),true);assert.equal(calls.length,2);await w.confirm();assert.equal(w.snapshot().receipt.claimId,claimId);assert.equal(w.snapshot().queue,null);
});
test('dispose aborts private read and never renders late data',async()=>{
 let finish,signal,updates=0;const w=createDirectoryInterestWorkspace({mode:'provider',actorId:actor,request:(c,s)=>{signal=s;return new Promise(r=>finish=r);},render:()=>updates++});
 const pending=w.read(requestId);w.dispose();const before=updates;assert.equal(signal.aborted,true);finish(item());await pending;assert.equal(updates,before);
});
function element(){return{value:'',checked:false,textContent:'',hidden:false,disabled:false,handlers:{},children:[],addEventListener(event,handler){this.handlers[event]=handler;},focus(){},replaceChildren(){this.children=[];},append(...nodes){this.children.push(...nodes);},querySelectorAll(){return this.children.flatMap(x=>x.children??[]).filter(x=>x.type==='button');}};}
function harness(mode,send){
 const nodes=new Map(),q=k=>{if(!nodes.has(k))nodes.set(k,element());return nodes.get(k);};
 const panel={dataset:{mode,actor,directory:directoryId},querySelector:k=>mode==='provider'&&['[data-interest-queue]','[data-interest-load]','[data-interest-more]'].includes(k)?null:q(k)};
 const field=k=>q('[data-field="'+k+'"]');field('requestId').value=requestId;const controller=bindDirectoryInterestPanel(panel,{send,createElement:element});return{q,field,controller};
}
const settle=()=>new Promise(r=>setImmediate(r));
test('browser opt-out binds exact read reference and requires opt-out checkbox and independent confirmation',async()=>{
 const calls=[],h=harness('provider',async ({command})=>{calls.push(command);return command.action==='read'?item():item('closed');});
 h.field('decisionId').value=decisionId;h.q('[data-interest-read]').handlers.click();await settle();assert.equal(h.q('[data-interest-withdraw]').disabled,false);
 h.q('[data-interest-withdraw]').handlers.click();assert.equal(h.controller.snapshot().command,null);h.field('withdrawConfirmed').checked=true;h.field('requestId').value=id(9);h.q('[data-interest-withdraw]').handlers.click();assert.equal(h.controller.snapshot().command,null);
 h.field('requestId').value=requestId;h.q('[data-interest-withdraw]').handlers.click();assert.equal(h.controller.snapshot().phase,'review');assert.equal(calls.length,1);h.q('[data-interest-confirm]').handlers.click();await settle();assert.equal(calls[1].action,'withdraw');assert.match(h.q('[data-interest-result]').textContent,/Interest closed/);
});
test('staff queue and browser claim handoff display exact private references and read back claim ID',async()=>{
 const calls=[],h=harness('admin',async ({command})=>{calls.push(command);return command.action==='queue'?{items:[{...item(),requesterId,intakeId}],hasMore:false}:command.action==='read'?item():item('claim-linked');});
 h.q('[data-interest-load]').handlers.click();await settle();const li=h.q('[data-interest-queue]').children[0];assert.match(li.children[0].textContent,new RegExp(requesterId));assert.match(li.children[0].textContent,new RegExp(intakeId));li.children[1].handlers.click();await settle();
 for(const [k,v] of Object.entries({decisionId,evidenceRef,outcome:'claim-linked',reason:'claim-coordinated',claimId}))h.field(k).value=v;
 h.field('reviewed').checked=true;h.field('confirmed').checked=true;h.q('[data-interest-prepare]').handlers.click();assert.equal(calls.length,2);assert.equal(h.controller.snapshot().phase,'review');
 h.q('[data-interest-confirm]').handlers.click();await settle();assert.equal(calls[2].action,'resolve');assert.match(h.q('[data-interest-result]').textContent,new RegExp(claimId));
});
test('navigation gated, account-only interest and staff review are separate from seller registration, claim, billing and public directory',()=>{
 const src=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8'),provider=src('src/pages/service-directory-join.astro'),staff=src('src/pages/admin/service-directory-interest.astro'),directory=src('src/pages/service-directory.astro');
 assert.match(directory,/interest&&<p><a class="button button-secondary" href=\{'\/service-directory-join\?directoryId='\+entry.directoryId\}/);
 assert.match(provider,/params.size===1/);assert.match(provider,/authenticateApiRequest/);assert.doesNotMatch(provider,/loadSellerOnboarding/);assert.match(provider,/href="\/seller\/onboarding"/);assert.match(provider,/href="\/seller\/directory-claim"/);
 assert.match(staff,/app_metadata\?\.vetit_admin===true/);assert.match(staff,/data-interest-queue/);assert.match(staff,/href="\/admin\/service-directory-claims"/);
 for(const page of [provider,staff]){assert.match(page,/VETIT_TEST_DIRECTORY_INTEREST/);assert.match(page,/private, no-store/);assert.match(page,/bindDirectoryInterestPanel/);assert.doesNotMatch(page,/<form\b/);}
 assert.match(src('src/pages/admin/service-directory-intake.astro'),/href="\/admin\/service-directory-interest"/);
});
