import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as reviewContract from '../src/lib/seller/provider-service-review.js';
import * as contract from '../src/lib/seller/provider-services.js';
import * as server from '../src/lib/seller/provider-services.server.js';
import * as security from '../src/lib/api/request-security.js';
import * as jsonBody from '../src/lib/api/json-body.js';
import {requestProviderServices} from '../src/lib/seller/provider-services-client.js';
import {createNativeProviderServices} from '../mobile/src/provider-services.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),other=id(2),business=id(3),location=id(4),category=id(5),dog=id(6),cat=id(7),listing=id(8),origin='https://test.example.invalid',token='synthetic.header.signature';
const details={businessId:business,title:'Dog grooming',description:'Brush and wash',categoryId:category,speciesIds:[dog],amountMinor:125050,durationMinutes:30,locationId:location,deliveryMode:'at_provider'};
const owner={id:business,displayName:'Synthetic business',businessType:'company',verificationStatus:'pending'};
const ready={state:'ready',business:owner,locations:[{id:location,label:'Pune'}],categories:[{id:category,label:'Grooming',speciesIds:[dog]}],animals:[{id:dog,label:'Dogs'},{id:cat,label:'Cats'}],services:[]};
const receipt={apiVersion:1,...details,listingId:listing,status:'draft',appointmentRequired:true,outcome:'created'};
const revision='a'.repeat(64),nextRevision='b'.repeat(64);
const snapshot={listingId:listing,revision,details};
const editDetails={...details,title:'Updated grooming',amountMinor:140050,durationMinutes:45};
const editRequest={listingId:listing,expectedRevision:revision,details:editDetails};
const editReceipt={apiVersion:1,listingId:listing,revision:nextRevision,details:editDetails,status:'draft',outcome:'updated'};
const photoSummary={reserved:0,uploaded:0,pending:0,canUpload:true};
const makeReview=(title=details.title,opts={})=>({listingId:listing,title,status:'draft',revision:'d'.repeat(64),blockers:['SELLER_NOT_VERIFIED','IMAGES_REQUIRED'],canSubmit:false,canResume:false,caseId:null,caseState:null,caseVersion:null,caseCurrent:false,caseReasons:[],correction:'',...opts});
const existing={...ready,services:[{id:listing,title:details.title,status:'draft',photos:photoSummary,review:makeReview(),edit:snapshot}]};
const updated={...ready,services:[{id:listing,title:editDetails.title,status:'draft',photos:photoSummary,review:makeReview(editDetails.title),edit:{listingId:listing,revision:nextRevision,details:editDetails}}]};
function database({membership=true,profile=true,market=true,badReceipt=false,suspended=false,foreign=false,reviewReady=false,corrections=false,badReviewReceipt=false}={}){
 let saved=reviewReady||corrections,edited=false,reviewState=corrections?'corrections':'draft';const calls=[];
 const review=()=>makeReview(edited?editDetails.title:details.title,reviewState==='submitted'?{status:'submitted',revision:null,blockers:[],caseId:id(50),caseState:'pending',caseVersion:1,caseCurrent:true}:reviewState==='corrections'?{status:'rejected',revision:'e'.repeat(64),blockers:[],canResume:true,caseId:id(50),caseState:'corrections',caseVersion:2,caseCurrent:true,correction:'Correct details'}:reviewState==='resumed'?{revision:'f'.repeat(64),blockers:[],canSubmit:true,caseId:id(50),caseState:'corrections',caseVersion:2,correction:'Correct details'}:reviewReady?{blockers:[],canSubmit:true}:{});
 const rows=name=>{
  switch(name){
   case 'business_memberships':return membership?[{profile_id:actor,business_id:business,member_role:'owner',membership_status:'active'}]:[];
   case 'businesses':return[{id:business,display_name:owner.displayName,business_type:'company',verification_status:reviewReady||corrections?'verified':'pending',is_active:true,archived_at:null,country_code:'IN'}];
   case 'provider_profiles':return profile?[{business_id:business,provider_type:'groomer',biography:'',credential_verification_status:'pending',published_status:suspended?'suspended':'draft'}]:[];
   case 'provider_locations':return profile?[{id:location,business_id:business,address_line1:'PRIVATE ADDRESS',city:'Pune',country_code:'IN',timezone:'Asia/Kolkata',latitude:null,longitude:null,is_active:true,is_public:false}]:[];
   case 'categories':return [{id:category,name:'Grooming',kind:'service',moderation_status:'active'}];
   case 'animal_species':return [{id:dog,display_name:'Dogs',is_active:true},{id:cat,display_name:'Cats',is_active:true}];
   case 'category_species':return [{category_id:category,species_id:dog}];
   case 'markets':return market?[{country_code:'IN',currency_code:'INR',market_status:'active'}]:[];
   case 'listings':return saved?[{id:listing,business_id:foreign?other:business,kind:'service',title:edited?editDetails.title:details.title,moderation_status:review().status,archived_at:null,private:'DO_NOT_RETURN'}]:[];
   default:throw Error(name);
  }
 };
 return {calls,client:{from(name){const q={};for(const op of ['select','eq','in','is','order','limit'])q[op]=(...args)=>{calls.push({name,op,args});return q;};q.then=(r,j)=>Promise.resolve({data:rows(name),count:rows(name).length,error:null}).then(r,j);q.maybeSingle=async()=>({data:rows(name)[0]??null,error:null});return q;},
 async rpc(name,args){calls.push({name,args});if(name==='moderation_status')return{data:{case:null,events:[]}};if(name==='read_provider_service_reviews_v1')return{data:saved?[review()]:[]};if(name==='change_provider_service_review_v1'){assert.equal(args.p_listing,listing);assert.equal(args.p_revision,review().revision);reviewState=args.p_action==='submit_review'?'submitted':'resumed';return{data:{apiVersion:1,action:args.p_action,businessId:business,review:badReviewReceipt?{...review(),listingId:other}:review()}};}if(name==='read_provider_service_drafts_v1')return {data:saved&&review().status==='draft'?[edited?updated.services[0].edit:snapshot]:[]};if(name==='read_provider_service_photos_v1')return{data:saved?[{listingId:listing,title:edited?editDetails.title:details.title,status:review().status,revision:review().status==='draft'?(edited?nextRevision:revision):null,images:[]}]:[]};if(name==='edit_provider_service_draft_v1'){assert.equal(args.p_revision,revision);assert.equal(args.p_listing,listing);assert.equal(args.p_price,editDetails.amountMinor);edited=true;return {data:editReceipt};}assert.equal(name,'create_provider_service_draft_v1');assert.equal(args.p_price,details.amountMinor);saved=true;return{data:badReceipt?{...receipt,status:'published'}:receipt};}}};
}
test('strict input, decimal INR conversion, dynamic taxonomy and receipt verification',()=>{
 assert.equal(contract.rupeesToMinor('1250.50'),125050);assert.equal(contract.rupeesToMinor('0.01'),1);assert.equal(contract.rupeesToMinor('999999.99'),99999999);
 for(const price of ['0','-1','1e5','1.001','1000000','Infinity','1,000'])assert.throws(()=>contract.rupeesToMinor(price));
 assert.deepEqual(contract.validateServiceSelection(details,ready),details);
 for(const input of [{...details,businessId:other},{...details,locationId:other},{...details,speciesIds:[cat]},{...details,speciesIds:[dog,dog]},{...details,durationMinutes:0},{...details,deliveryMode:'unknown'},{...details,status:'published'},{...details,amountMinor:Infinity}])assert.throws(()=>contract.validateServiceSelection(input,ready));
 assert.deepEqual(contract.projectServiceDraftReceipt(receipt,details),receipt);
 for(const value of [{...receipt,status:'published'},{...receipt,amountMinor:1},{...receipt,appointmentRequired:false},{...receipt,locationId:other}])assert.throws(()=>contract.projectServiceDraftReceipt(value,details));
});
test('read and create are sole-owner scoped, no private address, exact receipt and verified draft readback',async()=>{
 const f=database();assert.deepEqual(await server.loadProviderServices(f.client,actor),ready);assert.deepEqual(await server.createProviderService(f.client,actor,details),receipt);assert.deepEqual(await server.loadProviderServices(f.client,actor),existing);
 assert.deepEqual(await server.editProviderService(f.client,actor,editRequest),editReceipt);assert.deepEqual(await server.loadProviderServices(f.client,actor),updated);
 await assert.rejects(server.editProviderService(f.client,actor,editRequest),e=>e.status===409);
 for(const opts of [{membership:false},{profile:false},{market:false},{suspended:true}]){const g=database(opts);await assert.rejects(server.createProviderService(g.client,actor,details));assert.equal(g.calls.filter(x=>x.name==='create_provider_service_draft_v1').length,0);}
 for(const opts of [{badReceipt:true},{foreign:true}])await assert.rejects(server.createProviderService(database(opts).client,actor,details));
});
function routes(f,auth){
 const source=readFileSync(new URL('../src/pages/api/seller/provider-services.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mods={'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>auth.value==='authenticated'?{state:auth.value,user:{id:actor},supabase:f.client}:{state:auth.value}},'../../../lib/api/request-security.js':security,'../../../lib/api/json-body.js':jsonBody,'../../../lib/seller/provider-services.server.js':server,'../../../lib/seller/provider-service-review.js':reviewContract};
 const exp={};new Function('require','exports',compiled)(n=>{assert.ok(n in mods,n);return mods[n];},exp);return exp;
}
const endpoint='/api/seller/provider-services';
const request=(method='GET',body,headers={},path=endpoint)=>new Request(origin+path,{method,headers:{authorization:'Bearer '+token,...(['POST','PATCH'].includes(method)?{'content-type':'application/json'}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
test('actual route and native Test gateway enforce identity, origins, exact path, bounded JSON and no-store',async()=>{
 const f=database(),auth={value:'unauthenticated'},r=routes(f,auth),ctx=request=>({request,cookies:{}});
 assert.equal((await r.GET(ctx(request()))).status,401);auth.value='authenticated';
 for(const method of ['GET','POST','PATCH']){
  assert.equal(nativeTestApiRejection(request(method)),undefined);
  assert.equal(nativeTestApiRejection(new Request(origin+endpoint,{method}))?.status,401);
  assert.equal(nativeTestApiRejection(request(method,undefined,{},endpoint+'?user='+other))?.status,400);
  assert.equal((await r[method](ctx(request(method,method==='PATCH'?editRequest:method==='POST'?details:undefined,{'x-vetit-expected-user':other})))).status,401);
 }
 assert.equal((await r.POST(ctx(request('POST',details,{'sec-fetch-site':'cross-site'})))).status,403);
 assert.equal((await r.POST(ctx(request('POST',{...details,description:'x'.repeat(17000)})))).status,413);
 assert.equal((await r.POST(ctx(request('POST',{...details,status:'published'})))).status,400);assert.equal(f.calls.length,0);
 const read=await r.GET(ctx(request()));assert.equal(read.headers.get('cache-control'),'private, no-store');assert.deepEqual((await read.json()).data,ready);
 const write=await r.POST(ctx(request('POST',details)));assert.deepEqual((await write.json()).data,receipt);
 const edit=await r.PATCH(ctx(request('PATCH',editRequest)));assert.deepEqual((await edit.json()).data,editReceipt);
 assert.equal((await r.PATCH(ctx(request('PATCH',editRequest)))).status,409);
});
function session(){let userId=actor;const listeners=new Set();return{snapshot:()=>userId?{userId}:null,getSession:async()=>({userId,accessToken:token}),subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},change(v){userId=v;for(const f of listeners)f(v?{userId:v}:null);}};}
test('native uncertain write recovers by read only; switch account invalidates late result',async()=>{
 const s=session(),states=[];let writes=0,committed=false;
 const c=createNativeProviderServices({session:s,apiBaseUrl:origin,testApiOrigin:origin,render:v=>states.push(v),request:async args=>{if(!args.details)return committed?existing:ready;writes++;committed=true;throw Error('lost receipt');}});
 await c.load();assert.equal(c.prepare(details),true);await Promise.all([c.confirm(),c.confirm()]);assert.equal(writes,1);assert.equal(states.at(-1).phase,'uncertain');await c.confirm();await c.load();assert.equal(writes,1);assert.deepEqual(states.at(-1).data,existing);c.dispose();
 let resolve;const d=createNativeProviderServices({session:s,apiBaseUrl:origin,testApiOrigin:origin,render:v=>states.push(v),request:async args=>args.details?new Promise(r=>resolve=r):ready});
 await d.load();d.prepare(details);const pending=d.confirm();await drainNativeTasks();s.change(other);resolve(receipt);await pending;assert.equal(states.at(-1).data,null);d.dispose();
});
for(const os of ['ios','android'])test('actual '+os+' service draft uses dynamic category, species, location and review with one authenticated write',async()=>{
 const s=session(),f=database(),r=routes(f,{value:'authenticated'});
 const fetchImpl=async(url,init)=>{assert.equal(url,origin+endpoint);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.headers['x-vetit-expected-user'],actor);const req=new Request(url,init);return nativeTestApiRejection(req)??r[req.method]({request:req,cookies:{}});};
 const photoHandoffs=[];const ui=mountNativeComponent('NativeProviderServices.tsx','NativeProviderServices',{session:s,apiBaseUrl:origin,testApiOrigin:origin,language:'en',onPhotos:id=>photoHandoffs.push(id)},{'./provider-services.js':{createNativeProviderServices:opts=>createNativeProviderServices({...opts,request:args=>requestProviderServices({...args,fetchImpl})})},'../../src/lib/seller/provider-services.js':contract,'../../src/lib/seller/provider-service-review.js':reviewContract},{Platform:{OS:os}});
 const settle=async()=>{for(let i=0;i<4;i++){await new Promise(r=>setImmediate(r));await drainNativeTasks();ui.render();}};
 try{
  await settle();ui.input('Service name',details.title);ui.input('Description (optional)',details.description);ui.input('Price (INR ₹)','1250.50');ui.input('Duration (minutes)','30');
  ui.button('Grooming').props.onPress();ui.render();assert.equal(ui.button('Cats'),undefined);ui.button('Dogs').props.onPress();ui.render();ui.button('Pune').props.onPress();ui.render();
  ui.button('Review service draft').props.onPress();ui.render();assert.match(ui.text(),/Check service draft/);assert.match(ui.text(),/1250.50/);assert.equal(f.calls.filter(x=>x.name==='create_provider_service_draft_v1').length,0);
  const confirm=ui.button('Confirm private service draft');confirm.props.onPress();confirm.props.onPress();await settle();
  assert.match(ui.text(),/Private service draft confirmed/);assert.equal(f.calls.filter(x=>x.name==='create_provider_service_draft_v1').length,1);assert.deepEqual(ui.openedLinks,[]);assert.deepEqual(photoHandoffs,[]);assert.match(ui.text(),/0\/5 photos uploaded/);ui.input('Service name','Unsaved');ui.button('Manage photos online: '+details.title).props.onPress();ui.render();assert.deepEqual(photoHandoffs,[]);assert.match(ui.text(),/Save or discard your service draft/);ui.button('Discard unsaved details').props.onPress();ui.render();ui.button('Manage photos online: '+details.title).props.onPress();assert.deepEqual(photoHandoffs,[listing]);
  ui.appState('background');assert.doesNotMatch(ui.text(),/Dog grooming/);
 }finally{ui.unmount();}
});
test('web actual script filters species and requires review; duplicate and uncertain writes lock until refresh',async()=>{
 const source=readFileSync(new URL('../src/pages/seller/services.astro',import.meta.url),'utf8');
 assert.match(source,/Cache-Control','private, no-store/);assert.match(source,/authenticateApiRequest/);
 const compiled=ts.transpileModule(source.match(/<script>([\s\S]+?)<\/script>/)[1],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const success of [true,false]){
  const handlers={},elements={};for(const key of ['fields','review','summary','status','confirm','edit','refresh'])elements[key]={hidden:true,disabled:false,textContent:'',focus(){},addEventListener(event,fn){handlers[key+':'+event]=fn;}};
  const categoryChoice={value:category,selectedOptions:[{dataset:{species:JSON.stringify([dog])},textContent:'Grooming'}],addEventListener(event,fn){handlers[event]=fn;}};
  const labels=[dog,cat].map((id,i)=>{const input={value:id,checked:i===0,disabled:false};return{dataset:{animal:id},textContent:i===0?'Dogs':'Cats',hidden:false,input,querySelector:()=>input};});
  const form={dataset:{business,actor},querySelector:key=>key==='[name=categoryId]'?categoryChoice:key==='[name=locationId]'?{selectedOptions:[{textContent:'Pune'}]}:elements[key.slice(6,-1)],querySelectorAll:()=>labels,addEventListener(event,fn){handlers[event]=fn;}};
  class MockFormData{get(key){return key==='rupees'?'1250.50':details[key];}getAll(){return [dog];}}
  let writes=0;const fetchImpl=async(url,options)=>{writes++;assert.equal(url,endpoint);assert.deepEqual(JSON.parse(options.body),details);return new Response(JSON.stringify({apiVersion:1,data:success?receipt:{...receipt,status:'published'}}));};
  const navigation={};const browser={setTimeout,clearTimeout,addEventListener:(name,fn)=>navigation[name]=fn,removeEventListener:(name,fn)=>{if(navigation[name]===fn)delete navigation[name];}};
  new Function('require','exports','document','FormData','window','fetch',compiled)(()=>contract,{}, {querySelector:()=>form},MockFormData,browser,fetchImpl);
  assert.equal(navigation.beforeunload,undefined);handlers.input();let prevented=false;const event={preventDefault(){prevented=true;},returnValue:null};navigation.beforeunload(event);assert.equal(prevented,true);assert.equal(event.returnValue,'');
  assert.equal(labels[1].hidden,true);assert.equal(labels[1].input.disabled,true);
  handlers.submit({preventDefault(){}});assert.equal(writes,0);assert.match(elements.summary.textContent,/1250.50/);assert.equal(elements.review.hidden,false);
  await Promise.all([handlers['confirm:click'](),handlers['confirm:click']()]);assert.equal(writes,1);assert.match(elements.status.textContent,success?/Private service draft confirmed/:/Refresh and check/);assert.equal(elements.refresh.hidden,false);assert.equal(Boolean(navigation.beforeunload),!success);await handlers['confirm:click']();assert.equal(writes,1);
 }
});
test('edit contract rejects stale, wrong target and changed receipt, allows explicit no-op',()=>{
 assert.deepEqual(contract.validateProviderServiceRequest(editRequest,existing),editRequest);
 for(const bad of [{...editRequest,expectedRevision:'c'.repeat(64)},{...editRequest,listingId:other},{...editRequest,details:{...editDetails,locationId:other}}])assert.throws(()=>contract.validateProviderServiceRequest(bad,existing));
 assert.deepEqual(contract.projectServiceEditReceipt(editReceipt,editRequest),editReceipt);
 for(const bad of [{...editReceipt,revision},{...editReceipt,status:'published'},{...editReceipt,listingId:other},{...editReceipt,details:{...editDetails,amountMinor:1}}])assert.throws(()=>contract.projectServiceEditReceipt(bad,editRequest));
 assert.deepEqual(contract.projectServiceEditReceipt({...snapshot,apiVersion:1,status:'draft',outcome:'unchanged'},{listingId:listing,expectedRevision:revision,details}).outcome,'unchanged');
});
for(const os of ['ios','android'])test('actual '+os+' edits the existing private service with its revision and does not create another',async()=>{
 const s=session(),f=database(),r=routes(f,{value:'authenticated'});await server.createProviderService(f.client,actor,details);
 const fetchImpl=async(url,init)=>{assert.equal(url,origin+endpoint);const req=new Request(url,init);return nativeTestApiRejection(req)??r[req.method]({request:req,cookies:{}});};
 const ui=mountNativeComponent('NativeProviderServices.tsx','NativeProviderServices',{session:s,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'./provider-services.js':{createNativeProviderServices:opts=>createNativeProviderServices({...opts,request:args=>requestProviderServices({...args,fetchImpl})})},'../../src/lib/seller/provider-services.js':contract,'../../src/lib/seller/provider-service-review.js':reviewContract},{Platform:{OS:os}});
 const settle=async()=>{for(let i=0;i<4;i++){await new Promise(r=>setImmediate(r));await drainNativeTasks();ui.render();}};
 try{
  await settle();ui.button('Edit Dog grooming').props.onPress();ui.render();
  assert.equal(ui.nodes().find(n=>n.type==='TextInput'&&n.props.accessibilityLabel==='Price (INR ₹)').props.value,'1250.50');
  ui.input('Service name',editDetails.title);ui.input('Price (INR ₹)','1400.50');ui.input('Duration (minutes)','45');
  ui.button('Review service draft').props.onPress();ui.render();assert.match(ui.text(),/1400.50/);assert.equal(f.calls.filter(x=>x.name==='edit_provider_service_draft_v1').length,0);
  const confirm=ui.button('Confirm private service draft');confirm.props.onPress();confirm.props.onPress();await settle();
  assert.match(ui.text(),/Private service draft confirmed/);assert.match(ui.text(),/Updated grooming/);assert.equal(f.calls.filter(x=>x.name==='edit_provider_service_draft_v1').length,1);assert.equal(f.calls.filter(x=>x.name==='create_provider_service_draft_v1').length,1);
 }finally{ui.unmount();}
});
test('web actual edit script uses the rendered revision, PATCH only after review and locks on stale conflict',async()=>{
 const source=readFileSync(new URL('../src/pages/seller/services.astro',import.meta.url),'utf8');assert.match(source,/selectedDraft\?\.revision/);
 const compiled=ts.transpileModule(source.match(/<script>([\s\S]+?)<\/script>/)[1],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const success of [true,false]){
  const handlers={},elements={};for(const key of ['fields','review','summary','status','confirm','edit','refresh'])elements[key]={hidden:true,disabled:false,textContent:'',focus(){},addEventListener(event,fn){handlers[key+':'+event]=fn;}};
  const categoryChoice={value:category,selectedOptions:[{dataset:{species:JSON.stringify([dog])},textContent:'Grooming'}],addEventListener(event,fn){handlers[event]=fn;}};
  const labels=[dog,cat].map((id,i)=>{const input={value:id,checked:i===0,disabled:false};return{dataset:{animal:id},textContent:i===0?'Dogs':'Cats',hidden:false,input,querySelector:()=>input};});
  const form={dataset:{business,actor,listing,revision},querySelector:key=>key==='[name=categoryId]'?categoryChoice:key==='[name=locationId]'?{selectedOptions:[{textContent:'Pune'}]}:elements[key.slice(6,-1)],querySelectorAll:()=>labels,addEventListener(event,fn){handlers[event]=fn;}};
  class MockFormData{get(key){return key==='rupees'?'1400.50':editDetails[key];}getAll(){return [dog];}}
  let writes=0;const fetchImpl=async(url,options)=>{writes++;assert.equal(url,endpoint);assert.equal(options.method,'PATCH');assert.deepEqual(JSON.parse(options.body),editRequest);return success?new Response(JSON.stringify({apiVersion:1,data:editReceipt})):new Response('{}',{status:409});};
  const navigation={};const browser={setTimeout,clearTimeout,addEventListener:(name,fn)=>navigation[name]=fn,removeEventListener:(name,fn)=>{if(navigation[name]===fn)delete navigation[name];}};
  new Function('require','exports','document','FormData','window','fetch',compiled)(()=>contract,{}, {querySelector:()=>form},MockFormData,browser,fetchImpl);
  assert.equal(navigation.beforeunload,undefined);handlers.input();let prevented=false;const event={preventDefault(){prevented=true;},returnValue:null};navigation.beforeunload(event);assert.equal(prevented,true);assert.equal(event.returnValue,'');
  handlers.submit({preventDefault(){}});assert.equal(writes,0);assert.match(elements.summary.textContent,/1400.50/);
  await Promise.all([handlers['confirm:click'](),handlers['confirm:click']()]);assert.equal(writes,1);assert.match(elements.status.textContent,success?/Private service draft confirmed/:/Refresh and check/);assert.equal(elements.refresh.hidden,false);assert.equal(Boolean(navigation.beforeunload),!success);
 }
});

test('review command strictly validates target, actor, revision, blockers, current case and receipt',async()=>{
 const f=database({reviewReady:true}),w=await server.loadProviderServices(f.client,actor),command={action:'submit_review',businessId:business,listingId:listing,expectedRevision:w.services[0].review.revision};
 for(const bad of [{...command,businessId:other},{...command,listingId:other},{...command,expectedRevision:revision},{...command,action:'approve'},{...command,caseState:'approved'}])await assert.rejects(server.changeProviderServiceReview(f.client,actor,bad));
 const r=routes(f,{value:'authenticated'}),ctx=request=>({request,cookies:{}});
 assert.equal((await r.POST(ctx(request('POST',command)))).status,403);
 assert.equal((await r.PATCH(ctx(request('PATCH',command,{'x-vetit-expected-user':actor})))).status,403);
 assert.equal((await r.POST(ctx(request('POST',command,{'x-vetit-expected-user':other})))).status,401);
 const response=await r.POST(ctx(request('POST',command,{'x-vetit-expected-user':actor})));assert.equal(response.status,200);
 const receipt=(await response.json()).data;assert.equal(receipt.review.status,'submitted');assert.equal(receipt.review.caseState,'pending');assert.equal(receipt.review.canSubmit,false);assert.equal(f.calls.filter(c=>c.name==='change_provider_service_review_v1').length,1);
 await assert.rejects(server.changeProviderServiceReview(f.client,actor,command));
 const g=database({corrections:true}),returned=await server.loadProviderServices(g.client,actor),resume={...command,action:'resume_corrections',expectedRevision:returned.services[0].review.revision};
 const after=await server.changeProviderServiceReview(g.client,actor,resume);assert.equal(after.review.status,'draft');assert.equal(after.review.caseCurrent,false);assert.equal(after.review.correction,'Correct details');
 const h=database({reviewReady:true,badReviewReceipt:true});await assert.rejects(server.changeProviderServiceReview(h.client,actor,command));
 const blocked=database();await server.createProviderService(blocked.client,actor,details);await assert.rejects(server.changeProviderServiceReview(blocked.client,actor,command),e=>e.status===422);
});
for(const os of ['ios','android'])for(const correction of [false,true])test('actual '+os+' explicitly confirms '+(correction?'correction reopening':'service submission')+' in-app and reads back the result',async()=>{
 const s=session(),f=database(correction?{corrections:true}:{reviewReady:true}),r=routes(f,{value:'authenticated'});
 const fetchImpl=async(url,init)=>{const req=new Request(url,init);return nativeTestApiRejection(req)??r[req.method]({request:req,cookies:{}});};
 const ui=mountNativeComponent('NativeProviderServices.tsx','NativeProviderServices',{session:s,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'./provider-services.js':{createNativeProviderServices:opts=>createNativeProviderServices({...opts,request:args=>requestProviderServices({...args,fetchImpl})})},'../../src/lib/seller/provider-services.js':contract,'../../src/lib/seller/provider-service-review.js':reviewContract},{Platform:{OS:os}});
 const settle=async()=>{for(let i=0;i<4;i++){await new Promise(r=>setImmediate(r));await drainNativeTasks();ui.render();}};
 try{await settle();const button=correction?'Resume corrections: Dog grooming':'Submit for review: Dog grooming';ui.input('Service name','Unsaved details');ui.button(button).props.onPress();ui.render();assert.match(ui.text(),/Save or discard/);ui.button('Discard unsaved details').props.onPress();ui.render();
 ui.button(button).props.onPress();ui.render();assert.equal(f.calls.filter(c=>c.name==='change_provider_service_review_v1').length,0);
 const confirm=ui.button('Confirm review action');confirm.props.onPress();confirm.props.onPress();await settle();assert.equal(f.calls.filter(c=>c.name==='change_provider_service_review_v1').length,1);
 assert.match(ui.text(),correction?/Private correction draft reopened/:/Service submitted for review. Not published/);assert.deepEqual(ui.openedLinks,[]);
 }finally{ui.unmount();}
});
test('actual browser service review requires checked consent, exact actor and revision, duplicate prevention and fresh status',async()=>{
 const source=readFileSync(new URL('../src/pages/seller/service-review.astro',import.meta.url),'utf8'),compiled=ts.transpileModule(source.match(/<script>([\s\S]+?)<\/script>/)[1],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const success of [true,false]){
  const handlers={},elements={};for(const s of ['[name=confirm]','button[type=submit]','[data-status]','[data-refresh]'])elements[s]={checked:false,hidden:true,disabled:false,textContent:'',focus(){}};
  const command={action:'submit_review',businessId:business,listingId:listing,expectedRevision:'d'.repeat(64)};
  const form={dataset:{actor,business,listing,revision:command.expectedRevision,action:command.action},querySelector:s=>elements[s],addEventListener(e,fn){handlers[e]=fn;}};
  const receipt={apiVersion:1,action:command.action,businessId:business,review:makeReview(details.title,{status:'submitted',revision:null,blockers:[],caseId:id(50),caseState:'pending',caseVersion:1,caseCurrent:true})};
  let writes=0;const fetchImpl=async(url,opts)=>{writes++;assert.equal(url,endpoint);assert.equal(opts.headers['x-vetit-expected-user'],actor);assert.deepEqual(JSON.parse(opts.body),command);if(!success)throw Error('lost');return Response.json({apiVersion:1,data:receipt});};
  new Function('require','exports','document','window','fetch',compiled)(()=>reviewContract,{}, {querySelector:()=>form},{setTimeout,clearTimeout},fetchImpl);
  await handlers.submit({preventDefault(){}});assert.equal(writes,0);elements['[name=confirm]'].checked=true;
  await Promise.all([handlers.submit({preventDefault(){}}),handlers.submit({preventDefault(){}})]);assert.equal(writes,1);assert.equal(elements['[data-refresh]'].hidden,false);assert.match(elements['[data-status]'].textContent,success?/Submitted for review/:/not confirmed/);
 }
});

for(const os of ['ios','android'])test('actual '+os+' preserves unsaved provider draft when switching listings or manually refreshing',async()=>{
 const s=session();let reads=0,writes=0;
 const ui=mountNativeComponent('NativeProviderServices.tsx','NativeProviderServices',{session:s,apiBaseUrl:origin,testApiOrigin:origin,language:'en'},{'./provider-services.js':{createNativeProviderServices:opts=>createNativeProviderServices({...opts,request:async args=>{if(args.details){writes++;throw Error('unexpected write');}reads++;return existing;}})},'../../src/lib/seller/provider-services.js':contract,'../../src/lib/seller/provider-service-review.js':reviewContract},{Platform:{OS:os}});
 const settle=async()=>{await drainNativeTasks();ui.render();};
 const title=()=>ui.nodes().find(n=>n.type==='TextInput'&&n.props.accessibilityLabel==='Service name').props.value;
 const press=label=>{const b=ui.button(label);assert.ok(b,label);b.props.onPress();ui.render();};
 try{
  await settle();assert.equal(reads,1);ui.input('Service name','Unsaved appointment service');
  press('Edit Dog grooming');assert.equal(title(),'Unsaved appointment service');assert.match(ui.text(),/Save or discard/);
  press('Refresh service listings');assert.equal(title(),'Unsaved appointment service');assert.equal(reads,1);
  press('Discard unsaved details');press('Edit Dog grooming');assert.equal(title(),'Dog grooming');
  press('✓ Grooming');assert.ok(ui.button('✓ Dogs'));
  ui.input('Service name','Unsaved revised service');press('Edit Dog grooming');assert.equal(title(),'Unsaved revised service');
  press('Cancel draft editing');press('Refresh service listings');await settle();assert.equal(reads,2);assert.equal(writes,0);
  ui.appState('background');assert.doesNotMatch(ui.text(),/Unsaved revised service/);
 }finally{ui.unmount();}
});
