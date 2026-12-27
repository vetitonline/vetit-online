import {createDirectoryClaimWorkspace} from './directory-claim-workspace.js';
import {requestDirectoryClaim} from './directory-claims-client.js';
export function bindDirectoryClaimPanel(panel,{send=requestDirectoryClaim}={}){
 const mode=panel.dataset.mode,action=panel.dataset.action,actor=panel.dataset.actor,business=panel.dataset.business;
 const q=s=>panel.querySelector(s),fields=q('[data-claim-fields]'),read=q('[data-claim-read]'),prepare=q('[data-claim-prepare]'),review=q('[data-claim-review]'),summary=q('[data-claim-summary]'),confirm=q('[data-claim-confirm]'),cancel=q('[data-claim-cancel]'),status=q('[data-claim-status]'),result=q('[data-claim-result]'),next=q('[data-claim-next]');
 const val=name=>q('[data-field="'+name+'"]')?.value?.trim().toLowerCase()??'';
 const checked=name=>q('[data-field="'+name+'"]')?.checked===true;
 const scope=()=>({claimId:val('claimId'),...(mode==='owner'?{businessId:business}:{})});
 const render=s=>{
  const busy=['saving','loading'].includes(s.phase),locked=busy||['review','uncertain','confirmed'].includes(s.phase);
  fields.disabled=locked;if(read)read.disabled=locked;prepare.disabled=locked;
  review.hidden=!s.command;confirm.disabled=busy;cancel.hidden=s.phase!=='review';confirm.textContent=s.phase==='uncertain'?'Reconcile exact action':'Confirm private action';
  next.hidden=s.phase!=='confirmed';
  summary.textContent=s.command?Object.entries(s.command).filter(([key])=>key!=='expectedActor'&&key!=='confirmed').map(([key,value])=>key+': '+value).join('\n'):'';
  result.textContent=s.receipt?'Claim: '+s.receipt.claimId+'\nBusiness: '+s.receipt.businessId+'\nStatus: '+s.receipt.status+'\nOffer expiry: '+s.receipt.expiresAt:'';
  status.textContent=s.message??(s.phase==='saving'?'Confirming private claim…':s.phase==='loading'?'Reading private claim…':s.phase==='confirmed'?'Action confirmed and independently read back. No provider verification, publication, booking or fee was enabled.':s.phase==='review'?'Review these exact references before confirming. Nothing has been written.':'');
 };
 const controller=createDirectoryClaimWorkspace({mode,actorId:actor,request:(command,signal)=>send({mode,command,signal}),render});
 read?.addEventListener('click',()=>void controller.read(scope()));
 prepare.addEventListener('click',()=>{
  const input={...scope(),action,confirmed:true};
  if(action==='offer')Object.assign(input,{intakeId:val('intakeId'),businessId:val('businessId'),claimantId:val('claimantId')});
  if(action==='decide')Object.assign(input,{decisionId:val('decisionId'),outcome:val('outcome'),reason:val('reason'),evidenceRef:val('evidenceRef'),ownershipChecked:checked('ownershipChecked'),identityChecked:checked('identityChecked'),conflictsChecked:checked('conflictsChecked')});
  if(controller.prepare(input))confirm.focus();
 });
 cancel.addEventListener('click',()=>controller.cancel());
 confirm.addEventListener('click',()=>void controller.confirm());
 render(controller.snapshot());return controller;
}
