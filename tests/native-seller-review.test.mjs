import test from 'node:test';
import assert from 'node:assert/strict';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import {createModerationRoutes} from './moderation-api-fixture.mjs';
import {createMobileModerationClient} from '../mobile/src/moderation-client.ts';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';

const uuid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const seller=uuid(1),reviewer=uuid(2),unrelated=uuid(3),business=uuid(4),caseId=uuid(5),origin='https://test.example.invalid';
const stamp='2026-12-23T10:00:00Z';
const settle=async ui=>{for(let i=0;i<3;i++){await new Promise(resolve=>setImmediate(resolve));await drainNativeTasks();ui.render();}};
function fixture(){
 const calls=[];let c=null;
 const session=userId=>({userId,accessToken:'synthetic.'+userId+'.signature'});
 const routes=createModerationRoutes(async request=>{
  const actor=[seller,reviewer,unrelated].find(id=>request.headers.get('authorization')==='Bearer '+session(id).accessToken);
  if(!actor)return{state:'unauthenticated'};
  return{state:'authenticated',user:{id:actor,app_metadata:{vetit_reviewer:actor===reviewer}},supabase:{async rpc(name,args){
   calls.push({name,args,actor});
   if(name==='moderation_status'){
    if(args.p_subject!==business||!['seller'].includes(args.p_kind)||![seller,reviewer].includes(actor))return{error:{code:'42501'}};
    return{data:{case:c,events:[]}};
   }
   if(name==='moderation_open'){
    if(actor!==seller||args.p_kind!=='seller'||args.p_subject!==business)return{error:{code:'42501'}};
    c={caseId,version:1,state:'pending',reasons:[],correction:''};return{data:c};
   }
   if(name==='moderation_queue'){
    if(actor!==reviewer)return{error:{code:'42501'}};
    return{data:{hasMore:false,items:c?[{id:caseId,subject_id:business,subject_kind:'seller',state:c.state,version:c.version,title:'Synthetic Farm',seller_name:'Synthetic Farm',market:'IN',category_id:null,classification:'ordinary',reasons:[],created_at:stamp,updated_at:stamp}]:[]}};
   }
   throw Error('Unexpected RPC');
  }}};
 });
 const fetchImpl=async(url,init)=>{
  assert.equal(new URL(url).origin,origin);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
  const request=new Request(url,init),gateway=nativeTestApiRejection(request);
  return gateway??routes[request.method]({request,url:new URL(url),cookies:{}});
 };
 return{calls,session,client:createMobileModerationClient({apiBaseUrl:origin,testApiOrigin:origin,fetchImpl}),case:()=>c};
}
for(const platform of ['ios','android'])test('seller verification reaches existing reviewer queue via actual native controls, Test gateway and API on '+platform,async()=>{
 const f=fixture();
 const ui=mountNativeComponent('ModerationWorkspace.tsx','ModerationWorkspace',{client:f.client,getSession:async()=>f.session(seller),sessionUserId:seller,requestId:()=>uuid(6),kind:'seller',subject:business,reviewer:false},{},{Platform:{OS:platform}});
 try{
  await settle(ui);assert.match(ui.text(),/Business verification/);assert.match(ui.text(),/No case opened/);
  assert.equal(ui.button('Approve / publish'),undefined);assert.equal(f.calls.filter(x=>x.name==='moderation_open').length,0);
  const submit=ui.button('Submit / resubmit');submit.props.onPress();submit.props.onPress();
  await settle(ui);assert.match(ui.text(),/pending/);assert.equal(ui.button('Submit / resubmit'),undefined);
  assert.deepEqual(f.calls.filter(x=>x.name==='moderation_open'),[{name:'moderation_open',args:{p_kind:'seller',p_subject:business},actor:seller}]);
  const queue=await f.client.queue(new URLSearchParams({kind:'seller'}),f.session(reviewer));
  assert.equal(queue.items[0].subject_id,business);assert.equal(queue.items[0].state,'pending');
  await assert.rejects(f.client.queue(new URLSearchParams(),f.session(seller)),e=>e.status===403);
  await assert.rejects(f.client.status('seller',business,f.session(unrelated)),e=>e.status===403);
  await assert.rejects(f.client.command({action:'approve',caseId,version:1,requestId:uuid(6)},f.session(seller)),e=>e.status===403);
  assert.equal(f.calls.filter(x=>x.name==='moderation_decide').length,0);
  assert.deepEqual(ui.openedLinks,[]);
 }finally{ui.unmount();}
});
test('verified profiles display review history without a submission or screening action',async()=>{
 const f=fixture();
 const ui=mountNativeComponent('ModerationWorkspace.tsx','ModerationWorkspace',{client:f.client,getSession:async()=>f.session(seller),sessionUserId:seller,requestId:()=>uuid(6),kind:'seller',subject:business,reviewer:false,readOnly:true});
 try{await settle(ui);assert.match(ui.text(),/No case opened/);assert.equal(ui.button('Submit / resubmit'),undefined);assert.equal(ui.button('Check screening'),undefined);assert.equal(f.calls.length,1);}
 finally{ui.unmount();}
});
test('closing actual verification screen during renewed authentication prevents late submit',async()=>{
 const f=fixture();let renewable=false,resolve;
 const getSession=()=>renewable?new Promise(r=>{resolve=r;}):Promise.resolve(f.session(seller));
 const ui=mountNativeComponent('ModerationWorkspace.tsx','ModerationWorkspace',{client:f.client,getSession,sessionUserId:seller,requestId:()=>uuid(6),kind:'seller',subject:business,reviewer:false});
 await settle(ui);renewable=true;ui.button('Submit / resubmit').props.onPress();ui.unmount();
 await drainNativeTasks();resolve(f.session(seller));await drainNativeTasks();assert.equal(f.calls.filter(x=>x.name==='moderation_open').length,0);
});

test('web administrator navigation reaches the existing seller-only review queue without granting access',async()=>{
 const {readFileSync}=await import('node:fs');
 const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
 assert.match(read('src/pages/admin/index.astro'),/href="\/admin\/cases\?kind=seller"/);
 const queue=read('src/pages/admin/cases.astro');
 assert.match(queue,/app_metadata\?\.vetit_reviewer/);
 assert.match(queue,/loadModerationQueue\(auth\.supabase/);
 assert.match(queue,/private, no-store/);
});
