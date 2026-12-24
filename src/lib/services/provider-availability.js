import {appointmentId,AppointmentLifecycleError,normalizeAppointmentResourceKey,previewAvailabilityBatch,projectAvailabilityBatchReceipt} from './appointment-lifecycle.js';
const MAX=200, DAY=86400000;
const fail=()=>{throw new AppointmentLifecycleError('Provider availability response is unavailable.',503);};
const validTime=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)&&Number.isFinite(Date.parse(value));
const instant=value=>{if(!validTime(value))fail();return new Date(value).toISOString();};
const unique=rows=>{if(new Set(rows.map(x=>x.id)).size!==rows.length)fail();return rows;};
export function projectProviderAvailability(value,businessId,expectedActorId){
 if(!value||value.apiVersion!==1||typeof value.truncated!=='boolean'||!Array.isArray(value.services)||!Array.isArray(value.slots)||value.services.length>MAX||value.slots.length>MAX)fail();
 let actorId,scope;try{actorId=appointmentId(value.actorId);scope=appointmentId(value.businessId);}catch{fail();}
 if(scope!==appointmentId(businessId)||expectedActorId!==undefined&&actorId!==appointmentId(expectedActorId))fail();
 const services=unique(value.services.map(s=>{
  if(!s||typeof s.title!=='string'||!s.title.trim()||s.title.length>256||typeof s.canSchedule!=='boolean'||!(s.durationMinutes===null||Number.isSafeInteger(s.durationMinutes)&&s.durationMinutes>=5&&s.durationMinutes<=1440)||s.canSchedule&&s.durationMinutes===null)fail();
  return{id:appointmentId(s.id),title:s.title,durationMinutes:s.durationMinutes,canSchedule:s.canSchedule};
 }));
 const slots=unique(value.slots.map(s=>{
  if(!s||!['available','held','booked','cancelled','blocked'].includes(s.status))fail();
  const startsAt=instant(s.startsAt),endsAt=instant(s.endsAt);if(Date.parse(endsAt)<=Date.parse(startsAt))fail();
  return{id:appointmentId(s.id),serviceId:appointmentId(s.serviceId),startsAt,endsAt,status:s.status,resourceKey:normalizeAppointmentResourceKey(s.resourceKey)};
 }));
 return{apiVersion:1,actorId,businessId:scope,services,slots,truncated:value.truncated};
}
const dateNum=value=>{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Use YYYY-MM-DD dates.');const t=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==value)throw Error('Choose valid calendar dates.');return t;};
export function indiaDate(now=Date.now()){return new Date(now+330*60000).toISOString().slice(0,10);}
export function availabilityDates(first,last,weekdays=[0,1,2,3,4,5,6]){
 const a=dateNum(first),b=dateNum(last);if(b<a||b-a>13*DAY||!Array.isArray(weekdays)||!weekdays.length||new Set(weekdays).size!==weekdays.length||weekdays.some(x=>!Number.isInteger(x)||x<0||x>6))throw Error('Select dates within fourteen days and at least one weekday.');
 const dates=[];for(let t=a;t<=b;t+=DAY){const d=new Date(t);if(weekdays.includes(d.getUTCDay()))dates.push(d.toISOString().slice(0,10));}if(!dates.length)throw Error('No selected weekdays occur in this date range.');return dates;
}
export function prepareProviderBatch(context,input,now=Date.now()){
 if(!context||context.truncated)throw Error('A complete provider schedule is required. Refresh or contact support if the schedule exceeds 200 records.');
 const service=context.services.find(s=>s.id===input.serviceListingId&&s.canSchedule);
 if(!service)throw Error('Choose a verified provider service approved for booking.');
 const plan=previewAvailabilityBatch({action:'scheduleBatch',serviceListingId:service.id,localDates:availabilityDates(input.firstDate,input.lastDate,input.weekdays),startLocalTime:input.startLocalTime,endLocalTime:input.endLocalTime,resourceKey:input.resourceKey,expectedDurationMinutes:service.durationMinutes},now);
 // Guard the bounded readback and detect all resource collisions in this view.
 if(context.slots.length+plan.count>MAX)throw Error('This batch exceeds the current 200-slot schedule workspace. Use a smaller batch or wait until older slots leave the window.');
 for(const row of context.slots){if(row.resourceKey!==plan.command.resourceKey)continue;for(const slot of plan.slots){if((row.status!=='cancelled'&&Date.parse(row.startsAt)<Date.parse(slot.endsAt)&&Date.parse(row.endsAt)>Date.parse(slot.startsAt))||(row.serviceId===service.id&&Date.parse(row.startsAt)===Date.parse(slot.startsAt)))throw Error('A selected resource already has a slot at this time. Choose another window or resource.');}}
 return{...plan,title:service.title};
}
export function summarizeProviderBatch(plan){const c=plan.command;return plan.title+' · '+plan.count+' slot'+(plan.count===1?'':'s')+' · '+c.expectedDurationMinutes+' min each · '+c.startLocalTime+'–'+c.endLocalTime+' IST · '+c.resourceKey+' · '+c.localDates.join(', ');}
function matchingRows(context,operation){
 if(!context||context.truncated||context.actorId!==operation.actorId||context.businessId!==operation.businessId)return null;
 const {plan,receipt}=operation,c=plan.command,matches=[];
 for(const [i,slot] of plan.slots.entries()){
  const found=context.slots.filter(row=>row.serviceId===c.serviceListingId&&row.resourceKey===c.resourceKey&&Date.parse(row.startsAt)===Date.parse(slot.startsAt)&&Date.parse(row.endsAt)===Date.parse(slot.endsAt)&&(!receipt||row.id===receipt.slots[i].slotId));
  if(found.length!==1||operation.beforeIds.has(found[0].id))return null;matches.push(found[0]);
 }
 return matches;
}
/** Shared web/native transaction state. No automatic write retries. A lost
 * reply can prove the requested windows now exist, not who created them. */
export function createProviderBatchPlanner({read,send,render,now=Date.now,timeoutMs=12000}){
 let generation=0,disposed=false,controller=null,pending=null,context=null,operation=null,state={phase:'idle',context:null,plan:null,message:'',count:0};
 const emit=(phase,message='',count=0)=>{state={phase,context,plan:operation?.plan??null,message,count};if(!disposed)render(state);};
 const clear=()=>{generation++;controller?.abort();controller=null;pending=null;context=null;operation=null;emit('idle');};
 const isBusy=()=>['loading','confirm','saving','uncertain','rejected'].includes(state.phase);
 function run(task){if(pending)return pending;let timer;const serial=++generation,abort=new AbortController();controller=abort;const current=()=>!disposed&&generation===serial&&!abort.signal.aborted;
  const work=async()=>{try{await task(abort.signal,current);}catch(error){if(current())throw error;}};
  const timed=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Availability request timed out.')),timeoutMs);});
  pending=Promise.race([work(),timed]).catch(()=>{if(current())emit(operation?'uncertain':'error',operation?'Change not confirmed. Check the current schedule before another action.':'Availability could not be loaded. Refresh to try again.');}).finally(()=>{clearTimeout(timer);abort.abort();if(generation===serial){controller=null;pending=null;}});
  return pending;
 }
 function load(businessId,expectedActorId){
  if(disposed||isBusy())return Promise.resolve();clear();emit('loading');
  return run(async(signal,current)=>{const result=projectProviderAvailability(await read(businessId,expectedActorId,signal),businessId,expectedActorId);if(!current())return;context=result;emit('ready',result.truncated?'The schedule exceeds 200 records; batch scheduling is temporarily unavailable.':'');});
 }
 function prepare(input){
  if(disposed||!context||!['ready','invalid','success'].includes(state.phase))return false;
  try{const plan=prepareProviderBatch(context,input,now());operation={actorId:context.actorId,businessId:context.businessId,input:{...input,weekdays:[...input.weekdays]},plan,beforeIds:new Set(context.slots.map(s=>s.id)),receipt:null};emit('confirm');return true;}
  catch(error){operation=null;emit('invalid',error instanceof Error?error.message:'Check the schedule.');return false;}
 }
 function cancel(){if(state.phase==='confirm'){operation=null;emit('ready');}}
 async function readBack(op,signal,current){
  const view=projectProviderAvailability(await read(op.businessId,op.actorId,signal),op.businessId,op.actorId);if(!current())return;
  context=view;const records=matchingRows(view,op);
  if(records){const count=records.length,ack=Boolean(op.receipt);operation=null;emit('success',ack?'Saved and verified in the current schedule.':'The requested slots are now present. The original response was not confirmed.',count);}
  else emit('uncertain','Not all requested slots could be verified. Check the schedule again; do not repeat the write.');
 }
 function confirm(){
  if(pending)return pending;if(disposed||state.phase!=='confirm'||!operation)return Promise.resolve();
  const op=operation;emit('saving');
  return run(async(signal,current)=>{
   let sent=false;
   try{
    const fresh=projectProviderAvailability(await read(op.businessId,op.actorId,signal),op.businessId,op.actorId);if(!current())return;
    context=fresh;const plan=prepareProviderBatch(fresh,op.input,now());
    if(JSON.stringify(plan.command)!==JSON.stringify(op.plan.command)||plan.title!==op.plan.title)throw Error('Service or duration changed.');
    op.beforeIds=new Set(fresh.slots.map(s=>s.id));sent=true;
    const receipt=await send(op.plan.command,op.actorId,signal);if(!current())return;
    op.receipt=projectAvailabilityBatchReceipt(receipt,op.plan.command);
    await readBack(op,signal,current);
   }catch(error){if(!current())return;
    if(!sent||(!op.receipt&&[400,401,403,409,415,422].includes(error?.status))){operation=null;emit('rejected','The schedule changed or the request was rejected. Refresh the current schedule before preparing another batch.');}
    else emit('uncertain','Change not confirmed. Check the current schedule before another action.');
   }
  });
 }
 function reconcile(){
  if(pending||disposed)return pending??Promise.resolve();
  if(!['uncertain','rejected'].includes(state.phase))return Promise.resolve();
  const op=operation,scope=context;if(!scope)return Promise.resolve();emit('saving');
  return run(async(signal,current)=>{if(op)await readBack(op,signal,current);else{const result=projectProviderAvailability(await read(scope.businessId,scope.actorId,signal),scope.businessId,scope.actorId);if(!current())return;context=result;emit('ready');}});
 }
 return{load,prepare,confirm,cancel,reconcile,clear,snapshot:()=>state,isBusy,dispose:()=>{disposed=true;clear();}};
}
