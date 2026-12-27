// Local, read-only translator handoff. No external translation service, network,
// credentials, customer inputs, provider references or policy release content.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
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
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const code=process.argv[2];
 if(process.argv.length!==3||!code){process.stderr.write('Usage: node scripts/export-checkout-language-review.mjs <language-code>\n');process.exitCode=1;}
 else{try{process.stdout.write(JSON.stringify(createCheckoutLanguagePacket(code),null,2)+'\n');}catch{process.stderr.write('Unknown language code.\n');process.exitCode=1;}}
}
