import test from 'node:test';
import assert from 'node:assert/strict';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import {createNativeDirectoryClaim} from '../mobile/src/directory-claim.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),claim=id(2),business=id(3),other=id(4),origin='https://test.invalid';
const receipt=(status='offered')=>({scope:'private-claim-coordination',claimId:claim,businessId:business,status,expiresAt:'2027-01-10T12:00:00Z',acceptedAt:status==='offered'?null:'2026-12-27T12:00:00Z',decidedAt:null,published:false,providerVerified:false,bookingEnabled:false,feesActivated:false});
for(const os of ['ios','android'])test('actual '+os+' claim screen reads, reviews and sends one private acceptance, then clears on background',async()=>{
 let current=actor;const listeners=new Set(),calls=[];let attempt=0;
 const session={snapshot:()=>current?{userId:current,reviewerHint:false}:null,getSession:async()=>({userId:current,accessToken:'synthetic.header.signature'}),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};
 const request=async opts=>{calls.push(opts.command);if(opts.command.action==='read')return receipt();if(++attempt===1)throw Error('lost');return receipt('awaiting-review');};
 const ui=mountNativeComponent('NativeDirectoryClaim.tsx','NativeDirectoryClaim',{session,actorId:actor,businessId:business,businessName:'Synthetic business',apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'./directory-claim.js':{createNativeDirectoryClaim:opts=>createNativeDirectoryClaim({...opts,request})}},{Platform:{OS:os}});
 const settle=async()=>{await new Promise(r=>setImmediate(r));await drainNativeTasks();ui.render();};
 const press=label=>{const button=ui.button(label);assert.ok(button,label);assert.equal(button.props.disabled,false,label);button.props.onPress();ui.render();};
 try{
  await settle();ui.input('Private claim reference',claim);press('Check claim status');await settle();assert.match(ui.text(),/Offered/);
  press('Review acceptance');assert.equal(calls.length,1);assert.match(ui.text(),/Confirm private ownership review request/);
  const confirm=ui.button('Confirm private acceptance');confirm.props.onPress();confirm.props.onPress();await settle();assert.equal(calls.length,2);assert.match(ui.text(),/Acceptance was not confirmed/);
  press('Reconcile exact claim');await settle();assert.equal(calls.length,3);assert.deepEqual(calls[1],calls[2]);assert.match(ui.text(),/Private claim action confirmed/);
  ui.appState('background');assert.doesNotMatch(ui.text(),/Synthetic business|10000000-0000-4000-8000-000000000002/);
  ui.appState('active');await settle();assert.equal(calls.length,3);assert.equal(ui.nodes().find(n=>n.type==='TextInput').props.value,'');
  current=other;for(const fn of listeners)fn({userId:other});ui.render();assert.doesNotMatch(ui.text(),/Synthetic business/);assert.deepEqual(ui.openedLinks,[]);
 }finally{ui.unmount();}
});
