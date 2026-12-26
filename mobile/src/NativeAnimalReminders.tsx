import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {createReminderClient,reminderCommand,reminderCopy,reminderCategories,reminderRepeats,reminderStatus,type AnimalReminder,type Reminders,type ReminderCommand,type ReminderCategory,type ReminderRepeat} from '../../src/lib/buyer/animal-reminders.js';
import type {NativeModerationSession} from './moderation-session.js';
type Draft={source:{action:'create';requestId:string}|{action:'update';reminderId:string;revision:number};profileId:string;category:ReminderCategory;label:string;dueOn:string;repeat:ReminderRepeat};
const editDraft=(r:AnimalReminder):Draft=>({source:{action:'update',reminderId:r.id,revision:r.revision},profileId:r.profileId,category:r.category,label:r.label??'',dueOn:r.dueOn,repeat:r.repeat});
export function NativeAnimalReminders({session,apiBaseUrl,testApiOrigin,language,requestId,initialProfile,onAnimals}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language:'en'|'hi';requestId:()=>string;initialProfile?:string;onAnimals?:()=>void}){
 const owner=session.snapshot()?.userId;
 const [page,setPage]=useState<Reminders|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [draft,setDraft]=useState<Draft|null>(null),[confirm,setConfirm]=useState<{id:string;revision:number;action:'complete'|'remove'}|null>(null);
 const [profileFilter,setProfileFilter]=useState<string|null>(initialProfile??null),[filter,setFilter]=useState<'open'|'completed'|'all'>('open'),[count,setCount]=useState(20);
 const [chooseProfile,setChooseProfile]=useState<'filter'|'draft'|null>(null),[search,setSearch]=useState('');
 const task=useRef<AbortController|null>(null),generation=useRef(0);
 const reset=()=>{setDraft(null);setConfirm(null);setChooseProfile(null);setSearch('');};
 const clear=()=>{generation.current++;task.current?.abort();task.current=null;setPage(null);setBusy(false);setNotice('');reset();};
 const run=async(command?:ReminderCommand)=>{
  if(task.current||!owner||session.snapshot()?.userId!==owner)return;
  const controller=new AbortController();task.current=controller;const id=++generation.current;
  const current=()=>generation.current===id&&session.snapshot()?.userId===owner;
  const timer=setTimeout(()=>controller.abort(),12000);setBusy(true);setNotice('');setPage(null);
  try{
   const client=createReminderClient({session,apiBaseUrl,testApiOrigin});
   const receipt=command?await client.write(command,controller.signal):null;
   if(!current()||controller.signal.aborted)throw Error();
   const result=await client.read(controller.signal);
   if(current()&&!controller.signal.aborted){
    setPage(result);reset();
    setProfileFilter(p=>p&&result.profiles.some(x=>x.id===p)?p:null);
    if(receipt)setNotice(receipt.state==='rescheduled'?'Occurrence marked done; next care reminder scheduled.':receipt.state==='completed'?'Reminder completed.':receipt.state==='removed'?'Reminder removed.':'Reminder saved.');
   }
  }catch{if(current()){reset();setNotice('Reminder change or read could not be confirmed. Refresh before trying again.');}}
  finally{clearTimeout(timer);if(generation.current===id){task.current=null;setBusy(false);}}
 };
 useEffect(()=>{
  clear();void run();
  const unsub=session.subscribe(identity=>{if(identity?.userId!==owner)clear();});
  const lifecycle=AppState.addEventListener('change',state=>{clear();if(state==='active')void run();});
  return()=>{generation.current++;task.current?.abort();task.current=null;unsub();lifecycle.remove();};
 },[session,owner,apiBaseUrl,testApiOrigin]);
 const visible=page?.actorId===owner&&session.snapshot()?.userId===owner?page:null;
 const patch=(values:Partial<Draft>)=>setDraft(current=>current?{...current,...values}:null);
 const button=(label:string,onPress:()=>void,disabled=busy)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={{paddingHorizontal:10,minHeight:48,justifyContent:'center'}}><Text style={{color:'#5034a0',fontWeight:'600'}}>{label}</Text></Pressable>;
 const radio=(label:string,selected:boolean,onPress:()=>void)=><Pressable key={label} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked:selected,disabled:busy}} disabled={busy} onPress={onPress} style={{minHeight:48,borderWidth:1,borderColor:'#6b4aa5',borderRadius:8,padding:10,margin:2,justifyContent:'center',backgroundColor:selected?'#ede3fa':'transparent'}}><Text>{label}</Text></Pressable>;
 const inputStyle={borderWidth:1,borderColor:'#6b4aa5',borderRadius:8,minHeight:48,padding:10};
 const save=()=>{
  if(!draft||!visible)return;
  try{
   if(!visible.profiles.some(p=>p.id===draft.profileId))throw Error();
   const original=draft.source.action==='update'?visible.reminders.find(r=>r.id===(draft.source as {reminderId:string}).reminderId):null;
   if(draft.dueOn!==original?.dueOn&&(draft.dueOn<visible.today||draft.dueOn>visible.maxDate))throw Error();
   const c=reminderCommand({...draft.source,fields:{profileId:draft.profileId,category:draft.category,label:draft.label.trim()||null,dueOn:draft.dueOn,repeat:draft.repeat}});
   void run(c);
  }catch{setNotice('Check the animal, type, date (YYYY-MM-DD) and repeat choice. Choose today or a future date.');}
 };
 const matches=visible?.profiles.filter(p=>p.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))??[];
 const rows=visible?.reminders.filter(r=>(!profileFilter||r.profileId===profileFilter)&&(filter==='all'||r.status===filter))??[];
 const canCreate=visible&&visible.profiles.length>0&&visible.reminders.length<visible.limit&&visible.reminders.filter(x=>x.status==='open').length<100;
 const selectProfile=(id:string)=>{if(chooseProfile==='filter'){setProfileFilter(id);setCount(20);}else patch({profileId:id});setChooseProfile(null);setSearch('');};
 return <View style={{gap:10}}>
  <Text accessibilityRole="header" style={{fontSize:22,fontWeight:'700'}}>{language==='hi'?'देखभाल अनुस्मारक':'Care reminders'}</Text><Text>{reminderCopy} Do not enter medication doses or medical records.</Text>
  {busy&&<Text accessibilityLiveRegion="polite">Loading care reminders…</Text>}{!!notice&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
  {visible&&<>
   <Text>Today (IST): {visible.today} · {visible.reminders.filter(r=>r.status==='open'&&r.dueOn<=visible.today).length} due or overdue</Text>
   {!visible.profiles.length&&<>{onAnimals&&button('My pets and livestock',onAnimals)}<Text>Add an animal profile before creating reminders.</Text></>}
   {visible.profiles.length>0&&<>
    <Text>Animal: {visible.profiles.find(p=>p.id===profileFilter)?.name??'All animals'}</Text>
    {button('Filter by animal',()=>{setChooseProfile('filter');setSearch('');})}
    {profileFilter&&button('All animals',()=>{setProfileFilter(null);setCount(20);})}
    {chooseProfile==='filter'&&<View style={{gap:5}}><TextInput accessibilityLabel="Search animals" value={search} onChangeText={setSearch} style={inputStyle} placeholder="Search animals"/>{matches.slice(0,20).map(p=>radio(p.name,profileFilter===p.id,()=>selectProfile(p.id)))}{matches.length>20&&<Text>Search to narrow the selection.</Text>}{button('Close animal filter',()=>setChooseProfile(null))}</View>}
   </>}
   <View style={{flexDirection:'row',flexWrap:'wrap'}}>{radio('Open',filter==='open',()=>{setFilter('open');setCount(20);})}{radio('Completed',filter==='completed',()=>{setFilter('completed');setCount(20);})}{radio('All',filter==='all',()=>{setFilter('all');setCount(20);})}</View>
   {canCreate&&!draft&&button('Add care reminder',()=>{try{setDraft({source:{action:'create',requestId:requestId()},profileId:profileFilter??(visible.profiles.length===1?visible.profiles[0]!.id:''),category:'routine_care',label:'',dueOn:visible.today,repeat:'none'});setConfirm(null);setChooseProfile(null);setNotice('');}catch{setNotice('Reminder creation unavailable.');}})}
   {!rows.length&&<Text>No reminders for this selection.</Text>}
   {rows.slice(0,count).map(r=><View key={r.id} style={{borderWidth:1,borderColor:'#e0dce7',borderRadius:10,padding:12,gap:5}}>
    <Text style={{fontWeight:'700',fontSize:17}}>{r.label??reminderCategories[r.category]}</Text><Text>{visible.profiles.find(p=>p.id===r.profileId)?.name} · {reminderCategories[r.category]}</Text>
    <Text>{reminderStatus(r,visible.today)} · {r.dueOn} · {reminderRepeats[r.repeat]}</Text>
    {!!r.lastCompletedAt&&<Text>Last marked done: {new Date(r.lastCompletedAt).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})}</Text>}
    {r.status==='open'&&<>{button('Edit reminder',()=>{setDraft(editDraft(r));setConfirm(null);setChooseProfile(null);setNotice('');})}{button('Mark done',()=>{setConfirm({id:r.id,revision:r.revision,action:'complete'});setDraft(null);})}</>}
    {button('Remove reminder',()=>{setConfirm({id:r.id,revision:r.revision,action:'remove'});setDraft(null);})}
    {confirm?.id===r.id&&<View style={{gap:4}}><Text>{confirm.action==='remove'?'Remove this reminder and its details?':r.repeat==='none'?'Mark this reminder complete?':'Mark this occurrence done and schedule the next date after today and the current due date?'}</Text>
     {button(confirm.action==='remove'?'Confirm removal':'Confirm done',()=>void run({action:confirm.action,reminderId:confirm.id,revision:confirm.revision,confirmed:true}))}{button('Cancel confirmation',()=>setConfirm(null))}
    </View>}
   </View>)}
   {rows.length>count&&button('Show more reminders',()=>setCount(n=>n+20))}
   {draft&&<View style={{borderWidth:1,borderColor:'#e0dce7',borderRadius:10,padding:12,gap:6}}>
    <Text accessibilityRole="header" style={{fontSize:18,fontWeight:'700'}}>{draft.source.action==='create'?'Add care reminder':'Edit reminder'}</Text>
    <Text>Animal: {visible.profiles.find(p=>p.id===draft.profileId)?.name??'Choose animal'}</Text>{button('Choose animal',()=>{setChooseProfile('draft');setSearch('');})}
    {chooseProfile==='draft'&&<View style={{gap:4}}><TextInput accessibilityLabel="Search animals for reminder" value={search} onChangeText={setSearch} style={inputStyle} placeholder="Search animals"/>{matches.slice(0,20).map(p=>radio(p.name,draft.profileId===p.id,()=>selectProfile(p.id)))}{matches.length>20&&<Text>Search to narrow the selection.</Text>}</View>}
    <Text>Reminder type</Text><View style={{flexDirection:'row',flexWrap:'wrap'}}>{(Object.entries(reminderCategories) as [ReminderCategory,string][]).map(([key,label])=>radio(label,draft.category===key,()=>patch({category:key})))}</View>
    <Text>Label (optional)</Text><TextInput accessibilityLabel="Reminder label" value={draft.label} maxLength={80} onChangeText={label=>patch({label})} style={inputStyle} editable={!busy}/>
    <Text>Chosen due date (IST, YYYY-MM-DD)</Text><TextInput accessibilityLabel="Reminder due date" value={draft.dueOn} maxLength={10} autoCapitalize="none" onChangeText={dueOn=>patch({dueOn})} style={inputStyle} editable={!busy}/>
    <Text>Repeat</Text><View style={{flexDirection:'row',flexWrap:'wrap'}}>{(Object.entries(reminderRepeats) as [ReminderRepeat,string][]).map(([key,label])=>radio(label,draft.repeat===key,()=>patch({repeat:key})))}</View>
    <Text>Repeating reminders move to the next date when marked done. Missed occurrences are skipped; monthly reminders retain the chosen day where possible.</Text>
    {button('Save reminder',save,busy||!draft.profileId||!draft.dueOn)}{button('Cancel editing',()=>{reset();setNotice('');})}
   </View>}
  </>}
  {button('Refresh reminders',()=>void run())}
 </View>;
}
