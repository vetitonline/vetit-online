import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import {createNativeDirectoryInterest} from '../mobile/src/directory-interest.js';
import {createNativeDirectoryDiscovery} from '../mobile/src/directory-discovery.js';
import * as directoryContract from '../src/lib/services/directory-public.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),other=id(2),directoryId=id(3),requestId=id(4),decisionId=id(5),origin='https://test.invalid';
const item=(status='pending')=>({scope:'private-provider-interest',requestId,directoryId,status,reason:status==='pending'?null:status==='closed'?'requester-withdrew':'claim-coordinated',claimId:status==='claim-linked'?id(6):null,submittedAt:'2026-12-28T12:00:00Z',resolvedAt:status==='pending'?null:'2026-12-28T12:00:01Z',ownershipVerified:false,providerVerified:false,bookingEnabled:false,feesActivated:false});
function auth(){let identity={userId:actor,reviewerHint:false};let checks=0;const listeners=new Set();return{snapshot:()=>identity,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},getSession:async()=>{checks++;return{userId:identity.userId,accessToken:'synthetic.header.signature'};},change(user){identity={userId:user,reviewerHint:false};for(const fn of listeners)fn(identity);},checks:()=>checks};}
for(const os of ['ios','android'])test('actual '+os+' joining screen confirms, checks and withdraws; account change hides private receipt',async()=>{
 const session=auth(),calls=[];let random=0;const ui=mountNativeComponent('NativeDirectoryInterest.tsx','NativeDirectoryInterest',{session,directoryId,apiBaseUrl:origin,testApiOrigin:origin,language:'en',onClose:()=>{},onSignIn:()=>{},onSeller:()=>{}},{
  'expo-crypto':{randomUUID:()=>++random===1?requestId:decisionId},'./directory-interest.js':{createNativeDirectoryInterest:opts=>createNativeDirectoryInterest({...opts,request:async({command})=>{calls.push(command);return command.action==='withdraw'?item('closed'):item();}})}
 },{Platform:{OS:os}});
 const settle=async()=>{await new Promise(r=>setImmediate(r));await drainNativeTasks();ui.render();};
 const press=label=>{const b=ui.button(label);assert.ok(b,label);assert.equal(b.props.disabled,false,label);b.props.onPress();ui.render();};
 const tick=()=>{const box=ui.nodes().find(n=>n.props?.accessibilityRole==='checkbox'&&!n.props.accessibilityState?.checked);assert.ok(box);box.props.onPress();ui.render();};
 try{
  await settle();assert.match(ui.text(),/Join Vetit Online as a service provider/);assert.equal(calls.length,0);assert.equal(ui.button('Review joining request').props.disabled,true);
  tick();press('Review joining request');assert.equal(calls.length,0);press('Confirm private action');await settle();assert.match(ui.text(),/Awaiting onboarding coordination/);assert.equal(calls.length,1);
  press('Refresh this request status');await settle();tick();press('Review withdrawal');assert.equal(calls.length,2);press('Confirm private action');await settle();assert.match(ui.text(),/Interest closed/);assert.equal(calls.at(-1).decisionId,decisionId);
  session.change(other);ui.render();assert.doesNotMatch(ui.text(),new RegExp(requestId));assert.doesNotMatch(ui.text(),/Interest closed/);
 }finally{ui.unmount();}
});
test('directory navigation passes only selected public reference or status mode to private screen',async()=>{
 const session=auth(),entry={directoryId,name:'Synthetic groomer',category:'grooming',city:'Chennai',state:'Tamil Nadu',countryCode:'IN',businessPhone:'+911111111111',website:'https://example.org/grooming',checkedOn:'2026-12-28',kind:'contact-only',providerVerified:false,bookingEnabled:false};
 const ui=mountNativeComponent('NativeServiceDirectory.tsx','NativeServiceDirectory',{apiBaseUrl:origin,testApiOrigin:origin,language:'en',interestSession:session,onSignIn:()=>{},onSeller:()=>{},onClose:()=>{},onVerified:()=>{}},{
  '../../src/lib/services/directory-public.js':directoryContract,'./directory-discovery.js':{createNativeDirectoryDiscovery:opts=>createNativeDirectoryDiscovery({...opts,request:async()=>({state:'available',items:[entry],hasMore:false})})}
 });
 const press=label=>{const b=ui.button(label);assert.ok(b,label);b.props.onPress();ui.render();};
 try{ui.input('Directory state','Tamil Nadu');ui.input('Directory city','Chennai');press('Find contacts');await drainNativeTasks();ui.render();press('Own this business? Express interest in joining');
  const child=ui.nodes().find(n=>n.type==='NativeDirectoryInterest');assert.equal(child.props.directoryId,directoryId);assert.equal(child.props.session,session);assert.equal(session.checks(),0);child.props.onClose();ui.render();
  press('Check provider joining request');assert.equal(ui.nodes().find(n=>n.type==='NativeDirectoryInterest').props.directoryId,null);
 }finally{ui.unmount();}
 const app=readFileSync(new URL('../mobile/App.tsx',import.meta.url),'utf8');assert.match(app,/DIRECTORY_INTEREST=nativeDirectoryInterestEnabled/);assert.match(app,/interestSession=\{DIRECTORY_INTEREST\?nativeModeration\?\.session:undefined\}/);assert.match(app,/onSeller=\{\(\)=>\{setShowDirectory\(false\);setAccountScreen\('seller'\)/);
});
