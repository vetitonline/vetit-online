import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import {createNativeDirectoryCorrection,nativeDirectoryCorrectionsEnabled} from '../mobile/src/directory-correction.js';
import {createNativeDirectoryDiscovery} from '../mobile/src/directory-discovery.js';
import * as contract from '../src/lib/services/directory-corrections.js';
import * as directoryContract from '../src/lib/services/directory-public.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),other=id(2),directoryId=id(3),requestId=id(4),origin='https://test.invalid';
const item={scope:'private-directory-correction',requestId,directoryId,requestType:'correct',reason:'incorrect-contact',status:'pending',submittedAt:'2026-12-28T12:00:00Z',resolvedAt:null,publicationChangedByRequest:false,providerVerified:false,bookingEnabled:false};
const input={requestId,requestType:'correct',reason:'incorrect-contact',confirmed:true},token='synthetic.header.signature';
function auth(initial=actor){
 let identity=initial?{userId:initial,reviewerHint:false}:null,checks=0;const listeners=new Set();
 return{snapshot:()=>identity,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},getSession:async()=>{checks++;if(!identity)throw Error('Sign in');return{userId:identity.userId,accessToken:token};},change(user){identity=user?{userId:user,reviewerHint:false}:null;for(const fn of listeners)fn(identity);},checks:()=>checks};
}
function setup(opts={}){return createNativeDirectoryCorrection({session:auth(),directoryId,apiBaseUrl:origin,testApiOrigin:origin,render:()=>{},...opts});}
for(const os of ['ios','android'])test('actual '+os+' native report screen requires confirmation, shows receipt, hides it on session change',async()=>{
 const session=auth(),calls=[];const ui=mountNativeComponent('NativeDirectoryCorrection.tsx','NativeDirectoryCorrection',{session,directoryId,apiBaseUrl:origin,testApiOrigin:origin,language:'en',onClose:()=>{},onSignIn:()=>{}},{
  'expo-crypto':{randomUUID:()=>requestId},'../../src/lib/services/directory-corrections.js':contract,'./directory-correction.js':{createNativeDirectoryCorrection:opts=>createNativeDirectoryCorrection({...opts,request:async ({command})=>{calls.push(command);return item;}})}
 },{Platform:{OS:os}});
 const settle=async()=>{await new Promise(r=>setImmediate(r));await drainNativeTasks();ui.render();};
 const press=label=>{const b=ui.button(label);assert.ok(b,label);assert.equal(b.props.disabled,false,label);b.props.onPress();ui.render();};
 try{
  await settle();assert.match(ui.text(),/Correction or removal request/);assert.equal(calls.length,0);assert.equal(ui.button('Review report').props.disabled,true);
  press('Incorrect contact');const check=ui.nodes().find(n=>n.props?.accessibilityRole==='checkbox');assert.ok(check);check.props.onPress();ui.render();press('Review report');assert.equal(calls.length,0);
  press('Confirm private report');await settle();assert.match(ui.text(),/Awaiting staff review/);assert.match(ui.text(),new RegExp(requestId));assert.equal(calls.length,1);
  session.change(other);ui.render();assert.doesNotMatch(ui.text(),new RegExp(requestId));assert.doesNotMatch(ui.text(),/Awaiting staff review/);
 }finally{ui.unmount();}
});
test('actual directory screen links selected directory ID or status-only without a private network request',async()=>{
 const session=auth(),entry={directoryId,name:'Synthetic groomer',category:'grooming',city:'Chennai',state:'Tamil Nadu',countryCode:'IN',businessPhone:'+911111111111',website:'https://example.org/grooming',checkedOn:'2026-12-28',kind:'contact-only',providerVerified:false,bookingEnabled:false};
 const ui=mountNativeComponent('NativeServiceDirectory.tsx','NativeServiceDirectory',{apiBaseUrl:origin,testApiOrigin:origin,language:'en',correctionSession:session,onSignIn:()=>{},onClose:()=>{},onVerified:()=>{}},{
  '../../src/lib/services/directory-public.js':directoryContract,'./directory-discovery.js':{createNativeDirectoryDiscovery:opts=>createNativeDirectoryDiscovery({...opts,request:async()=>({state:'available',items:[entry],hasMore:false})})}
 });
 const press=label=>{const b=ui.button(label);assert.ok(b,label);b.props.onPress();ui.render();};
 try{ui.input('Directory state','Tamil Nadu');ui.input('Directory city','Chennai');press('Find contacts');await drainNativeTasks();ui.render();press('Report incorrect details or request removal');
  const child=ui.nodes().find(n=>n.type==='NativeDirectoryCorrection');assert.equal(child.props.directoryId,directoryId);assert.equal(child.props.session,session);assert.equal(session.checks(),0);
  child.props.onClose();ui.render();press('Check an existing correction request');assert.equal(ui.nodes().find(n=>n.type==='NativeDirectoryCorrection').props.directoryId,null);
 }finally{ui.unmount();}
 const app=readFileSync(new URL('../mobile/App.tsx',import.meta.url),'utf8');assert.match(app,/DIRECTORY_CORRECTIONS=nativeDirectoryCorrectionsEnabled/);assert.match(app,/correctionSession=\{DIRECTORY_CORRECTIONS\?nativeModeration\?\.session:undefined\}/);
});
