// Private staff browser workflow. The API, not this preview, is authoritative.
const limit=512*1024;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const text=v=>typeof v==='string'&&v.length>0;
const keys=['name','category','city','state','countryCode','businessPhone','website','sourceUrl','sourceType','checkedOn','reuseBasis'];
const checks=['sourceRights','publicBusinessContact','currentBusinessDetails','locationAndCategory'];
const invalid=()=>new Error('Select the original prepared batch, its completed review, a ready row and a valid request reference.');
const same=(a,b)=>a&&b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&JSON.stringify(a[k])===JSON.stringify(b[k]));
export async function prepareDirectoryIntakePreview({actorId,requestId,row,batchFile,reviewFile}){
 if(!uuid(actorId)||!uuid(requestId)||!Number.isInteger(row)||row<1||row>500||!batchFile||!reviewFile)throw invalid();
 if(!Number.isFinite(batchFile.size)||!Number.isFinite(reviewFile.size)||batchFile.size+reviewFile.size>limit)throw new Error('Files exceed the private intake limit. Prepare a smaller batch.');
 let batch,review;
 try{[batch,review]=await Promise.all([batchFile.text(),reviewFile.text()]).then(files=>files.map(file=>JSON.parse(file)));}catch{throw invalid();}
 if(batch?.schemaVersion!==1||batch.scope!=='private-research-only'||!Array.isArray(batch.candidates)||batch.count!==batch.candidates.length||batch.count>500||
  review?.schemaVersion!==1||review.scope!=='private-directory-review'||!Array.isArray(review.rows)||review.rows.length!==batch.count||!digest(review.batchFingerprint))throw invalid();
 const candidate=batch.candidates[row-1],decision=review.rows[row-1];
 if(!candidate||!decision||decision.row!==row||!digest(decision.fingerprint)||decision.decision!=='ready-for-staff-intake'||
  !same(candidate,decision.candidate)||!checks.every(k=>decision.checks?.[k]===true)||
  !keys.every(k=>k==='businessPhone'||k==='website'?candidate[k]===null||text(candidate[k]):text(candidate[k]))||
  !['none','distinct'].includes(decision.duplicateDisposition)||!['business-website','business-provided','licensed-feed'].includes(candidate.sourceType)||
  !['business-authorised','license-reviewed'].includes(candidate.reuseBasis)||candidate.countryCode!=='IN'||candidate.published!==false||candidate.verified!==false||candidate.bookingEnabled!==false)throw invalid();
 const body=JSON.stringify({expectedActor:actorId,requestId,row,batch,review,confirmed:true});
 if(new TextEncoder().encode(body).byteLength>limit)throw new Error('Files exceed the private intake limit. Prepare a smaller batch.');
 return Object.freeze({body,requestId,row,batchFingerprint:review.batchFingerprint,candidateFingerprint:decision.fingerprint,
  summary:keys.map(k=>candidate[k]??'Not provided'),note:typeof decision.note==='string'?decision.note:'',reviewedOn:typeof review.reviewedOn==='string'?review.reviewedOn:''});
}

export async function submitDirectoryIntakePreview(preview,send=globalThis.fetch){
 let response,data;
 try{
  response=await send('/api/admin/service-directory-intake',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'content-type':'application/json'},body:preview.body});
  data=await response.json();
 }catch{return {state:'uncertain'};}
 if(response.status===200&&data?.apiVersion===1&&data.state==='recorded'&&data.requestId===preview.requestId&&data.row===preview.row&&
  data.batchFingerprint===preview.batchFingerprint&&data.candidateFingerprint===preview.candidateFingerprint&&
  typeof data.savedAt==='string'&&Number.isFinite(Date.parse(data.savedAt))&&data.published===false&&data.ownershipVerified===false&&data.bookingEnabled===false)return {state:'recorded',savedAt:data.savedAt};
 if(response.status===409&&data?.apiVersion===1&&data.state==='conflict')return {state:'conflict'};
 // Even a later rejection may follow a previously ambiguous write. The UI
 // preserves the exact snapshot after any attempted dispatch until confirmed.
 if([400,401,403,404,413,415].includes(response.status)&&data?.apiVersion===1)return {state:'rejected'};
 return {state:'uncertain'};
}

export function bindDirectoryIntakePanel(panel,{send=globalThis.fetch}={}){
 const q=s=>panel.querySelector(s);
 const fields=q('[data-directory-fields]'),batch=q('[data-directory-batch]'),review=q('[data-directory-review]'),row=q('[data-directory-row]'),id=q('[data-directory-id]');
 const previewButton=q('[data-directory-preview]'),confirmation=q('[data-directory-confirmation]'),check=q('[data-directory-check]'),confirm=q('[data-directory-confirm]'),cancel=q('[data-directory-cancel]'),status=q('[data-directory-status]'),details=q('[data-directory-details]'),note=q('[data-directory-note]'),reference=q('[data-directory-reference]'),newEntry=q('[data-directory-new]');
 let snapshot=null,busy=false,attempted=false,complete=false,conflict=false;
 const show=(message)=>{status.textContent=message;};
 const update=()=>{fields.disabled=!!snapshot||busy;previewButton.disabled=!!snapshot||busy;
  confirmation.hidden=!snapshot;check.disabled=busy||complete||conflict;confirm.disabled=busy||complete||conflict||!check.checked;
  cancel.hidden=attempted;cancel.disabled=busy;newEntry.hidden=!complete;};
 previewButton.addEventListener('click',async()=>{
  if(busy||snapshot)return;busy=true;update();show('Reading files locally…');
  try{
   snapshot=await prepareDirectoryIntakePreview({actorId:panel.dataset.actor,requestId:id.value.trim().toLowerCase(),row:Number(row.value),batchFile:batch.files?.[0],reviewFile:review.files?.[0]});
   const labels=['Business','Category','City','State','Country','Public business phone','Website','Source URL','Source type','Source checked','Reuse basis'];
   details.textContent=labels.map((label,i)=>label+': '+snapshot.summary[i]).join('\n');
   note.textContent='Review date: '+snapshot.reviewedOn+'\nReview note: '+snapshot.note;
   reference.textContent=snapshot.requestId;check.checked=false;show('Preview only. No data has been sent. Check the source and retain the request reference before confirming.');
  }catch(error){show(error instanceof Error?error.message:'Unable to prepare a private preview.');}
  finally{busy=false;update();if(snapshot)check.focus();}
 });
 check.addEventListener('change',update);
 cancel.addEventListener('click',()=>{if(busy||attempted)return;snapshot=null;check.checked=false;details.textContent='';note.textContent='';reference.textContent='';show('Preview cancelled. Nothing was sent.');update();});
 confirm.addEventListener('click',async()=>{
  if(!snapshot||busy||complete||conflict||!check.checked)return;
  busy=true;attempted=true;check.checked=false;update();show('Confirming private record…');
  const result=await submitDirectoryIntakePreview(snapshot,send);
  busy=false;
  if(result.state==='recorded'){
   complete=true;show('Private intake confirmed and read back. No publication, provider verification or booking was enabled.');
   details.textContent='';note.textContent='';batch.value='';review.value='';snapshot=Object.freeze({requestId:snapshot.requestId});
  }else if(result.state==='conflict'){
   conflict=true;show('Conflicting record or request reference. Do not create a replacement. Retain the reference and original files for staff reconciliation.');
  }else{
   confirm.textContent='Reconcile the exact request';
   show(result.state==='rejected'?'Request rejected. If an earlier attempt was unclear, retain the same reference and files; resolve access or validation before retrying.':'Save was not confirmed. Retain the reference and files. You may explicitly reconcile this exact request; do not create a new reference.');
  }
  update();
 });
 update();
}
