import {appointmentId,AppointmentLifecycleError,normalizeAppointmentResourceKey,expandAvailabilityBatch,previewAvailabilityBatch,projectAvailabilityBatchReceipt} from './appointment-lifecycle.js';
const MAX=200, DAY=86400000;
const fail=()=>{throw new AppointmentLifecycleError('Provider availability response is unavailable.',503);};
const validTime=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)&&Number.isFinite(Date.parse(value));
const instant=value=>{if(!validTime(value))fail();return new Date(value).toISOString();};
const unique=rows=>{if(new Set(rows.map(x=>x.id)).size!==rows.length)fail();return rows;};
function scope(value,businessId,expectedActorId){
 if(!value||value.apiVersion!==1)fail();
 let actorId,id;try{actorId=appointmentId(value.actorId);id=appointmentId(value.businessId);}catch{fail();}
 if(id!==appointmentId(businessId)||expectedActorId!==undefined&&actorId!==appointmentId(expectedActorId))fail();
 return{apiVersion:1,actorId,businessId:id};
}
function title(value){if(typeof value!=='string'||!value.trim()||value.length>256)fail();return value;}
function projectService(s){
 if(!s||typeof s.canSchedule!=='boolean'||!(s.durationMinutes===null||Number.isSafeInteger(s.durationMinutes)&&s.durationMinutes>=5&&s.durationMinutes<=1440)||s.canSchedule&&s.durationMinutes===null)fail();
 return{id:appointmentId(s.id),title:title(s.title),durationMinutes:s.durationMinutes,canSchedule:s.canSchedule};
}
function projectSlot(s){
 if(!s||!['available','held','booked','cancelled','blocked'].includes(s.status))fail();
 const startsAt=instant(s.startsAt),endsAt=instant(s.endsAt);if(Date.parse(endsAt)<=Date.parse(startsAt))fail();
 return{id:appointmentId(s.id),serviceId:appointmentId(s.serviceId),startsAt,endsAt,status:s.status,resourceKey:normalizeAppointmentResourceKey(s.resourceKey)};
}
export function projectProviderAvailability(value,businessId,expectedActorId){
 const identity=scope(value,businessId,expectedActorId);
 if(typeof value.truncated!=='boolean'||!Array.isArray(value.services)||!Array.isArray(value.slots)||value.services.length>MAX||value.slots.length>MAX)fail();
 // Older proposals fail closed when the one legacy flag cannot distinguish
 // a truncated service catalog from a truncated slot list.
 const servicesTruncated=value.servicesTruncated??value.truncated,slotsTruncated=value.slotsTruncated??value.truncated;
 if(typeof servicesTruncated!=='boolean'||typeof slotsTruncated!=='boolean'||value.truncated!==(servicesTruncated||slotsTruncated))fail();
 return{...identity,services:unique(value.services.map(projectService)),slots:unique(value.slots.map(projectSlot)),truncated:value.truncated,servicesTruncated,slotsTruncated};
}
export function projectProviderBatchProbe(value,businessId,expectedActorId,input){
 const identity=scope(value,businessId,expectedActorId),plan=expandAvailabilityBatch(input),service=projectService(value.service);
 if(service.id!==plan.command.serviceListingId||typeof value.conflict!=='boolean'||typeof value.windowAllowed!=='boolean'||!Array.isArray(value.matches)||value.matches.length>plan.count)fail();
 const matches=unique(value.matches.map(projectSlot));
 const starts=new Set();
 for(const row of matches){if(row.serviceId!==service.id||row.resourceKey!==plan.command.resourceKey||!plan.slots.some(s=>s.startsAt===row.startsAt&&s.endsAt===row.endsAt)||starts.has(row.startsAt))fail();starts.add(row.startsAt);}
 if(matches.length&&!value.conflict)fail();
 return{...identity,service,conflict:value.conflict,windowAllowed:value.windowAllowed,matches};
}
const dateNum=value=>{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Use YYYY-MM-DD dates.');const t=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==value)throw Error('Choose valid calendar dates.');return t;};
export function indiaDate(now=Date.now()){return new Date(now+330*60000).toISOString().slice(0,10);}
export function availabilityDates(first,last,weekdays=[0,1,2,3,4,5,6]){
 const a=dateNum(first),b=dateNum(last);if(b<a||b-a>13*DAY||!Array.isArray(weekdays)||!weekdays.length||new Set(weekdays).size!==weekdays.length||weekdays.some(x=>!Number.isInteger(x)||x<0||x>6))throw Error('Select dates within fourteen days and at least one weekday.');
 const dates=[];for(let t=a;t<=b;t+=DAY){const d=new Date(t);if(weekdays.includes(d.getUTCDay()))dates.push(d.toISOString().slice(0,10));}if(!dates.length)throw Error('No selected weekdays occur in this date range.');return dates;
}
export function prepareProviderBatch(context,input,now=Date.now()){
 if(!context||(context.servicesTruncated??context.truncated))throw Error('A complete provider service list is required. Refresh before scheduling.');
 const service=context.services.find(s=>s.id===input.serviceListingId&&s.canSchedule);
 if(!service)throw Error('Choose a verified provider service approved for booking.');
 const plan=previewAvailabilityBatch({action:'scheduleBatch',serviceListingId:service.id,localDates:availabilityDates(input.firstDate,input.lastDate,input.weekdays),startLocalTime:input.startLocalTime,endLocalTime:input.endLocalTime,resourceKey:input.resourceKey,expectedDurationMinutes:service.durationMinutes},now);
 // A positive match in the summary is useful feedback; the targeted server
 // probe, not this partial list, authoritatively checks all calendar rows.
 for(const row of context.slots){if(row.resourceKey!==plan.command.resourceKey)continue;for(const slot of plan.slots){if((row.status!=='cancelled'&&Date.parse(row.startsAt)<Date.parse(slot.endsAt)&&Date.parse(row.endsAt)>Date.parse(slot.startsAt))||(row.serviceId===service.id&&Date.parse(row.startsAt)===Date.parse(slot.startsAt)))throw Error('A selected resource already has a slot at this time. Choose another window or resource.');}}
 return{...plan,title:service.title};
}
export function summarizeProviderBatch(plan){const c=plan.command;return plan.title+' · '+plan.count+' slot'+(plan.count===1?'':'s')+' · '+c.expectedDurationMinutes+' min each · '+c.startLocalTime+'–'+c.endLocalTime+' IST · '+c.resourceKey+' · '+c.localDates.join(', ');}
function matchingRows(context,operation){
 if(!context||context.actorId!==operation.actorId||context.businessId!==operation.businessId)return null;
 const {plan,receipt}=operation,c=plan.command,matches=[];
 for(const [i,slot] of plan.slots.entries()){
  const found=context.matches.filter(row=>row.serviceId===c.serviceListingId&&row.resourceKey===c.resourceKey&&Date.parse(row.startsAt)===Date.parse(slot.startsAt)&&Date.parse(row.endsAt)===Date.parse(slot.endsAt)&&(!receipt||row.id===receipt.slots[i].slotId));
  if(found.length!==1||operation.beforeIds.has(found[0].id))return null;matches.push(found[0]);
 }
 return matches;
}
/** Shared web/native transaction state. No automatic write retries. A lost
 * reply can prove the requested windows now exist, not who created them. */
export function createProviderBatchPlanner({read,probe,send,render,now=Date.now,timeoutMs=12000}){
 let generation=0,disposed=false,controller=null,pending=null,context=null,operation=null,state={phase:'idle',context:null,plan:null,message:'',count:0};
 const emit=(phase,message='',count=0)=>{state={phase,context,plan:operation?.plan??null,message,count};if(!disposed)render(state);};
 const clear=()=>{generation++;controller?.abort();controller=null;pending=null;context=null;operation=null;emit('idle');};
 const isBusy=()=>['loading','confirm','saving','uncertain','rejected'].includes(state.phase);
 function run(task){if(pending)return pending;let timer;const serial=++generation,abort=new AbortController();controller=abort;const current=()=>!disposed&&generation===serial&&!abort.signal.aborted;
  const work=async()=>{try{await task(abort.signal,current);}catch(error){if(current())throw error;}};
  const timed=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Availability request timed out.')),timeoutMs);});
  pending=Promise.race([work(),timed]).catch(()=>{if(current()){if(operation?.dispatched)emit('uncertain','Change not confirmed. Check the current schedule before another action.');else if(operation){operation=null;emit('rejected','Availability could not be confirmed. Refresh the current schedule before another action.');}else emit('error','Availability could not be loaded. Refresh to try again.');}}).finally(()=>{clearTimeout(timer);abort.abort();if(generation===serial){controller=null;pending=null;}});
  return pending;
 }
 function load(businessId,expectedActorId){
  if(disposed||isBusy())return Promise.resolve();clear();emit('loading');
  return run(async(signal,current)=>{const result=projectProviderAvailability(await read(businessId,expectedActorId,signal),businessId,expectedActorId);if(!current())return;context=result;emit('ready',result.servicesTruncated?'The service list is incomplete; refresh before scheduling.':'');});
 }
 function prepare(input){
  if(disposed||!context||!['ready','invalid','success'].includes(state.phase))return false;
  try{const plan=prepareProviderBatch(context,input,now());operation={actorId:context.actorId,businessId:context.businessId,input:{...input,weekdays:[...input.weekdays]},plan,beforeIds:new Set(),receipt:null,dispatched:false};emit('confirm');return true;}
  catch(error){operation=null;emit('invalid',error instanceof Error?error.message:'Check the schedule.');return false;}
 }
 function cancel(){if(state.phase==='confirm'){operation=null;emit('ready');}}
 async function readBack(op,signal,current){
  const view=projectProviderBatchProbe(await probe(op.businessId,op.plan.command,op.actorId,signal),op.businessId,op.actorId,op.plan.command);if(!current())return;
  const records=matchingRows(view,op);
  // Retain the confirmed rows even when the booking history preview is capped.
  if(records){const merged=[...records,...context.slots.filter(s=>!records.some(r=>r.id===s.id))];context={...context,slots:merged.slice(0,MAX),slotsTruncated:context.slotsTruncated||merged.length>MAX,truncated:context.servicesTruncated||context.slotsTruncated||merged.length>MAX};}
  if(records){const count=records.length,ack=Boolean(op.receipt);operation=null;emit('success',ack?'Saved and verified in the current schedule.':'The requested slots are now present. The original response was not confirmed.',count);}
  else emit('uncertain','Not all requested slots could be verified. Check the schedule again; do not repeat the write.');
 }
 function confirm(){
  if(pending)return pending;if(disposed||state.phase!=='confirm'||!operation)return Promise.resolve();
  const op=operation;emit('saving');
  return run(async(signal,current)=>{
   let sent=false;
   try{
    const fresh=projectProviderBatchProbe(await probe(op.businessId,op.plan.command,op.actorId,signal),op.businessId,op.actorId,op.plan.command);if(!current())return;
    context={...context,services:context.services.map(s=>s.id===fresh.service.id?fresh.service:s)};
    if(!fresh.service.canSchedule||fresh.service.durationMinutes!==op.plan.command.expectedDurationMinutes||fresh.service.title!==op.plan.title)throw Error('Service or duration changed.');
    if(fresh.conflict||fresh.matches.length||!fresh.windowAllowed)throw Error('A requested time is unavailable.');
    // The exact probe has no existing matching rows. SQL rechecks under lock.
    op.beforeIds=new Set(fresh.matches.map(s=>s.id));sent=true;op.dispatched=true;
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

/** Cursors retain the exact database timestamp (including microseconds).
 * The client never computes an offset from a mutable calendar. */
export function normalizeProviderCalendarQuery(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['localDate','afterStart','afterId','slotId'].includes(k)))throw new AppointmentLifecycleError('Invalid calendar query.');
 try{dateNum(input.localDate);}catch{throw new AppointmentLifecycleError('Choose a valid calendar date.');}
 const paired=(input.afterStart!==undefined&&input.afterStart!==null)===(input.afterId!==undefined&&input.afterId!==null);
 if(!paired||input.slotId!=null&&input.afterId!=null)throw new AppointmentLifecycleError('Invalid calendar cursor.');
 let afterStart=null,afterId=null,slotId=null;
 if(input.afterStart!=null){if(typeof input.afterStart!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/i.test(input.afterStart)||!Number.isFinite(Date.parse(input.afterStart))||indiaDate(Date.parse(input.afterStart))!==input.localDate)throw new AppointmentLifecycleError('Invalid calendar cursor time.');afterStart=input.afterStart;afterId=appointmentId(input.afterId);}
 if(input.slotId!=null)slotId=appointmentId(input.slotId);
 return{localDate:input.localDate,afterStart,afterId,slotId};
}
export function projectProviderCalendar(value,businessId,expectedActorId,input){
 const identity=scope(value,businessId,expectedActorId),query=normalizeProviderCalendarQuery(input);
 if(value.localDate!==query.localDate||typeof value.hasMore!=='boolean'||!Array.isArray(value.slots)||value.slots.length>50||value.hasMore&&value.slots.length!==50)fail();
 const slots=unique(value.slots.map(s=>{if(typeof s?.canReopen!=='boolean')fail();return{...projectSlot(s),title:title(s.title),canReopen:s.canReopen};}));
 if(slots.some(s=>indiaDate(Date.parse(s.startsAt))!==query.localDate)||query.slotId&&(slots.length!==1||slots[0].id!==query.slotId||value.hasMore))fail();
 if(query.afterId&&slots.some(s=>s.id===query.afterId))fail();
 for(let i=1;i<slots.length;i++)if(Date.parse(slots[i].startsAt)<Date.parse(slots[i-1].startsAt))fail();
 // Preserve exact raw start as the cursor; page rows are otherwise ISO projected.
 let nextCursor=null;
 if(value.hasMore){const last=value.slots.at(-1),raw=value.nextCursor;if(!raw||raw.afterId!==last.id||!validTime(raw.afterStart)||Date.parse(raw.afterStart)!==Date.parse(last.startsAt))fail();const exact=normalizeProviderCalendarQuery({localDate:query.localDate,afterStart:raw.afterStart,afterId:raw.afterId});nextCursor={afterStart:exact.afterStart,afterId:exact.afterId};}
 else if(value.nextCursor!==null)fail();
 return{...identity,localDate:query.localDate,slots,hasMore:value.hasMore,nextCursor};
}
export function calendarSlotAction(slot,now=Date.now()){
 if(!slot||Date.parse(slot.startsAt)<=now)return null;
 if(['available','held'].includes(slot.status))return 'blockSlot';
 if(slot.status==='cancelled'&&slot.canReopen)return 'reopenSlot';
 return null;
}
const sameSlot=(a,b)=>a.id===b.id&&a.serviceId===b.serviceId&&a.startsAt===b.startsAt&&a.endsAt===b.endsAt&&a.resourceKey===b.resourceKey;
/** A page is for display; exact scoped slot reads guard mutations and readback. */
export function createProviderCalendarController({read,send,render,now=Date.now,timeoutMs=12000}){
 let context=null,stack=[],operation=null,pending=null,abort=null,epoch=0,disposed=false,state={phase:'idle',page:null,pageNumber:1,operation:null,message:''};
 const emit=(phase,message='')=>{state={phase,page:context,pageNumber:stack.length+1,operation:operation?{action:operation.action,slot:operation.slot}:null,message};if(!disposed)render(state);};
 const locked=()=>['loading','confirm','saving','uncertain','rejected'].includes(state.phase);
 const clear=()=>{epoch++;abort?.abort();pending=null;context=null;stack=[];operation=null;emit('idle');};
 function run(task,onError){
  if(pending)return pending;let timer;const serial=++epoch,controller=new AbortController();abort=controller;
  const current=()=>!disposed&&epoch===serial&&!controller.signal.aborted;
  const work=async()=>{try{await task(controller.signal,current);}catch(e){if(current())throw e;}};
  pending=Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Request timed out.')),timeoutMs);})]).catch(error=>{if(current())onError(error);}).finally(()=>{clearTimeout(timer);controller.abort();if(epoch===serial){abort=null;pending=null;}});
  return pending;
 }
 const firstQuery=localDate=>({localDate});
 function readPage(businessId,actorId,query,nextStack,success='ready'){
  emit('loading');
  return run(async(signal,current)=>{const result=projectProviderCalendar(await read(businessId,query,actorId,signal),businessId,actorId,query);if(!current())return;context=result;stack=nextStack;emit(success);},()=>{context=null;stack=[];emit('error','Calendar could not be loaded. Choose the date again.');});
 }
 function load(businessId,localDate,actorId){if(disposed||locked())return Promise.resolve();try{normalizeProviderCalendarQuery({localDate});}catch{emit('error','Choose a valid date.');return Promise.resolve();}clear();return readPage(businessId,actorId,firstQuery(localDate),[]);}
 function next(){if(disposed||locked()||!context?.nextCursor)return Promise.resolve();const cursor=context.nextCursor;return readPage(context.businessId,context.actorId,{localDate:context.localDate,...cursor},[...stack,cursor]);}
 function previous(){if(disposed||locked()||!context||!stack.length)return Promise.resolve();const previousStack=stack.slice(0,-1);return readPage(context.businessId,context.actorId,{localDate:context.localDate,...previousStack.at(-1)},previousStack);}
 function refresh(){if(disposed||locked()||!context)return Promise.resolve();return readPage(context.businessId,context.actorId,{localDate:context.localDate,...stack.at(-1)},stack);}
 function prepare(slotId){if(disposed||locked()||!context)return false;const slot=context.slots.find(s=>s.id===slotId),action=calendarSlotAction(slot,now());if(!action)return false;operation={slot,action,businessId:context.businessId,actorId:context.actorId,localDate:context.localDate,dispatched:false,ack:false};emit('confirm');return true;}
 function cancel(){if(state.phase==='confirm'){operation=null;emit('ready');}}
 async function exact(op,signal){const query={localDate:op.localDate,slotId:op.slot.id};const result=projectProviderCalendar(await read(op.businessId,query,op.actorId,signal),op.businessId,op.actorId,query);return result.slots[0];}
 async function readBack(op,signal,current){
  const row=await exact(op,signal);if(!current())return;
  if(sameSlot(row,op.slot)&&(op.action==='blockSlot'?row.status==='cancelled':['available','held','booked'].includes(row.status))){
   context={...context,slots:context.slots.map(s=>s.id===row.id?row:s)};operation=null;emit('success',op.ack?'Slot change verified in the calendar.':'The slot is now '+row.status+'. The original response was not confirmed.');
  }else emit('uncertain','Current slot status did not confirm the change. Check again; do not repeat an unconfirmed write.');
 }
 function confirm(){
  if(pending)return pending;if(disposed||state.phase!=='confirm'||!operation)return Promise.resolve();const op=operation;emit('saving');
  return run(async(signal,current)=>{const fresh=await exact(op,signal);if(!current())return;
   if(!sameSlot(fresh,op.slot)||fresh.status!==op.slot.status||calendarSlotAction(fresh,now())!==op.action)throw Object.assign(Error('Slot changed'),{status:409});
   op.dispatched=true;const receipt=await send({action:op.action,slotId:op.slot.id},op.actorId,signal);if(!current())return;
   if(!receipt||receipt.slotId!==op.slot.id||!(op.action==='blockSlot'?receipt.status==='cancelled':['available','held'].includes(receipt.status)))throw Error('Unconfirmed slot receipt');op.ack=true;
   await readBack(op,signal,current);
  },error=>{if(!op.dispatched||!op.ack&&[400,401,403,409,415,422].includes(error?.status)){operation=null;emit('rejected','The slot changed or the request was rejected. Refresh before another action.');}else emit('uncertain','Slot change not confirmed. Check the current slot before another action.');});
 }
 function reconcile(){if(pending)return pending;if(disposed||!['uncertain','rejected'].includes(state.phase)||!context)return Promise.resolve();if(!operation)return readPage(context.businessId,context.actorId,{localDate:context.localDate,...stack.at(-1)},stack);const op=operation;emit('saving');return run((signal,current)=>readBack(op,signal,current),()=>emit('uncertain','Slot change not confirmed. Check the current slot before another action.'));}
 return{load,next,previous,refresh,prepare,cancel,confirm,reconcile,clear,snapshot:()=>state,isBusy:locked,dispose:()=>{disposed=true;clear();}};
}
