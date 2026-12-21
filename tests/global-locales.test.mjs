import test from 'node:test';
import assert from 'node:assert/strict';
import {GLOBAL_LANGUAGE_CODES,normalizeGlobalLanguageTag,resolveMarketLocale} from '../src/lib/i18n/global-locales.js';
import {INDIAN_LANGUAGE_CODES,resolveIndianLocale} from '../src/lib/i18n/locales.js';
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
