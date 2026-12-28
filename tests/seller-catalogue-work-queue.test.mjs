import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {filterSellerProducts} from '../src/lib/seller/workspace.js';
import {createNativeSellerCatalogue,filterNativeSellerCatalogue} from '../mobile/src/seller-catalogue.js';
import {sellerCatalogueCopy} from '../src/lib/seller/catalogue-copy.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const uuid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const user=uuid(1),a=uuid(2),b=uuid(3),category=uuid(4),animal=uuid(5);
const rows=[
 {id:uuid(10),business_id:a,moderation_status:'draft',title:'Dog feed'},
 {id:uuid(11),business_id:a,moderation_status:'rejected',title:'Cat feed'},
 {id:uuid(12),business_id:a,moderation_status:'submitted',title:'Dog feed review'},
 {id:uuid(13),business_id:a,moderation_status:'published',title:'Dog feed public'},
 {id:uuid(14),business_id:b,moderation_status:'draft',title:'Dog feed B'},
 {id:uuid(15),business_id:a,moderation_status:'unknown',title:'Dog feed unknown'}
];
const products=rows.map(r=>({id:r.id,businessId:r.business_id,status:r.moderation_status,updatedAt:'2026-12-28T09:00:00Z',revision:'1',editable:['draft','rejected'].includes(r.moderation_status),imageCount:0,fields:{title:r.title,description:'Synthetic',category_id:category,base_amount_minor:'499',species_ids:[animal],variant_sku:[],variant_name:[],variant_value:[],variant_amount_minor:[]}}));
const categories=[{id:category,label:'Feed',species:[animal]}];
test('web and native use the same work queue without confusing rejected, submitted, published or unknown states',()=>{
 for(const [filters,expected] of [
  [{status:'needs-work'},[10,11,14]],
  [{status:'needs-work',business:a},[10,11]],
  [{status:'needs-work',business:a,query:'DOG'},[10]],
  [{status:'submitted',business:a},[12]],
  [{status:'needs-work',business:uuid(99)},[]]
 ]){
  assert.deepEqual(filterSellerProducts(rows,filters).map(r=>r.id),expected.map(uuid));
  assert.deepEqual(filterNativeSellerCatalogue(products,categories,filters).map(r=>r.id),expected.map(uuid));
 }
});
test('actual native catalogue queue filters loaded products and counts within selected business/search without sending mutations',async()=>{
 const listeners=new Set(),session={snapshot:()=>({userId:user}),getSession:async()=>({userId:user,accessToken:'synthetic'}),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};
 let writes=0;
 const ui=mountNativeComponent('NativeSellerCatalogue.tsx','NativeSellerCatalogue',{session,apiBaseUrl:'http://localhost:4321',testApiOrigin:'http://localhost:4321',language:'en'},{
 './seller-catalogue.js':{filterNativeSellerCatalogue,createNativeSellerCatalogue:opts=>createNativeSellerCatalogue({...opts,request:async input=>{if(input.command)writes++;return{businesses:[{id:a,name:'Shop A'},{id:b,name:'Shop B'}],animals:[{id:animal,label:'Dog'}],categories,products};}})},
 '../../src/lib/seller/catalogue-copy.js':{sellerCatalogueCopy}
 });
 try{
  await drainNativeTasks();ui.render();
  assert.ok(ui.button('Drafts and changes requested (3)'));
  ui.button('Shop A').props.onPress();ui.render();
  assert.ok(ui.button('Drafts and changes requested (2)'));
  ui.button('Drafts and changes requested (2)').props.onPress();ui.render();
  assert.ok(ui.button('Edit draft: Cat feed'));assert.equal(ui.button('Manage photos online: Dog feed review'),undefined);
  ui.input(sellerCatalogueCopy('en').search,'DOG');
  assert.ok(ui.button('✓ Drafts and changes requested (1)'));
  assert.equal(ui.button('Edit draft: Cat feed'),undefined);
  ui.button('Awaiting review (1)').props.onPress();ui.render();
  assert.ok(ui.button('Manage photos online: Dog feed review'));assert.equal(writes,0);
 }finally{ui.unmount();}
});
test('web work queue links preserve search and business filters and are read-only',()=>{
 const source=readFileSync(new URL('../src/pages/seller/index.astro',import.meta.url),'utf8');
 assert.match(source,/new URLSearchParams\(\{\.\.\.filters,status\}\)/);
 assert.match(source,/catalogueFilterLink\('needs-work'\)/);
 assert.match(source,/catalogueFilterLink\('submitted'\)/);
 assert.match(source,/value="needs-work"/);
 assert.match(source,/not indicate launch approval or stock availability/);
});
