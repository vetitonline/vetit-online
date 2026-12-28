import {createDirectoryInterestWorkspace} from './directory-interest-workspace.js';
import {requestDirectoryInterest} from './directory-interest-client.js';
const labels={pending:'Awaiting onboarding coordination','claim-linked':'Ownership claim ready for independent review',closed:'Interest closed'};
const receiptText=r=>['Request: '+r.requestId,'Directory contact: '+r.directoryId,'Status: '+labels[r.status],...(r.reason?['Reason: '+r.reason.replaceAll('-',' ')]:[]),...(r.claimId?['Private claim reference: '+r.claimId]:[]),'Submitted: '+r.submittedAt,...(r.resolvedAt?['Resolved: '+r.resolvedAt]:[]),...(r.requesterId?['Requester account: '+r.requesterId,'Private intake: '+r.intakeId]:[])].join('\n');
export function bindDirectoryInterestPanel(panel,{send=requestDirectoryInterest,createElement=tag=>document.createElement(tag)}={}){
 const mode=panel.dataset.mode,actor=panel.dataset.actor,directoryId=panel.dataset.directory;
 const q=s=>panel.querySelector(s),fields=q('[data-interest-fields]'),read=q('[data-interest-read]'),prepare=q('[data-interest-prepare]'),withdraw=q('[data-interest-withdraw]'),review=q('[data-interest-review]'),summary=q('[data-interest-summary]'),confirm=q('[data-interest-confirm]'),cancel=q('[data-interest-cancel]'),status=q('[data-interest-status]'),result=q('[data-interest-result]'),next=q('[data-interest-next]'),queue=q('[data-interest-queue]'),load=q('[data-interest-load]'),more=q('[data-interest-more]'),claimLink=q('[data-interest-claim-link]');
 const field=name=>q('[data-field="'+name+'"]');
 const value=name=>field(name)?.value?.trim().toLowerCase()??'';
 const checked=name=>field(name)?.checked===true;
 let controller,lastQueue=null;
 const render=s=>{
  const busy=['loading','saving'].includes(s.phase),locked=busy||['review','uncertain','confirmed'].includes(s.phase);
  fields.disabled=locked;read.disabled=locked;if(prepare)prepare.disabled=locked;
  if(withdraw)withdraw.disabled=locked||s.receipt?.status!=='pending';
  review.hidden=!s.command;confirm.disabled=busy;cancel.hidden=s.phase!=='review';confirm.textContent=s.phase==='uncertain'?'Reconcile exact action':'Confirm private action';next.hidden=s.phase!=='confirmed';
  summary.textContent=s.command?Object.entries(s.command).filter(([k])=>!['expectedActor','confirmed','reviewed'].includes(k)).map(([k,v])=>k+': '+v).join('\n'):'';
  result.textContent=s.receipt?receiptText(s.receipt):'';
  if(claimLink)claimLink.hidden=s.receipt?.status!=='claim-linked';
  status.textContent=s.message??(s.phase==='saving'?'Confirming private action…':s.phase==='loading'?'Reading private requests…':s.phase==='confirmed'?'Confirmed and independently read back. Keep your request reference. This action does not verify a provider, accept a claim or enable bookings or fees.':s.phase==='review'?'Review the exact details before confirming. Nothing has been written.':'');
  if(queue){
   load.disabled=locked;more.disabled=locked;more.hidden=!s.queue?.hasMore;
   if(lastQueue!==s.queue){
    lastQueue=s.queue;queue.replaceChildren();
    if(s.queue?.items.length===0){const li=createElement('li');li.textContent='No pending requests on this page.';queue.append(li);}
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
 controller=createDirectoryInterestWorkspace({mode,actorId:actor,request:(command,signal)=>send({mode,command,signal}),render});
 read.addEventListener('click',()=>void controller.read(value('requestId')));
 load?.addEventListener('click',()=>void controller.page());more?.addEventListener('click',()=>void controller.page(true));
 prepare?.addEventListener('click',()=>{
  const input=mode==='provider'?{action:'submit',requestId:value('requestId'),directoryId,confirmed:checked('confirmed')}:
   {action:'resolve',requestId:value('requestId'),decisionId:value('decisionId'),evidenceRef:value('evidenceRef'),outcome:value('outcome'),reason:value('reason'),claimId:value('claimId')||null,reviewed:checked('reviewed'),confirmed:checked('confirmed')};
  if(controller.prepare(input))confirm.focus();
 });
 withdraw?.addEventListener('click',()=>{if(controller.prepare({action:'withdraw',requestId:value('requestId'),decisionId:value('decisionId'),confirmed:checked('withdrawConfirmed')}))confirm.focus();});
 cancel.addEventListener('click',()=>controller.cancel());confirm.addEventListener('click',()=>void controller.confirm());render(controller.snapshot());return controller;
}
