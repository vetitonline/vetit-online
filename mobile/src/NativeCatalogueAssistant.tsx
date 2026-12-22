import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import type {CatalogApiResponse,CatalogRequestFilters} from '../../src/lib/marketplace/catalog-client.js';
import {createAssistantPreview,assistantMessages,assistantPreviewLines,assistantLanguages} from '../../src/lib/ai/catalogue-assistant-preview.js';
import type {AssistantPreviewState} from '../../src/lib/ai/catalogue-assistant-preview.js';
import {requestCatalogueSuggestion} from '../../src/lib/ai/catalogue-assistant-client.js';
const idle:AssistantPreviewState={phase:'idle',destination:null};
export function NativeCatalogueAssistant({session,taxonomy,apiBaseUrl,testApiOrigin,language='en',onApply}:{
 session:NativeModerationSession;taxonomy:CatalogApiResponse['taxonomy'];apiBaseUrl:string;testApiOrigin:string;language?:string;onApply:(filters:CatalogRequestFilters)=>void;
}){
 const [query,setQuery]=useState(''),[searchLanguage,setLanguage]=useState(language),[consent,setConsent]=useState(false);
 const [showLanguages,setShowLanguages]=useState(false),[languageFilter,setLanguageFilter]=useState('');
 const [saved,setSaved]=useState({session,taxonomy,apiBaseUrl,testApiOrigin,state:idle});
 const state=saved.session===session&&saved.taxonomy===taxonomy&&saved.apiBaseUrl===apiBaseUrl&&saved.testApiOrigin===testApiOrigin?saved.state:idle;
 const host=useRef<ReturnType<typeof createAssistantPreview>|null>(null);
 const forget=()=>{setQuery('');setConsent(false);setShowLanguages(false);setLanguageFilter('');};
 useEffect(()=>{
  let mounted=true;let owner=session.snapshot()?.userId??null;
  const controller=createAssistantPreview({
   getIdentity:()=>session.getSession(),
   read:(input,{identity,signal})=>identity.accessToken?requestCatalogueSuggestion(input,{taxonomy,baseUrl:apiBaseUrl,testApiOrigin,accessToken:identity.accessToken,expectedUserId:identity.userId,signal}):Promise.resolve({state:'signin',destination:null}),
   render:state=>{if(mounted)setSaved({session,taxonomy,apiBaseUrl,testApiOrigin,state});},
   onApply:destination=>{forget();onApply(destination.filters);}
  });
  host.current=controller;forget();controller.clear();
  const clear=()=>{forget();controller.clear();};
  const unsubscribe=session.subscribe(identity=>{const next=identity?.userId??null;if(next!==owner){owner=next;clear();}});
  const lifecycle=AppState.addEventListener('change',value=>{if(value!=='active')clear();});
  return()=>{mounted=false;unsubscribe();lifecycle.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,taxonomy,apiBaseUrl,testApiOrigin,onApply]);
 useEffect(()=>{setLanguage(language);setConsent(false);host.current?.clear();},[language]);
 const edit=()=>host.current?.clear();
 const button=(label:string,action:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} style={{minHeight:48,padding:10,justifyContent:'center',borderWidth:1,borderRadius:8,borderColor:'#6339a8',opacity:disabled ? .5 : 1}} onPress={action}><Text style={{color:'#452779'}}>{label}</Text></Pressable>;
 const choices=assistantLanguages.filter(row=>(row.code+' '+row.label).toLowerCase().includes(languageFilter.toLowerCase())).slice(0,12);
 const selected=assistantLanguages.find(row=>row.code===searchLanguage)?.label??searchLanguage;
 return <View style={{gap:10,padding:12,borderRadius:12,borderWidth:1,borderColor:'#e8e1ed'}}>
  <Text accessibilityRole="header" style={{fontWeight:'700'}}>AI product search (Test)</Text>
  <TextInput accessibilityLabel="AI product search" value={query} maxLength={240} autoCorrect={false} onChangeText={value=>{edit();setQuery(value);}} placeholder="Describe the product" style={{minHeight:48,borderWidth:1,borderRadius:8,padding:10}}/>
  <Text>Search language: {selected}</Text>
  {button(showLanguages?'Close languages':'Choose search language',()=>setShowLanguages(value=>!value))}
  {showLanguages&&<View style={{gap:6}}>
   <TextInput accessibilityLabel="Find language" value={languageFilter} onChangeText={setLanguageFilter} placeholder="Find language or code" style={{minHeight:48,borderWidth:1,padding:10}}/>
   {choices.map(row=><Pressable key={row.code} accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}} onPress={()=>{edit();setLanguage(row.code);setShowLanguages(false);setLanguageFilter('');}}><Text>{row.label} ({row.code})</Text></Pressable>)}
   <Text>Type a regional or script language code below if needed.</Text>
  </View>}
  <TextInput accessibilityLabel="Search language code" value={searchLanguage} maxLength={32} autoCapitalize="none" autoCorrect={false} onChangeText={value=>{edit();setLanguage(value);}} style={{minHeight:48,borderWidth:1,borderRadius:8,padding:10}}/>
  <Text>Search remains within the India catalogue. Do not include names, addresses, contact details or health information.</Text>
  <Pressable accessibilityRole="checkbox" accessibilityState={{checked:consent}} style={{minHeight:48,justifyContent:'center'}} onPress={()=>{edit();setConsent(value=>!value);}}><Text>{consent?'☑':'☐'} I consent to sending this product search to the AI provider.</Text></Pressable>
  {button('Suggest filters',()=>{const input={query,language:searchLanguage,consent};setConsent(false);void host.current?.submit(input);},!consent||state.phase==='loading')}
  <Text accessibilityLiveRegion="polite">{assistantMessages[state.phase]}</Text>
  {state.destination&&assistantPreviewLines(state.destination,taxonomy).map(line=><Text key={line}>{line}</Text>)}
  {state.phase==='preview'&&button('Apply suggested filters',()=>void host.current?.apply())}
  {button('Clear AI search',()=>{forget();edit();})}
 </View>;
}
