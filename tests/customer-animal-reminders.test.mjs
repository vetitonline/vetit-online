import test from 'node:test';
import assert from 'node:assert/strict';
import * as library from '../src/lib/buyer/animal-reminders.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const {remindersEnabled,nativeRemindersEnabled,reminderCommand,reminderFields,reminderForm,normalizeReminders,normalizeReminderReceipt,reminderStatus,reminderResponse,createReminderClient}=library;
const actor='10000000-0000-4000-8000-000000000002',foreign='10000000-0000-4000-8000-000000000003',profileId='d7200000-0000-4000-8000-000000000001',reminderId='d7500000-0000-4000-8000-000000000001',requestId='d7400000-0000-4000-8000-000000000001';
const fields={profileId,category:'food_stock',label:'Check feed supplies',dueOn:'2027-01-02',repeat:'weekly'};
const create={action:'create',requestId,fields};
const reminder={id:reminderId,...fields,status:'open',revision:1,lastCompletedAt:null,createdAt:'2026-12-26T12:00:00.123456+00:00',updatedAt:'2026-12-26T12:00:00.123456+00:00'};
const profile={id:profileId,name:'Dairy herd',profileKind:'group',animalCount:32};
const page={state:'available',actorId:actor,today:'2026-12-26',maxDate:'2031-12-26',limit:200,profiles:[profile],reminders:[reminder]};
const receipt={state:'saved',actorId:actor,reminderId,revision:1,requestId,reminder};
const base='https://api.example.invalid',url=base+'/api/account/animal-reminders';
test('explicit Test and profile dependency; strict dates, repeat and ownership-free commands',()=>{
 assert.equal(remindersEnabled(TEST_SUPABASE_ORIGIN,'true','true'),true);assert.equal(remindersEnabled(TEST_SUPABASE_ORIGIN,'true','false'),false);
 assert.equal(remindersEnabled('https://vetit.online','true','true'),false);assert.equal(nativeRemindersEnabled(TEST_SUPABASE_ORIGIN,'true','true','a'.repeat(40)),true);
 assert.deepEqual(reminderFields(fields),fields);
 for(const bad of [{...fields,ownerId:foreign},{...fields,category:'dose'},{...fields,repeat:'hourly'},{...fields,dueOn:'2026-02-30'},{...fields,dueOn:'2026-12-26T12:00:00Z'},{...fields,label:'Contact user@example.com'},{...fields,profileId:'invalid'}])assert.throws(()=>reminderFields(bad));
 assert.deepEqual(reminderCommand(create),create);
 assert.throws(()=>reminderCommand({action:'complete',reminderId,revision:1,confirmed:false}));
 assert.deepEqual(reminderForm(new URLSearchParams({action:'create',requestId,expectedActor:actor,...fields}).toString(),actor),create);
 assert.throws(()=>reminderForm(new URLSearchParams({action:'create',requestId,expectedActor:foreign,...fields}).toString(),actor));
});
test('scope and privacy projection; verified receipt and date status',()=>{
 assert.deepEqual(normalizeReminders({...page,reminders:[{...reminder,ownerId:actor,healthData:'private'}]},actor),page);
 assert.throws(()=>normalizeReminders(page,foreign));
 assert.throws(()=>normalizeReminders({...page,profiles:[]},actor));
 assert.throws(()=>normalizeReminders({...page,reminders:[reminder,reminder]},actor));
 assert.equal(reminderStatus(reminder,page.today),'Upcoming');assert.equal(reminderStatus({...reminder,dueOn:page.today},page.today),'Due today');assert.equal(reminderStatus({...reminder,dueOn:'2026-12-25'},page.today),'Overdue');
 assert.deepEqual(normalizeReminderReceipt(receipt,create,actor),receipt);
 assert.throws(()=>normalizeReminderReceipt({...receipt,actorId:foreign},create,actor));
 assert.throws(()=>normalizeReminderReceipt({...receipt,reminder:{...reminder,label:'Wrong reminder'}},create,actor));
 const done={action:'complete',reminderId,revision:1,confirmed:true},rescheduled={state:'rescheduled',actorId:actor,reminderId,revision:2,requestId:null,reminder:{...reminder,revision:2,dueOn:'2027-01-09',lastCompletedAt:reminder.updatedAt}};
 assert.deepEqual(normalizeReminderReceipt(rescheduled,done,actor),rescheduled);
 assert.throws(()=>normalizeReminderReceipt({...rescheduled,reminder:{...rescheduled.reminder,lastCompletedAt:null}},done,actor));
});
test('signed API denies wrong actor, cross-origin and injected query scope',async()=>{
 const auth={state:'authenticated',user:{id:actor}},headers={'x-vetit-expected-user':actor,'content-type':'application/json',origin:base};
 let calls=0;const invoke=async c=>{calls++;return {data:c?receipt:page,error:null};};
 const get=new Request(url,{headers});
 assert.equal((await reminderResponse(get,auth,false,invoke)).status,404);
 assert.equal((await reminderResponse(get,{state:'authenticated',user:{id:foreign}},true,invoke)).status,401);
 assert.equal((await reminderResponse(new Request(url+'?profileId='+profileId,{headers}),auth,true,invoke)).status,400);
 assert.equal(calls,0);
 assert.equal((await reminderResponse(get,auth,true,invoke)).status,200);
 const post=origin=>new Request(url,{method:'POST',headers:{...headers,origin},body:JSON.stringify(create)});
 assert.equal((await reminderResponse(post('https://other.example'),auth,true,invoke)).status,403);
 assert.equal((await reminderResponse(post(base),auth,true,invoke)).status,200);
});
test('native rejects account-switched responses',async()=>{
 let current=actor;const session={snapshot:()=>({userId:current}),getSession:async()=>({userId:current,accessToken:'test'})};
 const client=createReminderClient({session,apiBaseUrl:base,testApiOrigin:base,fetchImpl:async(u,init)=>{
  assert.equal(init.headers['x-vetit-expected-user'],actor);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');current=foreign;return Response.json({apiVersion:1,data:page});
 }});
 await assert.rejects(()=>client.read());
});
for(const platform of ['ios','android'])test('native '+platform+' creates, confirms repeat completion and removes a reminder in-app',async()=>{
 let current=actor,stored=null,writes=[];
 const session={snapshot:()=>({userId:current}),subscribe:()=>()=>{},getSession:async()=>({userId:current,accessToken:'test'})};
 const fakeClient={read:async()=>({...page,reminders:stored?[stored]:[]}),write:async command=>{
  writes.push(command);
  if(command.action==='remove'){stored=null;return {state:'removed',actorId:actor,reminderId,revision:command.revision+1};}
  if(command.action==='complete'){stored={...stored,dueOn:'2027-01-09',lastCompletedAt:reminder.updatedAt,revision:2};return {state:'rescheduled',actorId:actor,reminderId,revision:2,requestId:null,reminder:stored};}
  stored={...reminder,...command.fields};return {...receipt,reminder:stored};
 }};
 const ui=mountNativeComponent('NativeAnimalReminders.tsx','NativeAnimalReminders',{session,apiBaseUrl:base,testApiOrigin:base,language:'en',requestId:()=>requestId,initialProfile:profileId},{'../../src/lib/buyer/animal-reminders.js':{...library,createReminderClient:()=>fakeClient}},{Platform:{OS:platform}});
 const settle=async()=>{await drainNativeTasks();ui.render();await drainNativeTasks();ui.render();};
 const press=label=>{ui.button(label).props.onPress();ui.render();};
 const choose=label=>{ui.nodes().find(n=>n.props?.accessibilityRole==='radio'&&n.props.accessibilityLabel===label).props.onPress();ui.render();};
 await settle();assert.match(ui.text(),/Dairy herd/);press('Add care reminder');choose('Food and supplies check');choose('Weekly');ui.input('Reminder label','Check feed supplies');ui.input('Reminder due date','2027-01-02');
 press('Save reminder');await settle();assert.deepEqual(writes[0].fields,fields);
 press('Mark done');assert.equal(writes.length,1);press('Confirm done');await settle();assert.equal(writes[1].confirmed,true);assert.match(ui.text(),/2027-01-09/);
 press('Remove reminder');press('Confirm removal');await settle();assert.doesNotMatch(ui.text(),/Check feed supplies/);
 current=foreign;ui.render();assert.doesNotMatch(ui.text(),/Dairy herd/);ui.unmount();
});
