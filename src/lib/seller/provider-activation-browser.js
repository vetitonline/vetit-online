import {normalizeActivationCommand,projectActivationReceipt} from './provider-activation.js';
/** Prepare a reviewed command from SSR-projected IDs, lock duplicates, and
 * require a new page read after any completed or uncertain write. */
export function bindProviderActivationForm(form,{fetchImpl=fetch,timeoutMs=12000}={}){
 const fields=form.querySelector('[data-fields]'),review=form.querySelector('[data-review]'),status=form.querySelector('[data-status]'),confirm=form.querySelector('[data-confirm]'),cancel=form.querySelector('[data-cancel]'),refresh=form.querySelector('[data-refresh]'),reviewText=form.querySelector('[data-review-text]');
 if(!fields||!review||!status||!confirm||!cancel||!refresh||!reviewText)return;
 let prepared=null,pending=false,locked=false;
 form.addEventListener('submit',event=>{
  event.preventDefault();if(prepared||pending||locked)return;
  try{
   const action=event.submitter?.value;
   if(form.dataset.mode==='owner'){
    if(action!=='request'||form.querySelector('[name=consent]')?.checked!==true)throw Error();
    prepared=normalizeActivationCommand({action,businessId:form.dataset.business,locationId:form.dataset.location,expectedRevision:form.dataset.revision,consent:true});
    reviewText.textContent='Request publication of the exact profile and location above. Both remain private until approved.';
   }else{
    if(!['approve','reject'].includes(action)||action==='approve'&&form.dataset.canApprove!=='true')throw Error();
    prepared=normalizeActivationCommand({action,requestId:form.dataset.request,expectedRevision:form.dataset.revision,reason:form.querySelector('[name=reason]')?.value??''});
    reviewText.textContent=(action==='approve'?'Approve this verified provider and exact location. No service is published.':'Reject this request. The provider details remain private.')+(prepared.reason?' Reason: '+prepared.reason:'');
   }
   fields.disabled=true;review.hidden=false;status.textContent='';confirm.focus();
  }catch{prepared=null;status.textContent='Confirm consent or enter a valid decision reason before continuing.';}
 });
 cancel.addEventListener('click',()=>{
  if(pending||locked)return;prepared=null;review.hidden=true;fields.disabled=false;reviewText.textContent='';status.textContent='';
 });
 confirm.addEventListener('click',async()=>{
  if(!prepared||pending||locked)return;
  pending=true;confirm.disabled=true;cancel.disabled=true;status.textContent='Saving reviewed action…';
  const body=prepared,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
   const response=await fetchImpl('/api/seller/provider-activation',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{'content-type':'application/json',accept:'application/json','x-vetit-expected-user':form.dataset.actor??''},body:JSON.stringify(body),signal:controller.signal});
   if(!response.ok||response.redirected)throw Error('Unconfirmed');
   const result=await response.json();if(result?.apiVersion!==1)throw Error('Unconfirmed');
   projectActivationReceipt(result.data,body);
   status.textContent='Reviewed action saved and confirmed. Refresh to see the current status.';
  }catch{status.textContent='The change could not be confirmed. Refresh before attempting any further action.';}
  finally{clearTimeout(timer);locked=true;pending=false;prepared=null;reviewText.textContent='';review.hidden=true;fields.disabled=true;refresh.hidden=false;refresh.focus();}
 });
}
