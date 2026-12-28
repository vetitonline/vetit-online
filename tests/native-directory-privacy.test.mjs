import test from 'node:test';
import assert from 'node:assert/strict';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import {createNativeDirectoryDiscovery} from '../mobile/src/directory-discovery.js';
import * as directoryContract from '../src/lib/services/directory-public.js';
const origin='https://test.invalid',email='synthetic-privacy@vetit.online';
for(const [os,language,label,openLabel] of [['ios','en','Correction or removal without an account','Open email app'],['android','hi','बिना खाते के सुधार या हटाने का अनुरोध','ईमेल ऐप खोलें']])test(os+' no-account privacy handoff is explicit and requires no sign-in',async()=>{
 let calls=0;
 const ui=mountNativeComponent('NativeServiceDirectory.tsx','NativeServiceDirectory',{apiBaseUrl:origin,testApiOrigin:origin,language,onClose:()=>{},onVerified:()=>{}},{
  '../../src/lib/services/directory-public.js':directoryContract,
  './directory-discovery.js':{createNativeDirectoryDiscovery:opts=>createNativeDirectoryDiscovery({...opts,requestPrivacy:async()=>{calls++;return email;}})}
 },{Platform:{OS:os}});
 try{
  assert.equal(calls,0);assert.ok(ui.button(label));ui.button(label).props.onPress();ui.render();await drainNativeTasks();ui.render();
  assert.equal(calls,1);assert.match(ui.text(),/synthetic-privacy@vetit.online/);assert.deepEqual(ui.openedLinks,[]);
  ui.button(openLabel).props.onPress();await drainNativeTasks();assert.deepEqual(ui.openedLinks,['mailto:'+email]);
  ui.appState('background');ui.appState('active');assert.doesNotMatch(ui.text(),/synthetic-privacy@vetit.online/);
 }finally{ui.unmount();}
});
