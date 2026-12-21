import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {createAddressBook,requestBuyerAddresses,type AddressBookState,type SavedAddress} from '../../src/lib/buyer/address-book.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import type {NativeModerationSession} from './moderation-session.js';

const fields=[['label','Label (optional)','लेबल (वैकल्पिक)'],['recipientName','Recipient name','प्राप्तकर्ता का नाम'],['phone','Phone (optional)','फ़ोन (वैकल्पिक)'],['addressLine1','Address line 1','पता पंक्ति 1'],['addressLine2','Address line 2 (optional)','पता पंक्ति 2 (वैकल्पिक)'],['locality','Locality (optional)','इलाका (वैकल्पिक)'],['city','City','शहर'],['stateRegion','State','राज्य'],['postalCode','PIN code','पिन कोड']] as const;
const blank:AddressBookState={phase:'idle',addresses:[]};
export function NativeAddressBook({session,apiBaseUrl,testApiOrigin,language='en'}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string}){
 const [state,setState]=useState<AddressBookState>(blank),[draft,setDraft]=useState<Record<string,string>>({}),[invalid,setInvalid]=useState(false),[isDefault,setDefault]=useState(false);
 const [editing,setEditing]=useState<SavedAddress|null>(null);
 const host=useRef<ReturnType<typeof createAddressBook>|null>(null);
 const hi=language==='hi',copy=(en:string,hindi:string)=>hi?hindi:en;
 const reset=()=>{setDraft({});setInvalid(false);setDefault(false);setEditing(null);};
 useEffect(()=>{
  const owner=session.snapshot()?.userId;let active=true;
  if(!owner)return;
  try{
   const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
   const controller=createAddressBook({userId:owner,getIdentity:()=>session.getSession(),request:options=>requestBuyerAddresses({...options,baseUrl}),render:value=>{if(active){setState(value);if(value.phase==='success'||value.phase==='signin')reset();}}});
   host.current=controller;
   const unsubscribe=session.subscribe(identity=>{if(identity?.userId!==owner){controller.clear();reset();}});
   const listener=AppState.addEventListener('change',value=>{if(value!=='active'){controller.clear();reset();}});
   void controller.load();
   return()=>{active=false;unsubscribe();listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
  }catch{setState({phase:'error',addresses:[]});return()=>{active=false;};}
 },[session,apiBaseUrl,testApiOrigin]);
 const edit=(address:SavedAddress)=>{setEditing(address);setDraft(Object.fromEntries(fields.map(([key])=>[key,address[key]??''])));setDefault(address.isDefault);setInvalid(false);};
 const ready=['ready','success','duplicate'].includes(state.phase),busy=['loading','saving'].includes(state.phase);
 const button=(label:string,action:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={action} style={{minHeight:48,padding:12,borderRadius:10,backgroundColor:disabled?'#666':'#452779',justifyContent:'center'}}><Text style={{color:'white',fontWeight:'700'}}>{label}</Text></Pressable>;
 return <View style={{gap:10}}>
  {button(copy('Refresh addresses','पते फिर खोलें'),()=>void host.current?.load(),busy||state.phase==='confirm')}
  {state.phase==='signin'&&<Text accessibilityRole="alert">{copy('Sign in again to view addresses.','पते देखने के लिए फिर साइन इन करें।')}</Text>}
  {state.phase==='loading'&&<Text>{copy('Loading addresses…','पते लोड हो रहे हैं…')}</Text>}
  {state.phase==='conflict'&&<Text accessibilityRole="alert">{copy('This address changed. Refresh and choose it again before editing.','यह पता बदल गया है। संपादन से पहले फिर खोलें।')}</Text>}
  {state.phase==='error'&&<Text accessibilityRole="alert">{copy('Addresses are unavailable. Check again.','पते उपलब्ध नहीं हैं। फिर जाँचें।')}</Text>}
  {state.phase==='uncertain'&&<Text accessibilityRole="alert">{copy('The save is unconfirmed. Refresh and check the list before adding another address.','पता सहेजने की पुष्टि नहीं हुई। दूसरा पता जोड़ने से पहले सूची जाँचें।')}</Text>}
  {state.phase==='saving'&&<Text>{copy('Saving address…','पता सहेजा जा रहा है…')}</Text>}
  {state.phase==='duplicate'&&<Text accessibilityRole="alert">{copy('This address is already saved.','यह पता पहले से सहेजा गया है।')}</Text>}
  {state.phase==='success'&&<Text accessibilityLiveRegion="polite">{copy('Address saved and verified.','पता सहेजा और सत्यापित किया गया।')}</Text>}
  {state.addresses.map(a=><View key={a.id} style={{borderWidth:1,borderColor:'#e8e1ed',padding:12,borderRadius:10,gap:4}}>
    <Text style={{fontWeight:'700'}}>{a.label||a.recipientName}{a.isDefault?' · '+copy('Default','डिफ़ॉल्ट'):''}</Text>
    {!!a.label&&<Text>{a.recipientName}</Text>}<Text>{[a.addressLine1,a.addressLine2,a.locality,a.city,a.stateRegion,a.postalCode,a.countryCode].filter(Boolean).join(', ')}</Text>
    {ready&&a.countryCode==='IN'&&button(copy('Edit address','पता संपादित करें'),()=>edit(a))}
  </View>)}
  {ready&&<>
   <Text accessibilityRole="header" style={{fontWeight:'700',fontSize:18}}>{editing?copy('Edit delivery address','डिलीवरी पता संपादित करें'):copy('Add an India delivery address','भारत का डिलीवरी पता जोड़ें')}</Text>
   {fields.map(([key,en,hindi])=><View key={key}><Text>{copy(en,hindi)}</Text><TextInput accessibilityLabel={copy(en,hindi)} value={draft[key]??''} onChangeText={value=>{setDraft(current=>({...current,[key]:value}));setInvalid(false);}} maxLength={key==='postalCode'?6:key==='phone'?32:key==='label'?40:key.startsWith('addressLine')?200:120} keyboardType={key==='postalCode'?'number-pad':key==='phone'?'phone-pad':'default'} style={{minHeight:48,borderWidth:1,borderColor:'#b7afc2',borderRadius:8,padding:10}}/></View>)}
   {editing?button(copy('Add a new address instead','नया पता जोड़ें'),reset):<Pressable accessibilityRole="checkbox" accessibilityState={{checked:isDefault}} onPress={()=>setDefault(!isDefault)} style={{minHeight:48,justifyContent:'center'}}><Text>{isDefault?'☑':'☐'} {copy('Make default address','डिफ़ॉल्ट पता बनाएं')}</Text></Pressable>}
   {invalid&&<Text accessibilityRole="alert">{copy('Check the required name, street, city, state and six-digit PIN.','नाम, पता, शहर, राज्य और छह अंकों का पिन जाँचें।')}</Text>}
   {button(copy('Review address','पते की समीक्षा करें'),()=>setInvalid(!host.current?.prepare({...draft,isDefault,...(editing?{id:editing.id,expectedUpdatedAt:editing.updatedAt}:{})})))}
  </>}
  {state.phase==='confirm'&&<>
   <Text>{copy('Save this delivery address? This does not place an order.','यह डिलीवरी पता सहेजें? इससे ऑर्डर नहीं होगा।')}</Text>
   <Text>{[draft.recipientName,draft.addressLine1,draft.addressLine2,draft.locality,draft.city,draft.stateRegion,draft.postalCode].filter(Boolean).join(', ')}</Text>
   {button(copy('Confirm address save','पता सहेजें'),()=>void host.current?.confirm())}
   {button(copy('Back to edit','संपादन पर लौटें'),()=>host.current?.cancel())}
  </>}
 </View>;
}
