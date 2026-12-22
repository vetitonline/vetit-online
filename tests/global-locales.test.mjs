import test from 'node:test';
import assert from 'node:assert/strict';
import {GLOBAL_LANGUAGE_CODES,normalizeGlobalLanguageTag,resolveMarketLocale} from '../src/lib/i18n/global-locales.js';
import {INDIAN_LANGUAGE_CODES,resolveIndianLocale} from '../src/lib/i18n/locales.js';
import {languagePreference,createLanguagePreference,readBrowserLanguage,saveBrowserLanguage,languageOptions,LANGUAGE_PREFERENCE_KEY} from '../src/lib/i18n/language-preference.js';
import {formatWorkspaceMoney} from '../src/lib/marketplace/workspace-copy.js';
import {normalizeAssistantRequest} from '../src/lib/ai/catalogue-assistant.js';

test('global registry keeps every India language and permits major future-market languages',()=>{
  assert.equal(new Set(GLOBAL_LANGUAGE_CODES).size,GLOBAL_LANGUAGE_CODES.length);
  for(const language of INDIAN_LANGUAGE_CODES)assert.ok(GLOBAL_LANGUAGE_CODES.includes(language));
  for(const language of ['ar','he','fr','de','es','pt','zh','ja','ko','sw','af','ru','id','vi','tr','uk','fa','th'])assert.ok(GLOBAL_LANGUAGE_CODES.includes(language));
  for(const language of GLOBAL_LANGUAGE_CODES)assert.equal(normalizeAssistantRequest({query:'pet food',language,consent:true}).language,language);
  assert.equal(resolveIndianLocale('hi-IN').language,'hi');
  assert.equal(resolveIndianLocale('ta').language,'en');
});
test('language and market are independent, including locale formatting',()=>{
  const india=resolveMarketLocale('fr-FR',{marketCode:'IN',reviewedLanguages:['en','fr']});
  assert.equal(india.marketCode,'IN');assert.equal(india.language,'fr');assert.equal(india.formatLocale,'fr-in');
  const future=resolveMarketLocale('ta-IN',{marketCode:'GB',reviewedLanguages:['en','ta']});
  assert.equal(future.marketCode,'GB');assert.equal(future.formatLocale,'ta-gb');
  const portuguese=resolveMarketLocale('pt-BR',{marketCode:'GB',reviewedLanguages:['en','pt-br']});
  assert.equal(portuguese.language,'pt-br');assert.equal(portuguese.formatLocale,'pt-gb');
});
test('untranslated RTL preference is preserved but English interface remains LTR',()=>{
  for(const language of ['ar','he','fa','ur','ps','dv']){
    const fallback=resolveMarketLocale(language,{marketCode:'IN',reviewedLanguages:['en','hi']});
    assert.equal(fallback.requestedLanguage,language);assert.equal(fallback.requestedDirection,'rtl');
    assert.equal(fallback.language,'en');assert.equal(fallback.direction,'ltr');assert.equal(fallback.fallback,true);
    const reviewed=resolveMarketLocale(language,{marketCode:'IN',reviewedLanguages:['en',language]});
    assert.equal(reviewed.language,language);assert.equal(reviewed.direction,'rtl');
  }
  assert.equal(resolveMarketLocale('ar-Latn',{reviewedLanguages:['en','ar-latn']}).direction,'ltr');
  assert.equal(resolveMarketLocale('pa-PK',{reviewedLanguages:['en','pa-arab']}).direction,'rtl');
});
test('explicit and region-implied scripts never silently use wrong reviewed script',()=>{
  assert.equal(resolveMarketLocale('zh-TW',{reviewedLanguages:['en','zh-hant','zh-hans']}).language,'zh-hant');
  assert.equal(resolveMarketLocale('zh-TW',{reviewedLanguages:['en','zh-tw']}).formatLocale,'zh-hant-in');
  assert.equal(resolveMarketLocale('zh-CN',{reviewedLanguages:['en','zh-hant','zh-hans']}).language,'zh-hans');
  assert.equal(resolveMarketLocale('zh-Hant-HK',{reviewedLanguages:['en','zh','zh-hans']}).language,'en');
  assert.equal(resolveMarketLocale('sr-Latn-RS',{reviewedLanguages:['en','sr','sr-latn']}).language,'sr-latn');
  assert.equal(resolveMarketLocale('sr-Cyrl',{reviewedLanguages:['en','sr-latn']}).language,'en');
});
test('global language tags are bounded, normalize regional variants, and reject malformed inputs',()=>{
  for(const [raw,expected] of [[' FR_ca ','fr-ca'],['zh-Hant-TW','zh-hant-tw'],['es-419','es-419']]){
    assert.equal(normalizeGlobalLanguageTag(raw),expected);
    assert.equal(normalizeAssistantRequest({query:'pet food',language:raw,consent:true}).language,expected);
  }
  for(const raw of [null,[],{},'xx','en-US-GB','en-abcde','en-US<script>','ar--SA','en-u-ca-gregory']){
    assert.equal(normalizeGlobalLanguageTag(raw),null);
    assert.throws(()=>normalizeAssistantRequest({query:'pet food',language:raw,consent:true}));
  }
  assert.throws(()=>resolveMarketLocale('en',{marketCode:'bad'}));
  assert.throws(()=>resolveMarketLocale('es',{reviewedLanguages:['es'],defaultLanguage:'en'}));
});


test('worldwide requested preference remains independent of reviewed interface copy and market',()=>{
 assert.equal(languageOptions.length,GLOBAL_LANGUAGE_CODES.length);
 for(const code of GLOBAL_LANGUAGE_CODES){const p=languagePreference(code);assert.equal(p.requestedLanguage,code);assert.equal(p.contentLanguage,code==='hi'?'hi':'en');}
 assert.deepEqual(languagePreference('ar-SA'),{requestedLanguage:'ar-sa',contentLanguage:'en',fallback:true,requestedDirection:'rtl'});
 assert.equal(languagePreference('hi-IN').contentLanguage,'hi');
 assert.equal(languagePreference('zh-Hant-TW').requestedLanguage,'zh-hant-tw');
});
test('browser preference validates storage and preserves selected script, without account or market fields',()=>{
 let value;const storage={getItem:key=>{assert.equal(key,LANGUAGE_PREFERENCE_KEY);return value;},setItem:(key,tag)=>{assert.equal(key,LANGUAGE_PREFERENCE_KEY);value=tag;}};
 assert.equal(saveBrowserLanguage('pt-BR',storage),true);assert.equal(readBrowserLanguage(storage).requestedLanguage,'pt-br');
 assert.equal(saveBrowserLanguage('<script>',storage),false);assert.equal(value,'pt-br');
 const denied={getItem(){throw Error();},setItem(){throw Error();}};
 assert.equal(readBrowserLanguage(denied).requestedLanguage,'en');assert.equal(saveBrowserLanguage('hi',denied),false);
});
test('native preference late restore cannot override user choice and writes are ordered',async()=>{
 let restore,first;const states=[],writes=[];
 const host=createLanguagePreference({storage:{getItem:()=>new Promise(r=>{restore=r;}),setItem:async(key,value)=>{writes.push(value);if(value==='ta')await new Promise(r=>{first=r;});}},render:s=>states.push(s)});
 const loading=host.restore();const one=host.choose('ta'),two=host.choose('ja-JP');restore('hi');await loading;
 assert.equal(states.at(-1).requestedLanguage,'ja-jp');assert.equal(states.at(-1).persistence,'saving');
 while(!first)await new Promise(r=>setImmediate(r));first();await Promise.all([one,two]);
 assert.deepEqual(writes,['ta','ja-jp']);assert.equal(states.at(-1).persistence,'saved');assert.equal(states.at(-1).requestedLanguage,'ja-jp');host.dispose();
});
test('native storage errors preserve session preference without claiming persistence',async()=>{
 const states=[];const host=createLanguagePreference({storage:{getItem:async()=>{throw Error();},setItem:async()=>{throw Error();}},render:s=>states.push(s)});
 await host.restore();assert.equal(states.at(-1).persistence,'session_only');assert.equal(await host.choose('bn'),false);assert.equal(states.at(-1).requestedLanguage,'bn');assert.equal(states.at(-1).contentLanguage,'en');assert.equal(states.at(-1).persistence,'session_only');host.dispose();
});
test('saved currency minor units render exactly for zero, two and three decimal currencies',()=>{
 const fmt=(value,currency)=>formatWorkspaceMoney(value,currency,'en');
 assert.match(fmt(12550,'INR'),/125\.50/);
 assert.match(fmt(123,'JPY'),/123$/);assert.doesNotMatch(fmt(123,'JPY'),/\./);
 assert.match(fmt(1234,'KWD'),/1\.234/);
 assert.match(fmt(Number.MAX_SAFE_INTEGER,'INR'),/\.91$/);
 assert.equal(fmt(-1,'INR'),'—');assert.equal(fmt(1.5,'INR'),'—');
});
