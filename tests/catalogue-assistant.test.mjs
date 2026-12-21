import test from 'node:test';
import assert from 'node:assert/strict';
import {INDIAN_LANGUAGE_CODES} from '../src/lib/i18n/locales.js';
import {normalizeAssistantRequest,normalizeAssistantSuggestion,assistantCatalogueDestination} from '../src/lib/ai/catalogue-assistant.js';
import {createCatalogueAssistant} from '../src/lib/ai/catalogue-assistant.server.js';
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
