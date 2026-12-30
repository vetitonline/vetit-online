import React,{useEffect,useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {findLanguageOptions,languageDisplayName,languagePreference,selectableMarketLanguage} from '../../src/lib/i18n/language-preference.js';
import type {LanguagePreferenceState} from '../../src/lib/i18n/language-preference.js';

export function NativeLanguagePreference({state,onChoose,onClose,language='en'}:{state:LanguagePreferenceState;onChoose:(value:string)=>Promise<boolean>;onClose:()=>void;language?:'en'|'hi'}){
 const t=(en:string,hi:string)=>language==='hi'?hi:en;
 const [draft,setDraft]=useState(selectableMarketLanguage(state.requestedLanguage)??'en'),[filter,setFilter]=useState(''),[edited,setEdited]=useState(false);
 const [limit,setLimit]=useState(12),[advanced,setAdvanced]=useState(false);
 // Restore a saved choice only while the user has not started an edit.
 useEffect(()=>{if(!edited)setDraft(selectableMarketLanguage(state.requestedLanguage)??'en');},[state.requestedLanguage,edited]);
 const valid=selectableMarketLanguage(draft),preview=languagePreference(valid);
 const choices=findLanguageOptions(filter);
 const visible=choices.slice(0,limit);
 const choose=(value:string)=>{setEdited(true);setDraft(value);};
 const button=(label:string,action:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}} onPress={action} style={{minHeight:48,padding:10,borderWidth:1,borderRadius:8,borderColor:'#6339a8',opacity:disabled ? .5 : 1}}><Text style={{color:'#452779'}}>{label}</Text></Pressable>;
 return <View style={{gap:8,padding:12,borderWidth:1,borderColor:'#e8e1ed',borderRadius:12}}>
  <Text accessibilityRole="header">{t('Preferred language','पसंदीदा भाषा')}</Text>
  <Text>{t('India: English is the default. Hindi is available on supported screens. Other Indian languages will be enabled when translations are ready. Your marketplace and currency remain unchanged.','भारत: अंग्रेज़ी डिफ़ॉल्ट है। समर्थित पृष्ठों पर हिन्दी उपलब्ध है। अन्य भारतीय भाषाएँ अनुवाद तैयार होने पर उपलब्ध होंगी। बाज़ार और मुद्रा नहीं बदलेंगे।')}</Text>
  <Text accessibilityLiveRegion="polite">{t('Selected: ','चयनित: ')}{valid?languageDisplayName(valid):t('Choose a language','भाषा चुनें')}</Text>
  <TextInput accessibilityLabel={t('Find language','भाषा खोजें')} value={filter} onChangeText={value=>{setFilter(value);setLimit(12);}} placeholder={t('Find language by name','नाम से भाषा खोजें')} style={{minHeight:48,borderWidth:1,padding:8}}/>
  {visible.map(option=>{
   const available=!!selectableMarketLanguage(option.code);
   return <Pressable key={option.code} accessibilityRole="button" accessibilityLabel={option.label} accessibilityHint={available?undefined:t('Translation pending','अनुवाद बाकी है')} disabled={!available} accessibilityState={{selected:valid===option.code,disabled:!available}} onPress={()=>{if(available)choose(option.code);}} style={{minHeight:44,paddingHorizontal:8,justifyContent:'center',borderRadius:6,backgroundColor:valid===option.code?'#f2ecfa':'transparent',opacity:available?1:.6}}><Text style={{color:'#452779',fontWeight:valid===option.code?'700':'400'}}>{option.label}{!available?t(' (translation pending)',' (अनुवाद बाकी है)'):''}</Text></Pressable>;
  })}
  {!visible.length&&<Text>{t('No matching languages. Try another name.','कोई भाषा नहीं मिली। दूसरा नाम खोजें।')}</Text>}
  {choices.length>visible.length&&button(t('Show more languages','और भाषाएँ देखें'),()=>setLimit(n=>n+12))}
  {button(advanced?t('Hide advanced language tag','उन्नत भाषा टैग छिपाएँ'):t('Advanced language tag','उन्नत भाषा टैग'),()=>setAdvanced(v=>!v))}
  {advanced&&<TextInput accessibilityLabel={t('Preferred language code','पसंदीदा भाषा कोड')} value={draft} onChangeText={choose} autoCapitalize="none" autoCorrect={false} maxLength={32} style={{minHeight:48,borderWidth:1,padding:8}}/>}
  <Text accessibilityLiveRegion="polite">{!valid?t('Choose an available language for India.','भारत के लिए उपलब्ध भाषा चुनें।'):preview.fallback?t('English is used until this language has reviewed interface translations.','इस भाषा का अनुवाद तैयार होने तक अंग्रेज़ी दिखेगी।'):preview.contentLanguage==='hi'?t('Hindi is used on supported screens. Other screens use English.','समर्थित पृष्ठ हिन्दी में हैं। अन्य पृष्ठ अंग्रेज़ी में दिखेंगे।'):t('English is used on supported screens.','समर्थित पृष्ठ अंग्रेज़ी में दिखेंगे।')}</Text>
  {button(t('Save language preference','भाषा की पसंद सहेजें'),()=>{if(valid)void onChoose(valid);},!valid||state.persistence==='saving')}
  <Text accessibilityLiveRegion="polite">{state.persistence==='saving'?t('Saving…','सहेज रहे हैं…'):state.persistence==='session_only'?t('Storage unavailable. Preference applies for this session only.','सहेजना संभव नहीं है। पसंद केवल इस सत्र के लिए लागू है।'):state.persistence==='saved'?(selectableMarketLanguage(state.requestedLanguage)?t('Saved preference: ','सहेजी गई पसंद: ')+languageDisplayName(state.requestedLanguage):t('Saved language is not available in India yet. English is shown.','पसंदीदा भाषा अभी भारत में उपलब्ध नहीं है। अंग्रेज़ी दिखाई जाएगी।')):t('Loading preference…','पसंद लोड हो रही है…')}</Text>
  {button(t('Close language settings','भाषा सेटिंग बंद करें'),onClose)}
 </View>;
}
