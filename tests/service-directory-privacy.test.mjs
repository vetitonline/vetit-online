import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {directoryPrivacyEmail,handleDirectoryPrivacyContact,requestDirectoryPrivacyContact} from '../src/lib/services/directory-privacy.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {createNativeDirectoryDiscovery} from '../mobile/src/directory-discovery.js';
const origin='https://test.invalid',email='synthetic-privacy@vetit.online',path='/api/services/directory-privacy';
test('only explicitly configured organisation contact on Test; no guessed mailbox, inputs, personal or injected recipients',async()=>{
 assert.equal(directoryPrivacyEmail(TEST_SUPABASE_ORIGIN,'true',email),email);
 for(const candidate of ['',null,'someone@gmail.com','privacy@vetit.online.evil.invalid','privacy@vetit.online?bcc=other@example.org','privacy@vetit.online\n','mailto:privacy@vetit.online','a@vetit.online,b@vetit.online'])assert.equal(directoryPrivacyEmail(TEST_SUPABASE_ORIGIN,'true',candidate),null);
 assert.equal(directoryPrivacyEmail(TEST_SUPABASE_ORIGIN,'false',email),null);
 assert.equal(directoryPrivacyEmail('https://live.invalid','true',email),null);
 for(const [request,mailbox,status] of [[new Request(origin+path),null,404],[new Request(origin+path+'?directoryId=bad'),email,400],[new Request(origin+path,{method:'POST'}),email,405]]){
  const response=handleDirectoryPrivacyContact(request,mailbox);assert.equal(response.status,status);assert.doesNotMatch(await response.text(),/@vetit/);
 }
 const response=handleDirectoryPrivacyContact(new Request(origin+path),email);
 assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual(await response.json(),{apiVersion:1,state:'available',email});
});
test('anonymous client obtains only mailbox, no directory ID, credentials or external redirect',async()=>{
 let calls=0;
 const fetchImpl=async(url,init)=>{calls++;assert.equal(url,origin+path);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.headers.authorization,undefined);return handleDirectoryPrivacyContact(new Request(url,init),email);};
 assert.equal(await requestDirectoryPrivacyContact({apiBaseUrl:origin,testApiOrigin:origin,fetchImpl}),email);
 await assert.rejects(requestDirectoryPrivacyContact({apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online',fetchImpl}));
 assert.equal(calls,1);
 for(const patch of [{email:'attacker@example.org'},{privateId:'hidden'},{state:'unavailable'}])await assert.rejects(requestDirectoryPrivacyContact({apiBaseUrl:origin,testApiOrigin:origin,fetchImpl:async()=>Response.json({apiVersion:1,state:'available',email,...patch})}));
});
test('native contact action is manual, account-free, cancels stale lookups and does not auto-send email',async()=>{
 let calls=0,release;const opened=[];
 const controller=createNativeDirectoryDiscovery({apiBaseUrl:origin,testApiOrigin:origin,render:()=>{},open:async url=>opened.push(url),requestPrivacy:async ({signal})=>{calls++;if(calls===1)return email;return new Promise(resolve=>{release=()=>resolve(email);assert.equal(signal.aborted,false);});}});
 await controller.privacyContact('unknown-entry');assert.equal(calls,0);
 await controller.privacyContact();assert.equal(controller.snapshot().privacyEmail,email);assert.deepEqual(opened,[]);
 await controller.openPrivacyEmail();assert.deepEqual(opened,['mailto:'+email]);
 controller.clear();const pending=controller.privacyContact();controller.pause();release();await pending;
 assert.equal(controller.snapshot().phase,'paused');assert.equal(controller.snapshot().privacyEmail,undefined);
 await controller.openPrivacyEmail();assert.equal(opened.length,1);controller.dispose();
});
test('web and device routes share opt-in contact, no account gate or data submission',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const page=read('src/pages/service-directory-privacy.astro'),api=read('src/pages/api/services/directory-privacy.ts'),gateway=read('src/lib/api/native-test-boundary.ts'),directory=read('src/pages/service-directory.astro'),native=read('mobile/src/NativeServiceDirectory.tsx');
 assert.match(page,/mailto:/);assert.match(page,/without an account/);assert.doesNotMatch(page,/authenticateApiRequest|method="post"|set:html/);
 assert.match(api,/VETIT_TEST_DIRECTORY_PRIVACY_CONTACT/);assert.doesNotMatch(api,/export const POST|authenticateApiRequest/);
 assert.match(gateway,/method==='GET'&&path==='\/api\/services\/directory-privacy'[^\n]+url.searchParams.size/);
 assert.match(directory,/privacyEmail&&<p><a href="\/service-directory-privacy"/);
 assert.match(native,/privacyContact\(entry.directoryId\)/);assert.match(native,/openPrivacyEmail\(\)/);
});
