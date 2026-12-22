import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeAppointmentNotifications,notificationCopy,notificationLabel} from '../mobile/src/appointment-notifications.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const actor='10000000-0000-4000-8000-000000000001',notice='10000000-0000-4000-8000-000000000002';
const origin='https://test.example.invalid';
for(const platform of ['ios','android'])test(`Native notification inbox marks read without browser handoff on ${platform} component profile`,async()=>{
 let marked=false,writes=0;
 const session={snapshot:()=>({userId:actor}),subscribe:()=>()=>{},getSession:async()=>({userId:actor,accessToken:'token'})};
 const read=async()=>({notifications:[{id:notice,event_type:'slot_offered',created_at:'2026-12-22T10:00:00Z',read_at:marked?'2026-12-22T10:01:00Z':null}],truncated:false});
 const modules={'./appointment-notifications.js':{notificationCopy,notificationLabel,createNativeAppointmentNotifications:options=>createNativeAppointmentNotifications({...options,read,send:async()=>{writes++;marked=true;return{status:'read'};}})}};
 const ui=mountNativeComponent('NativeAppointmentNotifications.tsx','NativeAppointmentNotifications',{session,apiBaseUrl:origin,testApiOrigin:origin,language:'ta'},modules,{Platform:{OS:platform}});
 await drainNativeTasks();ui.render();assert.match(ui.text(),/Appointment slot offered/);assert.match(ui.text(),/Unread/);
 ui.button('Mark as read').props.onPress();await drainNativeTasks();await drainNativeTasks();ui.render();assert.equal(writes,1);assert.equal(ui.button('Mark as read'),undefined);assert.match(ui.text(),/Read/);assert.deepEqual(ui.openedLinks,[]);
 ui.appState('background');assert.doesNotMatch(ui.text(),/Appointment slot offered/);assert.match(ui.text(),/Sign in/);ui.unmount();
});
