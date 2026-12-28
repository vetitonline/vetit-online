import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {directoryConversionEnabled,loadDirectoryConversion} from '../src/lib/services/directory-conversion.server.js';
import {normalizeDirectoryConversionQuery,projectDirectoryConversionSummary} from '../src/lib/services/directory-conversion.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const actor='10000000-0000-4000-8000-000000000001',scope={region:'Tamil Nadu',city:'Chennai'},origin='https://test.invalid';
const counts={released:5,visible:3,expired:1,withdrawn:1,claimOffered:4,claimAccepted:3,ownershipAssociated:1,awaitingReview:1,associatedVisible:1};
const summary={state:'available',scope:'private-directory-conversion',market:'IN',cohort:'ever-released',...scope,snapshotAt:'2026-12-28T12:00:00.000001+00:00',counts,contactEventsMeasured:false,bookingsMeasured:false,feesActivated:false};
const staff={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}};
function harness({enabled=true,auth=staff,data=summary,error=null}={}){
 const calls=[];return {calls,run:(query='?state=Tamil+Nadu&city=Chennai',method='GET',headers={})=>loadDirectoryConversion({enabled,request:new Request(origin+'/admin/service-directory-conversion'+query,{method,headers}),authenticate:async()=>auth,invoke:async(a,args)=>{calls.push(args);return{data,error};}})};
}
test('strict state/city scope; duplicate or extra filters and city without state rejected',()=>{
 assert.deepEqual(normalizeDirectoryConversionQuery(new URLSearchParams()),{region:null,city:null});
 assert.deepEqual(normalizeDirectoryConversionQuery(new URLSearchParams('state=Tamil+Nadu&city=+Chennai+')),scope);
 for(const query of ['city=Chennai','state=Invalid','state=Tamil+Nadu&state=Tamil+Nadu','state=Tamil+Nadu&city=Chennai&city=Mumbai','state=Tamil+Nadu&city=%00abc','state=Tamil+Nadu&businessId='+actor])assert.throws(()=>normalizeDirectoryConversionQuery(new URLSearchParams(query)),query);
});
test('staff read-only summary requires independent verified boolean role, exact Test flag and no bearer',async()=>{
 assert.equal(directoryConversionEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 assert.equal(directoryConversionEnabled('https://vetit.online','true'),false);
 for(const [h,query,method,headers,status] of [
 [harness({enabled:false}),'','GET',{},404],[harness({auth:{state:'unauthenticated'}}),'','GET',{},401],
 [harness({auth:{...staff,user:{id:actor,app_metadata:{vetit_admin:'true'}}}}),'','GET',{},403],
 [harness({auth:{...staff,user:{id:actor,user_metadata:{vetit_admin:true}}}}),'','GET',{},403],
 [harness(),'','GET',{authorization:'Bearer synthetic.header.signature'},403],[harness(),'','POST',{},403],[harness(),'?city=Chennai','GET',{},400]
 ]){assert.equal((await h.run(query,method,headers)).status,status);assert.equal(h.calls.length,0);}
 const h=harness();const output=await h.run();assert.equal(output.status,200);assert.deepEqual(output.summary,summary);assert.deepEqual(h.calls,[{p_expected_actor:actor,p_state:scope.region,p_city:scope.city}]);
});
test('contradictory counts, foreign scope, event or fee claims, private fields and extra rows fail closed',async()=>{
 for(const bad of [
 {...summary,region:'Maharashtra'},{...summary,contactEventsMeasured:true},{...summary,bookingsMeasured:true},{...summary,feesActivated:true},{...summary,claimantId:actor},
 {...summary,counts:{...counts,visible:4}},{...summary,counts:{...counts,claimOffered:6}},{...summary,counts:{...counts,claimAccepted:5}},{...summary,counts:{...counts,ownershipAssociated:3,awaitingReview:1}},{...summary,counts:{...counts,associatedVisible:2}},{...summary,counts:{...counts,visible:-1}},{...summary,counts:{...counts,claimAccepted:1.5}}
 ]){assert.throws(()=>projectDirectoryConversionSummary(bad,scope));assert.equal((await harness({data:bad}).run()).status,503);}
 const denied=await harness({data:{state:'restricted'}}).run();assert.equal(denied.status,403);
 assert.equal((await harness({error:{message:'private'}}).run()).status,503);
});
test('staff dashboard does not expose actual bookings, fees or public analytics and is separately guarded',()=>{
 const src=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8'),page=src('src/pages/admin/service-directory-conversion.astro'),intake=src('src/pages/admin/service-directory-intake.astro');
 assert.match(page,/VETIT_TEST_DIRECTORY_CONVERSION/);assert.match(page,/private, no-store/);assert.match(page,/vetit_admin_directory_conversion/);assert.match(page,/Contact clicks, call outcomes, appointments, repeat bookings and revenue are not measured here/);
 assert.match(intake,/directoryConversionEnabled[^\n]+href="\/admin\/service-directory-conversion"/);assert.doesNotMatch(page,/fetch\(|localStorage|sessionStorage/);
});
