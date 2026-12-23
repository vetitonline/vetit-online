import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const business='10000000-0000-4000-8000-000000000001',service='10000000-0000-4000-8000-000000000002',origin='https://test.example.invalid';
const data={state:'available',business:{id:business,display_name:'Synthetic Clinic'},profile:{provider_type:'veterinary_clinic',biography:null,contact_phone:null,contact_email:null},listings:[{id:service,title:'Consultation',category:'Veterinary',amountMinor:25000,currencyCode:'INR',duration:30,appointmentRequired:true}],locations:[],availability:[],truncated:false};
function mount(platform,read=async()=>data){
 let closed=0,chosen=null;
 const ui=mountNativeComponent('NativeProviderProfile.tsx','NativeProviderProfile',{businessId:business,apiBaseUrl:origin,testApiOrigin:origin,language:'en',onClose:()=>closed++,renderBooking:(id)=>{chosen=id;return 'Native appointment review';}},{'../../src/lib/services/provider-profile.js':{requestProviderProfile:read},'../../src/lib/supabase/test-endpoints.js':{resolveMobileApiBase:url=>url}},{Platform:{OS:platform}});
 const settle=async()=>{await drainNativeTasks();ui.render();};
 return{ui,settle,closed:()=>closed,chosen:()=>chosen};
}
for(const platform of ['ios','android'])test('public provider and in-app appointment navigation on '+platform,async()=>{
 const f=mount(platform);try{await f.settle();assert.match(f.ui.text(),/Synthetic Clinic/);assert.match(f.ui.text(),/Weekly hours do not confirm appointment availability/);f.ui.button('Appointments and waiting list').props.onPress();f.ui.render();assert.equal(f.chosen(),service);assert.match(f.ui.text(),/Native appointment review/);f.ui.appState('background');assert.doesNotMatch(f.ui.text(),/Synthetic Clinic|Native appointment review/);f.ui.appState('active');await f.settle();assert.match(f.ui.text(),/Synthetic Clinic/);assert.doesNotMatch(f.ui.text(),/Native appointment review/);f.ui.button('Back to services').props.onPress();assert.equal(f.closed(),1);assert.deepEqual(f.ui.openedLinks,[]);}finally{f.ui.unmount();}
});
test('late public result cannot repopulate background screen; missing provider not actionable',async()=>{
 let resolve;const f=mount('ios',()=>new Promise(r=>resolve=r));try{f.ui.appState('background');resolve(data);await f.settle();assert.doesNotMatch(f.ui.text(),/Synthetic Clinic/);assert.equal(f.ui.button('Appointments and waiting list'),undefined);f.ui.appState('active');resolve({state:'not_found'});await f.settle();assert.match(f.ui.text(),/not public/);}finally{f.ui.unmount();}
});
test('native Services route opens provider locally and keeps existing booking workspace',()=>{
 const app=readFileSync(new URL('../mobile/App.tsx',import.meta.url),'utf8');assert.match(app,/setProviderDetail\(service.businessId\)/);assert.match(app,/<NativeProviderProfile key=\{providerDetail\}/);assert.match(app,/renderBooking=\{nativeModeration\?/);
});
