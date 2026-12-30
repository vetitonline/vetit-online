import {GLOBAL_LANGUAGE_CODES,normalizeGlobalLanguageTag,resolveMarketLocale} from './global-locales.js';
import {INDIAN_LANGUAGE_CODES} from './locales.js';
export const LANGUAGE_PREFERENCE_KEY='vetit-language-preference-v1';
// Stable picker names: React Native engines may not expose Intl.DisplayNames.
// The registry identifies preferences, not completed translations.
const languageNames=Object.freeze({
  "en": "English",
  "as": "Assamese",
  "bn": "Bengali",
  "brx": "Bodo",
  "doi": "Dogri",
  "gu": "Gujarati",
  "hi": "Hindi",
  "kn": "Kannada",
  "ks": "Kashmiri",
  "kok": "Konkani",
  "mai": "Maithili",
  "ml": "Malayalam",
  "mni": "Manipuri (Meitei)",
  "mr": "Marathi",
  "ne": "Nepali",
  "or": "Odia",
  "pa": "Punjabi",
  "sa": "Sanskrit",
  "sat": "Santali",
  "sd": "Sindhi",
  "ta": "Tamil",
  "te": "Telugu",
  "ur": "Urdu",
  "af": "Afrikaans",
  "am": "Amharic",
  "ar": "Arabic",
  "az": "Azerbaijani",
  "be": "Belarusian",
  "bg": "Bulgarian",
  "bs": "Bosnian",
  "ca": "Catalan",
  "ceb": "Cebuano",
  "ckb": "Central Kurdish",
  "cs": "Czech",
  "cy": "Welsh",
  "da": "Danish",
  "de": "German",
  "dv": "Divehi",
  "el": "Greek",
  "es": "Spanish",
  "et": "Estonian",
  "eu": "Basque",
  "fa": "Persian",
  "fi": "Finnish",
  "fil": "Filipino",
  "fr": "French",
  "ga": "Irish",
  "gl": "Galician",
  "ha": "Hausa",
  "he": "Hebrew",
  "hr": "Croatian",
  "ht": "Haitian Creole",
  "hu": "Hungarian",
  "hy": "Armenian",
  "id": "Indonesian",
  "ig": "Igbo",
  "is": "Icelandic",
  "it": "Italian",
  "ja": "Japanese",
  "jv": "Javanese",
  "ka": "Georgian",
  "kk": "Kazakh",
  "km": "Khmer",
  "ko": "Korean",
  "ku": "Kurdish",
  "ky": "Kyrgyz",
  "lo": "Lao",
  "lt": "Lithuanian",
  "lv": "Latvian",
  "mg": "Malagasy",
  "mk": "Macedonian",
  "mn": "Mongolian",
  "ms": "Malay",
  "mt": "Maltese",
  "my": "Burmese",
  "nl": "Dutch",
  "no": "Norwegian",
  "nb": "Norwegian Bokmål",
  "nn": "Norwegian Nynorsk",
  "pl": "Polish",
  "ps": "Pashto",
  "pt": "Portuguese",
  "ro": "Romanian",
  "ru": "Russian",
  "rw": "Kinyarwanda",
  "sk": "Slovak",
  "sl": "Slovenian",
  "so": "Somali",
  "sq": "Albanian",
  "sr": "Serbian",
  "sv": "Swedish",
  "sw": "Swahili",
  "syr": "Syriac",
  "tg": "Tajik",
  "th": "Thai",
  "ti": "Tigrinya",
  "tk": "Turkmen",
  "tr": "Turkish",
  "uk": "Ukrainian",
  "uz": "Uzbek",
  "vi": "Vietnamese",
  "xh": "Xhosa",
  "yi": "Yiddish",
  "yo": "Yoruba",
  "zh": "Chinese",
  "zu": "Zulu",
  "ug": "Uyghur"
});
const localSearchNames=Object.freeze({
 as:'অসমীয়া',bn:'বাংলা Bangla',brx:'बड़ो',doi:'डोगरी',gu:'ગુજરાતી',hi:'हिन्दी हिंदी',kn:'ಕನ್ನಡ',ks:'کٲشُر कश्मीरी',kok:'कोंकणी',mai:'मैथिली',ml:'മലയാളം',mni:'মৈতৈলোন্ ꯃꯤꯇꯩꯂꯣꯟ Meitei',mr:'मराठी',ne:'नेपाली',or:'ଓଡ଼ିଆ Oriya',pa:'ਪੰਜਾਬੀ پنجابی',sa:'संस्कृतम्',sat:'ᱥᱟᱱᱛᱟᱲᱤ',sd:'سنڌي सिन्धी',ta:'தமிழ்',te:'తెలుగు',ur:'اردو',
 ar:'العربية',zh:'中文',ja:'日本語',ko:'한국어',fr:'français',es:'español',pt:'português',de:'Deutsch'
});
export const languageOptions=Object.freeze(GLOBAL_LANGUAGE_CODES.map(code=>Object.freeze({code,label:languageNames[code]??code})));
export function languageDisplayName(value){
 const tag=normalizeGlobalLanguageTag(value);
 if(!tag)return languageNames.en;
 const base=tag.split('-')[0],label=languageNames[base]??base;
 return tag===base?label:label+' ('+tag+')';
}
const indian=new Set(INDIAN_LANGUAGE_CODES);
const byName=(a,b)=>a.label<b.label?-1:a.label>b.label?1:0;
export const languageChoiceGroups=Object.freeze({
 supported:Object.freeze(languageOptions.filter(x=>x.code==='en'||x.code==='hi').sort(byName)),
 india:Object.freeze(languageOptions.filter(x=>indian.has(x.code)&&x.code!=='en'&&x.code!=='hi').sort(byName)),
 international:Object.freeze(languageOptions.filter(x=>!indian.has(x.code)).sort(byName)),
});
// Market is selected independently by the commercial application. Only India
// is in launch scope. Other entries are planning presets, not active markets.
export const ACTIVE_INTERFACE_MARKET='IN';
const marketPolicies=Object.freeze({
 IN:Object.freeze({defaultLanguage:'en',languages:INDIAN_LANGUAGE_CODES,available:Object.freeze(['en','hi'])}),
 GB:Object.freeze({defaultLanguage:'en',languages:Object.freeze(['en','cy']),available:Object.freeze([])}),
 AE:Object.freeze({defaultLanguage:'en',languages:Object.freeze(['en','ar']),available:Object.freeze([])}),
 FR:Object.freeze({defaultLanguage:'fr',languages:Object.freeze(['fr','en']),available:Object.freeze([])}),
 DE:Object.freeze({defaultLanguage:'de',languages:Object.freeze(['de','en']),available:Object.freeze([])}),
});
export function marketLanguagePolicy(marketCode=ACTIVE_INTERFACE_MARKET){
 return typeof marketCode==='string'&&Object.prototype.hasOwnProperty.call(marketPolicies,marketCode)?marketPolicies[marketCode]:null;
}
export function marketLanguageChoices(marketCode=ACTIVE_INTERFACE_MARKET){
 const policy=marketLanguagePolicy(marketCode);
 if(!policy)return {available:[],pending:[]};
 const ordered=languageOptions.filter(x=>policy.languages.includes(x.code)).sort((a,b)=>a.code===b.code?0:a.code===policy.defaultLanguage?-1:b.code===policy.defaultLanguage?1:byName(a,b));
 return {available:ordered.filter(x=>policy.available.includes(x.code)),pending:ordered.filter(x=>!policy.available.includes(x.code))};
}
// Reject unreviewed and out-of-market choices, including manually typed tags.
// Retain legacy device preferences unchanged; consumers can display English.
export function selectableMarketLanguage(value,marketCode=ACTIVE_INTERFACE_MARKET){
 const policy=marketLanguagePolicy(marketCode),tag=normalizeGlobalLanguageTag(value);
 if(!policy||!tag||!policy.available.includes(tag.split('-')[0]))return null;
 if(!policy.available.includes(policy.defaultLanguage))return null;
 const resolved=resolveMarketLocale(tag,{marketCode,reviewedLanguages:policy.available,defaultLanguage:policy.defaultLanguage});
 return resolved.fallback?null:tag;
}
export function findLanguageOptions(value,marketCode=ACTIVE_INTERFACE_MARKET){
 const query=typeof value==='string'?value.trim().normalize('NFKC').toLowerCase():'';
 const groups=marketLanguageChoices(marketCode),ordered=[...groups.available,...groups.pending];
 return ordered.filter(x=>!query||[x.label,x.code,localSearchNames[x.code]??''].some(s=>s.normalize('NFKC').toLowerCase().includes(query)));
}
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
