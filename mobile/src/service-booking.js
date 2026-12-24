import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {appointmentId,normalizeAppointmentCommand,normalizeAppointmentPolicy} from '../../src/lib/services/appointment-lifecycle.js';
import {parseAppointmentTimestamp,APPOINTMENT_SLOT_PAGE_LIMIT,parseAppointmentSlotQuery,indiaSlotDate,APPOINTMENT_DAY_PAGE_LIMIT,sameAppointmentInstant} from '../../src/lib/services/appointment-slots.js';
import {requestAppointmentSlots} from '../../src/lib/services/appointment-client.js';
import {getAppointmentDashboard,getAppointmentPolicy,sendAppointmentCommand} from '../../src/lib/services/appointment-lifecycle-client.js';
import {projectCustomerAppointments} from './customer-appointments.js';
const id=appointmentId;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const timeEqual=sameAppointmentInstant;
const activeBooking=b=>['requested','confirmed'].includes(b.status);
const activeWaiting=w=>['waiting','offered'].includes(w.status);
function quoteView(quote,slots,serviceId,now,selection={}){
 if(typeof quote?.title!=='string'||!quote.title.trim()||quote.title.length>256||!Number.isSafeInteger(quote.priceMinor)||quote.priceMinor<0||! /^[A-Z]{3}$/.test(quote.currencyCode))throw Error('Invalid appointment quote');
 if(slots?.serviceListingId!==serviceId||!Array.isArray(slots.slots)||slots.slots.length>APPOINTMENT_SLOT_PAGE_LIMIT||typeof slots.truncated!=='boolean'||!['available','empty'].includes(slots.state)||(slots.state==='available')!==Boolean(slots.slots.length))throw Error('Invalid appointment availability');
 if(selection.localDate&&(slots.localDate!==selection.localDate||slots.slots.length>APPOINTMENT_DAY_PAGE_LIMIT||slots.truncated!==Boolean(slots.nextCursor)||slots.slots.some(s=>indiaSlotDate(Date.parse(s.startsAt))!==selection.localDate)))throw Error('Invalid calendar page');
 if(selection.slotId&&slots.slots.some(s=>s.id!==selection.slotId))throw Error('Wrong appointment slot');
 const seen=new Set();
 const available=slots.slots.map(s=>{
  const slotId=id(s.id),start=parseAppointmentTimestamp(s.startsAt),end=parseAppointmentTimestamp(s.endsAt);
  if(end<=start||seen.has(slotId))throw Error('Invalid appointment time');
  seen.add(slotId);return{id:slotId,startsAt:s.startsAt,endsAt:s.endsAt};
 }).filter(s=>Date.parse(s.startsAt)>now);
 return {quote:{title:quote.title,priceMinor:quote.priceMinor,currencyCode:quote.currencyCode,policy:normalizeAppointmentPolicy(quote.policy)},slots:available,truncated:slots.truncated,localDate:slots.localDate??null,nextCursor:slots.nextCursor??null};
}
function freshMatch(view,review,now){
 if(!same(view.quote,review.quote))return false;
 if(review.command.action==='joinWaitlist')return Date.parse(review.command.startsAt)>now;
 return view.slots.some(s=>s.id===review.slot.id&&timeEqual(s.startsAt,review.slot.startsAt)&&timeEqual(s.endsAt,review.slot.endsAt))&&Date.parse(review.slot.startsAt)>now;
}
function matchingRecords(dashboard,operation){
 const {command,quote,slot,serviceId}=operation;
 if(command.action==='book')return dashboard.bookings.filter(b=>b.serviceId===serviceId&&b.slotId===slot.id&&activeBooking(b)&&b.priceMinor===quote.priceMinor&&b.currency===quote.currencyCode&&timeEqual(b.startsAt,slot.startsAt)&&timeEqual(b.endsAt,slot.endsAt)&&same(b.policy,quote.policy));
 return dashboard.waitlist.filter(w=>w.serviceId===serviceId&&activeWaiting(w)&&timeEqual(w.startsAt,command.startsAt)&&timeEqual(w.endsAt,command.endsAt));
}
function hasExisting(dashboard,operation){
 return operation.command.action==='book'?dashboard.bookings.some(b=>activeBooking(b)&&b.slotId===operation.slot.id):dashboard.waitlist.some(w=>activeWaiting(w)&&w.serviceId===operation.serviceId);
}
/** Public quote and availability, verified customer identity, explicit review,
 * no automatic write replay, and exact fresh owner-scoped readback. */
export function createNativeServiceBooking({session,apiBaseUrl,testApiOrigin,serviceListingId,render,readPolicy=getAppointmentPolicy,readSlots=requestAppointmentSlots,read=getAppointmentDashboard,send=sendAppointmentCommand,now=Date.now,timeoutMs=12000}){
 const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin),serviceId=id(serviceListingId);
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>15000)throw Error('Invalid booking timeout');
 let owner=session.snapshot()?.userId??null,epoch=0,disposed=false,pending=null,controller,view=null,prepared=null,uncertain=null,receipt=null,completed=false,selection={},pageStack=[];
 const emit=(phase,result=null)=>{if(!disposed)render({phase,view,review:prepared,result,pageNumber:pageStack.length+1});};
 const clear=()=>{epoch++;controller?.abort();pending=null;controller=undefined;view=null;prepared=null;uncertain=null;receipt=null;completed=false;selection={};pageStack=[];emit('signin');};
 const unsub=session.subscribe(identity=>{const next=identity?.userId??null;if(next!==owner){owner=next;clear();}});
 function run(operation=null,requested=selection,requestedStack=pageStack){
  if(disposed)return Promise.resolve();if(pending)return pending;
  if(!owner){clear();return Promise.resolve();}
  if(completed)return Promise.resolve();
  const initial=owner,generation=++epoch,current=new AbortController();controller=current;
  const valid=()=>!disposed&&epoch===generation&&owner===initial&&!current.signal.aborted;
  const requireCurrent=()=>{if(!valid())throw Error('Session changed');};
  let timer,dispatched=false;
  view=null;prepared=null;emit(operation?'saving':'loading');
  async function auth(){
   const a=await session.getSession();requireCurrent();if(a.userId!==initial)throw Object.assign(Error('Session changed'),{status:401});
   return{baseUrl,accessToken:a.accessToken,expectedUserId:initial,signal:current.signal};
  }
  async function dashboard(){
   const opts=await auth();requireCurrent();const raw=await read(opts);requireCurrent();await auth();requireCurrent();
   return projectCustomerAppointments(raw,initial);
  }
  async function publicView(query){
   await auth();requireCurrent();
   const [q,s]=await Promise.all([readPolicy(serviceId,{baseUrl,signal:current.signal}),readSlots({baseUrl,serviceListingId:serviceId,...query,signal:current.signal})]);
   requireCurrent();await auth();requireCurrent();return quoteView(q,s,serviceId,now(),query);
  }
  const work=async()=>{
   if(uncertain&&!operation)return{dashboard:await dashboard()};
   const fresh=await publicView(operation?.slot?{slotId:operation.slot.id}:requested);
   if(!operation)return{view:fresh};
   if(!freshMatch(fresh,operation,now()))throw Object.assign(Error('Appointment changed'),{status:409});
   const before=await dashboard();
   if(before.truncated)throw Object.assign(Error('Incomplete customer records'),{status:409});
   if(hasExisting(before,operation))return{existing:true};
   const opts=await auth();requireCurrent();
   if(!freshMatch(fresh,operation,now()))throw Object.assign(Error('Appointment changed'),{status:409});
   dispatched=true;uncertain=operation;
   const reply=await send(operation.command,opts);requireCurrent();
   receipt=id(operation.command.action==='book'?reply?.bookingId:reply?.entryId);
   return{dashboard:await dashboard()};
  };
  const task=Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>{current.abort();reject(Error('Timeout'));},timeoutMs);})])
   .then(result=>{
    if(!valid())return;
    if(result.existing){completed=true;emit('existing');return;}
    if(result.dashboard){
     const matches=matchingRecords(result.dashboard,uncertain);
     if(!result.dashboard.truncated&&matches.length===1&&(!receipt||matches[0].id===receipt)){
      const kind=uncertain.command.action;uncertain=null;receipt=null;completed=true;emit('success',{kind,id:matches[0].id});
     }else emit('uncertain');
    }else{selection=requested;pageStack=requestedStack;view=result.view;emit('ready');}
   }).catch(error=>{
    if(disposed||epoch!==generation)return;
    if(operation&&dispatched&&!receipt&&[400,401,403,404,409,415,422].includes(error?.status))uncertain=null;
    emit(error?.status===401?'signin':uncertain?'uncertain':error?.status===409?'changed':'error');
   }).finally(()=>{clearTimeout(timer);if(epoch===generation){pending=null;controller=undefined;}});
  pending=task;return task;
 }
 function prepareBook(slotId){
  if(disposed||pending||prepared||uncertain||completed||!owner||!view)return false;
  const slot=view.slots.find(s=>s.id===slotId);if(!slot||Date.parse(slot.startsAt)<=now())return false;
  const quote=view.quote;
  prepared={serviceId,slot,quote,command:normalizeAppointmentCommand({action:'book',slotId,marketCode:'IN',expectedPriceMinor:quote.priceMinor,expectedCurrencyCode:quote.currencyCode,expectedPolicy:quote.policy})};emit('review');return true;
 }
 function prepareWaitlist(startsAt,endsAt){
  if(disposed||pending||prepared||uncertain||completed||!owner||!view)return false;
  try{
   if(parseAppointmentTimestamp(startsAt)<=now()||parseAppointmentTimestamp(endsAt)<=parseAppointmentTimestamp(startsAt))return false;
   const command=normalizeAppointmentCommand({action:'joinWaitlist',serviceListingId:serviceId,marketCode:'IN',startsAt,endsAt});
   prepared={serviceId,quote:view.quote,slot:null,command};emit('review');return true;
  }catch{return false;}
 }
 function cancel(){if(!pending&&prepared){prepared=null;emit('ready');}}
 function browse(query,stack){
  if(disposed||pending||prepared||uncertain||completed||!owner)return Promise.resolve();
  return run(null,query,stack);
 }
 function loadDay(localDate){
  try{parseAppointmentSlotQuery(new URLSearchParams({serviceListingId:serviceId,localDate}),now());}catch{return Promise.resolve();}
  return browse({localDate},[]);
 }
 function nextPage(){const cursor=view?.nextCursor;if(!selection.localDate||!cursor)return Promise.resolve();return browse({localDate:selection.localDate,...cursor},[...pageStack,cursor]);}
 function previousPage(){if(!selection.localDate||!pageStack.length)return Promise.resolve();const stack=pageStack.slice(0,-1);return browse({localDate:selection.localDate,...stack.at(-1)},stack);}

 return{load:()=>run(),loadDay,nextPage,previousPage,browseDefault:()=>browse({},[]),prepareBook,prepareWaitlist,cancel,confirm:()=>pending??(prepared?run(prepared):Promise.resolve()),clear,dispose(){disposed=true;clear();unsub();}};
}

/** India launch waiting-list dates are whole local days, inclusive of the last
 * selected day. Server receives an explicit half-open timestamp window. */
export function indiaWaitlistWindow(first,last){
 if(typeof first!=='string'||typeof last!=='string'||! /^\d{4}-\d{2}-\d{2}$/.test(first)||! /^\d{4}-\d{2}-\d{2}$/.test(last))throw Error('Invalid date');
 const start=parseAppointmentTimestamp(first+'T00:00:00+05:30'),end=parseAppointmentTimestamp(last+'T00:00:00+05:30')+86400000;
 if(end<=start||end-start>31*86400000)throw Error('Invalid date window');
 return {startsAt:new Date(start).toISOString(),endsAt:new Date(end).toISOString()};
}
