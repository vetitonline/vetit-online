import {GLOBAL_LANGUAGE_CODES,normalizeGlobalLanguageTag,resolveMarketLocale} from './global-locales.js';
export const LANGUAGE_PREFERENCE_KEY='vetit-language-preference-v1';
export const languageOptions=Object.freeze(GLOBAL_LANGUAGE_CODES.map(code=>{
 let label=code;try{label=new Intl.DisplayNames(['en'],{type:'language'}).of(code)||code;}catch{}
 return Object.freeze({code,label});
}));
export function languagePreference(value){
 const requested=normalizeGlobalLanguageTag(value)??'en';
 const resolved=resolveMarketLocale(requested,{marketCode:'IN'});
 return {requestedLanguage:requested,contentLanguage:resolved.language==='hi'?'hi':'en',fallback:resolved.fallback,requestedDirection:resolved.requestedDirection};
}
// Browser storage is optional; no storage error may break browsing.
export function readBrowserLanguage(storage){
 try{return languagePreference((storage??globalThis.localStorage).getItem(LANGUAGE_PREFERENCE_KEY));}
 catch{return languagePreference('en');}
}
export function saveBrowserLanguage(value,storage){
 const tag=normalizeGlobalLanguageTag(value);if(!tag)return false;
 try{(storage??globalThis.localStorage).setItem(LANGUAGE_PREFERENCE_KEY,tag);return true;}catch{return false;}
}
/** Device-only preference, serialised writes and no late restore over user selection. */
export function createLanguagePreference({storage,render}){
 let revision=0,disposed=false,queue=Promise.resolve(),state={...languagePreference('en'),persistence:'loading'};
 const emit=next=>{state=next;if(!disposed)render(state);};
 return {
  async restore(){
   if(disposed)return;
   const version=revision;
   try{const value=await storage.getItem(LANGUAGE_PREFERENCE_KEY);if(!disposed&&version===revision)emit({...languagePreference(value),persistence:'saved'});}
   catch{if(!disposed&&version===revision)emit({...languagePreference('en'),persistence:'session_only'});}
  },
  choose(value){
   const tag=normalizeGlobalLanguageTag(value);if(!tag||disposed)return Promise.resolve(false);
   const version=++revision;const selected=languagePreference(tag);emit({...selected,persistence:'saving'});
   const task=queue.then(async()=>{
    try{await storage.setItem(LANGUAGE_PREFERENCE_KEY,tag);if(!disposed&&version===revision)emit({...selected,persistence:'saved'});return true;}
    catch{if(!disposed&&version===revision)emit({...selected,persistence:'session_only'});return false;}
   });
   queue=task.then(()=>{});return task;
  },
  dispose(){disposed=true;revision++;}
 };
}
