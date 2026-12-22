import test from 'node:test';
import assert from 'node:assert/strict';
import {INDIAN_LANGUAGE_CODES} from '../src/lib/i18n/locales.js';
import {normalizeAssistantRequest,normalizeAssistantSuggestion,assistantCatalogueDestination} from '../src/lib/ai/catalogue-assistant.js';
import {createCatalogueAssistant} from '../src/lib/ai/catalogue-assistant.server.js';
import {createCatalogueAssistantHttpHandler} from '../src/lib/ai/catalogue-assistant-http.server.js';
import {createAssistantPreview,assistantPreviewLines,assistantLanguages} from '../src/lib/ai/catalogue-assistant-preview.js';
import {requestCatalogueSuggestion} from '../src/lib/ai/catalogue-assistant-client.js';
import {createPostgresTestCatalogueQuota} from '../src/lib/ai/catalogue-quota-postgres.server.js';
import {createOpenAICatalogueProvider} from '../src/lib/ai/openai-catalogue-provider.server.js';

const taxonomy={state:'available',animals:[{id:'dog-id',slug:'dogs',label:'Dogs'},{id:'cattle-id',slug:'cattle',label:'Cattle'}],
  categories:[{id:'food-id',slug:'dog-food',label:'Dog food',parentId:null,species:['dog-id']},{id:'feed-id',slug:'cattle-feed',label:'Cattle feed',parentId:null,species:['cattle-id']}]};
const input={query:'மாட்டுத் தீவனம் 500 ரூபாய்க்குள்',language:'ta',consent:true};
const suggestion={intent:'catalogue',query:'feed',animal:'cattle',category:'cattle-feed',minPriceMinor:null,maxPriceMinor:50000,sort:'newest'};
const unsupported={intent:'unsupported',query:'',animal:null,category:null,minPriceMinor:null,maxPriceMinor:null,sort:'newest'};
const options={enabled:true,authorizeUse:async()=>true};
const completion=value=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(value)}]}]});

test('accepts established India language registry, including Tamil, and requires explicit consent',()=>{
  for(const language of INDIAN_LANGUAGE_CODES)assert.equal(normalizeAssistantRequest({...input,language}).language,language);
  for(const invalid of [{...input,consent:false},{...input,language:'xx'},{...input,profileId:'secret'},{...input,query:'a@example.test'},{...input,query:'x'.repeat(241)}])
    assert.throws(()=>normalizeAssistantRequest(invalid));
});
test('AI suggestion yields matching web and iOS/Android catalogue filters, with no automatic action',()=>{
  const toParams=url=>new URL(url,'https://fixture.test').searchParams.toString();
  for(const platform of ['web','ios','android']){
    const result=assistantCatalogueDestination(suggestion,taxonomy,{baseUrl:platform==='web'?'':'https://fixture.test'});
    assert.equal(result.filters.maxPriceRupees,500);
    assert.equal(toParams(result.webPath),toParams(result.apiUrl));
    assert.equal(result.filters.animal,'cattle');
    assert.equal(result.filters.category,'cattle-feed');
  }
  assert.equal(assistantCatalogueDestination(unsupported,taxonomy),null);
});
test('model output cannot invent taxonomy, combine incompatible species, add actions, links or invalid price ranges',()=>{
  for(const invalid of [
    {...suggestion,animal:'dragons'},{...suggestion,category:'dog-food'},{...suggestion,category:'invented'},
    {...suggestion,maxPriceMinor:-1},{...suggestion,minPriceMinor:60000},{...suggestion,maxPriceMinor:1.5},
    {...suggestion,query:'https://example.test'},{...suggestion,checkout:true},{...suggestion,query:'',animal:null,category:null},
    {...unsupported,query:'treatment'}, {...suggestion,animal:['cattle']},
  ])assert.throws(()=>normalizeAssistantSuggestion(invalid,taxonomy));
});
test('disabled, unauthorized, missing quota gate and unavailable taxonomy never invoke AI',async()=>{
  let calls=0;const provider={suggest:async()=>{calls++;return suggestion;}};
  for(const config of [{provider},{enabled:true,provider},{...options,provider,authorizeUse:async()=>false}]){
    assert.equal((await createCatalogueAssistant(config)(input,taxonomy)).state,'unavailable');
  }
  assert.equal((await createCatalogueAssistant({...options,provider})(input,{...taxonomy,state:'error'})).state,'unavailable');
  assert.equal(calls,0);
});
test('authorized provider receives public taxonomy only and handles unsupported, malformed and timeout results',async()=>{
  let payload;
  const run=createCatalogueAssistant({...options,provider:{suggest:async value=>{payload=value;return suggestion;}}});
  const result=await run(input,taxonomy);
  assert.deepEqual(result,{apiVersion:1,state:'suggested',suggestion});
  assert.deepEqual(Object.keys(payload).sort(),['language','query','taxonomy']);
  assert.equal(JSON.stringify(payload).includes('cattle-id'),false);
  for(const [answer,state] of [[unsupported,'unsupported'],[{...suggestion,price:1},'unavailable']]){
    assert.equal((await createCatalogueAssistant({...options,provider:{suggest:async()=>answer}})(input,taxonomy)).state,state);
  }
  let signal;
  const stalled=createCatalogueAssistant({...options,timeoutMs:10,provider:{suggest:(_,{signal:s})=>{signal=s;return new Promise(()=>{});}}});
  assert.equal((await stalled(input,taxonomy)).state,'unavailable');assert.equal(signal.aborted,true);
});
test('OpenAI adapter uses structured schema, no tools or storage, fixed destination and explicit configuration',async()=>{
  let called=0;
  const provider=createOpenAICatalogueProvider({apiKey:'synthetic-not-a-key',model:'explicit-test-model',fetchImpl:async(url,request)=>{
    called++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(request.redirect,'error');
    assert.equal(request.headers.authorization,'Bearer synthetic-not-a-key');
    const body=JSON.parse(request.body);assert.equal(body.store,false);assert.equal(body.max_output_tokens,400);
    assert.equal(body.text.format.strict,true);assert.equal(body.text.format.schema.additionalProperties,false);
    assert.equal(body.tools,undefined);
    return completion(suggestion);
  }});
  assert.equal(called,0);
  assert.deepEqual(await createCatalogueAssistant({...options,provider})(input,taxonomy),{apiVersion:1,state:'suggested',suggestion});
  assert.equal(called,1);
  assert.throws(()=>createOpenAICatalogueProvider({apiKey:'synthetic'}));
});
test('provider failure, refusal, incomplete and oversized response fail closed without exposing diagnostics',async()=>{
  const cases=[
    ()=>new Response('SECRET_DIAGNOSTIC',{status:429}),
    ()=>Response.json({status:'incomplete',output:[]}),
    ()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'refusal',refusal:'SECRET_DIAGNOSTIC'}]}]}),
    ()=>new Response('x'.repeat(66000)),
    ()=>completion({...suggestion,category:'invented'}),
  ];
  for(const reply of cases){
    const provider=createOpenAICatalogueProvider({apiKey:'synthetic-key',model:'synthetic-model',fetchImpl:async()=>reply()});
    const result=await createCatalogueAssistant({...options,provider})(input,taxonomy);
    assert.deepEqual(result,{apiVersion:1,state:'unavailable',suggestion:null});
  }
});


test('a stalled quota gate cannot trigger a late paid call after timeout',async()=>{
  let allow,calls=0;
  const assistant=createCatalogueAssistant({enabled:true,timeoutMs:10,authorizeUse:()=>new Promise(resolve=>{allow=resolve;}),
    provider:{suggest:async()=>{calls++;return suggestion;}}});
  assert.equal((await assistant(input,taxonomy)).state,'unavailable');
  allow(true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,0);
});


const userId='10000000-0000-4000-8000-000000000001', origin='http://localhost:4321';
const auth=async()=>({state:'authenticated',user:{id:userId}});
function endpoint(options={}){
 return createCatalogueAssistantHttpHandler({enabled:true,authenticate:auth,readTaxonomy:async()=>taxonomy,authorizeUse:async()=>true,provider:{suggest:async()=>suggestion},...options});
}
const invoke=(handler,body=input,headers={'content-type':'application/json',origin})=>handler({request:new Request(origin+'/api/catalog/assistant',{method:'POST',headers,body:JSON.stringify(body)}),cookies:{}});
test('HTTP disabled, cross-origin, anonymous and missing consent never invoke provider or quota',async()=>{
 let calls=0;const dependencies={authorizeUse:async()=>{calls++;return true;},provider:{suggest:async()=>{calls++;return suggestion;}}};
 assert.equal((await invoke(endpoint({...dependencies,enabled:false}))).status,503);
 assert.equal((await invoke(endpoint(dependencies),input,{'content-type':'application/json',origin:'https://foreign.test'})).status,403);
 assert.equal((await invoke(endpoint(dependencies),input,{'content-type':'application/json'})).status,403);
 assert.equal((await invoke(endpoint({...dependencies,authenticate:async()=>({state:'unauthenticated'})}))).status,401);
 assert.equal((await invoke(endpoint(dependencies),{...input,consent:false})).status,400);
 assert.equal((await invoke(endpoint(dependencies),{...input,query:'x'.repeat(3000)})).status,413);
 assert.equal(calls,0);
});
test('HTTP binds verified identity only to durable gate and strips all private metadata from provider and response',async()=>{
 let gate,model;
 const handler=endpoint({authorizeUse:async args=>{gate=args;return true;},provider:{suggest:async args=>{model=args;return suggestion;}}});
 const response=await invoke(handler);
 assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);
 assert.equal(gate.userId,userId);assert.equal(JSON.stringify(model).includes(userId),false);
 assert.deepEqual(await response.json(),{apiVersion:1,state:'suggested',suggestion});
 const denied=await invoke(endpoint({authorizeUse:async()=>false,provider:{suggest:async()=>{throw Error('must not call');}}}));
 assert.equal(denied.status,503);
});
test('web, iOS and Android client request consented preview only through exact API and validate current taxonomy',async()=>{
 for(const platform of ['web','ios','android']){
  const handler=endpoint();
  const fetchImpl=async(url,request)=>{
   assert.equal(url,origin+'/api/catalog/assistant');
   assert.equal(request.credentials,platform==='web'?'same-origin':'omit');
   assert.equal(request.redirect,'error');
   const headers=new Headers(request.headers);
   if(platform==='web')headers.set('origin',origin);
   return handler({request:new Request(url,{...request,headers}),cookies:{}});
  };
  const result=await requestCatalogueSuggestion({...input,language:'ja'},{taxonomy,baseUrl:origin,...(platform==='web'?{}:{testApiOrigin:origin,accessToken:'synthetic-token'}),fetchImpl});
  assert.equal(result.state,'suggested');assert.equal(result.destination.filters.category,'cattle-feed');
  assert.equal(result.destination.filters.maxPriceRupees,500);
 }
 let calls=0;await assert.rejects(()=>requestCatalogueSuggestion(input,{taxonomy,baseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online',accessToken:'token',fetchImpl:async()=>{calls++;}}));assert.equal(calls,0);
 const bad=await requestCatalogueSuggestion(input,{taxonomy,baseUrl:origin,fetchImpl:async()=>Response.json({apiVersion:1,state:'suggested',suggestion:{...suggestion,category:'invented'}})});
 assert.equal(bad.state,'unavailable');
});
test('quota adapter fails closed for wrong DB, missing receipt, lost acknowledgement or cancellation',async()=>{
 const signal=new AbortController().signal;
 let count=0;const pool={query:async()=>{count++;return {rows:[{name:'production',address:'127.0.0.1'}]};}};
 assert.equal(await createPostgresTestCatalogueQuota({pool,enabled:true,databaseMode:'disposable-test'})({userId,signal}),false);assert.equal(count,1);
 for(const result of [null,{rows:[{admitted:false}]},{rows:[{admitted:'true'}]},Error('lost acknowledgement')]){
  let n=0;const db={query:async()=>{if(n++===0)return{rows:[{name:'vetit_payment_inbox_scratch',address:'127.0.0.1'}]};if(result instanceof Error)throw result;return result;}};
  assert.equal(await createPostgresTestCatalogueQuota({pool:db,enabled:true,databaseMode:'disposable-test'})({userId,signal}),false);
 }
});
test('client disconnect during quota reservation cannot initiate later paid provider call',async()=>{
 const abort=new AbortController();let release,calls=0;
 const handler=endpoint({authorizeUse:()=>new Promise(resolve=>{release=resolve;}),provider:{suggest:async()=>{calls++;return suggestion;}}});
 const pending=handler({request:new Request(origin+'/api/catalog/assistant',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(input),signal:abort.signal}),cookies:{}});
 while(!release)await new Promise(resolve=>setImmediate(resolve));
 abort.abort();release(true);
 assert.equal((await pending).status,503);assert.equal(calls,0);
});


test('expected user header cannot switch verified AI quota ownership',async()=>{
 let calls=0;const handler=endpoint({authorizeUse:async()=>{calls++;return true;}});
 const response=await invoke(handler,input,{'content-type':'application/json',origin,'x-vetit-expected-user':'10000000-0000-4000-8000-000000000002'});
 assert.equal(response.status,401);assert.equal(calls,0);
});
test('preview requires consent and independent confirmation; global language and all filters are retained',async()=>{
 const states=[],applied=[],reads=[];const destination=assistantCatalogueDestination(suggestion,taxonomy);
 const host=createAssistantPreview({getIdentity:async()=>({userId}),read:async(input,options)=>{reads.push({input,options});return {state:'suggested',destination};},render:s=>states.push(s),onApply:d=>applied.push(d)});
 await host.submit({...input,consent:false});assert.equal(states.at(-1).phase,'invalid');assert.equal(reads.length,0);
 await host.submit({...input,language:'zh-Hant-TW'});assert.equal(states.at(-1).phase,'preview');assert.equal(applied.length,0);
 assert.ok(assistantPreviewLines(destination,taxonomy).includes('Maximum: ₹500'));
 assert.ok(assistantLanguages.some(l=>l.code==='ta'));assert.ok(assistantLanguages.some(l=>l.code==='ja'));
 await host.apply();assert.equal(applied.length,1);assert.equal(applied[0].filters.category,'cattle-feed');
 await host.apply();assert.equal(applied.length,1);host.dispose();
});
test('clear, edit, timeout or account switch makes the previous suggestion unactionable',async()=>{
 let account=userId,finish,started;const states=[],applied=[];
 const destination=assistantCatalogueDestination(suggestion,taxonomy);
 const host=createAssistantPreview({getIdentity:async()=>({userId:account}),read:()=>new Promise(resolve=>{finish=resolve;started();}),render:s=>states.push(s),onApply:d=>applied.push(d)});
 let ready=new Promise(resolve=>{started=resolve;});let pending=host.submit(input);await ready;host.clear();finish({state:'suggested',destination});await pending;
 assert.equal(states.at(-1).phase,'idle');await host.apply();assert.equal(applied.length,0);
 ready=new Promise(resolve=>{started=resolve;});pending=host.submit(input);await ready;finish({state:'suggested',destination});await pending;
 account='10000000-0000-4000-8000-000000000002';await host.apply();assert.equal(states.at(-1).phase,'signin');assert.equal(applied.length,0);
 host.dispose();
 const stalled=createAssistantPreview({getIdentity:async()=>({userId}),read:()=>new Promise(()=>{}),render:s=>states.push(s),onApply:d=>applied.push(d),timeoutMs:10});
 await stalled.submit(input);assert.equal(states.at(-1).phase,'unavailable');stalled.dispose();
});
