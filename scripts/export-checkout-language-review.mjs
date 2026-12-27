// Local, read-only translator handoff. No external translation service, network,
// credentials, customer inputs, provider references or policy release content.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {readFileSync,statSync} from 'node:fs';
import {checkoutRecoverySourceCopy} from '../src/lib/commerce/checkout-status-panel.js';
import {checkoutAdmissionSourceCopy} from '../src/lib/commerce/guarded-checkout-context.js';
import {checkoutPreparationSourceCopy} from '../src/lib/commerce/guarded-checkout-flow.js';
import {checkoutConsentSourceCopy} from '../src/lib/commerce/payable-policy-panel.js';
import {checkoutLanguageReview} from '../src/lib/i18n/checkout-language-review.js';
import {consentDrafts,CONSENT_DRAFT_SOURCE_SHA256} from '../src/lib/i18n/checkout-consent-drafts.js';
import {recoveryDrafts,RECOVERY_DRAFT_SOURCE_SHA256} from '../src/lib/i18n/checkout-recovery-drafts.js';

import {admissionDrafts,preparationDrafts,ADMISSION_DRAFT_SOURCE_SHA256,PREPARATION_DRAFT_SOURCE_SHA256} from '../src/lib/i18n/checkout-stage-drafts.js';

const hash=value=>createHash('sha256').update(value,'utf8').digest('hex');
const scriptTags=Object.freeze({as:'as-beng',bn:'bn-beng',brx:'brx-deva',doi:'doi-deva',gu:'gu-gujr',hi:'hi-deva',kn:'kn-knda',ks:'ks-arab',kok:'kok-deva',mai:'mai-deva',ml:'ml-mlym',mni:'mni-mtei',mr:'mr-deva',ne:'ne-deva',or:'or-orya',pa:'pa-guru',sa:'sa-deva',sat:'sat-olck',sd:'sd-arab',ta:'ta-taml',te:'te-telu',ur:'ur-arab',en:'en-latn'});
const notes=Object.freeze({
 not_recorded:'Must not imply no money was taken.',
 verified:'Details verified for review only; not an order or payment confirmation.',
 prepared:'Charges ready for review only; preserve the explicit acceptance instruction.',
 expired:'Preserve the expired hold/review meaning; checking recorded status is not a payment retry.',
 prepare:'Checking final charges must not imply making a payment.',
 confirmation_pending:'Must not imply an order is confirmed.',
 recovery_required:'Preserve the explicit warning not to pay again for this checkout.',
 recovery_resolved:'Recorded recovery is not confirmation of funds arriving at the bank.',
 unavailable:'Do not imply it is safe to retry a payment.',
 caution:'Preserve explicit warning against a second payment and the support route.',
 already_accepted:'Only test acceptance is recorded; no payment has been taken here.',
 uncertain:'Never imply acceptance was confirmed or invite automatic resubmission.',
 new_checkout_required:'Do not say that a new payment should be made.',
 locale:'Released policy language stays English (India); UI translation does not translate policy terms.',
 total:'Use final payable total; do not confuse with subtotal.',
 notice:'Preserve the Test-only scope and no-payment/no-order meaning.'
});
export function buildTranslationReviewSurface(source,candidate,status,expectedSourceSha256){
 const entries=Object.keys(source).sort().map(key=>({key,source:source[key],sourceSha256:hash(source[key]),draft:candidate?.[key]??null,reviewNote:notes[key]??null}));
 const sourceSha256=hash(JSON.stringify(entries.map(({key,sourceSha256})=>[key,sourceSha256])));
 if(status==='draft_needs_review'&&(sourceSha256!==expectedSourceSha256||!candidate||Object.keys(candidate).length!==entries.length||entries.some(row=>typeof row.draft!=='string'||!row.draft.trim())))
  return {status:'draft_stale',sourceSha256,draftSourceSha256:expectedSourceSha256??null,entries:entries.map(row=>({...row,draft:null}))};
 return {status,sourceSha256,draftSourceSha256:status==='draft_needs_review'?expectedSourceSha256:null,entries};
}
export function createCheckoutLanguagePacket(code){
 const entry=checkoutLanguageReview().find(x=>x.code===code);
 if(!entry)throw Error('Select a registered Indian checkout language.');
 return {version:2,language:code,suggestedScriptTag:scriptTags[code],scriptSelectionNeedsReview:true,
  direction:['ks','sd','ur'].includes(code)?'rtl':'ltr',
  legalDisclosure:'Not included. Exact released wording requires its own qualified review and versioned approval.',
  recovery:buildTranslationReviewSurface(checkoutRecoverySourceCopy(),recoveryDrafts[entry.recoveryDraftTag],entry.recovery,RECOVERY_DRAFT_SOURCE_SHA256),
  consent:buildTranslationReviewSurface(checkoutConsentSourceCopy(),consentDrafts[entry.consentDraftTag],entry.consent,CONSENT_DRAFT_SOURCE_SHA256),
  admission:buildTranslationReviewSurface(checkoutAdmissionSourceCopy(),admissionDrafts[entry.admissionDraftTag],entry.admission,ADMISSION_DRAFT_SOURCE_SHA256),
  preparation:buildTranslationReviewSurface(checkoutPreparationSourceCopy(),preparationDrafts[entry.preparationDraftTag],entry.preparation,PREPARATION_DRAFT_SOURCE_SHA256)};
}
// A separate offline handoff format, never consumed by customer code.
// Reviewers may fill the two editable fields only; source and draft provenance
// must match the exact current packet. A valid return is not release approval.
const surfaces=Object.freeze(['recovery','consent','admission','preparation']);
const reviewScripts=Object.freeze({beng:'Bengali',deva:'Devanagari',gujr:'Gujarati',knda:'Kannada',arab:'Arabic',mlym:'Malayalam',mtei:'Meetei_Mayek',orya:'Oriya',guru:'Gurmukhi',olck:'Ol_Chiki',taml:'Tamil',telu:'Telugu'});
const exactKeys=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(key=>Object.hasOwn(obj,key));
export function createCheckoutReviewerTemplate(code){
 if(['en','hi'].includes(code))throw Error('Select a regional draft or missing language.');
 const packet=createCheckoutLanguagePacket(code);
 return {version:1,language:code,suggestedScriptTag:packet.suggestedScriptTag,direction:packet.direction,
  purpose:'Translation review only; not legal translation or release approval.',
  surfaces:Object.fromEntries(surfaces.map(name=>[name,{sourceSha256:packet[name].sourceSha256,
   status:packet[name].status,entries:packet[name].entries.map(entry=>({...entry,decision:null,reviewedText:null}))}]))};
}
export function validateCheckoutReviewerReturn(input){
 const fail=message=>{throw Error(message);};
 if(!exactKeys(input,['version','language','suggestedScriptTag','direction','purpose','surfaces'])||input.version!==1||typeof input.language!=='string')fail('Invalid review template.');
 const expected=createCheckoutReviewerTemplate(input.language);
 for(const key of ['suggestedScriptTag','direction','purpose'])if(input[key]!==expected[key])fail('Review template metadata has changed.');
 if(!exactKeys(input.surfaces,surfaces))fail('Missing or unexpected review surface.');
 const script=new RegExp('\\p{Script='+reviewScripts[expected.suggestedScriptTag.split('-')[1]]+'}','u');
 const counts={accept:0,revise:0,translate:0};
 for(const name of surfaces){
  const current=expected.surfaces[name],actual=input.surfaces[name];
  if(!exactKeys(actual,['sourceSha256','status','entries'])||actual.sourceSha256!==current.sourceSha256||actual.status!==current.status||!Array.isArray(actual.entries)||actual.entries.length!==current.entries.length)fail('Stale or incomplete surface: '+name);
  const entries=new Map();
  for(const row of actual.entries){
   if(!exactKeys(row,['key','source','sourceSha256','draft','reviewNote','decision','reviewedText'])||typeof row.key!=='string'||entries.has(row.key))fail('Invalid or duplicate review key in '+name);
   entries.set(row.key,row);
  }
  for(const source of current.entries){
   const row=entries.get(source.key),label=name+'.'+source.key;
   if(!row||['source','sourceSha256','draft','reviewNote'].some(key=>row[key]!==source[key]))fail('Source or candidate changed: '+label);
   const validDecision=source.draft===null?row.decision==='translate':row.decision==='accept'||row.decision==='revise';
   if(!validDecision)fail('Missing or invalid review decision: '+label);
   const value=row.reviewedText;
   if(typeof value!=='string'||!value.trim()||value!==value.trim()||value.length>1000||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value))fail('Invalid reviewed text: '+label);
   // SKU is the one intentionally unchanged technical label.
   if(source.key==='sku'?value!=='SKU':!script.test(value))fail('Expected script or SKU label missing: '+label);
   if(row.decision==='accept'&&value!==source.draft)fail('Accepted text must match current draft: '+label);
   if(row.decision==='revise'&&value===source.draft)fail('Use accept for an unchanged draft: '+label);
   counts[row.decision]++;
  }
 }
 return {language:expected.language,scriptTag:expected.suggestedScriptTag,direction:expected.direction,counts,
  complete:true,status:'review_return_validated_not_approved',requiresIndependentReview:true,customerActivation:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,arg,...extra]=process.argv.slice(2);
 try{
  if(!mode||extra.length)throw Error('Usage: node scripts/export-checkout-language-review.mjs <language> | --template <language> | --validate <review.json>');
  let result;
  if(mode==='--template'&&arg)result=createCheckoutReviewerTemplate(arg);
  else if(mode==='--validate'&&arg){
   // Local explicit file only. No remote fetch, no write or import to runtime.
   const stat=statSync(arg);if(!stat.isFile()||stat.size>1024*1024)throw Error('Review file must be a regular JSON file under 1 MiB.');
   result=validateCheckoutReviewerReturn(JSON.parse(readFileSync(arg,'utf8')));
  }else if(!arg&&!mode.startsWith('-'))result=createCheckoutLanguagePacket(mode);
  else throw Error('Invalid review command.');
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
 }catch(error){process.stderr.write('Checkout language review failed. Check template, source hashes, script and review decisions.\n');process.exitCode=1;}
}
