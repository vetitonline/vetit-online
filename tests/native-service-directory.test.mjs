import test from 'node:test';
import assert from 'node:assert/strict';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import {createNativeDirectoryDiscovery} from '../mobile/src/directory-discovery.js';
import * as directoryContract from '../src/lib/services/directory-public.js';
const id='10000000-0000-4000-8000-000000000001',origin='https://test.invalid';
const entry={directoryId:id,name:'Synthetic groomer',category:'grooming',city:'Chennai',state:'Tamil Nadu',countryCode:'IN',businessPhone:'+911111111111',website:'https://example.org/grooming',checkedOn:'2026-12-28',kind:'contact-only',providerVerified:false,bookingEnabled:false};
for(const os of ['ios','android'])test('actual '+os+' contact directory screen keeps contacts separate and rechecks before device handoff',async()=>{
 let calls=0,withdrawn=false;const cities=[];
 const ui=mountNativeComponent('NativeServiceDirectory.tsx','NativeServiceDirectory',{apiBaseUrl:origin,testApiOrigin:origin,language:'en',onClose:()=>{},onVerified:city=>cities.push(city)},{
  '../../src/lib/services/directory-public.js':directoryContract,'./directory-discovery.js':{createNativeDirectoryDiscovery:opts=>createNativeDirectoryDiscovery({...opts,request:async()=>{calls++;return {state:'available',items:withdrawn?[]:[entry],hasMore:false};}})}
 },{Platform:{OS:os}});
 const press=label=>{const b=ui.button(label);assert.ok(b,label);assert.equal(b.props.disabled,false,label);b.props.onPress();ui.render();};
 const settle=async()=>{await new Promise(r=>setImmediate(r));await drainNativeTasks();ui.render();};
 try{
  assert.equal(calls,0);ui.input('Directory state','Tamil');press('Tamil Nadu');ui.input('Directory city','Chennai');press('Grooming');press('Find contacts');await settle();assert.match(ui.text(),/Contact only — not Vetit verified/);assert.equal(calls,1);assert.equal(ui.button('Book appointment'),undefined);
  press('Search verified services in this city');assert.deepEqual(cities,['Chennai']);
  press('Visit business website');await settle();assert.deepEqual(ui.openedLinks,['https://example.org/grooming']);assert.equal(calls,2);
  withdrawn=true;press('Call +911111111111');await settle();assert.deepEqual(ui.openedLinks,['https://example.org/grooming']);assert.doesNotMatch(ui.text(),/Synthetic groomer/);assert.match(ui.text(),/withdrawn/);
  ui.appState('background');ui.appState('active');await settle();assert.equal(calls,3);assert.doesNotMatch(ui.text(),/Synthetic groomer/);
 }finally{ui.unmount();}
});
