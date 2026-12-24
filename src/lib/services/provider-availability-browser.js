import {createProviderBatchPlanner,indiaDate,summarizeProviderBatch} from './provider-availability.js';
import {getProviderAvailability,probeProviderAvailabilityBatch,sendAppointmentCommand} from './appointment-lifecycle-client.js';
/** Wire the actual form to the shared confirmed-write state. Scope is selected
 * only from the authenticated dashboard; initial read returns verified actor. */
export function bindProviderAvailabilityForm(form,{read=getProviderAvailability,probe=probeProviderAvailabilityBatch,send=sendAppointmentCommand,onBusy=()=>{},onVerified=()=>{},externalBusy=()=>false,now=Date.now,timeoutMs=12000}={}){
 const q=selector=>form.querySelector(selector);
 const fields=q('[data-batch-fields]'),service=q('[name=serviceListingId]'),review=q('[data-batch-review]'),summary=q('[data-batch-summary]'),status=q('[data-batch-status]'),confirm=q('[data-batch-confirm]'),cancel=q('[data-batch-cancel]'),check=q('[data-batch-check]'),refresh=q('[data-batch-refresh]'),ready=q('[data-batch-ready]');
 let scope=null,lastPhase=null;
 const first=q('[name=firstDate]'),last=q('[name=lastDate]');first.value=last.value=indiaDate(now()+86400000);
 const guarded=state=>['confirm','saving','uncertain','rejected'].includes(state.phase);
 function sync(state){
  const loading=state.phase==='loading',locked=guarded(state),other=externalBusy(),context=state.context?.businessId===scope?state.context:null;
  const eligible=context?.services.filter(s=>s.canSchedule)??[],selected=service.value;
  service.replaceChildren(new Option('Choose an approved service',''));
  eligible.forEach(s=>service.add(new Option(s.title+' · '+s.durationMinutes+' min',s.id)));
  if(eligible.some(s=>s.id===selected))service.value=selected;
  ready.textContent=context&&!eligible.length?'Complete provider verification and service approval before opening appointments.':'';
  fields.disabled=!context||context.servicesTruncated||!eligible.length||locked||loading||other;
  review.hidden=state.phase!=='confirm';summary.textContent=state.plan&&state.phase==='confirm'?summarizeProviderBatch(state.plan):'';
  confirm.disabled=cancel.disabled=other||state.phase!=='confirm';
  check.hidden=!['uncertain','rejected'].includes(state.phase);check.disabled=other||check.hidden;
  refresh.hidden=!scope||locked||loading;refresh.disabled=other||refresh.hidden;
  status.textContent=state.phase==='loading'?'Loading approved services…':state.phase==='saving'?'Saving and verifying availability…':state.message+(state.phase==='success'?' '+state.count+' slots verified.':'');
  onBusy(locked);
  const previous=lastPhase;lastPhase=state.phase;if(state.phase==='success'&&previous!=='success')onVerified();
 }
 const planner=createProviderBatchPlanner({read:(businessId,actorId,signal)=>read(businessId,{expectedUserId:actorId,signal}),probe:(businessId,command,actorId,signal)=>probe(businessId,command,{expectedUserId:actorId,signal}),send:(command,actorId,signal)=>send(command,{expectedUserId:actorId,signal}),render:sync,now,timeoutMs});
 form.addEventListener('submit',event=>{event.preventDefault();if(externalBusy()||fields.disabled)return;
  const input={serviceListingId:service.value,firstDate:first.value,lastDate:last.value,weekdays:[...form.querySelectorAll('[name=weekday]:checked')].map(el=>Number(el.value)),startLocalTime:q('[name=startLocalTime]').value,endLocalTime:q('[name=endLocalTime]').value,resourceKey:q('[name=resourceKey]').value};
  if(planner.prepare(input))confirm.focus();
 });
 confirm.addEventListener('click',()=>{if(!externalBusy()&&!confirm.disabled)void planner.confirm();});
 cancel.addEventListener('click',()=>{if(!externalBusy())planner.cancel();});
 check.addEventListener('click',()=>{if(!externalBusy())void planner.reconcile();});
 refresh.addEventListener('click',()=>{if(scope&&!externalBusy()&&!planner.isBusy())void planner.load(scope,planner.snapshot().context?.actorId);});
 return{setScope:businessId=>{if(businessId!==scope){scope=businessId;planner.clear();if(scope)void planner.load(scope);}else if(scope&&!planner.isBusy()&&planner.snapshot().phase!=='success')void planner.load(scope,planner.snapshot().context?.actorId);},clear:()=>{scope=null;planner.clear();},sync:()=>sync(planner.snapshot()),snapshot:planner.snapshot,dispose:planner.dispose};
}
