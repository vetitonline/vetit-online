import {normalizeDirectoryReleaseCommand,projectDirectoryReleasePreview,projectDirectoryReleaseReceipt,validateDirectoryReleaseCandidate} from './directory-release.js';
export async function requestDirectoryRelease(command,fetchImpl=globalThis.fetch){
 const input=normalizeDirectoryReleaseCommand(command);
 const response=await fetchImpl('/api/admin/service-directory-release',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'content-type':'application/json','x-vetit-expected-user':input.expectedActor},body:JSON.stringify(input)});
 if(response.redirected||response.status!==200)throw Error('Directory action not confirmed.');
 const data=await response.json();if(data?.apiVersion!==1||data.state!=='available')throw Error('Directory action not confirmed.');
 return input.action==='inspect-intake'?projectDirectoryReleasePreview(data.item,input.intakeId):projectDirectoryReleaseReceipt(data.item,input);
}
export function bindDirectoryReleasePanel(panel,{send=requestDirectoryRelease}={}){
 const action=panel.dataset.action,actor=panel.dataset.actor,q=s=>panel.querySelector(s);
 const fields=q('[data-release-fields]'),inspect=q('[data-release-inspect]'),prepare=q('[data-release-prepare]'),review=q('[data-release-review]'),confirm=q('[data-release-confirm]'),cancel=q('[data-release-cancel]'),details=q('[data-release-details]'),summary=q('[data-release-summary]'),status=q('[data-release-status]'),next=q('[data-release-next]');
 const value=name=>q('[data-field="'+name+'"]')?.value?.trim()??'',check=name=>q('[data-field="'+name+'"]')?.checked===true;
 const ref=name=>value(name).toLowerCase();
 let item=null,command=null,busy=false,attempted=false,complete=false;
 const show=v=>status.textContent=v;
 const update=()=>{fields.disabled=busy||!!command||complete;inspect.disabled=fields.disabled;prepare.disabled=fields.disabled||!item;review.hidden=!command;confirm.disabled=busy||complete;cancel.hidden=attempted;cancel.disabled=busy;next.hidden=!complete;};
 const describe=()=>{details.textContent=item?Object.entries(item).filter(([key])=>key!=='candidate').map(([key,v])=>key+': '+(v??'—')).concat(item.candidate?Object.entries(item.candidate).map(([key,v])=>key+': '+(v??'—')):[]).join('\n'):'';};
 inspect.addEventListener('click',async()=>{
  if(busy||command||complete)return;
  item=null;describe();busy=true;update();show('Reading private reference…');
  try{
   const input=normalizeDirectoryReleaseCommand(action==='release'?{action:'inspect-intake',expectedActor:actor,intakeId:ref('intakeId')}:{action:'inspect-release',expectedActor:actor,publicId:ref('publicId')});
   item=await send(input);describe();
   show(action==='release'&&item.savedBy===actor?'A different administrator must review this intake.':'Inspect the exact details and retain the request reference before confirming.');
  }catch{show('Private reference unavailable. Check the account and reference.');}
  finally{busy=false;update();}
 });
 prepare.addEventListener('click',()=>{
  if(busy||command||complete||!item)return;
  try{
   const base={action,expectedActor:actor,requestId:ref('requestId'),evidenceRef:ref('evidenceRef'),confirmed:true};
   const input=normalizeDirectoryReleaseCommand(action==='release'?{...base,intakeId:ref('intakeId'),expectedFingerprint:item.candidateFingerprint,checkedOn:value('checkedOn'),sourceRights:check('sourceRights'),contactCurrent:check('contactCurrent'),publicContact:check('publicContact'),removalReady:check('removalReady')}:
    {...base,publicId:ref('publicId'),expectedReleaseRequestId:item.releaseRequestId,reason:value('reason')});
   if(action==='release')validateDirectoryReleaseCandidate(item,input);
   else if(item.publicId!==input.publicId||item.status==='withdrawn'&&item.withdrawalRequestId!==input.requestId)throw Error();
   command=Object.freeze(input);summary.textContent=Object.entries(command).filter(([k])=>k!=='expectedActor').map(([k,v])=>k+': '+v).join('\n');
   show('Review the exact action. Nothing has been written.');update();confirm.focus();
  }catch{show('Check the exact inspected reference, independent reviewer and required evidence checks.');}
 });
 cancel.addEventListener('click',()=>{if(busy||attempted)return;command=null;summary.textContent='';update();show('Confirmation cancelled. Nothing was written.');});
 confirm.addEventListener('click',async()=>{
  if(busy||complete||!command)return;
  busy=true;attempted=true;update();show('Confirming directory action…');
  try{
   item=projectDirectoryReleaseReceipt(await send(command),command);describe();complete=true;command=null;summary.textContent='';
   show('Confirmed and read back. Directory status: '+item.status+'. No provider verification, booking or fee was activated.');
  }catch{confirm.textContent='Reconcile exact request';show('Action not confirmed. Retain the exact reference and evidence. Reconcile only this same request; do not generate a replacement.');}
  finally{busy=false;update();}
 });
 update();
}
