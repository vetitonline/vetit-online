// Internal read-only English source review packet, not a policy release or
// legal advice. Inspect only allowlisted repository source (no environment,
// customer records, external accounts, network or credentials).
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {LEGAL_PREVIEW_REVISION,legalPreviewDocuments} from '../src/lib/legal/policy-preview.js';

const hash=value=>createHash('sha256').update(value,'utf8').digest('hex');
const repositoryRoot=new URL('../',import.meta.url);
const readRepositorySource=path=>readFileSync(new URL(path,repositoryRoot),'utf8');
// These are operational questions for business and qualified advisers, not
// assumed answers or requests for sensitive information through ChatGPT.
export const LEGAL_SOURCE_DECISIONS=Object.freeze({
 identity:'Confirm the operating/contracting entity, trading name, market and authorised public business details.',
 contacts:'Confirm official support, privacy and grievance contact channels, accountable teams and escalation.',
 data:'Reconcile actual web, iOS, Android and backend data/processor inventory, purpose, access, retention, rights, permissions and deletion.',
 contracting:'Confirm the marketplace, seller, provider and customer contractual roles and who supplies goods or services.',
 catalogue:'Confirm seller/provider eligibility, permitted goods and services, verification, credentials, moderation and safety procedures.',
 finance:'Confirm approved fees and commission, taxes/invoicing, payment/settlement, reversals, chargebacks and refund responsibilities.',
 delivery:'Confirm actual carriers or fulfilment model, serviceability, fees, delivery estimates and exception handling.',
 returns:'Confirm product eligibility and limitations, cancellation/return process, inspection, remedies, refund terms and exceptions.',
 appointments:'Confirm provider booking/confirmation, cancellation/rescheduling, missed appointments, charges and remedy arrangements.',
 operations:'Confirm staffed operations, support handling, notification and exception escalation, release and end-to-end acceptance.',
 deletion:'Confirm actual deletion and anonymisation, retained obligations, authentication/session handling, public request path and completion evidence.',
});
// All facts below describe code that can be inspected, not a hosted
// deployment, live capability, legal compliance determination or signed test.
const evidence=(path,marker,description)=>Object.freeze({path,marker,description});
const evidenceMap=Object.freeze({
 privacy:[
  evidence('src/lib/auth/session-controller.js','export function createSessionController','Session controller and sign-out state.'),
  evidence('src/lib/seller/dispatch-address.js','export const canRevealDispatchAddress','Gated dispatch-address reveal boundary.'),
  evidence('src/lib/services/directory-privacy.js','export function directoryPrivacyEmail','Separate directory privacy contact configuration.'),
  evidence('src/lib/legal/account-deletion.js','export async function deletionIntakeResponse','Test account-deletion request and withdrawal intake.')
 ],
 terms:[
  evidence('src/lib/commerce/checkout-quote.js','export function calculateCheckoutQuote','Checkout quote calculation contract.'),
  evidence('src/lib/commerce/payable-policy-consent.js','export function payablePolicyReview','Current payable-policy review contract, not general agreement acceptance.'),
  evidence('src/lib/moderation/workflow.js','export function normalizeModerationCommand','Moderation command boundary.'),
  evidence('src/lib/support/intake.js','export const SUPPORT_TOPICS','Support topic and case intake contract.')
 ],
 'seller-terms':[
  evidence('src/lib/seller/onboarding.js','export function normalizeSellerOnboardingDetails','Seller onboarding input and receipt projection.'),
  evidence('src/lib/moderation/workflow.js','export async function executeModeration','Moderation operation boundary.'),
  evidence('src/lib/seller/operations.js','export async function readSellerOperations','Seller operations read contract.'),
  evidence('src/lib/seller/fulfilment-actions.js','export function allowTestFulfilmentActions','Gated forward fulfilment transitions.')
 ],
 'provider-terms':[
  evidence('src/lib/services/provider-profile.js','export function normalizeProviderProfile','Provider profile projection.'),
  evidence('src/lib/moderation/workflow.js','export async function loadModerationStatus','Moderation status boundary.'),
  evidence('src/lib/services/appointment-lifecycle.js','export function normalizeAppointmentPolicy','Appointment policy and lifecycle contract.')
 ],
 delivery:[
  evidence('src/lib/seller/dispatch-address.js','export async function dispatchAddressResponse','Scoped dispatch address response.'),
  evidence('src/lib/seller/fulfilment-actions.js','export function nextFulfilmentStatus','Forward fulfilment status transitions.'),
  evidence('src/lib/commerce/checkout-quote.js','export function calculateCheckoutQuote','Quote calculation; does not establish live carrier promises.')
 ],
 'returns-refunds':[
  evidence('src/lib/buyer/return-intake.js','export const returnInspectionDispositions','Return request, arrangement and inspection states.'),
  evidence('src/lib/buyer/cancellation-intake.js','export async function cancellationResponse','Cancellation intake, not automatic refund.'),
  evidence('src/lib/commerce/return-policy-release.js','export const canReleasePolicy','Separate return policy release authorization.'),
  evidence('src/lib/commerce/payable-policy-consent.js','export function payablePolicyReview','Payable-policy review contract.')
 ],
 appointments:[
  evidence('src/lib/services/appointment-lifecycle.js','export function previewAppointmentCancellation','Appointment cancellation and rescheduling policy calculations.'),
  evidence('src/lib/services/appointment-finance.js','export function projectAppointmentFinance','Recorded appointment payment/refund status projection; not bank settlement.'),
  evidence('src/lib/services/provider-profile.js','export function normalizeProviderProfile','Provider and service profile projection.')
 ],
 'animal-care':[
  evidence('src/lib/services/provider-profile.js','export function normalizeProviderProfile','Provider profile projection; not proof of credentials.'),
  evidence('src/lib/moderation/workflow.js','export function moderationNeedsReview','Review-needed moderation state; not completed veterinary verification.')
 ],
 support:[
  evidence('src/lib/support/intake.js','export const supportTransitions','Support intake and staff case transitions.'),
  evidence('src/lib/support/history.js','export function normalizeSupportThread','Case thread and follow-up contract.'),
  evidence('mobile/src/NativeSupport.tsx','export function NativeSupport','Shared iOS and Android support intake UI.')
 ],
 'account-deletion':[
  evidence('src/lib/legal/account-deletion.js','export const WITHDRAW_CONFIRMATION','Record or withdraw a Test request; not deletion execution.'),
  evidence('mobile/src/NativeAccountDeletion.tsx','export function NativeAccountDeletion','Shared native deletion-request UI.'),
  evidence('mobile/App.tsx','const DELETION_INTAKE=allowNativeTestDeletionIntake','Native Test-only feature boundary.')
 ]
});
const decisionsByDocument=Object.freeze({
 privacy:['identity','contacts','data','deletion'],
 terms:['identity','contracting','catalogue','finance','delivery','returns','appointments','operations','contacts'],
 'seller-terms':['identity','contracting','catalogue','finance','delivery','returns','operations'],
 'provider-terms':['identity','contracting','catalogue','appointments','data','finance','operations'],
 delivery:['delivery','finance','returns','operations'],
 'returns-refunds':['returns','finance','delivery','operations'],
 appointments:['appointments','finance','operations'],
 'animal-care':['catalogue','contracting','contacts','operations'],
 support:['contacts','operations','data'],
 'account-deletion':['identity','contacts','data','deletion','operations'],
});
const specialistRoles=id=>Object.freeze(['provider-terms','animal-care'].includes(id)?['legal','veterinary']:['legal']);
export function englishLegalSourceReviewPacket({readSource=readRepositorySource}={}){
 const documents=legalPreviewDocuments.map(document=>{
  const requirements=decisionsByDocument[document.id];
  const checks=evidenceMap[document.id];
  if(!requirements||!checks||requirements.some(key=>!Object.prototype.hasOwnProperty.call(LEGAL_SOURCE_DECISIONS,key)))throw Error('Legal review mapping incomplete.');
  const evidence=checks.map(check=>{
   let text=null;
   try{const source=readSource(check.path);if(typeof source==='string')text=source;}catch{}
   return {path:check.path,description:check.description,sourceSha256:text===null?null:hash(text),
    status:text===null?'source_unavailable':text.includes(check.marker)?'repository_marker_present_not_live_verified':'source_marker_changed'};
  });
  // Same immutable source digest as the translation inventory; technical
  // evidence and decision requirements are pinned separately.
  const sourceSha256=hash(JSON.stringify([LEGAL_PREVIEW_REVISION,document.id,document.title,document.paragraphs,document.review]));
  const evidenceSha256=hash(JSON.stringify(evidence));
  const reviewFingerprint=hash(JSON.stringify(['vetit-english-legal-review-v1','IN',sourceSha256,evidenceSha256,requirements.map(id=>[id,LEGAL_SOURCE_DECISIONS[id]]),specialistRoles(document.id)]));
  return {id:document.id,title:document.title,sourceRevision:LEGAL_PREVIEW_REVISION,sourceSha256,evidenceSha256,reviewFingerprint,
   paragraphs:document.paragraphs,requiredBeforePublication:document.review,decisionIds:requirements,
   specialistRoles:specialistRoles(document.id),evidence,status:'english_source_requires_approval',translationReady:false};
 });
 const decisions=Object.entries(LEGAL_SOURCE_DECISIONS).map(([id,question])=>({id,question,documents:documents.filter(doc=>doc.decisionIds.includes(id)).map(doc=>doc.id),status:'not_confirmed_in_review_packet'}));
 const evidence=documents.flatMap(doc=>doc.evidence);
 return {version:1,market:'IN',sourceRevision:LEGAL_PREVIEW_REVISION,
  summary:{documents:documents.length,ownerDecisionGroups:decisions.length,sourceEvidenceChecks:evidence.length,
   sourceMarkersPresent:evidence.filter(row=>row.status==='repository_marker_present_not_live_verified').length,translationReady:0},
  decisions,documents,status:'internal_draft_review_packet_not_approval',publicationEnabled:false,customerActivation:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==2)throw Error('No external input accepted.');
  process.stdout.write(JSON.stringify(englishLegalSourceReviewPacket(),null,2)+'\n');
 }catch{process.stderr.write('English legal source review packet failed. Check development checkout.\n');process.exitCode=1;}
}
