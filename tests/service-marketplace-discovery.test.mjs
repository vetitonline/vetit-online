import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as search from '../src/lib/services/service-search.js';
import * as client from '../src/lib/services/service-client.js';

const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const business=id(1),category=id(2);
const row=(n,required)=>({id:id(n),business_id:business,title:'Service '+n,description:'',
  categories:{id:category,slug:'vet',name:'Veterinary',moderation_status:'active'},
  businesses:{id:business,display_name:'Synthetic Clinic',is_active:true,archived_at:null,verification_status:'verified'},
  listing_prices:[{amount_minor:25000,currency_code:'INR'}],
  service_offerings:required==='missing'?null:{appointment_required:required,duration_minutes:30,delivery_mode:'on_site',
    provider_locations:{is_public:true,is_active:true,country_code:'IN',city:'Chennai',locality:'Synthetic area',postal_code:'600001',latitude:13.08,longitude:80.27}},
});
const values={categories:[{id:category,slug:'vet',name:'Veterinary',parent_id:null}],markets:{market_status:'active',currency_code:'INR'},
  listings:[row(3,true),row(4,false),row(5,undefined),row(6,'missing')],provider_profiles:[{business_id:business}]};
const compile=(code,fileName,jsx=ts.JsxEmit.React)=> {
  const {outputText,diagnostics=[]}=ts.transpileModule(code,{fileName,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx}});
  assert.deepEqual(diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText,' ')),[]);
  return outputText;
};
function server(mockValues=values){
  const log=[];
  const db={from(table){
    const q={};
    for(const op of ['select','in','eq','is','order','gte','lte','ilike','or','limit'])q[op]=(...args)=>{log.push([table,op,...args]);return q;};
    q.maybeSingle=()=>Promise.resolve({data:mockValues[table],error:null});
    q.then=(resolve,reject)=>Promise.resolve({data:mockValues[table],error:null}).then(resolve,reject);
    return q;
  }};
  const modules={'@supabase/supabase-js':{createClient:()=>db},'../supabase/config':{getSupabasePublicConfig:()=>({url:'https://example.invalid',publishableKey:'synthetic'})},'../services/service-search.js':search};
  const exports={};
  new Function('require','exports',compile(source('src/lib/marketplace/services.ts'),'services.ts'))(key=>{assert.ok(key in modules,key);return modules[key];},exports);
  return{...exports,log};
}
const fixture=required=>({id:id(required===true?3:required===false?4:5),businessId:business,title:required===true?'Consultation':required===false?'Walk-in':'Legacy',
 description:'Synthetic',categorySlug:'vet',categoryName:'Veterinary',mode:'on_site',city:'Chennai',locality:null,pricePaise:25000,currencyCode:'INR',
 durationMinutes:30,providerName:'Synthetic Clinic',providerSlug:business,distanceKm:2,appointmentRequired:required});
test('actual read-only marketplace query projects appointment capability from service offerings for manual and nearby discovery',async()=>{
  const {getPublicServices,log}=server();
  for(const filters of [{city:'Chennai'},{latitude:13.08,longitude:80.27,radiusKm:5}]){
    const result=await getPublicServices(new Request('https://example.invalid/services'),{},filters);
    assert.equal(result.state,'available');
    assert.deepEqual(result.services.map(s=>[s.id,s.appointmentRequired]),[[id(3),true],[id(4),false],[id(5),null]]);
    assert.deepEqual(result.services.map(client.canRequestServiceAppointments),[true,false,false]);
    assert.doesNotMatch(JSON.stringify(result),/latitude|longitude|appointment_required|provider_locations/);
  }
  assert.ok(log.some(([table,op,select])=>table==='listings'&&op==='select'&&/service_offerings!inner\([^)]*appointment_required/.test(select)));
});
const react={Fragment:'Fragment',createElement:(type,props,...children)=>({type,props:props??{},children})};
const flatten=(value,out=[])=>{if(Array.isArray(value))value.forEach(v=>flatten(v,out));else if(value&&typeof value==='object'){out.push(value);flatten(value.children,out);}return out;};
const textOf=value=>Array.isArray(value)?value.map(textOf).join(''):value&&typeof value==='object'?textOf(value.children):typeof value==='string'?value:'';
test('web server-rendered appointment controls use the explicit service capability',()=>{
  const page=source('src/pages/services.astro');
  const fragment=page.match(/\{canRequestServiceAppointments\(service\) \? <>[\s\S]*?serviceAppointmentNotice\(service\)\}<\/span>\}/)?.[0];
  assert.ok(fragment,'Expected actual server-rendered appointment control block');
  const render=new Function('React','canRequestServiceAppointments','serviceAppointmentNotice','service',compile('return <>'+fragment+'</>;','controls.tsx'));
  for(const required of [true,false,null]){
    const service=fixture(required),view=render(react,client.canRequestServiceAppointments,client.serviceAppointmentNotice,service);
    const nodes=flatten(view);
    assert.equal(nodes.some(n=>n.type==='button'),required===true);
    assert.equal(nodes.some(n=>n.type==='a'&&n.props.href==='/appointments?service='+service.id),required===true);
    if(!required)assert.match(textOf(view),/Appointment (not required|options not confirmed)/);
  }
});
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.handlers={};this.dataset={};this.textContent='';}
 addEventListener(event,handler){this.handlers[event]=handler;}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=children;}
 setAttribute(){}
 get all(){return [this,...this.children.flatMap(c=>c.all)];}
}
test('actual browser nearby-search script displays appointment controls only for eligible results',async()=>{
  const elements=Object.fromEntries(['#service-search-form','#service-use-location','#service-location-status','#service-results','#service-radius'].map(key=>[key,new Element(key)]));
  elements['#service-radius'].value='10';
  const document={querySelector:key=>elements[key],createElement:tag=>new Element(tag),addEventListener(){}};
  let positionCallback;
  const navigator={geolocation:{getCurrentPosition:callback=>{positionCallback=callback;}}};
  const window={isSecureContext:true,location:{origin:'https://example.invalid'},addEventListener(){}};
  class FormData{get(key){return {category:'vet',city:'Delhi',locality:'Old area',postalCode:'110001',countryCode:'IN'}[key]??null;}}
  let sent, nearbyResponse={state:'available',services:[fixture(true),fixture(false),fixture(null)],truncated:false};
  const webSource=source('src/pages/services.astro').match(/<script>([\s\S]*?)<\/script>/)[1];
  const modules={'../lib/services/service-client.js':{...client,requestServices:async(args)=>{sent=args;return nearbyResponse;}},
    '../lib/services/service-search.js':search,'../lib/services/appointment-client.js':{}};
  new Function('require','exports','window','document','navigator','FormData',compile(webSource,'browser.ts'))(key=>{assert.ok(key in modules,key);return modules[key];},{},window,document,navigator,FormData);
  elements['#service-use-location'].handlers.click();
  await positionCallback({coords:{latitude:13.08,longitude:80.27}});
  assert.deepEqual(sent.filters,{category:'vet',countryCode:'IN'});
  const cards=elements['#service-results'].all.filter(n=>n.tag==='article');
  assert.equal(cards.length,3);
  for(const [i,card] of cards.entries()){
    assert.equal(card.all.some(n=>n.tag==='button'&&n.dataset.slotServiceId===id(3)),i===0);
    assert.equal(card.all.some(n=>n.tag==='a'&&n.href?.startsWith('/appointments?service=')),i===0);
    assert.ok(card.all.some(n=>n.tag==='a'&&n.href==='/providers/'+business));
    if(i>0)assert.ok(card.all.some(n=>/Appointment (not required|options not confirmed)/.test(n.textContent)));
  }
  nearbyResponse={state:'available',services:[],truncated:true};
  elements['#service-use-location'].handlers.click();
  await positionCallback({coords:{latitude:13.08,longitude:80.27}});
  assert.equal(elements['#service-results'].all.filter(n=>n.tag==='article').length,0);
  assert.ok(elements['#service-results'].all.some(n=>/More matching providers may exist/.test(n.textContent)));
  assert.ok(!elements['#service-results'].all.some(n=>/No verified providers were found/.test(n.textContent)));
});
test('actual shared iOS/Android card markup routes eligible booking in app and only falls back to web when native integration is absent',()=>{
  const app=source('mobile/App.tsx');
  // Parse the entire entry and exercise the actual service card expression with mocked native primitives.
  compile(app,'App.tsx');
  const card=app.match(/serviceResults\.data\?\.services\.map\(\(service\) => \{([\s\S]*?)\n\s*<\/View>; \}\)\}/)?.[1];
  assert.ok(card,'Expected actual native service card');
  const run=new Function('scope',compile('const {React,View,Text,Pressable,NativeServiceBooking,service,availability,nativeModeration,canRequestServiceAppointments,serviceAppointmentNotice,styles,checkAvailability,formatAppointmentAvailability,appointmentTime,language,setBookingService,bookingService,serviceResults,API_BASE_URL,setAccountScreen,setTab,openWeb,setProviderDetail}=scope;'+card+'\n</View>;','card.tsx'));
  let selected=null,checked=null,web=null;
  const render=(service,native=true)=>run({React:react,View:'View',Text:'Text',Pressable:'Pressable',NativeServiceBooking:'NativeServiceBooking',service,
    nativeModeration:native?{session:'verified-session'}:null,availability:{},canRequestServiceAppointments:client.canRequestServiceAppointments,serviceAppointmentNotice:client.serviceAppointmentNotice,styles:{},
    checkAvailability:value=>{checked=value;},language:'en',setBookingService:value=>{selected=value;},bookingService:selected,serviceResults:{loading:false},API_BASE_URL:'https://example.invalid',
    openWeb:value=>{web=value;},setProviderDetail(){},setTab(){},setAccountScreen(){}});
  for(const required of [true,false,null]){
    selected=null;checked=null;web=null;const service=fixture(required);
    const nodes=flatten(render(service));
    const check=nodes.find(n=>n.props.accessibilityLabel?.startsWith('Check appointment availability'));
    const book=nodes.find(n=>n.props.accessibilityLabel?.startsWith('Book appointment in app'));
    assert.equal(Boolean(check),required===true);assert.equal(Boolean(book),required===true);
    assert.equal(nodes.some(n=>n.type==='Pressable'&&textOf(n)==='Appointments and waiting list online'),false);
    if(book){check.props.onPress();assert.equal(checked,service.id);book.props.onPress();assert.equal(selected,service.id);
      const booking=flatten(render(service)).find(n=>n.type==='NativeServiceBooking');
      assert.equal(booking.props.serviceListingId,service.id);assert.equal(booking.props.session,'verified-session');assert.equal(web,null);}
    else assert.match(textOf(render(service)),/Appointment (not required|options not confirmed)/);
  }
  selected=null;
  const fallback=flatten(render(fixture(true),false)).find(n=>n.type==='Pressable'&&textOf(n)==='Appointments and waiting list online');
  assert.ok(fallback);fallback.props.onPress();assert.equal(web,'/appointments?service='+id(3));
});

test('actual marketplace query includes grandchildren and applies public-location bounds before the listing cap',async()=>{
  const child=id(20),leaf=id(21),other=id(22);
  const categories=[...values.categories,{id:child,slug:'diagnostics',name:'Diagnostics',parent_id:category},
    {id:leaf,slug:'imaging',name:'Imaging',parent_id:child},{id:other,slug:'grooming',name:'Grooming',parent_id:null}];
  const listing=(n,cat)=>({...row(n,true),categories:{id:cat,slug:categories.find(c=>c.id===cat).slug,name:'Service category'}});
  const {getPublicServices,log}=server({...values,categories,listings:[listing(30,category),listing(31,child),listing(32,leaf),listing(33,other)]});
  const request=new Request('https://example.invalid/services');
  const nearby=await getPublicServices(request,{},{category:'vet',latitude:13.08,longitude:80.27,radiusKm:10});
  assert.deepEqual(nearby.services.map(s=>s.id),[id(30),id(31),id(32)]);
  assert.ok(log.some(([table,method,key,ids])=>table==='listings'&&method==='in'&&key==='category_id'&&JSON.stringify(ids)===JSON.stringify([category,child,leaf])));
  assert.ok(log.some(([table,method,query])=>table==='listings'&&method==='select'&&query.includes('provider_locations!inner')));
  for(const [key,value] of [['is_public',true],['is_active',true],['country_code','IN']]){
    assert.ok(log.some(([table,method,column,v])=>table==='listings'&&method==='eq'&&column==='service_offerings.provider_locations.'+key&&v===value));
  }
  for(const key of ['latitude','longitude'])for(const method of ['gte','lte']){
    assert.ok(log.some(([table,op,column])=>table==='listings'&&op===method&&column==='service_offerings.provider_locations.'+key));
  }
  assert.ok(log.some(([table,method,column,options])=>table==='listings'&&method==='order'&&column==='valid_from'&&options.referencedTable==='listing_prices'&&options.ascending===false));
  log.length=0;
  const all=await getPublicServices(request,{},{category:'vet'});
  assert.equal(all.services.length,3);
  assert.ok(log.some(([table,method,query])=>table==='listings'&&method==='select'&&query.includes('provider_locations(')&&!query.includes('provider_locations!inner')));
  assert.ok(!log.some(([table,op,column])=>table==='listings'&&['eq','gte','lte'].includes(op)&&column.startsWith('service_offerings.provider_locations.')));
  log.length=0;
  const unknown=await getPublicServices(request,{},{category:'inactive'});
  assert.deepEqual(unknown.services,[]);
  assert.ok(!log.some(([table,op])=>table==='listings'&&op==='gte'));
});

test('manual discovery narrows literal location queries without wildcard injection or breaking alternate scripts',async()=>{
  const {getPublicServices,log}=server();
  const request=new Request('https://example.invalid/services');
  const matches=await getPublicServices(request,{},{city:'Chennai',locality:'Synthetic area',postalCode:'600001'});
  assert.equal(matches.services.length,3);
  for(const [column,pattern] of [['city','%Chennai%'],['locality','%Synthetic area%']])assert.ok(log.some(([table,op,key,value])=>table==='listings'&&op==='ilike'&&key==='service_offerings.provider_locations.'+column&&value===pattern));
  log.length=0;
  await getPublicServices(request,{},{city:'Chennai%_ *',locality:'தமிழ்'});
  assert.ok(!log.some(([table,op])=>table==='listings'&&op==='ilike'));
});
test('large provider candidate sets use bounded verification queries rather than oversized URLs',async()=>{
  const listings=Array.from({length:205},(_,i)=>({...row(i+100,true),business_id:id(i+1000)}));
  const profileRows=listings.map(r=>({business_id:r.business_id}));
  const {getPublicServices,log}=server({...values,listings,provider_profiles:profileRows});
  const result=await getPublicServices(new Request('https://example.invalid/services'),{},{limit:100});
  assert.equal(result.services.length,100);assert.equal(result.truncated,true);
  const queryBatches=log.filter(([table,op,key])=>table==='provider_profiles'&&op==='in'&&key==='business_id');
  assert.deepEqual(queryBatches.map(x=>x[3].length),[100,100,5]);
  assert.equal(new Set(queryBatches.flatMap(x=>x[3])).size,205);
});

test('empty public listing data is a successful unpopulated marketplace, not an unavailable API',async()=>{
 const {getPublicServices}=server({...values,listings:[]});
 const result=await getPublicServices(new Request('https://example.invalid/services'),{},{});
 assert.equal(result.state,'available');assert.equal(result.services.length,0);assert.equal(result.truncated,false);
 assert.ok(result.categories.length>0);
 assert.equal(search.serviceEmptyNotice().title,'No services available yet');
});

test('native clear-service-filters action removes manual and nearby search scope without a location request',()=>{
 const app=source('mobile/App.tsx');
 const line=app.split('\n').find(value=>value.includes('const clearServiceFilters=()=>{'));
 const body=line?.slice(line.indexOf('()=>{')+5,-2);
 assert.ok(body);const calls=[];
 const names=['setServiceCity','setServiceLocality','setServicePostalCode','setServiceCategory','setAppliedServiceLocation','setBookingService','setAvailability'];
 new Function('Keyboard',...names,body)({dismiss:()=>calls.push(['keyboard'])},...names.map(name=>value=>calls.push([name,value])));
 assert.deepEqual(calls,[['keyboard'],['setServiceCity',''],['setServiceLocality',''],['setServicePostalCode',''],['setServiceCategory',''],['setAppliedServiceLocation',{city:'',locality:'',postalCode:''}],['setBookingService',null],['setAvailability',{}]]);
 assert.match(app,/serviceResults\.stage==='idle'/);
 assert.match(app,/onPress=\{clearServiceFilters\}/);
 assert.match(source('src/pages/services.astro'),/Clear service filters/);
});
