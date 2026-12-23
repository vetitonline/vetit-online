import test from 'node:test';
import assert from 'node:assert/strict';
import {createMobileModerationClient} from '../mobile/src/moderation-client.ts';
const id='10000000-0000-4000-8000-000000000001';
test('native adapter requires explicit Test configuration and a session',()=>{
 assert.throws(()=>createMobileModerationClient({apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}));
 const client=createMobileModerationClient({apiBaseUrl:'http://localhost:4321',testApiOrigin:'http://localhost:4321'});
 assert.throws(()=>client.status('product',id,{userId:id,accessToken:''}));
});
test('native adapter reads status with bearer only in headers',async()=>{
 const client=createMobileModerationClient({apiBaseUrl:'http://localhost:4321',testApiOrigin:'http://localhost:4321',fetchImpl:async(url,options)=>{assert.ok(!url.includes('synthetic-token'));assert.equal(options.headers.authorization,'Bearer synthetic-token');return new Response(JSON.stringify({apiVersion:1,state:'available',data:{case:null,events:[]}}));}});
 assert.deepEqual(await client.status('service',id,{userId:id,accessToken:'synthetic-token'}),{case:null,events:[]});
});
test('native adapter submits through shared command validation',async()=>{
 let calls=0;const client=createMobileModerationClient({apiBaseUrl:'http://localhost:4321',testApiOrigin:'http://localhost:4321',fetchImpl:async()=>{calls++;return new Response(JSON.stringify({apiVersion:1,state:'accepted',data:{caseId:id,version:1,state:'pending'}}));}});
 assert.equal((await client.command({action:'open',kind:'product',subject:id},{userId:id,accessToken:'synthetic-token'})).state,'pending');
 await assert.rejects(client.command({action:'auto_approve',caseId:id,version:1,requestId:id},{userId:id,accessToken:'synthetic-token'}));assert.equal(calls,1);
});

test('native review transport binds the verified actor and refuses credentials or redirect fallback',async()=>{
 const seen=[];
 const client=createMobileModerationClient({apiBaseUrl:'http://localhost:4321',testApiOrigin:'http://localhost:4321',
  fetchImpl:async(url,init)=>{seen.push({url,init});return init.method==='POST'?Response.json({apiVersion:1,state:'accepted',data:{caseId:id,version:1,state:'pending'}}):Response.json({apiVersion:1,state:'available',data:{case:null,events:[]}});}});
 assert.throws(()=>client.status('seller',id,{accessToken:'synthetic-token',userId:'invalid'}));
 await client.status('seller',id,{userId:id,accessToken:'synthetic-token'});
 await client.command({action:'open',kind:'seller',subject:id},{userId:id,accessToken:'synthetic-token'});
 for(const {url,init} of seen){assert.equal(init.headers['x-vetit-expected-user'],id);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.headers.authorization,'Bearer synthetic-token');assert.ok(!url.includes('synthetic-token'));}
});
