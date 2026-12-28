import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDirectoryCorrectionWorkspace} from '../src/lib/services/directory-corrections-workspace.js';
import {bindDirectoryCorrectionPanel} from '../src/lib/services/directory-corrections-browser.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),requestId=id(2),directoryId=id(3),decisionId=id(4),evidenceRef=id(5);
const item=(status='pending')=>({scope:'private-directory-correction',requestId,directoryId,requestType:'correct',reason:'incorrect-contact',status,submittedAt:'2026-12-28T12:00:00.000001Z',resolvedAt:status==='pending'?null:'2026-12-28T12:00:01Z',publicationChangedByRequest:false,providerVerified:false,bookingEnabled:false});
const submit={action:'submit',requestId,directoryId,requestType:'correct',reason:'incorrect-contact',confirmed:true},resolve={action:'resolve',requestId,decisionId,evidenceRef,outcome:'withdrawn',reviewed:true,confirmed:true};
test('reporter must explicitly prepare and confirm; interrupted write locks exact request and never auto-retries',async()=>{
 const calls=[];let attempts=0;
 const w=createDirectoryCorrectionWorkspace({mode:'reporter',actorId:actor,request:async c=>{calls.push(c);if(++attempts===1)throw Error('lost');return item();}});
 assert.equal(w.prepare({...submit,confirmed:false}),false);assert.equal(w.prepare(submit),true);assert.equal(calls.length,0);
 w.cancel();assert.equal(calls.length,0);assert.equal(w.prepare(submit),true);
 await w.confirm();assert.equal(w.snapshot().phase,'uncertain');assert.equal(calls.length,1);
 assert.equal(w.reset(),false);assert.equal(w.prepare({...submit,requestId:id(8)}),false);w.cancel();await w.read(id(8));assert.equal(calls.length,1);
 await w.confirm();assert.deepEqual(calls[0],calls[1]);assert.equal(w.snapshot().phase,'confirmed');assert.equal(w.snapshot().receipt.requestId,requestId);
});
test('staff reads bounded queue and exact pending request before decision; an independently withdrawn result is returned',async()=>{
 const calls=[],w=createDirectoryCorrectionWorkspace({mode:'admin',actorId:actor,request:async c=>{calls.push(c);return c.action==='queue'?{items:[item()],hasMore:false}:c.action==='read'?item():item('withdrawn');}});
 assert.equal(w.prepare(resolve),false);await w.page();assert.equal(w.snapshot().queue.items.length,1);
 assert.equal(w.prepare(resolve),false);await w.read(requestId);assert.equal(w.prepare({...resolve,requestId:id(8)}),false);assert.equal(w.prepare(resolve),true);
 assert.deepEqual(calls.map(c=>c.action),['queue','read']);await w.confirm();assert.equal(w.snapshot().receipt.status,'withdrawn');assert.equal(w.snapshot().queue,null);
});
test('dispose aborts private pending reads and suppresses late responses',async()=>{
 let finish,signal,updates=0;const w=createDirectoryCorrectionWorkspace({mode:'reporter',actorId:actor,request:(c,s)=>{signal=s;return new Promise(r=>finish=r);},render:()=>updates++});
 const read=w.read(requestId);w.dispose();const before=updates;assert.equal(signal.aborted,true);finish(item());await read;assert.equal(updates,before);
});
function element(){return{value:'',checked:false,textContent:'',hidden:false,disabled:false,handlers:{},children:[],addEventListener(event,handler){this.handlers[event]=handler;},focus(){},replaceChildren(){this.children=[];},append(...nodes){this.children.push(...nodes);},querySelectorAll(){return this.children.flatMap(x=>x.children??[]).filter(x=>x.type==='button');}};}
function harness(mode,send){
 const nodes=new Map(),q=k=>{if(!nodes.has(k))nodes.set(k,element());return nodes.get(k);};
 const panel={dataset:{mode,actor,directory:directoryId},querySelector:k=>mode==='reporter'&&['[data-correction-queue]','[data-correction-load]','[data-correction-more]'].includes(k)?null:q(k)};
 const field=k=>q('[data-field="'+k+'"]');field('requestId').value=requestId;
 const controller=bindDirectoryCorrectionPanel(panel,{send,createElement:element});
 return{q,field,controller};
}
test('browser reporter uses plain text, explicit confirmation and exact replay after lost response',async()=>{
 const calls=[],h=harness('reporter',async ({command})=>{calls.push(command);if(calls.length===1)throw Error('lost');return item();});
 h.field('requestType').value='correct';h.field('reason').value='incorrect-contact';h.field('confirmed').checked=true;
 h.q('[data-correction-prepare]').handlers.click();assert.equal(calls.length,0);assert.equal(h.q('[data-correction-fields]').disabled,true);
 await h.q('[data-correction-confirm]').handlers.click();await new Promise(r=>setImmediate(r));assert.equal(h.q('[data-correction-cancel]').hidden,true);
 h.field('requestId').value=id(9);await h.q('[data-correction-confirm]').handlers.click();await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls[0],calls[1]);assert.match(h.q('[data-correction-result]').textContent,/Awaiting staff review/);assert.equal(h.q('[data-correction-next]').hidden,false);
});
test('staff queue selection reads exact request; changed reference cannot resolve; only reviewed decision writes',async()=>{
 const calls=[],h=harness('admin',async ({command})=>{calls.push(command);return command.action==='queue'?{items:[item()],hasMore:false}:command.action==='read'?item():item('withdrawn');});
 h.q('[data-correction-load]').handlers.click();await new Promise(r=>setImmediate(r));
 const queue=h.q('[data-correction-queue]');assert.equal(queue.children.length,1);queue.children[0].children[1].handlers.click();await new Promise(r=>setImmediate(r));
 h.field('decisionId').value=decisionId;h.field('evidenceRef').value=evidenceRef;h.field('outcome').value='withdrawn';h.field('reviewed').checked=true;h.field('confirmed').checked=true;
 h.field('requestId').value=id(9);h.q('[data-correction-prepare]').handlers.click();assert.equal(h.controller.snapshot().command,null);
 h.field('requestId').value=requestId;h.q('[data-correction-prepare]').handlers.click();assert.equal(h.controller.snapshot().phase,'review');assert.equal(calls.length,2);
 h.q('[data-correction-confirm]').handlers.click();await new Promise(r=>setImmediate(r));assert.equal(calls.at(-1).action,'resolve');assert.match(h.q('[data-correction-result]').textContent,/Contact withdrawn/);
});
test('web navigation is gated; reporter is not seller-gated, staff is strictly authenticated, no private form fallback',()=>{
 const src=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const reporter=src('src/pages/service-directory-report.astro'),staff=src('src/pages/admin/service-directory-corrections.astro'),directory=src('src/pages/service-directory.astro');
 assert.match(directory,/corrections&&<p><a href=\{'\/service-directory-report\?directoryId='\+entry.directoryId\}/);
 assert.match(reporter,/private, no-store/);assert.match(reporter,/VETIT_TEST_DIRECTORY_CORRECTIONS/);assert.match(reporter,/authenticateApiRequest/);assert.doesNotMatch(reporter,/loadSellerOnboarding/);assert.match(reporter,/params.size===1/);
 assert.match(staff,/app_metadata\?\.vetit_admin===true/);assert.match(staff,/VETIT_TEST_DIRECTORY_CORRECTIONS/);assert.match(staff,/data-correction-queue/);
 assert.match(src('src/pages/admin/service-directory-intake.astro'),/href="\/admin\/service-directory-corrections"/);
 for(const page of [reporter,staff]){assert.doesNotMatch(page,/<form\b/);assert.match(page,/bindDirectoryCorrectionPanel/);assert.match(page,/noindex, nofollow/);}
});
