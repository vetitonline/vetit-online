// Browser preference is device-local, independent from account, permissions,
// market and currency. The non-sensitive cookie enables SSR without bilingual
// flash. Existing browser storage remains the source for older clients.
import {languagePreference,readBrowserLanguage,saveBrowserLanguage,languageOptions} from './language-preference.js';
import {normalizeGlobalLanguageTag} from './global-locales.js';

export const WEB_LANGUAGE_COOKIE='vetit-interface-language-v1';

export function readLanguageCookie(header){
  if(typeof header!=='string'||header.length>32768)return null;
  const entries=header.split(';').map(s=>s.trim()).filter(s=>s.startsWith(WEB_LANGUAGE_COOKIE+'='));
  if(entries.length!==1)return null;
  try{return normalizeGlobalLanguageTag(decodeURIComponent(entries[0].slice(WEB_LANGUAGE_COOKIE.length+1)));}catch{return null;}
}

/** A page opts in only once all of its fixed interface copy is translated. */
export function webInterfaceLocale(cookieHeader,hindiAvailable=false){
  const selected=languagePreference(readLanguageCookie(cookieHeader));
  const contentLanguage=hindiAvailable&&selected.contentLanguage==='hi'?'hi':'en';
  return {requestedLanguage:selected.requestedLanguage,contentLanguage,direction:'ltr',fallback:selected.fallback||selected.contentLanguage!==contentLanguage};
}
export function webText(language,en,hi){return language==='hi'?hi:en;}
export function readWebLanguage({doc=globalThis.document,storage}={}){
  let cookie=null;
  try{cookie=readLanguageCookie(doc?.cookie);}catch{}
  return cookie?languagePreference(cookie):readBrowserLanguage(storage);
}
export function saveWebLanguage(value,{doc=globalThis.document,storage,secure=globalThis.location?.protocol==='https:'}={}){
  const tag=normalizeGlobalLanguageTag(value);
  if(!tag)return {cookieSaved:false,storageSaved:false};
  const storageSaved=saveBrowserLanguage(tag,storage);
  let cookieSaved=false;
  try{
    doc.cookie=WEB_LANGUAGE_COOKIE+'='+encodeURIComponent(tag)+'; Path=/; Max-Age=31536000; SameSite=Lax'+(secure?'; Secure':'');
    cookieSaved=readLanguageCookie(doc.cookie)===tag;
  }catch{}
  return {cookieSaved,storageSaved};
}
/** Preserve valid previously chosen regional/script variants, even when they
 * are not in the quick selector's base-language registry. */
export function setWebLanguageOption(select,tag){
  const valid=normalizeGlobalLanguageTag(tag)??'en';
  if(!Array.from(select.options).some(option=>option.value===valid)){
    const option=select.ownerDocument.createElement('option');
    const base=languageOptions.find(x=>x.code===valid.split('-')[0]);
    option.value=valid;option.textContent=base?base.label+' ('+valid+')':valid;
    select.add(option);
  }
  select.value=valid;
}
