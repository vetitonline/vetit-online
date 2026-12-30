import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {languagePreference,createLanguagePreference,languageOptions,languageChoiceGroups,languageDisplayName,findLanguageOptions,marketLanguagePolicy,marketLanguageChoices,selectableMarketLanguage} from '../src/lib/i18n/language-preference.js';
import {INDIAN_LANGUAGE_CODES} from '../src/lib/i18n/locales.js';
import {GLOBAL_LANGUAGE_CODES} from '../src/lib/i18n/global-locales.js';
import {nativeInterfaceLocale,nativeShellCopy} from '../src/lib/i18n/native-shell.js';
import {webInterfaceLocale,WEB_LANGUAGE_COOKIE} from '../src/lib/i18n/web-language.js';
import {workspaceCopy} from '../src/lib/marketplace/workspace-copy.js';

const root=fileURLToPath(new URL('..',import.meta.url));
const read=p=>readFileSync(join(root,p),'utf8');
function walk(path,predicate){
 return readdirSync(join(root,path),{withFileTypes:true}).flatMap(entry=>{
  const next=join(path,entry.name);
  return entry.isDirectory()?walk(next,predicate):predicate(next)?[next]:[];
 });
}
test('fresh native and web preferences default to English independent of platform locale',async()=>{
 const states=[];
 const host=createLanguagePreference({storage:{getItem:async()=>null,setItem:async()=>{}},render:state=>states.push(state)});
 await host.restore();
 assert.equal(states.at(-1).requestedLanguage,'en');assert.equal(states.at(-1).contentLanguage,'en');
 assert.equal(languagePreference(undefined).contentLanguage,'en');
 assert.equal(webInterfaceLocale(null,true).contentLanguage,'en');
 assert.equal(webInterfaceLocale(null,false).contentLanguage,'en');
 assert.equal(workspaceCopy(states.at(-1).contentLanguage).orders,'Your orders');
 assert.match(read('mobile/src/use-device-language.ts'),/languagePreference\('en'\)/);
 const app=read('mobile/App.tsx');assert.match(app,/const language=locale\.language/);
 await host.choose('hi');assert.equal(states.at(-1).contentLanguage,'hi');
 await host.choose('ta');assert.equal(states.at(-1).requestedLanguage,'ta');assert.equal(states.at(-1).contentLanguage,'en');
 host.dispose();
});
test('all website documents declare English or the shared explicit interface language',()=>{
 for(const file of walk('src/pages',p=>p.endsWith('.astro'))){
  const source=read(file);
  assert.match(source,/<html\b[^>]*\blang=(?:"en(?:-IN)?"|\{language\})/,file);
  if(source.includes('lang={language}'))assert.match(source,/webInterfaceLocale\(Astro\.request\.headers\.get\('cookie'\),true\)/,file);
 }
});
test('website and shared iOS/Android interface sources contain no inline English/Hindi duplicate labels',()=>{
 const inlineBilingual=/[A-Za-z][A-Za-z0-9 .,?!…;:()’\-]*\s+[/|·]\s+[\u0900-\u097f]/u;
 const paths=[
 ...walk('src/pages',p=>p.endsWith('.astro')),
 ...walk('src/components',p=>p.endsWith('.astro')),
 ...walk('mobile/src',p=>p.endsWith('.tsx')),
 'mobile/App.tsx',
 ...walk('src/lib',p=>/\.(?:js|ts)$/.test(p)&&!p.endsWith('.d.ts')&&!p.includes('.server.')&&!p.startsWith('src/lib/supabase/')),
 ];
 const hits=[];
 for(const path of paths)for(const [index,line] of read(path).split('\n').entries())if(inlineBilingual.test(line))hits.push(path+':'+(index+1));
 assert.deepEqual(hits,[]);
});
test('order history uses only the shared saved website selector and preserves order identity links',()=>{
 const source=read('src/pages/orders.astro');
 assert.match(source,/webInterfaceLocale\(Astro\.request\.headers\.get\('cookie'\),true\)/);
 assert.match(source,/<SiteHeader contentLanguage=\{language\} hindiAvailable\/>/);
 assert.match(source,/const language = document\.documentElement\.lang==='hi'\?'hi':'en'/);
 assert.doesNotMatch(source,/orders-language|[?&]lang=|get\('lang'\)|readBrowserLanguage/);
 assert.match(source,/orderId=\$\{encodeURIComponent\(order.id\)\}/);
 assert.match(source,/private, no-store/);
 assert.equal(webInterfaceLocale(WEB_LANGUAGE_COOKIE+'=hi',true).contentLanguage,'hi');
 assert.equal(webInterfaceLocale(WEB_LANGUAGE_COOKIE+'=hi',false).contentLanguage,'en');
 assert.match(read('mobile/src/NativeAccount.tsx'),/'View orders online', '\/orders'/);
});

test('shared language names are readable, unique and grouped without Intl.DisplayNames',()=>{
 assert.deepEqual(languageChoiceGroups.supported.map(o=>o.code),['en','hi']);
 assert.equal(languageChoiceGroups.india.length,21);
 assert.equal(languageOptions.length,GLOBAL_LANGUAGE_CODES.length);
 assert.deepEqual(new Set([...languageChoiceGroups.supported,...languageChoiceGroups.india].map(o=>o.code)),new Set(INDIAN_LANGUAGE_CODES));
 assert.deepEqual(new Set(Object.values(languageChoiceGroups).flat().map(o=>o.code)),new Set(GLOBAL_LANGUAGE_CODES));
 assert.equal(new Set(languageOptions.map(o=>o.label)).size,languageOptions.length);
 assert.ok(languageOptions.every(o=>o.label!==o.code));
 assert.equal(languageDisplayName('zh-Hant-TW'),'Chinese (zh-hant-tw)');
 assert.deepEqual(findLanguageOptions('தமிழ்').map(o=>o.code),['ta']);
 assert.ok(findLanguageOptions('Bangla').some(o=>o.code==='bn'));
});
test('native surfaces retain language preference and select English for untranslated screens',()=>{
 const supported=['account','cart','directory'],pending=['home','shop','services','product','provider'];
 for(const surface of [...supported,...pending]){
  assert.deepEqual(nativeInterfaceLocale(undefined,surface),{language:'en',requestedLanguage:'en',fallback:false});
  assert.deepEqual(nativeInterfaceLocale('ta-IN',surface),{language:'en',requestedLanguage:'ta-in',fallback:true});
  assert.deepEqual(nativeInterfaceLocale('ur',surface),{language:'en',requestedLanguage:'ur',fallback:true});
  assert.deepEqual(nativeInterfaceLocale('hi',surface),{language:supported.includes(surface)?'hi':'en',requestedLanguage:'hi',fallback:pending.includes(surface)});
 }
 assert.equal(nativeShellCopy('en').tabs.account,'Account');
 assert.equal(nativeShellCopy('hi').tabs.account,'खाता');
 assert.notEqual(nativeShellCopy('hi').cartMessages.added,nativeShellCopy('en').cartMessages.added);
 const app=read('mobile/App.tsx');
 assert.match(app,/nativeInterfaceLocale\(preference.state.requestedLanguage,surface\)/);
 assert.match(app,/shell.tabs\[item.id\]/);
 assert.match(app,/shell.cartMessages\[cartMessage\]/);
 assert.match(app,/locale.fallback/);
});

test('country language policy keeps the India menu scoped and future-country choices inactive',()=>{
 const inChoices=marketLanguageChoices();
 assert.deepEqual(inChoices.available.map(o=>o.code),['en','hi']);
 assert.equal(inChoices.pending.length,21);
 assert.deepEqual(new Set(Object.values(inChoices).flat().map(o=>o.code)),new Set(INDIAN_LANGUAGE_CODES));
 assert.equal(findLanguageOptions('').length,23);
 assert.equal(findLanguageOptions('Japanese').length,0);
 assert.equal(selectableMarketLanguage('hi-IN'),'hi-in');
 for(const tag of ['ta','ar','fr','zh-Hant-TW','hi-Latn','en-Arab'])assert.equal(selectableMarketLanguage(tag),null);
 for(const [market,def,codes] of [['GB','en',['en','cy']],['AE','en',['en','ar']],['FR','fr',['fr','en']],['DE','de',['de','en']]]){
  assert.equal(marketLanguagePolicy(market).defaultLanguage,def);
  const choices=marketLanguageChoices(market);assert.deepEqual(choices.available,[]);
  assert.deepEqual(choices.pending.map(o=>o.code),codes);
  assert.equal(selectableMarketLanguage(def,market),null);
 }
 for(const market of ['XX','__proto__','toString']){assert.equal(marketLanguagePolicy(market),null);assert.deepEqual(marketLanguageChoices(market),{available:[],pending:[]});}
 assert.equal(languageOptions.length,107);
 assert.match(read('mobile/src/use-device-language.ts'),/selectableMarketLanguage\(value\)/);
});
