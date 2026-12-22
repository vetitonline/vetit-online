import React,{useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {languageOptions,languagePreference} from '../../src/lib/i18n/language-preference.js';
import {normalizeGlobalLanguageTag} from '../../src/lib/i18n/global-locales.js';
import type {LanguagePreferenceState} from '../../src/lib/i18n/language-preference.js';
export function NativeLanguagePreference({state,onChoose,onClose}:{state:LanguagePreferenceState;onChoose:(value:string)=>Promise<boolean>;onClose:()=>void}){
 const [draft,setDraft]=useState(state.requestedLanguage),[filter,setFilter]=useState('');
 const valid=normalizeGlobalLanguageTag(draft),preview=languagePreference(valid);
 const choices=languageOptions.filter(option=>(option.label+' '+option.code).toLowerCase().includes(filter.toLowerCase())).slice(0,12);
 const button=(label:string,action:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}} onPress={action} style={{minHeight:48,padding:10,borderWidth:1,borderRadius:8,borderColor:'#6339a8',opacity:disabled ? .5 : 1}}><Text style={{color:'#452779'}}>{label}</Text></Pressable>;
 return <View style={{gap:8,padding:12,borderWidth:1,borderColor:'#e8e1ed',borderRadius:12}}>
  <Text accessibilityRole="header">Preferred language</Text>
  <Text>Saved on this device only. India marketplace and INR remain unchanged. English and Hindi are available on supported screens; other translations are not yet available.</Text>
  <TextInput accessibilityLabel="Find language" value={filter} onChangeText={setFilter} placeholder="Find language or code" style={{minHeight:48,borderWidth:1,padding:8}}/>
  {choices.map(option=><Pressable key={option.code} accessibilityRole="button" accessibilityState={{selected:draft===option.code}} onPress={()=>setDraft(option.code)} style={{minHeight:44,justifyContent:'center'}}><Text>{option.label} ({option.code})</Text></Pressable>)}
  <TextInput accessibilityLabel="Preferred language code" value={draft} onChangeText={setDraft} autoCapitalize="none" autoCorrect={false} maxLength={32} style={{minHeight:48,borderWidth:1,padding:8}}/>
  <Text accessibilityLiveRegion="polite">{!valid?'Choose a supported language code.':preview.fallback?'English is used until this language has reviewed interface translations.':preview.contentLanguage==='hi'?'Hindi is used on supported screens.':'English is used on supported screens.'}</Text>
  {button('Save language preference',()=>{if(valid)void onChoose(valid);},!valid||state.persistence==='saving')}
  <Text accessibilityLiveRegion="polite">{state.persistence==='saving'?'Saving…':state.persistence==='session_only'?'Storage unavailable. Preference applies for this session only.':state.persistence==='saved'?'Saved preference: '+state.requestedLanguage:'Loading preference…'}</Text>
  {button('Close language settings',onClose)}
 </View>;
}
