import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeDirectoryInterest,nativeDirectoryInterestEnabled} from '../mobile/src/directory-interest.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),other=id(2),directoryId=id(3),requestId=id(4),decisionId=id(5),origin='https://test.invalid';
const item=(status='pending')=>({scope:'private-provider-interest',requestId,directoryId,status,reason:status==='pending'?null:status==='closed'?'requester-withdrew':'claim-coordinated',claimId:status==='claim-linked'?id(6):null,submittedAt:'2026-12-28T12:00:00Z',resolvedAt:status==='pending'?null:'2026-12-28T12:00:01Z',ownershipVerified:false,providerVerified:false,bookingEnabled:false,feesActivated:false});
const token='synthetic.header.signature',submit={requestId,confirmed:true},withdraw={requestId,decisionId,confirmed:true};
function auth(initial=actor){
 let identity=initial?{userId:initial,reviewerHint:false}:null,checks=0;const listeners=new Set();
 return{snapshot:()=>identity,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},getSession:async()=>{checks++;if(!identity)throw Error('Sign in');return{userId:identity.userId,accessToken:token};},change(user){identity=user?{userId:user,reviewerHint:false}:null;for(const fn of listeners)fn(identity);},checks:()=>checks};
}
function setup(opts={}){return createNativeDirectoryInterest({session:auth(),directoryId,apiBaseUrl:origin,testApiOrigin:origin,render:()=>{},...opts});}
async function drain(){for(let i=0;i<20;i++)await Promise.resolve();}
test('native provider interest independently Test gated and cannot target production',()=>{
 assert.equal(nativeDirectoryInterestEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);
 for(const args of [[TEST_SUPABASE_ORIGIN,'false','a'.repeat(40)],[TEST_SUPABASE_ORIGIN,'true',null],['https://vetit.online','true','a'.repeat(40)]])assert.equal(nativeDirectoryInterestEnabled(...args),false);
 assert.throws(()=>setup({apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}));
});
test('native provider may submit only for selected contact; exact replay and subsequent opt-out require explicit read',async()=>{
 const session=auth(),calls=[];const c=setup({session,request:async opts=>{calls.push(opts);if(calls.length===1)throw Error('lost');return opts.command.action==='withdraw'?item('closed'):item();}});
 assert.equal(c.prepare(submit),false);await c.verify();assert.equal(c.prepare(submit),true);assert.equal(calls.length,0);await c.confirm();assert.equal(c.snapshot().phase,'uncertain');assert.equal(c.prepare({...submit,requestId:id(9)}),false);
 await c.confirm();assert.deepEqual(calls[0].command,calls[1].command);assert.deepEqual(calls[0].command,{...submit,action:'submit',directoryId,expectedActor:actor});
 assert.equal(calls[0].accessToken,token);assert.equal(c.prepareWithdraw(withdraw),false);await c.refreshConfirmed();assert.equal(c.snapshot().phase,'ready');assert.equal(c.prepareWithdraw(withdraw),true);await c.confirm();assert.equal(c.snapshot().receipt.reason,'requester-withdrew');assert.equal(session.checks(),5);c.dispose();
});
test('interrupted opt-out retains exact references only after same-account verification, then checks status before replay',async()=>{
 let release,signal;const session=auth(),calls=[];const c=setup({session,directoryId:null,request:async opts=>{calls.push(opts.command);if(opts.command.action==='read')return item();if(calls.filter(r=>r.action==='withdraw').length===1){signal=opts.signal;return new Promise(r=>release=r);}return item('closed');}});
 await c.verify();await c.read(requestId);assert.equal(c.prepareWithdraw(withdraw),true);const pending=c.confirm();await drain();c.pause();assert.equal(signal.aborted,true);assert.equal(c.snapshot().recoveryRef,null);assert.equal(c.snapshot().recoveryDecisionId,null);release(item('closed'));await pending;
 c.resume();await c.verify();assert.equal(c.snapshot().recoveryRef,requestId);assert.equal(c.snapshot().recoveryDecisionId,decisionId);
 assert.equal(c.prepareWithdraw(withdraw),false);await c.read(requestId);assert.equal(c.prepareWithdraw({...withdraw,decisionId:id(9)}),false);assert.equal(c.prepareWithdraw(withdraw),true);await c.confirm();
 const writes=calls.filter(r=>r.action==='withdraw');assert.deepEqual(writes[0],writes[1]);assert.equal(c.snapshot().receipt.status,'closed');c.dispose();
});
test('account switch aborts private response and status-only cannot submit or revoke linked claim',async()=>{
 const session=auth();let release,signal;const c=setup({session,request:async opts=>{signal=opts.signal;return new Promise(r=>release=r);}});await c.verify();c.prepare(submit);const pending=c.confirm();await drain();session.change(other);assert.equal(signal.aborted,true);release(item());await pending;await c.verify();assert.equal(c.snapshot().actorId,null);assert.equal(c.snapshot().recoveryRef,null);assert.equal(c.snapshot().receipt,null);c.dispose();
 const status=setup({directoryId:null,request:async()=>item('claim-linked')});await status.verify();assert.equal(status.prepare(submit),false);await status.read(requestId);assert.equal(status.snapshot().receipt.claimId,id(6));assert.equal(status.prepareWithdraw(withdraw),false);status.dispose();
});
