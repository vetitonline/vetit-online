import {createProviderCalendarController,calendarSlotAction,indiaDate} from './provider-availability.js';
import {getProviderCalendar,sendAppointmentCommand} from './appointment-lifecycle-client.js';
const time=value=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
export function bindProviderCalendar(form,{read=getProviderCalendar,send=sendAppointmentCommand,externalBusy=()=>false,onBusy=()=>{},onVerified=()=>{},now=Date.now,timeoutMs=12000}={}){
 const q=s=>form.querySelector(s),date=q('[name=localDate]'),load=q('[data-calendar-load]'),list=q('[data-calendar-list]'),pageLabel=q('[data-calendar-page]'),prev=q('[data-calendar-prev]'),next=q('[data-calendar-next]'),review=q('[data-calendar-review]'),summary=q('[data-calendar-summary]'),confirm=q('[data-calendar-confirm]'),cancel=q('[data-calendar-cancel]'),check=q('[data-calendar-check]'),status=q('[data-calendar-status]');
 let scope=null,phase=null;
 date.value=indiaDate(now());date.min=indiaDate(now()-86400000);date.max=indiaDate(now()+30*86400000);
 const guarded=s=>['confirm','saving','uncertain','rejected'].includes(s.phase);
 function sync(s){
  const locked=guarded(s),loading=s.phase==='loading',other=externalBusy(),page=s.page?.businessId===scope?s.page:null,disable=locked||loading||other;
  date.disabled=load.disabled=disable;prev.disabled=disable||!page||s.pageNumber<=1;next.disabled=disable||!page?.hasMore;
  status.textContent=loading?'Loading daily calendar…':s.phase==='saving'?'Saving and verifying slot…':s.message;
  pageLabel.textContent=page?page.localDate+' (IST) · Page '+s.pageNumber+' · '+page.slots.length+' slot'+(page.slots.length===1?'':'s'):'';
  list.replaceChildren();
  if(page&&!loading){
   if(!page.slots.length){const p=document.createElement('p');p.textContent='No appointment slots on this page.';list.append(p);}
   for(const slot of page.slots){const row=document.createElement('article'),title=document.createElement('strong'),detail=document.createElement('p');title.textContent=slot.title;detail.textContent=time(slot.startsAt)+'–'+time(slot.endsAt)+' IST · '+slot.resourceKey+' · '+(slot.status==='cancelled'?'Closed':slot.status);row.append(title,detail);const action=calendarSlotAction(slot,now());if(action){const b=document.createElement('button');b.type='button';b.textContent=action==='blockSlot'?'Review closing slot':'Review reopening slot';b.disabled=disable;b.addEventListener('click',()=>{if(!externalBusy()&&controller.prepare(slot.id))confirm.focus();});row.append(b);}list.append(row);}
  }
  review.hidden=s.phase!=='confirm';summary.textContent=s.phase==='confirm'&&s.operation?(s.operation.action==='blockSlot'?'Close ':'Reopen ')+s.operation.slot.title+' · '+time(s.operation.slot.startsAt)+'–'+time(s.operation.slot.endsAt)+' IST · '+s.operation.slot.resourceKey:'';
  confirm.disabled=cancel.disabled=other||s.phase!=='confirm';check.hidden=!['uncertain','rejected'].includes(s.phase);check.disabled=other||check.hidden;
  const previous=phase;phase=s.phase;onBusy(locked);if(s.phase==='success'&&previous!=='success')onVerified();
 }
 const controller=createProviderCalendarController({read:(id,query,actorId,signal)=>read(id,query,{expectedUserId:actorId,signal}),send:(command,actorId,signal)=>send(command,{expectedUserId:actorId,signal}),render:sync,now,timeoutMs});
 form.addEventListener('submit',e=>{e.preventDefault();if(scope&&!externalBusy()&&!controller.isBusy())void controller.load(scope,date.value,controller.snapshot().page?.actorId);});
 prev.addEventListener('click',()=>{if(!prev.disabled)void controller.previous();});next.addEventListener('click',()=>{if(!next.disabled)void controller.next();});
 confirm.addEventListener('click',()=>{if(!confirm.disabled)void controller.confirm();});cancel.addEventListener('click',()=>{if(!cancel.disabled)controller.cancel();});check.addEventListener('click',()=>{if(!check.disabled)void controller.reconcile();});
 return{setScope:id=>{if(id!==scope){scope=id;controller.clear();date.value=indiaDate(now());if(scope)void controller.load(scope,date.value);}},refresh:()=>{if(scope&&!controller.isBusy())void controller.refresh();},clear:()=>{scope=null;controller.clear();},sync:()=>sync(controller.snapshot()),snapshot:controller.snapshot,dispose:controller.dispose};
}
