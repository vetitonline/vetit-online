import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as contract from '../src/lib/seller/provider-service-photos.js';
import * as server from '../src/lib/seller/provider-service-photos.server.js';
import * as security from '../src/lib/api/request-security.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
const id=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),business=id(2),listing=id(3),objectId=id(4),imageId=id(5),other=id(6),origin='https://test.example.invalid';
const revision='a'.repeat(64),reserved='b'.repeat(64),uploaded='c'.repeat(64);
const details={businessId:business,listingId:listing,objectId,expectedRevision:revision,contentType:'image/png'};
const path=contract.servicePhotoPath(details);
const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X6l8AAAAASUVORK5CYII=','base64'));
const receipt={apiVersion:1,listingId:listing,imageId,uploaded:true};
function fixture({owner=true,status='draft',failUpload=false,wrongReceipt=false}={}){
 let images=[],rev=revision,failNext=failUpload;const calls=[];
 const state=()=>({listingId:listing,title:'Private grooming',status,revision:status==='draft'?rev:null,images:structuredClone(images)});
 const client={
  from(name){const data=name==='business_memberships'?(owner?[{profile_id:actor,business_id:business,member_role:'owner',membership_status:'active'}]:[]):[{id:business,display_name:'Synthetic provider',business_type:'company',verification_status:'pending',is_active:true,archived_at:null,country_code:'IN'}];const q={};for(const key of ['select','eq','limit'])q[key]=()=>q;q.then=(r,j)=>Promise.resolve({data,count:data.length}).then(r,j);q.maybeSingle=async()=>({data:data[0]});return q;},
  async rpc(name,args){calls.push({name,args});
   assert.equal(args.p_business,business);assert.equal(args.p_listing,listing);
   if(name==='read_provider_service_photos_v1')return {data:[state()]};
   assert.equal(name,'reserve_provider_service_photo_v1');assert.equal(args.p_revision,rev);assert.equal(args.p_extension,'png');assert.equal(args.p_object,objectId);
   if(!images.length){images.push({id:imageId,path,visibility:'visible',uploaded:false});rev=reserved;}
   return {data:{apiVersion:1,listingId:listing,imageId,path:wrongReceipt?'foreign/path.png':path}};
  },
  storage:{from(bucket){assert.equal(bucket,'listing-images');return{async upload(p,bytes,opts){calls.push({name:'upload'});assert.equal(p,path);assert.deepEqual(bytes,png);assert.deepEqual(opts,{contentType:'image/png',upsert:false});if(failNext){failNext=false;return{error:{message:'network failure'}};}images[0].uploaded=true;rev=uploaded;return{data:{path}};}};}}
 };
 return{client,calls,state};
}
test('signature and body validation reject incorrect MIME, unsupported formats and oversized streams',async()=>{
 assert.equal(contract.hasServicePhotoSignature(png,'image/png'),true);
 for(const mime of ['image/jpeg','image/webp','image/avif','image/svg+xml'])assert.equal(contract.hasServicePhotoSignature(png,mime),false);
 assert.equal(contract.hasServicePhotoSignature(png.slice(0,20),'image/png'),false);
 assert.equal(contract.hasServicePhotoSignature(new Uint8Array(contract.MAX_SERVICE_PHOTO_BYTES+1),'image/png'),false);
 assert.deepEqual(await contract.readServicePhotoBytes(new Request(origin,{method:'POST',body:png})),png);
 await assert.rejects(contract.readServicePhotoBytes(new Request(origin,{method:'POST',body:new Uint8Array(contract.MAX_SERVICE_PHOTO_BYTES+1)})),e=>e.status===413);
 await assert.rejects(contract.readServicePhotoBytes(new Request(origin,{method:'POST',headers:{'content-length':'999999999'},body:png})),e=>e.status===413);
 assert.throws(()=>contract.normalizeServicePhotoUpload({...details,contentType:'image/svg+xml'}));
 assert.throws(()=>contract.normalizeServicePhotoUpload({...details,objectId:'../../file'}));
});
test('photo status and public-facing summary are canonical, bounded and do not leak object paths',()=>{
 const item={id:imageId,path,visibility:'visible',uploaded:false};
 const [state]=contract.projectServicePhotoStates([{listingId:listing,title:'Private grooming',status:'draft',revision,images:[item]}],business);
 assert.equal(state.images[0].retryable,true);
 assert.deepEqual(contract.summarizeServicePhotos(state),{reserved:1,uploaded:0,pending:1,canUpload:true});
 assert.throws(()=>contract.projectServicePhotoStates([{...state,images:[{...item,path:path.replace(business,other)}]}],business));
 assert.throws(()=>contract.projectServicePhotoSummary({reserved:1,uploaded:2,pending:0,canUpload:true}));
 assert.throws(()=>contract.projectServicePhotoReceipt({...receipt,listingId:other},details));
});
test('private photo reservation, upload and verified readback; no stale writes or overwrite',async()=>{
 const f=fixture();assert.deepEqual(await server.uploadProviderServicePhoto(f.client,actor,details,png),receipt);
 assert.equal(f.state().images[0].uploaded,true);
 await assert.rejects(server.uploadProviderServicePhoto(f.client,actor,details,png),e=>e.status===409);
 await assert.rejects(server.uploadProviderServicePhoto(f.client,actor,{...details,expectedRevision:uploaded},png),e=>e.status===409);
 assert.equal(f.calls.filter(c=>c.name==='upload').length,1);
});
test('lost upload remains a pending slot and a fresh read permits exactly that reservation to resume',async()=>{
 const f=fixture({failUpload:true});
 await assert.rejects(server.uploadProviderServicePhoto(f.client,actor,details,png),e=>e.status===503);
 const w=await server.loadProviderPhotoWorkspace(f.client,actor,listing);
 assert.equal(w.state.images[0].retryable,true);assert.equal(w.state.revision,reserved);
 await assert.rejects(server.uploadProviderServicePhoto(f.client,actor,details,png),e=>e.status===409);
 assert.deepEqual(await server.uploadProviderServicePhoto(f.client,actor,{...details,expectedRevision:w.state.revision},png),receipt);
 assert.equal(f.state().images.length,1);
});
test('no unauthorized, non-draft, foreign-business, forged receipt or unsupported write reaches storage',async()=>{
 for(const [options,value,bytes] of [[{owner:false},details,png],[{status:'submitted'},details,png],[{wrongReceipt:true},details,png],[{}, {...details,businessId:other},png],[{},details,png.slice(0,8)]]){
  const f=fixture(options);await assert.rejects(server.uploadProviderServicePhoto(f.client,actor,value,bytes));assert.equal(f.calls.filter(c=>c.name==='upload').length,0);
 }
});
test('actual route checks same-origin cookie session, actor, body, exact URL and private response; native gateway denies binary upload',async()=>{
 const f=fixture();let state='authenticated';
 const source=readFileSync(new URL('../src/pages/api/seller/service-photo.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,exp={};
 const mods={'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>state==='authenticated'?{state,user:{id:actor},supabase:f.client}:{state}},'../../../lib/api/request-security.js':security,'../../../lib/seller/provider-service-photos.js':contract,'../../../lib/seller/provider-service-photos.server.js':server};
 new Function('require','exports',compiled)(n=>mods[n],exp);
 const endpoint='/api/seller/service-photo';
 const req=(headers={},body=png,url=endpoint)=>new Request(origin+url,{method:'POST',headers:{origin,'content-type':'image/png','x-vetit-expected-user':actor,'x-vetit-business':business,'x-vetit-listing':listing,'x-vetit-revision':revision,'x-vetit-object':objectId,...headers},body});
 const call=request=>exp.POST({request,cookies:{}});
 assert.equal(nativeTestApiRejection(req({authorization:'Bearer synthetic.header.signature'}))?.status,404);
 assert.equal((await call(req({origin:'https://evil.invalid'}))).status,403);
 assert.equal((await call(req({authorization:'Bearer synthetic.header.signature'}))).status,403);
 assert.equal((await call(req({},png,endpoint+'?user='+other))).status,400);
 assert.equal((await call(req({'content-type':'image/svg+xml'}))).status,415);
 assert.equal((await call(req({'x-vetit-expected-user':other}))).status,401);
 assert.equal((await call(req({'content-length':'99999999'}))).status,413);
 state='unauthenticated';assert.equal((await call(req())).status,401);state='authenticated';assert.equal(f.calls.length,0);
 const response=await call(req());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.deepEqual((await response.json()).data,receipt);
});
test('actual web script requires explicit review and locks duplicate/uncertain submissions until fresh read',async()=>{
 const source=readFileSync(new URL('../src/pages/seller/service-photos.astro',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source.match(/<script>([\s\S]+?)<\/script>/)[1],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const success of [true,false]){
  const handlers={},elements={};for(const key of ['fields','review','summary','status','confirm','edit','refresh'])elements[key]={hidden:true,disabled:false,textContent:'',focus(){},addEventListener(event,fn){handlers[key+':'+event]=fn;}};
  const file=new File([png],'photo.png',{type:'image/png'}),slot={value:'new',selectedOptions:[{dataset:{}}]},photo={files:[file]};
  const form={dataset:{actor,business,listing,revision},querySelector(s){if(s==='[name=slot]')return slot;if(s==='[name=photo]')return photo;return elements[s.slice(6,-1)];},addEventListener(event,fn){handlers[event]=fn;}};
  let writes=0;
  const request=async(url,init)=>{writes++;assert.equal(url,'/api/seller/service-photo');assert.equal(init.body,file);assert.equal(init.headers['x-vetit-object'],objectId);assert.equal(init.credentials,'same-origin');if(!success)throw Error('lost');return Response.json({apiVersion:1,data:receipt});};
  new Function('require','exports','document','window','fetch','crypto',compiled)(()=>contract,{}, {querySelector:()=>form},{setTimeout,clearTimeout},request,{randomUUID:()=>objectId});
  await handlers['confirm:click']();assert.equal(writes,0);
  handlers.submit({preventDefault(){}});assert.equal(elements.review.hidden,false);assert.equal(writes,0);
  await Promise.all([handlers['confirm:click'](),handlers['confirm:click']()]);assert.equal(writes,1);
  assert.equal(elements.refresh.hidden,false);assert.match(elements.status.textContent,success?/upload confirmed/i:/not confirmed/i);
  handlers.submit({preventDefault(){}});await handlers['confirm:click']();assert.equal(writes,1);
 }
});
