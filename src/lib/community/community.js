import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
export const SPECIES=['dogs','cats','fish','livestock','other_pets'];
export const TOPICS=['experiences','products','veterinary_services','care','local_community'];
export const REASONS=['privacy','medical_claim','harassment','spam','animal_welfare','other'];
export const RELATIONSHIPS=['member','seller_provider'];
export const STATUSES=['pending','published','rejected','hidden','withdrawn'];
export const GUIDELINES='Share personal experiences respectfully. Disclose any seller or service-provider connection. No contact details, links, advertising, animal sales, harmful advice or diagnosis. For health concerns, consult a qualified veterinarian; seek urgent veterinary care when needed. Posts and replies are manually reviewed before publication.';
export const LABELS={all:'All',dogs:'Dogs',cats:'Cats',fish:'Fish',livestock:'Livestock',other_pets:'Other pets',experiences:'Experiences',products:'Products and recommendations',veterinary_services:'Veterinary service experiences',care:'Everyday care',local_community:'Community',privacy:'Privacy',medical_claim:'Unsafe health claim',harassment:'Harassment',spam:'Spam or advertising',animal_welfare:'Animal welfare',other:'Other',member:'Community member',seller_provider:'Seller or service-provider connection',pending:'Awaiting review',published:'Published',rejected:'Not approved',hidden:'Hidden',withdrawn:'Withdrawn'};
export const communityEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const nativeCommunityEnabled=(origin,flag,revision)=>communityEnabled(origin,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const datetime=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
const integer=(v,min=1)=>Number.isSafeInteger(v)&&v>=min&&v<2147483647;
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const only=(v,keys)=>obj(v)&&Object.keys(v).every(k=>keys.includes(k));
export const safeCommunityText=(v,min,max)=>typeof v==='string'&&v===v.trim()&&[...v].length>=min&&[...v].length<=max&&!/[\u0000-\u001f\u007f-\u009f<>@]|https?:|www\.|[0-9][0-9 +().-]{6,}[0-9]/i.test(v);
export function communityQuery(input={}){
 const v=input instanceof URLSearchParams?Object.fromEntries(input):input;
 if(input instanceof URLSearchParams&&[...input.keys()].length!==new Set(input.keys()).size)throw Error('Invalid query');
 if(!only(v,['view','species','topic','thread','beforeAt','beforeId']))throw Error('Invalid query');
 const q={view:v.view??'feed',species:v.species??'all',topic:v.topic??'all',thread:v.thread??null,beforeAt:v.beforeAt??null,beforeId:v.beforeId??null};
 if(!['feed','thread','mine','admin','blocked'].includes(q.view)||!['all',...SPECIES].includes(q.species)||!['all',...TOPICS].includes(q.topic)||
 (q.view==='thread'?!uuid(q.thread):q.thread!==null)||(q.view!=='feed'&&(q.species!=='all'||q.topic!=='all'))||
 ((q.beforeAt===null)!==(q.beforeId===null))||(q.beforeAt!==null&&(!datetime(q.beforeAt)||!uuid(q.beforeId))))throw Error('Invalid query');
 return q;
}
export function communityCommand(v){
 if(!obj(v))throw Error('Invalid command');
 const a=v.action;
 if(a==='submit'&&only(v,['action','clientRequestId','parentId','species','topic','title','body','relationship','guidelinesAccepted'])&&uuid(v.clientRequestId)&&SPECIES.includes(v.species)&&TOPICS.includes(v.topic)&&RELATIONSHIPS.includes(v.relationship)&&safeCommunityText(v.body,10,1000)&&v.guidelinesAccepted===true&&(v.parentId===null?safeCommunityText(v.title,5,100):uuid(v.parentId)&&v.title===null))return {...v};
 if(a==='block'&&only(v,['action','entryId'])&&uuid(v.entryId))return {...v};
 if(a==='unblock'&&only(v,['action','blockId'])&&uuid(v.blockId))return {...v};
 if(a==='report'&&only(v,['action','entryId','reason'])&&uuid(v.entryId)&&REASONS.includes(v.reason))return {...v};
 if(a==='withdraw'&&only(v,['action','entryId','expectedRevision'])&&uuid(v.entryId)&&integer(v.expectedRevision))return {...v};
 if(a==='moderate'&&only(v,['action','entryId','expectedRevision','expectedReports','decision','reason'])&&uuid(v.entryId)&&integer(v.expectedRevision)&&integer(v.expectedReports,0)&&(
 v.decision==='approve'&&v.reason==='suitable'||v.decision==='dismiss_reports'&&v.reason==='report_reviewed'||['reject','hide'].includes(v.decision)&&REASONS.includes(v.reason)))return {...v};
 throw Error('Invalid command');
}
function entry(v,admin=false){
 if(!obj(v)||!uuid(v.id)||!SPECIES.includes(v.species)||!TOPICS.includes(v.topic)||!RELATIONSHIPS.includes(v.relationship)||!STATUSES.includes(v.status)||!safeCommunityText(v.body,10,1000)||!integer(v.revision)||!datetime(v.createdAt)||!datetime(v.sortAt)||typeof v.own!=='boolean'||!(v.parentId===null?safeCommunityText(v.title,5,100):uuid(v.parentId)&&v.title===null))throw Error('Invalid entry');
 const {id,parentId,species,topic,title,body,relationship,status,revision,createdAt,sortAt,own}=v;
 const row={id,parentId,species,topic,title,body,relationship,status,revision,createdAt,sortAt,own};
 if(admin){if(!integer(v.openReports,0)||!Array.isArray(v.reportReasons)||v.reportReasons.length>REASONS.length||v.reportReasons.some(x=>!REASONS.includes(x)))throw Error('Invalid reports');row.openReports=v.openReports;row.reportReasons=[...v.reportReasons];}
 return row;
}
export function normalizeCommunityPage(v,q,actor){
 q=communityQuery(q);
 if(!obj(v)||v.state!=='available'||v.actorId!==actor||!uuid(actor)||v.view!==q.view||!Array.isArray(v.rows)||v.rows.length>20||typeof v.more!=='boolean'||(q.view!=='blocked'&&v.more&&v.rows.length!==20))throw Error('Invalid page');
 if(q.view==='blocked'){
  if(v.root!==null||v.rows.length!==0||!Array.isArray(v.blocks)||v.blocks.length>20||(v.more&&v.blocks.length!==20))throw Error('Invalid blocked page');
  const blocks=v.blocks.map(b=>{
   if(!only(b,['id','createdAt','title'])||!uuid(b.id)||!datetime(b.createdAt)||!(b.title===null||safeCommunityText(b.title,5,100)))throw Error('Invalid block');
   return {id:b.id,createdAt:b.createdAt,title:b.title};
  });
  if(new Set(blocks.map(b=>b.id)).size!==blocks.length)throw Error('Duplicate block');
  return {view:q.view,root:null,rows:[],blocks,more:v.more};
 }
 if(v.blocks!==undefined)throw Error('Unexpected block list');
 const root=q.view==='thread'?entry(v.root):null;
 if(root?(root.id!==q.thread||root.parentId!==null||root.status!=='published'):v.root!==null)throw Error('Invalid thread');
 const rows=v.rows.map(x=>entry(x,q.view==='admin'));
 if(new Set(rows.map(x=>x.id)).size!==rows.length||rows.some(x=>q.view==='feed'?(x.parentId!==null||x.status!=='published'||q.species!=='all'&&x.species!==q.species||q.topic!=='all'&&x.topic!==q.topic):q.view==='thread'?(x.parentId!==root.id||x.status!=='published'||x.species!==root.species||x.topic!==root.topic):q.view==='mine'?!x.own:!(x.status==='pending'||x.status==='published'&&x.openReports>0)))throw Error('Invalid scope');
 return {view:q.view,root,rows,more:v.more};
}
export function normalizeCommunityReceipt(v,c,actor){
 c=communityCommand(c);
 if(c.action==='block'||c.action==='unblock'){
  if(!obj(v)||v.actorId!==actor||!uuid(actor)||!uuid(v.blockId))throw Error('Unconfirmed block');
  if(c.action==='block'){
   if(!['blocked','already_blocked'].includes(v.state)||v.entryId!==c.entryId)throw Error('Unconfirmed block');
   return {state:v.state,entryId:v.entryId,blockId:v.blockId};
  }
  if(v.state!=='unblocked'||v.blockId!==c.blockId)throw Error('Unconfirmed unblock');
  return {state:v.state,blockId:v.blockId};
 }
 if(!obj(v)||v.actorId!==actor||!uuid(actor)||!uuid(v.entryId)||!integer(v.revision)||!STATUSES.includes(v.status))throw Error('Unconfirmed command');
 const a=c.action;
 if(a==='submit'?(v.clientRequestId!==c.clientRequestId||!['submitted','already_submitted'].includes(v.state)||v.state==='submitted'&&(v.status!=='pending'||v.revision!==1)):
 v.entryId!==c.entryId||(a==='report'?!['reported','already_reported'].includes(v.state):a==='withdraw'?(v.state!=='withdrawn'||v.status!=='withdrawn'||![c.expectedRevision,c.expectedRevision+1].includes(v.revision)):(v.state!=='moderated'||v.revision!==c.expectedRevision+1||v.status!==({approve:'published',reject:'rejected',hide:'hidden',dismiss_reports:'published'})[c.decision])))throw Error('Unconfirmed command');
 return {state:v.state,entryId:v.entryId,revision:v.revision,status:v.status};
}
export function communityForm(params){
 if([...params.keys()].length!==new Set(params.keys()).size)throw Error('Duplicate field');
 const v=Object.fromEntries(params); const {expectedActor,...c}=v;
 if(!uuid(expectedActor))throw Error('Invalid account');
 if(c.action==='submit'){c.parentId=c.parentId||null;c.title=c.title||null;c.guidelinesAccepted=c.guidelinesAccepted==='yes';}
 if(c.action==='moderate'||c.action==='withdraw')c.expectedRevision=Number(c.expectedRevision);
 if(c.action==='moderate'){c.expectedReports=Number(c.expectedReports);if(c.decision==='approve')c.reason='suitable';if(c.decision==='dismiss_reports')c.reason='report_reviewed';}
 return {actor:expectedActor,command:communityCommand(c)};
}
export function queryString(q){return new URLSearchParams(Object.entries(communityQuery(q)).filter(([,v])=>v!==null)).toString();}
export function nextCommunityQuery(q,page){const last=q.view==='blocked'?page.blocks?.at(-1):page.rows.at(-1);return page.more&&last?communityQuery({...q,beforeAt:q.view==='blocked'?last.createdAt:last.sortAt,beforeId:last.id}):null;}
export const failureStatus=state=>({verification_required:403,restricted:403,not_found:404,invalid_request:422,quota:429,block_limit:409,conflict:409})[state]??503;
export function createCommunityClient({session,apiBaseUrl,testApiOrigin,fetchImpl=fetch}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 async function request(q,c,signal){
  const owner=session.snapshot()?.userId;if(!owner)throw Error('Sign in required');
  const identity=await session.getSession();
  if(identity.userId!==owner||session.snapshot()?.userId!==owner||signal?.aborted)throw Error('Account changed');
  const response=await fetchImpl(base+'/api/community'+(q?'?'+queryString(q):''),{method:q?'GET':'POST',headers:{Authorization:'Bearer '+identity.accessToken,'X-Vetit-Expected-User':owner,...(c?{'Content-Type':'application/json'}:{})},body:c?JSON.stringify(c):undefined,signal,redirect:'error',cache:'no-store'});
  if(session.snapshot()?.userId!==owner||signal?.aborted)throw Error('Account changed');
  const value=await response.json();
  if(session.snapshot()?.userId!==owner||signal?.aborted||!response.ok||value.apiVersion!==1)throw Error('Community request unavailable');
  return q?normalizeCommunityPage(value.data,q,owner):normalizeCommunityReceipt(value.data,c,owner);
 }
 return {read:(q,signal)=>request(communityQuery(q),null,signal),command:(c,signal)=>request(null,communityCommand(c),signal)};
}
