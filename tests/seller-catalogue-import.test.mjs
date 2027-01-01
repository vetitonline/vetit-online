import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as C from '../src/lib/seller/catalogue-import.js';
import * as copy from '../src/lib/seller/catalogue-import-copy.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),business=id(2),category=id(3),dog=id(4),cat=id(5),listing=id(6),foreign=id(7);
const origin='https://test.invalid';
const csv=C.CATALOGUE_CSV_HEADER+'\n"Pet bowl, large","Strong ""steel"" bowl",Feed,Dog,499\nCat bowl,Strong bowl,Feed,Cat,299';
const fixture=()=>({businesses:[{id:business,name:'Test seller'}],categories:[{id:category,label:'Feed',species:[dog,cat]}],animals:[{id:dog,label:'Dog'},{id:cat,label:'Cat'}],products:[]});
function harness({request}={}){
 let owner=actor,events=new Set(),data=fixture(),writes=0,views=[];
 const session={snapshot:()=>owner?{userId:owner}:null,getSession:async()=>({userId:owner,accessToken:'synthetic-token'}),subscribe:fn=>{events.add(fn);return()=>events.delete(fn);}};
 const defaultRequest=async opts=>{assert.equal(opts.accessToken,'synthetic-token');if(!opts.command)return structuredClone(data);writes++;
  assert.equal(opts.command.action,'save');assert.equal(opts.command.businessId,business);assert.equal(opts.command.listingId,null);
  const created=id(20+writes);data.products.push({id:created,businessId:business,status:'draft',revision:'1',fields:structuredClone(opts.command.fields)});
  return {listingId:created,revision:'1'};
 };
 const req=opts=>request?request(opts,defaultRequest):defaultRequest(opts);
 const host=C.createCatalogueImport({session,apiBaseUrl:origin,testApiOrigin:origin,businessId:business,render:v=>views.push(v),request:req});
 return{host,session,views,writes:()=>writes,data:()=>data,request:req,change:value=>{owner=value;for(const fn of events)fn(owner?{userId:owner}:null);}};
}
test('CSV validates quoting, CRLF, Unicode, active taxonomy, whole prices and duplicates without writes',()=>{
 const d=fixture();
 const rows=C.previewCatalogueCsv('\uFEFF'+csv.replaceAll('\n','\r\n'),d,business);
 assert.equal(rows.length,2);assert.equal(rows[0].title,'Pet bowl, large');assert.equal(rows[0].description,'Strong "steel" bowl');assert.equal(rows[0].fields.base_amount_minor,'499');
 assert.deepEqual(rows[1].fields.species_ids,[cat]);
 const hindi=C.previewCatalogueCsv(C.CATALOGUE_CSV_HEADER+'\nपशु आहार,विवरण,Feed,Dog|Cat,499',d,business);assert.equal(hindi[0].status,'ready');
 for(const [line,error] of [['Bowl,desc,Wrong,Dog,499','category'],['Bowl,desc,Feed,Unknown,499','species'],['Bowl,desc,Feed,Dog|Dog,499','species'],['Bowl,desc,Feed,Dog,4.99','price'],['Bowl,desc,Feed,Dog,=1+2','price'],['Bowl,desc,Feed,Dog,0','price'],['Bowl,desc,Feed,Dog','columns']])assert.equal(C.previewCatalogueCsv(C.CATALOGUE_CSV_HEADER+'\n'+line,d,business)[0].error,error);
 assert.deepEqual(C.previewCatalogueCsv(C.CATALOGUE_CSV_HEADER+'\nBowl,one,Feed,Dog,499\nBowl,two,Feed,Cat,500',d,business).map(r=>r.error),['duplicate','duplicate']);
 assert.throws(()=>C.previewCatalogueCsv(C.CATALOGUE_CSV_HEADER+'\n"broken',d,business),/csv_format/);
 assert.throws(()=>C.previewCatalogueCsv(C.CATALOGUE_CSV_HEADER+'\n'+Array(26).fill('Bowl,detail,Feed,Dog,499').join('\n'),d,business),/csv_limit/);
 assert.throws(()=>C.previewCatalogueCsv(csv,d,foreign),/catalogue_unavailable/);
});
test('explicit single-row writes require receipt plus exact fresh readback, no submit or publish',async()=>{
 const h=harness();await h.host.load();assert.equal(h.host.preview(csv),true);assert.equal(h.writes(),0);
 await Promise.all([h.host.save(1),h.host.save(1)]);assert.equal(h.writes(),1);assert.equal(h.views.at(-1).rows[0].status,'saved');
 assert.equal(h.host.preview(csv),false);await h.host.save(1);assert.equal(h.writes(),1);await h.host.save(2);assert.equal(h.writes(),2);assert.equal(h.views.at(-1).rows[1].status,'saved');h.host.dispose();
});
test('existing product, stale taxonomy, lost or forged acknowledgement stop further writes',async()=>{
 const duplicate=harness();await duplicate.host.load();duplicate.host.preview(csv);duplicate.data().products.push({id:listing,businessId:business,status:'draft',revision:'1',fields:{title:'Pet bowl, large'}});await duplicate.host.save(1);assert.equal(duplicate.writes(),0);assert.equal(duplicate.views.at(-1).error,'duplicate');duplicate.host.dispose();
 const drift=harness();await drift.host.load();drift.host.preview(csv);drift.data().categories[0].label='New feed';await drift.host.save(1);assert.equal(drift.writes(),0);assert.equal(drift.views.at(-1).phase,'blocked');drift.host.dispose();
 for(const mode of ['lost','wrong','foreign']){
  const h=harness({request:async(opts,base)=>{const result=await base(opts);if(opts.command){if(mode==='lost')throw Error('lost');if(mode==='wrong')return {listingId:listing,revision:'1'};if(mode==='foreign')return {...result,revision:'9'};}return result;}});
  await h.host.load();h.host.preview(csv);await h.host.save(1);assert.equal(h.views.at(-1).phase,'blocked');assert.equal(h.views.at(-1).rows[0].status,'uncertain');await h.host.save(2);assert.equal(h.writes(),1);h.host.dispose();
 }
});
test('account switch clears private preview and prevents pending save',async()=>{
 let release,starts=false;const h=harness({request:async(opts,base)=>{if(starts&&!opts.command){await new Promise(r=>release=r);}return base(opts);}});
 await h.host.load();h.host.preview(csv);starts=true;const p=h.host.save(1);await drainNativeTasks();h.change(foreign);release();await p;assert.equal(h.writes(),0);assert.equal(h.views.at(-1).phase,'closed');assert.deepEqual(h.views.at(-1).rows,[]);h.host.dispose();
});
for(const os of ['ios','android'])test('native importer prepares and saves one reviewed row, clears on background: '+os,async()=>{
 const h=harness();const ui=mountNativeComponent('NativeCatalogueImport.tsx','NativeCatalogueImport',{session:h.session,apiBaseUrl:origin,testApiOrigin:origin,businessId:business,onBack(){}},{
  '../../src/lib/seller/catalogue-import.js':{...C,createCatalogueImport:opts=>C.createCatalogueImport({...opts,request:h.request})},
  '../../src/lib/seller/catalogue-import-copy.js':copy
 },{Platform:{OS:os}});
 await drainNativeTasks();ui.render();ui.input('CSV text',csv);ui.button('Validate rows').props.onPress();ui.render();assert.match(ui.text(),/Pet bowl, large/);assert.equal(h.writes(),0);
 ui.button('Save private draft — Row 1').props.onPress();await drainNativeTasks();await drainNativeTasks();ui.render();assert.match(ui.text(),/Draft verified/);assert.equal(h.writes(),1);
 ui.appState('background');assert.doesNotMatch(ui.text(),/Pet bowl, large/);ui.unmount();h.host.dispose();
});
test('web import is business-gated, private and uses the same controller without raw HTML rendering',()=>{
 const source=readFileSync(new URL('../src/pages/seller/products/import.astro',import.meta.url),'utf8');
 assert.match(source,/sellerCatalogueBusinessIds/);assert.match(source,/private, no-store/);assert.match(source,/getUser\(token\)/);assert.match(source,/createCatalogueImport/);assert.doesNotMatch(source,/innerHTML|localStorage|sessionStorage/);
});
