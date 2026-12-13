import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import {isSameOriginFormMutation} from '../src/lib/api/request-security.js';
import {safeNextPath} from '../src/lib/auth/navigation.js';

const origin = 'https://vetit-test.example.invalid';
const token = 'synthetic_only_test_token_hash';
const file = readFileSync(new URL('../src/pages/auth/confirm.astro', import.meta.url),'utf8');
const source = file.split('---')[1].replace(/^import .*$/gm,'');
const output = ts.transpileModule(`async function page(){${source}\nreturn {valid,message};}`, {
  compilerOptions:{target:ts.ScriptTarget.ES2022},
}).outputText;
const bodyReader = {};
const bodySource = readFileSync(new URL('../src/lib/api/read-bounded-body.ts',import.meta.url),'utf8');
const bodyJs = ts.transpileModule(bodySource,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
new Function('exports',bodyJs)(bodyReader);
const run = new Function('Astro','isSameOriginFormMutation','safeNextPath','createSupabaseServerClient','readBoundedBody','RequestTooLargeError',`${output}\nreturn page();`);

async function confirm({method='GET',type='email',next='/admin/login',requestOrigin=origin,password,providerError,updateError}={}) {
  const calls=[];
  const data=new URLSearchParams({token_hash:token,type,next});
  if(password) data.set('password',password);
  const url=new URL('/auth/confirm',origin);
  if(method==='GET') url.search=data.toString();
  const request=new Request(url,method==='GET'?{}:{method,headers:{origin:requestOrigin},body:data});
  const response={status:200, headers:new Headers()};
  const client={auth:{
    verifyOtp:async input=>{calls.push(['verify',input.type]);return {error:providerError,data:{session:providerError?null:{}}};},
    updateUser:async()=>{calls.push(['update']);return {error:updateError};},
    signOut:async options=>{calls.push(['signout',options.scope]);},
  }};
  const result=await run({request,url,response,cookies:{}},isSameOriginFormMutation,safeNextPath,()=>client,bodyReader.readBoundedBody,bodyReader.RequestTooLargeError);
  return {calls,result,status:result.status??response.status,headers:result.headers??response.headers};
}

test('email scanner GET and cross-site requests cannot redeem a Test confirmation', async()=>{
  const preview=await confirm();
  assert.equal(preview.result.valid,true);
  assert.deepEqual(preview.calls,[]);
  assert.equal(preview.headers.get('referrer-policy'),'strict-origin');
  const denied=await confirm({method:'POST',requestOrigin:'https://outside.invalid'});
  assert.equal(denied.status,403);
  assert.deepEqual(denied.calls,[]);
});

test('confirmation POST verifies an invitation and restricts redirect to the same site', async()=>{
  const result=await confirm({method:'POST',type:'invite',next:'//outside.invalid'});
  assert.equal(result.status,303);
  assert.equal(result.headers.get('location'),'/');
  assert.equal(result.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(result.calls,[['verify','invite']]);
  const expired=await confirm({method:'POST',providerError:{status:400,message:'private provider details'}});
  assert.equal(expired.status,400);
  assert.doesNotMatch(expired.result.message,/private/);
});

test('recovery validates password before redemption and signs out after a failed password update', async()=>{
  assert.deepEqual((await confirm({method:'POST',type:'recovery',password:'short'})).calls,[]);
  const recovered=await confirm({method:'POST',type:'recovery',password:'synthetic password'});
  assert.deepEqual(recovered.calls,[['verify','recovery'],['update']]);
  const failed=await confirm({method:'POST',type:'recovery',password:'synthetic password',updateError:{}});
  assert.equal(failed.status,503);
  assert.deepEqual(failed.calls,[['verify','recovery'],['update'],['signout','local']]);
});
