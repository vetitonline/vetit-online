import test from 'node:test';
import assert from 'node:assert/strict';
import {requestSellerCatalogue} from '../src/lib/seller/catalogue-client.js';
import {createNativeSellerCatalogue} from '../mobile/src/seller-catalogue.js';
const id=n=>`abcdef00-0000-4000-8000-${String(n).padStart(12,'0')}`;
const user=id(1),business=id(2),listing=id(3),category=id(4),animal=id(5);
const origin='http://localhost:4321',auth={userId:user,accessToken:'synthetic-token'};
const fields=()=>({title:'Synthetic feed',description:'Synthetic details',category_id:category,base_amount_minor:'499',species_ids:[animal],variant_sku:[],variant_name:[],variant_value:[],variant_amount_minor:[]});
const data=()=>({businesses:[{id:business,name:'Synthetic seller'}],animals:[{id:animal,label:'Dog'}],categories:[{id:category,label:'Feed',species:[animal]}],products:[{id:listing,businessId:business,status:'draft',updatedAt:'2026-12-21T09:00:00Z',revision:'1',editable:true,imageCount:0,fields:fields()}]});
const command=()=>({action:'save',businessId:business,listingId:listing,expectedRevision:'1',fields:{...fields(),description:'Changed details'}});
const session=()=>({snapshot:()=>auth,getSession:async()=>auth,subscribe:()=>()=>{}});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return{promise,resolve};};
test('seller transport rejects invalid origins, redirects and private network diagnostics without retrying',async()=>{
 for(const baseUrl of ['','not an origin','https://user:secret@vetit.example','https://vetit.example/path']){
  await assert.rejects(requestSellerCatalogue({baseUrl,fetchImpl:()=>assert.fail('Unexpected network call')}),{status:400});
 }
 for(const accessToken of [undefined,'synthetic-token']){
  let calls=0,reads=0;
  await assert.rejects(requestSellerCatalogue({baseUrl:origin,accessToken,command:command(),fetchImpl:async(_url,init)=>{
   calls++;assert.equal(init.redirect,'error');assert.equal(init.credentials,accessToken?'omit':'same-origin');
   return{ok:true,redirected:true,json:async()=>{reads++;return{};}};
  }}),{status:503});
  assert.equal(calls,1);assert.equal(reads,0);
 }
 let calls=0;await assert.rejects(requestSellerCatalogue({baseUrl:origin,command:command(),fetchImpl:async()=>{calls++;throw Error('private network diagnostics');}}),error=>error.status===503&&!error.message.includes('private'));
 assert.equal(calls,1);
});
test('native catalogue rejects duplicate identities in any list instead of displaying ambiguous drafts',async()=>{
 for(const key of ['businesses','animals','categories','products']){
  const value=data();value[key].push({...value[key][0],id:value[key][0].id.toUpperCase()});
  const views=[];const host=createNativeSellerCatalogue({session:session(),apiBaseUrl:origin,testApiOrigin:origin,render:v=>views.push(v),renderAction:()=>{},request:async()=>value});
  await host.load();assert.equal(views.at(-1).phase,'error');assert.equal(host.prepare(command()),false);host.dispose();
 }
});
test('seller dispatch rechecks latest catalogue permission, revision, and taxonomy after authentication',async()=>{
 for(const change of ['permission','revision','taxonomy']){
  const gate=deferred(),s=session(),actions=[];let wait=false,value=data(),writes=0;
  s.getSession=async()=>{if(wait){wait=false;return gate.promise;}return auth;};
  const host=createNativeSellerCatalogue({session:s,apiBaseUrl:origin,testApiOrigin:origin,render:()=>{},renderAction:a=>actions.push(a),request:async options=>{
   if(options.command){writes++;return{listingId:listing,revision:'2'};}return value;
  }});
  await host.load();assert.equal(host.prepare(command()),true);
  wait=true;const pending=host.confirm();
  value=change==='permission'?{...value,businesses:[],products:[]}:change==='revision'?{...value,products:[{...value.products[0],revision:'2'}]}:{...value,animals:[]};
  await host.load();gate.resolve(auth);await pending;
  assert.equal(writes,0);assert.equal(actions.at(-1).phase,'rejected');host.dispose();
 }
});
test('unchanged authorized seller edit still sends exactly once and verifies refreshed contents',async()=>{
 const actions=[];let value=data(),writes=0;
 const host=createNativeSellerCatalogue({session:session(),apiBaseUrl:origin,testApiOrigin:origin,render:()=>{},renderAction:a=>actions.push(a),request:async options=>{
  if(options.command){writes++;value={...value,products:[{...value.products[0],revision:'2',fields:options.command.fields}]};return{listingId:listing,revision:'2'};}return value;
 }});
 await host.load();assert.equal(host.prepare(command()),true);const pending=host.confirm();assert.equal(host.confirm(),pending);await pending;
 assert.equal(writes,1);assert.equal(actions.at(-1).phase,'success');host.dispose();
});
