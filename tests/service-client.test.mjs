import test from 'node:test';
import assert from 'node:assert/strict';
import { requestServices, ServiceClientError, canRequestServiceAppointments, serviceAppointmentNotice } from '../src/lib/services/service-client.js';

const responseBody = { apiVersion: 1, state: 'available', services: [], categories: [], truncated: false };

test('shared service client uses GET for city and postcode discovery and encodes an API base URL', async () => {
  let captured;
  const result = await requestServices({
    baseUrl: 'https://vetit.example', filters: { city: 'Pune', postalCode: '411 001' },
    fetchImpl: async (url, init) => { captured = { url, init }; return new Response(JSON.stringify(responseBody)); },
  });
  assert.equal(result.state, 'available');
  assert.equal(captured.init.method, 'GET');
  assert.match(captured.url, /^https:\/\/vetit\.example\/api\/services\?/);
  assert.match(captured.url, /postalCode=411\+001/);
});

test('shared service client sends permission-based coordinates in a POST body, not the URL', async () => {
  let captured;
  await requestServices({
    baseUrl: 'https://vetit.example', filters: { city: 'Pune' }, location: { latitude: 18.5, longitude: 73.9, radiusKm: 10 },
    fetchImpl: async (url, init) => { captured = { url, init }; return new Response(JSON.stringify(responseBody)); },
  });
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.url, 'https://vetit.example/api/services');
  assert.equal(JSON.parse(captured.init.body).latitude, 18.5);
  assert.equal(captured.init.headers['content-type'], 'application/json');
});

test('shared service client rejects invalid API origins, malformed responses and network errors safely', async () => {
  await assert.rejects(() => requestServices({ baseUrl: 'https://user:password@vetit.example' }), ServiceClientError);
  await assert.rejects(() => requestServices({ fetchImpl: async () => new Response('{bad') }), ServiceClientError);
  await assert.rejects(() => requestServices({ fetchImpl: async () => { throw new Error('network'); } }), ServiceClientError);
});

test('web and mobile discovery reject null service/category entries through the shared error contract',async()=>{
  for(const body of [ {...responseBody,services:[null]}, {...responseBody,categories:[null]}, {...responseBody,categories:[{}]} ]) {
    await assert.rejects(()=>requestServices({fetchImpl:async()=>new Response(JSON.stringify(body))}),error=>error instanceof ServiceClientError && /unsupported response/.test(error.message));
  }
  const categories=[{slug:'grooming',name:'Grooming',parentSlug:null,requiresProfessionalVerification:false,requiresLegalReview:false}];
  const result=await requestServices({fetchImpl:async()=>new Response(JSON.stringify({...responseBody,categories}))});assert.deepEqual(result.categories,categories);
});


const service={id:'10000000-0000-4000-8000-000000000001',businessId:'synthetic-business',title:'Synthetic grooming',description:'Fixture',
  categorySlug:'grooming',categoryName:'Grooming',mode:null,city:'Pune',locality:null,pricePaise:50000,currencyCode:'INR',
  durationMinutes:30,appointmentRequired:true,providerName:'Fixture provider',providerSlug:null,distanceKm:2};
test('coordinate requests are private public-data reads and unexpected private fields are never forwarded',async()=>{
  const result=await requestServices({baseUrl:'https://vetit.example',location:{latitude:18.5,longitude:73.9,radiusKm:10},
    fetchImpl:async(url,init)=>{
      assert.equal(url,'https://vetit.example/api/services');assert.equal(init.method,'POST');
      assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');
      return Response.json({...responseBody,services:[{...service,privateAddress:'DO_NOT_LEAK',latitude:18.5,longitude:73.9}],customerId:'DO_NOT_LEAK'});
    }});
  assert.deepEqual(result.services,[service]);assert.equal(JSON.stringify(result).includes('DO_NOT_LEAK'),false);
});
test('service clients reject redirected responses, invalid prices, out-of-radius distances and oversized lists',async()=>{
  for(const invalid of [{...service,distanceKm:null},{...service,distanceKm:-1},{...service,distanceKm:11},{...service,pricePaise:-1},{...service,durationMinutes:0},{...service,description:{private:'DO_NOT_LEAK'}}]){
    await assert.rejects(()=>requestServices({baseUrl:'https://vetit.example',location:{latitude:18.5,longitude:73.9,radiusKm:10},
      fetchImpl:async()=>Response.json({...responseBody,services:[invalid]})}),/unsupported response/);
  }
  await assert.rejects(()=>requestServices({filters:{limit:1},fetchImpl:async()=>Response.json({...responseBody,services:[{...service,distanceKm:null},{...service,distanceKm:null}]})}),/unsupported response/);
  await assert.rejects(()=>requestServices({fetchImpl:async()=>({redirected:true,status:200,ok:true})}),/temporarily unavailable/);
  for(const baseUrl of ['https://vetit.example/other','https://vetit.example/?q=1','https://vetit.example/#fragment']){
    await assert.rejects(()=>requestServices({baseUrl,fetchImpl:async()=>{throw Error('unexpected network');}}),/origin/);
  }
});

test('explicit appointment capability survives manual and nearby discovery; legacy omissions cannot enable booking',async()=>{
  const booked={...service,distanceKm:null};
  const walkIn={...booked,id:'10000000-0000-4000-8000-000000000002',appointmentRequired:false};
  const legacy={...booked,id:'10000000-0000-4000-8000-000000000003'};delete legacy.appointmentRequired;
  for(const location of [null,{latitude:18.5,longitude:73.9,radiusKm:10}]){
    const r=await requestServices({location,fetchImpl:async()=>Response.json({...responseBody,services:[booked,walkIn,legacy].map(s=>({...s,distanceKm:location?2:null}))})});
    assert.deepEqual(r.services.map(s=>s.appointmentRequired),[true,false,null]);
    assert.deepEqual(r.services.map(canRequestServiceAppointments),[true,false,false]);
    assert.equal(serviceAppointmentNotice(r.services[1]),'Appointment not required');
    assert.equal(serviceAppointmentNotice(r.services[2]),'Appointment options not confirmed');
  }
  assert.equal(canRequestServiceAppointments({...booked,id:'not-a-listing'}),false);
  for(const appointmentRequired of ['true',1,{}])await assert.rejects(()=>requestServices({fetchImpl:async()=>Response.json({...responseBody,services:[{...booked,appointmentRequired}]})}),/unsupported response/);
});
