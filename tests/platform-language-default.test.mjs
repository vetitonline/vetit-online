import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {languagePreference,createLanguagePreference} from '../src/lib/i18n/language-preference.js';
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
 const app=read('mobile/App.tsx');assert.match(app,/const language=preference\.state\.contentLanguage/);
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
