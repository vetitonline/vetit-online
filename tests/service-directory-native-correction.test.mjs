import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeDirectoryCorrection,nativeDirectoryCorrectionsEnabled} from '../mobile/src/directory-correction.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),other=id(2),directoryId=id(3),requestId=id(4),origin='https://test.invalid';
const item={scope:'private-directory-correction',requestId,directoryId,requestType:'correct',reason:'incorrect-contact',status:'pending',submittedAt:'2026-12-28T12:00:00Z',resolvedAt:null,publicationChangedByRequest:false,providerVerified:false,bookingEnabled:false};
const input={requestId,requestType:'correct',reason:'incorrect-contact',confirmed:true},token='synthetic.header.signature';
function auth(initial=actor){
 let identity=initial?{userId:initial,reviewerHint:false}:null,checks=0;const listeners=new Set();
 return{snapshot:()=>identity,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},getSession:async()=>{checks++;if(!identity)throw Error('Sign in');return{userId:identity.userId,accessToken:token};},change(user){identity=user?{userId:user,reviewerHint:false}:null;for(const fn of listeners)fn(identity);},checks:()=>checks};
}
function setup(opts={}){return createNativeDirectoryCorrection({session:auth(),directoryId,apiBaseUrl:origin,testApiOrigin:origin,render:()=>{},...opts});}
async function drainNativeTasks(){for(let i=0;i<20;i++)await Promise.resolve();}
test('native correction flag requires exact Test project, flag and saved build; production URL denied',()=>{
 assert.equal(nativeDirectoryCorrectionsEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);
 for(const args of [[TEST_SUPABASE_ORIGIN,'false','a'.repeat(40)],[TEST_SUPABASE_ORIGIN,'true',null],['https://vetit.online','true','a'.repeat(40)]])assert.equal(nativeDirectoryCorrectionsEnabled(...args),false);
 assert.throws(()=>setup({apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}));
});
test('reporter verifies account, locks selected contact and replays only exact command after uncertainty',async()=>{
 const session=auth(),calls=[];const c=setup({session,request:async opts=>{calls.push(opts);if(calls.length===1)throw Error('lost');return item;}});
 assert.equal(c.prepare(input),false);await c.verify();assert.equal(c.snapshot().actorId,actor);assert.equal(c.prepare(input),true);assert.equal(calls.length,0);
 await c.confirm();assert.equal(c.snapshot().phase,'uncertain');assert.equal(c.snapshot().recoveryRef,requestId);assert.equal(c.prepare({...input,requestId:id(9)}),false);
 await c.confirm();assert.deepEqual(calls[0].command,calls[1].command);assert.deepEqual(calls[0].command,{...input,action:'submit',directoryId,expectedActor:actor});assert.equal(calls[0].accessToken,token);assert.equal(session.checks(),3);assert.equal(c.snapshot().phase,'confirmed');c.dispose();
});
test('background aborts pending write; explicit same-account verification restores only recovery reference and read access',async()=>{
 let release,signal;const session=auth(),calls=[];const c=setup({session,request:async opts=>{calls.push(opts.command);if(opts.command.action==='read')return item;signal=opts.signal;return new Promise(r=>release=r);}});
 await c.verify();c.prepare(input);const pending=c.confirm();await drainNativeTasks();c.pause();assert.equal(signal.aborted,true);assert.equal(c.snapshot().receipt,null);assert.equal(c.snapshot().recoveryRef,null);
 release(item);await pending;c.resume();assert.equal(c.snapshot().phase,'signin');await c.verify();assert.equal(c.snapshot().recoveryRef,requestId);assert.equal(c.prepare(input),false);
 await c.read(requestId);assert.equal(c.snapshot().receipt.requestId,requestId);assert.deepEqual(calls.map(x=>x.action),['submit','read']);c.dispose();
});
test('account switch clears private reference and late result; status-only path cannot submit',async()=>{
 let release,signal;const session=auth();const c=setup({session,request:async opts=>{signal=opts.signal;return new Promise(r=>release=r);}});await c.verify();c.prepare(input);const pending=c.confirm();await drainNativeTasks();session.change(other);assert.equal(signal.aborted,true);release(item);await pending;
 assert.equal(c.snapshot().actorId,null);assert.equal(c.snapshot().recoveryRef,null);assert.equal(c.snapshot().receipt,null);await c.verify();assert.equal(c.snapshot().actorId,null);assert.equal(c.prepare(input),false);c.dispose();
 const status=setup({directoryId:null,request:async()=>item});await status.verify();assert.equal(status.prepare(input),false);await status.read(requestId);assert.equal(status.snapshot().receipt.requestId,requestId);status.dispose();
});
