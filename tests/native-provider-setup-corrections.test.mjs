import test from 'node:test';
import assert from 'node:assert/strict';
import * as setup from '../src/lib/seller/provider-setup.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {createNativeProviderSetupCorrection,nativeProviderSetupCorrectionsEnabled} from '../mobile/src/provider-setup-corrections.js';
import {createNativeProviderSetup} from '../mobile/src/provider-setup.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),other=id(2),businessId=id(3),locationId=id(4),target={businessId,locationId},origin='https://test.example.invalid';
const initial={providerType:'groomer',biography:'Synthetic grooming',addressLine1:'Test street',locality:'Test area',city:'Pune',stateRegion:'Maharashtra',postalCode:'411001',latitude:null,longitude:null};
const snapshot=(details=initial,revision='a'.repeat(64),outcome='preview')=>({apiVersion:1,scope:'private_setup_only',...target,revision,details,outcome});
function session(){
 let userId=actor;const listeners=new Set();
 return {snapshot:()=>userId?{userId}:null,getSession:async()=>({userId,accessToken:'synthetic.header.signature'}),subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},change(v){userId=v;for(const fn of listeners)fn(v?{userId:v}:null);}};
}
const args=s=>({session:s,actorId:actor,target,apiBaseUrl:origin,testApiOrigin:origin});
function fixture(){
 let current=snapshot();const calls=[];
 return {calls,request:async opts=>{calls.push(opts);assert.equal(opts.expectedUserId,actor);if(!opts.command){assert.deepEqual(opts.target,target);return current;}
  assert.equal(opts.command.expectedRevision,current.revision);assert.equal(opts.command.businessId,businessId);assert.equal(opts.command.locationId,locationId);
  current=snapshot(opts.command.details,'b'.repeat(64));return {...current,outcome:'updated'};
 }};
}
test('feature requires explicitly enabled Test URL and exact revision',()=>{
 assert.equal(nativeProviderSetupCorrectionsEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);
 for(const [url,flag,sha] of [[TEST_SUPABASE_ORIGIN,'false','a'.repeat(40)],['https://vetit.online','true','a'.repeat(40)],[TEST_SUPABASE_ORIGIN,'true','latest']])assert.equal(nativeProviderSetupCorrectionsEnabled(url,flag,sha),false);
});
for(const os of ['ios','android'])test('actual '+os+' correction UI reviews, cancels, saves once, refreshes and hides private details',async()=>{
 const s=session(),f=fixture(),hi=os==='android',label=(en,h)=>hi?h:en;
 const ui=mountNativeComponent('NativeProviderSetupCorrection.tsx','NativeProviderSetupCorrection',{...args(s),language:hi?'hi':'en',onClose:()=>{}},{
  '../../src/lib/seller/provider-setup.js':setup,'./provider-setup-corrections.js':{createNativeProviderSetupCorrection:opts=>createNativeProviderSetupCorrection({...opts,request:f.request})}
 },{Platform:{OS:os}});
 const settle=async()=>{await drainNativeTasks();ui.render();};
 const press=(en,h)=>{const button=ui.button(label(en,h));assert.ok(button,en);button.props.onPress();ui.render();};
 try{
  await settle();assert.equal(ui.nodes().find(n=>n.props?.accessibilityLabel===label('City','शहर')).props.value,'Pune');
  ui.input(label('City','शहर'),'Mumbai');
  press('Review corrections','सुधार की समीक्षा करें');assert.match(ui.text(),/Mumbai/);assert.equal(f.calls.length,1);
  press('Edit details','विवरण संपादित करें');assert.equal(f.calls.length,1);
  press('Review corrections','सुधार की समीक्षा करें');
  const confirm=ui.button(label('Save private corrections','निजी सुधार सहेजें'));assert.ok(confirm);confirm.props.onPress();confirm.props.onPress();await settle();
  assert.equal(f.calls.filter(x=>x.command).length,1);assert.match(ui.text(),hi?/निजी सुधारों की पुष्टि हुई/:/Private corrections confirmed/);
  press('Refresh current private details','वर्तमान निजी विवरण रीफ़्रेश करें');await settle();
  assert.equal(ui.nodes().find(n=>n.props?.accessibilityLabel===label('City','शहर')).props.value,'Mumbai');
  ui.appState('background');assert.doesNotMatch(JSON.stringify(ui.nodes()),/Synthetic grooming|Mumbai/);
  ui.appState('active');assert.equal(f.calls.length,3);assert.deepEqual(ui.openedLinks,[]);
 }finally{ui.unmount();}
});
test('conflicts and unconfirmed responses require a new read; wrong account cancels in-flight response',async()=>{
 const s=session(),states=[];let writes=0,mode='conflict',release;
 const c=createNativeProviderSetupCorrection({...args(s),render:v=>states.push(v),request:async opts=>{
  if(!opts.command)return snapshot();
  writes++;if(mode==='conflict')throw Object.assign(Error('conflict'),{status:409});
  if(mode==='lost')return {...snapshot(initial,'b'.repeat(64),'updated'),locationId:other};
  return new Promise(r=>release=r);
 }});
 try{
  await c.load();assert.equal(c.prepare({...initial,city:'Mumbai'}),true);await c.confirm();assert.equal(states.at(-1).phase,'conflict');await c.confirm();assert.equal(writes,1);
  await c.load();mode='lost';c.prepare({...initial,city:'Mumbai'});await c.confirm();assert.equal(states.at(-1).phase,'uncertain');assert.equal(states.at(-1).item,null);
  await c.load();mode='wait';c.prepare({...initial,city:'Mumbai'});const pending=c.confirm();await drainNativeTasks();s.change(other);release(snapshot({...initial,city:'Mumbai'},'b'.repeat(64),'updated'));await pending;
  assert.equal(states.at(-1).phase,'signin');assert.equal(states.at(-1).item,null);assert.equal(writes,3);
 }finally{c.dispose();}
});
test('parent only exposes correction entry for gated eligible private setup and hides it on background',async()=>{
 const profile={providerType:'groomer',biography:initial.biography,credentialStatus:'pending',publishedStatus:'draft'};
 const location={id:locationId,...Object.fromEntries(Object.entries(initial).filter(([k])=>!['providerType','biography'].includes(k))),isActive:true,isPublic:false};
 for(const [enabled,publicLocation] of [[true,false],[false,false],[true,true]]){
  const s=session(),data={state:'existing',business:{id:businessId,displayName:'Synthetic',businessType:'company',verificationStatus:'pending'},profile,locations:[{...location,isPublic:publicLocation}]};
  const ui=mountNativeComponent('NativeProviderSetup.tsx','NativeProviderSetup',{session:s,apiBaseUrl:origin,testApiOrigin:origin,setupCorrections:enabled,onSeller:()=>{}},{
   '../../src/lib/seller/provider-setup.js':setup,'./provider-setup.js':{createNativeProviderSetup:opts=>createNativeProviderSetup({...opts,request:async()=>data})}
  });
  try{await drainNativeTasks();ui.render();const entry=ui.button('Check eligibility to correct private setup');assert.equal(Boolean(entry),enabled&&!publicLocation);
   if(entry){entry.props.onPress();ui.render();assert.deepEqual(ui.nodes().find(n=>n.type==='NativeProviderSetupCorrection').props.target,target);ui.appState('background');assert.ok(!ui.nodes().some(n=>n.type==='NativeProviderSetupCorrection'));}
  }finally{ui.unmount();}
 }
});
