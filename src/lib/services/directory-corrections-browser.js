import {createDirectoryCorrectionWorkspace} from './directory-corrections-workspace.js';
import {requestDirectoryCorrection} from './directory-corrections-client.js';
const statusLabel={pending:'Awaiting staff review',withdrawn:'Contact withdrawn', 'no-change':'Reviewed — no change'};
const reasonLabel=r=>r.replaceAll('-',' ');
const receiptText=r=>['Request: '+r.requestId,'Directory contact: '+r.directoryId,'Request type: '+r.requestType,'Reason: '+reasonLabel(r.reason),'Status: '+statusLabel[r.status],'Submitted: '+r.submittedAt,...(r.resolvedAt?['Resolved: '+r.resolvedAt]:[])].join('\n');
export function bindDirectoryCorrectionPanel(panel,{send=requestDirectoryCorrection,createElement=tag=>document.createElement(tag)}={}){
 const mode=panel.dataset.mode,actor=panel.dataset.actor,directoryId=panel.dataset.directory;
 const q=s=>panel.querySelector(s),fields=q('[data-correction-fields]'),read=q('[data-correction-read]'),prepare=q('[data-correction-prepare]'),review=q('[data-correction-review]'),summary=q('[data-correction-summary]'),confirm=q('[data-correction-confirm]'),cancel=q('[data-correction-cancel]'),status=q('[data-correction-status]'),result=q('[data-correction-result]'),next=q('[data-correction-next]'),queue=q('[data-correction-queue]'),load=q('[data-correction-load]'),more=q('[data-correction-more]');
 const field=name=>q('[data-field="'+name+'"]');
 const value=name=>field(name)?.value?.trim().toLowerCase()??'';
 const checked=name=>field(name)?.checked===true;
 let controller,lastQueue=null;
 const render=s=>{
  const busy=['loading','saving'].includes(s.phase),locked=busy||['review','uncertain','confirmed'].includes(s.phase);
  fields.disabled=locked;read.disabled=locked;if(prepare)prepare.disabled=locked;review.hidden=!s.command;
  confirm.disabled=busy;cancel.hidden=s.phase!=='review';confirm.textContent=s.phase==='uncertain'?'Reconcile exact action':'Confirm private action';
  next.hidden=s.phase!=='confirmed';
  summary.textContent=s.command?Object.entries(s.command).filter(([k])=>!['expectedActor','confirmed','reviewed'].includes(k)).map(([k,v])=>k+': '+v).join('\n'):'';
  result.textContent=s.receipt?receiptText(s.receipt):'';
  status.textContent=s.message??(s.phase==='saving'?'Confirming private action…':s.phase==='loading'?'Reading private requests…':s.phase==='confirmed'?'Confirmed and independently read back. Keep your request reference. This action does not itself change public contacts, verify providers or enable bookings.':s.phase==='review'?'Review the exact details before confirming. Nothing has been written.':'');
  if(queue){
   load.disabled=locked;more.disabled=locked;more.hidden=!s.queue?.hasMore;
   if(lastQueue!==s.queue){
    lastQueue=s.queue;queue.replaceChildren();
    if(s.queue?.items.length===0){const p=createElement('p');p.textContent='No pending requests on this page.';queue.append(p);}
    for(const item of s.queue?.items??[]){
     const li=createElement('li'),desc=createElement('p'),button=createElement('button');
     desc.textContent=receiptText(item);button.type='button';button.className='button button-secondary';button.textContent='Read this request';
     button.addEventListener('click',()=>{if(fields.disabled)return;field('requestId').value=item.requestId;void controller.read(item.requestId);});
     li.append(desc,button);queue.append(li);
    }
   }
   for(const button of queue.querySelectorAll('button'))button.disabled=locked;
  }
 };
 controller=createDirectoryCorrectionWorkspace({mode,actorId:actor,request:(command,signal)=>send({mode,command,signal}),render});
 read.addEventListener('click',()=>void controller.read(value('requestId')));
 load?.addEventListener('click',()=>void controller.page());
 more?.addEventListener('click',()=>void controller.page(true));
 prepare?.addEventListener('click',()=>{
  const input=mode==='reporter'?{action:'submit',requestId:value('requestId'),directoryId,requestType:value('requestType'),reason:value('reason'),confirmed:checked('confirmed')}:
   {action:'resolve',requestId:value('requestId'),decisionId:value('decisionId'),evidenceRef:value('evidenceRef'),outcome:value('outcome'),reviewed:checked('reviewed'),confirmed:checked('confirmed')};
  if(controller.prepare(input))confirm.focus();
 });
 cancel.addEventListener('click',()=>controller.cancel());confirm.addEventListener('click',()=>void controller.confirm());
 render(controller.snapshot());return controller;
}
