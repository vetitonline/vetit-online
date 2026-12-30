import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {INDIAN_LANGUAGE_CODES} from '../src/lib/i18n/locales.js';
import {languageOptions,LANGUAGE_PREFERENCE_KEY} from '../src/lib/i18n/language-preference.js';
import {WEB_LANGUAGE_COOKIE,readLanguageCookie,readWebLanguage,saveWebLanguage,webInterfaceLocale,webText,setWebLanguageOption} from '../src/lib/i18n/web-language.js';

const cookie=tag=>WEB_LANGUAGE_COOKIE+'='+encodeURIComponent(tag);
test('web locale is English by default; Hindi is used only on opted-in screens',()=>{
 assert.deepEqual(webInterfaceLocale(undefined,true),{requestedLanguage:'en',contentLanguage:'en',direction:'ltr',fallback:false});
 assert.equal(webInterfaceLocale(cookie('hi-IN'),true).contentLanguage,'hi');
 assert.deepEqual(webInterfaceLocale(cookie('hi-IN'),false),{requestedLanguage:'hi-in',contentLanguage:'en',direction:'ltr',fallback:true});
 assert.equal(webText('en','Approve','अनुमोदित करें'),'Approve');
 assert.equal(webText('hi','Approve','अनुमोदित करें'),'अनुमोदित करें');
});
test('all India and registered global language choices safely preserve English fallback',()=>{
 for(const code of [...new Set([...INDIAN_LANGUAGE_CODES,...languageOptions.map(o=>o.code)])]){
  const result=webInterfaceLocale(cookie(code),true);
  assert.equal(result.requestedLanguage,code);
  assert.equal(result.contentLanguage,code==='hi'?'hi':'en');
  assert.equal(result.direction,'ltr');
 }
});
test('cookie parsing rejects malformed, duplicate, and invalid preferences',()=>{
 assert.equal(readLanguageCookie('other=x; '+cookie('hi')+'; session=hidden'),'hi');
 for(const value of [null,'',cookie('unknown'),cookie('hi')+'; '+cookie('en'),WEB_LANGUAGE_COOKIE+'=%ZZ',cookie('<script>')])assert.equal(readLanguageCookie(value),null);
 assert.equal(webInterfaceLocale(cookie('unknown'),true).contentLanguage,'en');
});
test('device preference stays independent of session and is saved with safe cookie attributes',()=>{
 let current='session=unchanged',written='';
 const doc={get cookie(){return current;},set cookie(value){written=value;current='session=unchanged; '+value.split(';')[0];}};
 const store=new Map([[LANGUAGE_PREFERENCE_KEY,'hi']]);
 const storage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
 assert.equal(readWebLanguage({doc,storage}).requestedLanguage,'hi');
 assert.deepEqual(saveWebLanguage('hi-IN',{doc,storage,secure:true}),{cookieSaved:true,storageSaved:true});
 assert.match(written,/; Path=\/; Max-Age=31536000; SameSite=Lax; Secure$/);
 assert.doesNotMatch(written,/Domain=|session=/i);
 assert.match(doc.cookie,/session=unchanged/);
 assert.equal(readWebLanguage({doc,storage}).requestedLanguage,'hi-in');
 assert.equal(storage.getItem(LANGUAGE_PREFERENCE_KEY),'hi-in');
 for(const value of ['invalid<script>','ta-IN','ja','hi-Latn','zh-Hant-TW'])assert.deepEqual(saveWebLanguage(value,{doc,storage}),{cookieSaved:false,storageSaved:false});
 assert.equal(storage.getItem(LANGUAGE_PREFERENCE_KEY),'hi-in');assert.equal(readWebLanguage({doc,storage}).requestedLanguage,'hi-in');
});
test('unavailable cookie and browser storage do not prevent English browsing',()=>{
 const doc={get cookie(){throw Error('blocked');},set cookie(v){throw Error('blocked');}};
 const storage={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
 assert.equal(readWebLanguage({doc,storage}).contentLanguage,'en');
 assert.deepEqual(saveWebLanguage('hi',{doc,storage}),{cookieSaved:false,storageSaved:false});
});
test('existing region-specific selection is not lost when rendered as a named option',()=>{
 const select={options:[{value:'en'},{value:'hi'}],value:'en',ownerDocument:{createElement:()=>({})},add(option){this.options.push(option);}};
 setWebLanguageOption(select,'hi-IN');assert.equal(select.value,'hi-in');
 assert.match(select.options.at(-1).textContent,/Hindi/i);
 setWebLanguageOption(select,'hi-IN');assert.equal(select.options.length,3);
 for(const value of ['invalid<>','ta','ja-JP','hi-Latn']){setWebLanguageOption(select,value);assert.equal(select.value,'en');assert.equal(select.options.length,3);}
});
test('seller and reviewer pages opt in to a single translated interface without changing protection',()=>{
 const read=path=>fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
 for(const file of ['src/pages/admin/cases.astro','src/pages/admin/moderation.astro','src/pages/seller/review.astro','src/pages/seller/onboarding.astro']){
  const source=read(file);
  assert.match(source,/webInterfaceLocale\(Astro.request.headers.get\('cookie'\),true\)/);
  assert.match(source,/html lang=\{language\}/);
  assert.match(source,/private, no-store/);
  assert.match(source,/Cookie, Authorization/);
  assert.doesNotMatch(source,/\/ [\u0900-\u097f]/u);
 }
 const panel=read('src/components/seller/ModerationPanel.astro');
 assert.match(panel,/contentLanguage='en'/);
 assert.match(panel,/data-language=\{contentLanguage\}/);
 assert.doesNotMatch(panel,/\/ [\u0900-\u097f]/u);
 assert.match(panel,/window.confirm/);
 assert.match(panel,/requestModeration/);
 assert.match(panel,/Automatic publication is disabled/);
 for(const file of ['src/pages/seller/index.astro','src/pages/seller/provider.astro','src/pages/seller/services.astro','src/pages/admin/index.astro','src/pages/admin/review.astro','src/lib/seller/workspace.js']){
  assert.doesNotMatch(read(file),/\/ [\u0900-\u097f]/u);
 }
});

test('website header and account share India-only choices and do not enable pending translations',()=>{
 const read=path=>fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
 for(const path of ['src/components/SiteHeader.astro','src/components/LanguagePreference.astro']){
  const source=read(path);
  assert.match(source,/marketLanguageChoices\(\)/);
  assert.match(source,/choices\.available\.map/);
  assert.match(source,/choices\.pending\.map\(option=><option value=\{option.code\} disabled/);
  assert.doesNotMatch(source,/languageChoiceGroups\.international/);
 }
});
