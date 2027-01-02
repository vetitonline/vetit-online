// No credentials, no mutations, no redirects. Explicit one-shot probe of the
// existing dedicated Test API only. Do not infer device/role acceptance.
import { pathToFileURL } from 'node:url';
import { cleanCheckoutRevision } from './test-build-revision.mjs';
import { NATIVE_TEST_API_ORIGIN, TEST_REVISION_HEADER, isBuildRevision } from '../src/lib/api/test-runtime-status.js';
import { fetchCatalog,fetchCatalogWindow } from '../src/lib/marketplace/catalog-client.js';
import { requestServices } from '../src/lib/services/service-client.js';
const families=['dogs','cats','fish','cattle','rabbits'];
const maxBytes=512*1024;
class ProbeFailure extends Error{constructor(code){super(code);this.code=code;}}
const fail=code=>{throw new ProbeFailure(code);};
export async function checkedFetch(url,revision,fetchImpl,{deadlineMs=6000,requireRevision=true}={}){
 const target=new URL(url);
 if(target.origin!==NATIVE_TEST_API_ORIGIN)fail('unexpected_origin');
 const abort=new AbortController();
 let timer;
 const task=async()=>{
  const response=await fetchImpl(target.href,{method:'GET',headers:{accept:'application/json','cache-control':'no-cache'},credentials:'omit',redirect:'error',cache:'no-store',signal:abort.signal});
  if(response.redirected||response.url&&new URL(response.url).href!==target.href||response.status>=300&&response.status<400)fail('redirect_or_wrong_origin');
  if(requireRevision&&response.headers.get(TEST_REVISION_HEADER)!==revision)fail('response_revision_mismatch');
  if(!/^(application\/json)(?:\s*;|$)/i.test(response.headers.get('content-type')??''))fail('non_json_response');
  const declared=Number(response.headers.get('content-length')??0);
  if(declared>maxBytes)fail('response_too_large');
  if(!response.body)fail('empty_response');
  const reader=response.body.getReader();let bytes=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>maxBytes){abort.abort();fail('response_too_large');}chunks.push(value);}}
  finally{reader.releaseLock();}
  const raw=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.byteLength;}
  try{return new Response(raw,{status:response.status,headers:{'content-type':'application/json',[TEST_REVISION_HEADER]:response.headers.get(TEST_REVISION_HEADER)??''}});}
  catch{fail('invalid_response');}
 };
 try{return await Promise.race([task(),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(new ProbeFailure('timeout'));},deadlineMs);})]);}
 catch(error){if(error instanceof ProbeFailure)throw error;fail('connection_failed');}
 finally{clearTimeout(timer);abort.abort();}
}
const check=(name,state,extra={})=>({name,state,...extra});
export function parseTestRuntimeArgs(args){
 if(!Array.isArray(args))throw Error('Invalid runtime check arguments.');
 if(args.length===0)return 'full';
 if(args.length===1&&args[0]==='--scope=initial-products')return 'initial-products';
 throw Error('Only --scope=initial-products is supported; no arguments means full scope.');
}
export async function probeTestRuntime({expectedRevision,fetchImpl=fetch,deadlineMs=6000,scope='full'}={}){
 if(!['full','initial-products'].includes(scope))throw Error('Invalid runtime check scope.');
 const serviceScopeIncluded=scope==='full';
 if(!isBuildRevision(expectedRevision)||!Number.isInteger(deadlineMs)||deadlineMs<10||deadlineMs>10000)throw Error('Exact expected revision and bounded deadline required.');
 const checks=[];
 const report=()=>{
  const selectedRuntimeVerified=checks.length===(serviceScopeIncluded?8:7)&&checks.every(x=>x.state==='passed');
  const runtimeVerified=serviceScopeIncluded&&selectedRuntimeVerified;
  const sampleState=name=>checks.find(x=>x.name===name&&x.state==='passed')?.fixtureAvailability??'not_verified';
  const publicSamples={catalogue:sampleState('catalogue'),catalogueWindow:sampleState('catalogue_window'),services:sampleState('services')};
  const selectedSamplesVerified=selectedRuntimeVerified&&publicSamples.catalogue==='sample_present'&&publicSamples.catalogueWindow==='sample_present'&&(!serviceScopeIncluded||publicSamples.services==='sample_present');
  const populatedSamplesVerified=serviceScopeIncluded&&selectedSamplesVerified;
  return {expectedRevision,scope,serviceScopeIncluded,checks,runtimeVerified,publicSamples,populatedSamplesVerified,selectedRuntimeVerified,selectedSamplesVerified,
   nextAction:!selectedRuntimeVerified?'resolve_runtime_blockers':!selectedSamplesVerified?(serviceScopeIncluded?'prepare_approved_test_fixtures':'prepare_approved_product_fixtures'):(serviceScopeIncluded?'verify_exact_fixtures_auth_and_matching_builds':'verify_exact_product_fixtures_auth_and_matching_builds'),
   exactFixturesVerified:false,protectedBrowserVerified:false,nativeBundleVerified:false,physicalDeviceVerified:false,authenticatedRoleVerified:false};
 };
 const read=(path,options={})=>checkedFetch(new URL(path,NATIVE_TEST_API_ORIGIN).href,expectedRevision,fetchImpl,{deadlineMs,...options});
 // Stop before further requests if metadata does not prove configured Test
 // and the expected build. Empty/missing legacy diagnostics are not ready.
 try{
  const response=await read('/api/test-readiness',{requireRevision:false});
  const body=await response.json();
  if(response.status!==200||body?.apiVersion!==1||body.environment!=='isolated-test'||body.state!=='configured')fail('test_metadata_unavailable');
  if(body.revision!==expectedRevision||response.headers.get(TEST_REVISION_HEADER)!==expectedRevision)fail('deployment_revision_mismatch');
  // Separate response header must agree even on the metadata request.
  checks.push(check('test_metadata','passed'));
 }catch(error){checks.push(check('test_metadata','blocked',{reason:error instanceof ProbeFailure?error.code:'invalid_metadata'}));return report();}
 const withClient=async fn=>{
  let failure;
  const wrap=async url=>{try{return await checkedFetch(url,expectedRevision,fetchImpl,{deadlineMs});}catch(error){failure=error;throw error;}};
  try{return await fn(wrap);}catch(error){throw failure??error;}
 };
 const guard=async(name,fn)=>{try{checks.push(check(name,'passed',await fn()));}catch(error){checks.push(check(name,'failed',{reason:error instanceof ProbeFailure?error.code:'invalid_or_unavailable'}));}};
 const catalogue=async(windowMode)=>{
  const data=await withClient(wrap=>(windowMode?fetchCatalogWindow:fetchCatalog)({pageSize:1},{baseUrl:NATIVE_TEST_API_ORIGIN,fetchImpl:wrap}));
  if(data.state!=='available'||data.marketCode!=='IN'||data.products.length>1)fail('catalogue_unavailable');
  const slugs=new Set(data.taxonomy.animals.map(a=>a.slug));
  const missing=families.filter(slug=>!slugs.has(slug));
  if(missing.length||!data.taxonomy.categories.length)fail('launch_taxonomy_missing');
  return{returnedProducts:data.products.length,animals:slugs.size,categories:data.taxonomy.categories.length,fixtureAvailability:data.products.length?'sample_present':'empty_sample'};
 };
 // Sequence keeps traffic small; each path limited to one request.
 await guard('catalogue',()=>catalogue(false));
 await guard('catalogue_window',()=>catalogue(true));
 if(serviceScopeIncluded)await guard('services',async()=>{
  const data=await withClient(wrap=>requestServices({baseUrl:NATIVE_TEST_API_ORIGIN,filters:{limit:1},fetchImpl:wrap}));
  if(data.state!=='available'||data.services.length>1||!data.categories.length)fail('services_unavailable');
  return{returnedServices:data.services.length,categories:data.categories.length,fixtureAvailability:data.services.length?'sample_present':'empty_sample'};
 });
 for(const [name,path,status] of [['admin_boundary','/admin',404],['otp_boundary','/api/auth/otp',404],['session_boundary','/api/moderation-session',401],['orders_boundary','/api/buyer/orders',401]]){
  await guard(name,async()=>{const response=await read(path);if(response.status!==status)fail('unexpected_boundary_status');const body=await response.json();if(typeof body?.error!=='string')fail('invalid_boundary_response');return{status};});
 }
 return report();
}
/** 0 = selected runtime and public samples only; 2 = selected runtime blocked; 3 = healthy but selected samples missing. Full scope remains the default. */
export function testRuntimeExitCode(report){
 if(report.scope==='initial-products')return report.serviceScopeIncluded===false&&report.selectedRuntimeVerified===true?(report.selectedSamplesVerified===true?0:3):2;
 if(report.scope!==undefined&&report.scope!=='full')return 2;
 return report.runtimeVerified===true?(report.populatedSamplesVerified===true?0:3):2;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const scope=parseTestRuntimeArgs(process.argv.slice(2));
  const report=await probeTestRuntime({expectedRevision:cleanCheckoutRevision(),scope});
  console.log(JSON.stringify(report,null,2));process.exitCode=testRuntimeExitCode(report);
 }catch{console.error('Test runtime check not started. Use the clean committed development checkout; no configuration or credentials disclosed.');process.exitCode=1;}
}
