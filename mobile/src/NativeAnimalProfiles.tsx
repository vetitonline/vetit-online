import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {animalCopy,animalProfileCommand,createAnimalProfilesClient,indiaCurrentMonth,type AnimalCommand,type AnimalFields,type AnimalProfile,type AnimalProfiles,type AnimalKind,type AnimalSex} from '../../src/lib/buyer/animal-profiles.js';
import type {NativeModerationSession} from './moderation-session.js';
type Draft={source:{action:'create';requestId:string}|{action:'update';profileId:string;revision:number};name:string;speciesId:string;kind:AnimalKind;count:string;sex:AnimalSex;breed:string;birthMonth:string};
const blank=(requestId:string):Draft=>({source:{action:'create',requestId},name:'',speciesId:'',kind:'individual',count:'1',sex:'unknown',breed:'',birthMonth:''});
const editing=(p:AnimalProfile):Draft=>({source:{action:'update',profileId:p.id,revision:p.revision},name:p.name,speciesId:p.speciesId,kind:p.profileKind,count:String(p.animalCount),sex:p.sex,breed:p.breed??'',birthMonth:p.birthMonth??''});
export function NativeAnimalProfiles({session,apiBaseUrl,testApiOrigin,language,requestId,onReminders}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language:'en'|'hi';requestId:()=>string;onReminders?:(profileId:string)=>void}){
 const owner=session.snapshot()?.userId;
 const [page,setPage]=useState<AnimalProfiles|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [draft,setDraft]=useState<Draft|null>(null),[removing,setRemoving]=useState<{id:string;revision:number}|null>(null);
 const [chooseSpecies,setChooseSpecies]=useState(false),[search,setSearch]=useState('');
 const task=useRef<AbortController|null>(null),generation=useRef(0);
 const reset=()=>{setDraft(null);setRemoving(null);setChooseSpecies(false);setSearch('');};
 const clear=()=>{generation.current++;task.current?.abort();task.current=null;setPage(null);setBusy(false);setNotice('');reset();};
 const run=async(command?:AnimalCommand)=>{
  if(task.current||!owner||session.snapshot()?.userId!==owner)return;
  const controller=new AbortController();task.current=controller;const id=++generation.current;
  const current=()=>generation.current===id&&session.snapshot()?.userId===owner;
  const timer=setTimeout(()=>controller.abort(),12000);setBusy(true);setPage(null);setNotice('');
  try{
   const client=createAnimalProfilesClient({session,apiBaseUrl,testApiOrigin});
   if(command)await client.write(command,controller.signal);
   if(!current()||controller.signal.aborted)throw Error();
   const result=await client.read(controller.signal);
   if(current()&&!controller.signal.aborted){
    setPage(result);reset();
    if(command)setNotice(command.action==='delete'?'Animal profile removed.':'Profile saved. Latest profiles are shown.');
   }
  }catch{if(current()){reset();setNotice('Animal profiles could not be confirmed. Refresh before trying again.');}}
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
   if(!/^[1-9][0-9]{0,5}$/.test(draft.count)||!visible.species.some(s=>s.id===draft.speciesId))throw Error();
   const fields:AnimalFields={name:draft.name.trim(),speciesId:draft.speciesId,profileKind:draft.kind,animalCount:Number(draft.count),sex:draft.sex,breed:draft.breed.trim()||null,birthMonth:draft.birthMonth.trim()||null};
   const command=animalProfileCommand({...draft.source,fields});
   void run(command);
  }catch{setNotice('Check the name, animal type, count, sex and optional birth month. Do not enter contact details.');}
 };
 const matches=visible?.species.filter(s=>(s.label+' '+s.slug).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))??[];
 return <View style={{gap:10}}>
  <Text accessibilityRole="header" style={{fontSize:22,fontWeight:'700'}}>{language==='hi'?'मेरे पालतू जानवर और पशुधन':'My pets and livestock'}</Text>
  <Text>{animalCopy}</Text>
  {busy&&<Text accessibilityLiveRegion="polite">Loading animal profiles…</Text>}
  {!!notice&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
  {visible&&<>
   <Text>{visible.profiles.length} of {visible.limit} profiles</Text>
   {!draft&&visible.profiles.length<visible.limit&&visible.species.length>0&&button('Add animal profile',()=>{try{setDraft(blank(requestId()));setRemoving(null);setNotice('');}catch{setNotice('Profile creation unavailable.');}})}
   {!visible.species.length&&<Text>Animal types are unavailable right now. You can still remove existing profiles.</Text>}
   {visible.profiles.map(p=><View key={p.id} style={{borderWidth:1,borderColor:'#e0dce7',borderRadius:10,padding:12,gap:5}}>
    <Text style={{fontWeight:'700',fontSize:17}}>{p.name}</Text><Text>{p.speciesLabel??'Animal type no longer listed'} · {p.profileKind==='group'?p.animalCount+' animals':'Individual animal'} · {p.sex}</Text>
    {!!p.breed&&<Text>Breed: {p.breed}</Text>}{!!p.birthMonth&&<Text>Estimated birth month: {p.birthMonth}</Text>}
    {onReminders&&button('Care reminders for '+p.name,()=>onReminders(p.id))}
    {button('Edit '+p.name,()=>{setDraft(editing(p));setRemoving(null);setChooseSpecies(false);setSearch('');setNotice('');},busy||!visible.species.length)}
    {button('Remove '+p.name,()=>{setRemoving({id:p.id,revision:p.revision});setDraft(null);setNotice('');})}
    {removing?.id===p.id&&<View style={{gap:4}}><Text>Remove this private profile and its animal details?</Text>
     {button('Confirm removal',()=>void run({action:'delete',profileId:removing.id,revision:removing.revision,confirmed:true}))}
     {button('Cancel removal',()=>setRemoving(null))}
    </View>}
   </View>)}
   {draft&&<View style={{borderWidth:1,borderColor:'#e0dce7',borderRadius:10,padding:12,gap:6}}>
    <Text accessibilityRole="header" style={{fontSize:18,fontWeight:'700'}}>{draft.source.action==='create'?'Add animal profile':'Edit animal profile'}</Text>
    <Text>Animal or group name</Text><TextInput accessibilityLabel="Animal or group name" style={inputStyle} value={draft.name} onChangeText={name=>patch({name})} maxLength={80} editable={!busy}/>
    <Text>Animal type: {visible.species.find(s=>s.id===draft.speciesId)?.label??'Choose animal type'}</Text>
    {button(chooseSpecies?'Close animal type selection':'Choose animal type',()=>{setChooseSpecies(v=>!v);setSearch('');})}
    {chooseSpecies&&<View style={{gap:4}}>
     <TextInput accessibilityLabel="Search animal types" placeholder="Search animal types" value={search} onChangeText={setSearch} style={inputStyle} editable={!busy}/>
     {matches.slice(0,30).map(s=><Pressable key={s.id} accessibilityRole="radio" accessibilityLabel={s.label} accessibilityState={{checked:draft.speciesId===s.id,disabled:busy}} disabled={busy} style={{minHeight:48,justifyContent:'center'}} onPress={()=>{patch({speciesId:s.id});setChooseSpecies(false);setSearch('');}}><Text>{draft.speciesId===s.id?'✓ ':''}{s.label}</Text></Pressable>)}
     {!matches.length&&<Text>No matching animal types.</Text>}{matches.length>30&&<Text>Enter a search term to narrow the selection.</Text>}
    </View>}
    <Text>Profile type</Text><View style={{flexDirection:'row',flexWrap:'wrap'}}>{radio('Individual animal',draft.kind==='individual',()=>patch({kind:'individual',count:'1',sex:draft.sex==='mixed'?'unknown':draft.sex}))}{radio('Group / herd / flock',draft.kind==='group',()=>patch({kind:'group',count:draft.kind==='group'?draft.count:'2',birthMonth:''}))}</View>
    {draft.kind==='group'&&<><Text>Number of animals (2–100,000)</Text><TextInput accessibilityLabel="Number of animals" keyboardType="number-pad" maxLength={6} value={draft.count} onChangeText={count=>patch({count})} style={inputStyle} editable={!busy}/></>}
    <Text>Sex</Text><View style={{flexDirection:'row',flexWrap:'wrap'}}>{(['unknown','male','female',...(draft.kind==='group'?['mixed']:[])] as AnimalSex[]).map(s=>radio(s,draft.sex===s,()=>patch({sex:s})))}</View>
    <Text>Breed (optional)</Text><TextInput accessibilityLabel="Breed" value={draft.breed} maxLength={80} onChangeText={breed=>patch({breed})} style={inputStyle} editable={!busy}/>
    {draft.kind==='individual'&&<><Text>Estimated birth month (optional, YYYY-MM, no later than {indiaCurrentMonth()})</Text><TextInput accessibilityLabel="Estimated birth month" placeholder="YYYY-MM" value={draft.birthMonth} maxLength={7} autoCapitalize="none" onChangeText={birthMonth=>patch({birthMonth})} style={inputStyle} editable={!busy}/></>}
    {button('Save profile',save,busy||!draft.name.trim()||!draft.speciesId)}{button('Cancel editing',()=>{reset();setNotice('');})}
   </View>}
  </>}
  {button('Refresh profiles',()=>void run())}
 </View>;
}
