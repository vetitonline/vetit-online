// Offline translation review planning only. This file is not imported into
// customer bundles and cannot publish translations or change market settings.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createCheckoutReviewerTemplate} from './export-checkout-language-review.mjs';
import {normalizeGlobalLanguageTag} from '../src/lib/i18n/global-locales.js';
import {INDIAN_LANGUAGE_CODES} from '../src/lib/i18n/locales.js';
import {englishLegalSourceReviewPacket} from './legal-source-review.mjs';

const hash=value=>createHash('sha256').update(value,'utf8').digest('hex');
const roles=Object.freeze({
 general:Object.freeze(['language']),
 legal:Object.freeze(['language','legal']),
 veterinary:Object.freeze(['language','veterinary']),
 legal_veterinary:Object.freeze(['language','legal','veterinary']),
 legal_payment:Object.freeze(['language','legal','payment']),
 payment:Object.freeze(['language','payment']),
});
const namespaces=/^[a-z][a-z0-9_.-]{0,79}$/;
const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/;
const scripts=Object.freeze({latn:'Latin',beng:'Bengali',deva:'Devanagari',gujr:'Gujarati',knda:'Kannada',arab:'Arabic',mlym:'Malayalam',mtei:'Meetei_Mayek',orya:'Oriya',guru:'Gurmukhi',olck:'Ol_Chiki',taml:'Tamil',telu:'Telugu'});
const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
const isRecord=obj=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj);
const validText=value=>typeof value==='string'&&value.length<=20000&&value.length>0&&value===value.trim()&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value);
const exact=(obj,keys)=>isRecord(obj)&&Object.keys(obj).length===keys.length&&keys.every(key=>own(obj,key));
export function requiredTranslationReviewRoles(risk){
 if(typeof risk!=='string'||!own(roles,risk))throw Error('Unknown translation review risk.');
 return roles[risk];
}

// Context includes the document/version or semantic scope. A source edit,
// changed safety instruction, script, market, role requirement or context
// produces a new fingerprint. Candidate edits do not invalidate already
// reviewed text: the signed reviewed text has its own digest.
export function createTranslationReviewUnit({market,languageTag,namespace,key,source,risk,context,reviewNote=null}){
 const script=typeof languageTag==='string'?languageTag.split('-')[1]:null;
 if(!/^[A-Z]{2}$/.test(market??'')||typeof market!=='string'||normalizeGlobalLanguageTag(languageTag)!==languageTag||
  !own(scripts,script)||!namespaces.test(namespace??'')||typeof namespace!=='string'||
  !namespaces.test(key??'')||typeof key!=='string'||!validText(source)||!validText(context)||
  (reviewNote!==null&&!validText(reviewNote)))throw Error('Invalid translation source unit.');
 const requiredRoles=requiredTranslationReviewRoles(risk);
 const segmentId=market+':'+languageTag+':'+namespace+':'+key;
 const sourceSha256=hash(source);
 const fingerprint=hash(JSON.stringify(['vetit-translation-unit-v1',segmentId,sourceSha256,context,risk,requiredRoles,reviewNote]));
 return Object.freeze({market,languageTag,namespace,key,source,risk,context,reviewNote,requiredRoles,segmentId,sourceSha256,fingerprint});
}
function canonicalUnit(unit){
 if(!isRecord(unit))throw Error('Invalid review unit.');
 const current=createTranslationReviewUnit(unit);
 if(current.fingerprint!==unit.fingerprint||current.segmentId!==unit.segmentId||current.sourceSha256!==unit.sourceSha256||
  JSON.stringify(current.requiredRoles)!==JSON.stringify(unit.requiredRoles))throw Error('Review unit metadata changed.');
 return current;
}
function validReviewedText(unit,text){
 // Exact SKU label is intentionally unchanged; a script test is only a
 // structural guard, never evidence of accuracy or qualified review.
 if(!validText(text))return false;
 if(unit.namespace.startsWith('checkout.')&&unit.key==='sku')return text==='SKU';
 return new RegExp('\\p{Script='+scripts[unit.languageTag.split('-')[1]]+'}','u').test(text);
}
export function translationReviewPayload(unit,reviewedText,reviewerId,role){
 unit=canonicalUnit(unit);
 if(typeof reviewerId!=='string'||!idPattern.test(reviewerId)||!unit.requiredRoles.includes(role)||!validReviewedText(unit,reviewedText))throw Error('Invalid review payload.');
 return JSON.stringify(['vetit-translation-review-v1',unit.fingerprint,hash(reviewedText),reviewerId,role,'approve']);
}
// Trust must be supplied separately by an authorised operator, not in a
// translation return. Real-world identity/qualification checks are external.
// Revoking a trust entry or changing its key makes its prior receipts unusable.
export function verifyTranslationMemory(unit,memory,trustedReviewers){
 try{unit=canonicalUnit(unit);}catch{return false;}
 if(!exact(memory,['segmentId','fingerprint','reviewedText','receipts'])||memory.segmentId!==unit.segmentId||memory.fingerprint!==unit.fingerprint||!validReviewedText(unit,memory.reviewedText)||!Array.isArray(memory.receipts)||memory.receipts.length!==unit.requiredRoles.length||!Array.isArray(trustedReviewers))return false;
 const seenRoles=new Set(),seenPrincipals=new Set(),seenKeys=new Set();
 for(const receipt of memory.receipts){
  if(!exact(receipt,['reviewerId','role','signature'])||typeof receipt.reviewerId!=='string'||!idPattern.test(receipt.reviewerId)||!unit.requiredRoles.includes(receipt.role)||seenRoles.has(receipt.role)||typeof receipt.signature!=='string'||receipt.signature.length!==88)return false;
  const matches=trustedReviewers.filter(x=>isRecord(x)&&x.reviewerId===receipt.reviewerId);
  if(matches.length!==1)return false;
  const trusted=matches[0];
  if(trusted.active!==true||typeof trusted.principalId!=='string'||!idPattern.test(trusted.principalId)||seenPrincipals.has(trusted.principalId)||!Array.isArray(trusted.roles)||!trusted.roles.includes(receipt.role)||!Array.isArray(trusted.markets)||!trusted.markets.includes(unit.market)||!Array.isArray(trusted.languageTags)||!trusted.languageTags.includes(unit.languageTag)||typeof trusted.publicKey!=='string'||!trusted.publicKey.startsWith('-----BEGIN PUBLIC KEY-----'))return false;
  try{
   const key=createPublicKey(trusted.publicKey),signature=Buffer.from(receipt.signature,'base64');
   if(key.asymmetricKeyType!=='ed25519'||signature.length!==64||signature.toString('base64')!==receipt.signature)return false;
   const keyId=key.export({type:'spki',format:'der'}).toString('base64');
   if(seenKeys.has(keyId)||!verify(null,Buffer.from(translationReviewPayload(unit,memory.reviewedText,receipt.reviewerId,receipt.role),'utf8'),key,signature))return false;
   seenRoles.add(receipt.role);seenPrincipals.add(trusted.principalId);seenKeys.add(keyId);
  }catch{return false;}
 }
 return unit.requiredRoles.every(role=>seenRoles.has(role));
}
export function checkoutTranslationUnits(language){
 // Reuses the existing source-pinned, script-aware regional draft packet.
 // These are payment-safety UI phrases, not the actual released legal terms.
 const packet=createCheckoutReviewerTemplate(language);
 return Object.entries(packet.surfaces).flatMap(([surface,group])=>group.entries.map(row=>({
  unit:createTranslationReviewUnit({market:'IN',languageTag:packet.suggestedScriptTag,namespace:'checkout.'+surface,key:row.key,source:row.source,risk:'payment',
   context:'Test checkout UI; '+surface+'; '+packet.direction+'; no customer payment or order confirmation; separate released legal terms; review-context-v1',
   reviewNote:row.reviewNote}),
  draft:row.draft
 })));
}
export function createCheckoutTranslationReviewPlan(language,{memory=[],trustedReviewers=[]}={}){
 if(!Array.isArray(memory)||!Array.isArray(trustedReviewers))throw Error('Invalid review memory or trust registry.');
 const byId=new Map();
 for(const row of memory){
  if(!isRecord(row)||typeof row.segmentId!=='string')throw Error('Invalid translation memory entry.');
  if(byId.has(row.segmentId))throw Error('Duplicate translation memory entry.');
  byId.set(row.segmentId,row);
 }
 const pending=[],reusable=[];
 for(const {unit,draft} of checkoutTranslationUnits(language)){
  const saved=byId.get(unit.segmentId);
  if(saved&&verifyTranslationMemory(unit,saved,trustedReviewers)){
   reusable.push({segmentId:unit.segmentId,fingerprint:unit.fingerprint});
  }else{
   const reason=saved?(saved.fingerprint!==unit.fingerprint?'source_or_context_changed':'review_missing_or_invalid'):draft?'draft_needs_review':'translation_missing';
   pending.push({unit,draft,reason});
  }
 }
 // Output no reviewer identities, keys, signatures or stored reviewed text.
 return {version:1,market:'IN',language,counts:{total:pending.length+reusable.length,pending:pending.length,reusable:reusable.length},
  pending,reusable,status:'offline_review_plan_not_release_approval',customerActivation:false};
}
// An English draft is not a translation-ready legal document. Inventory
// existing source drafts without sending or exposing their wording.
export function translationReviewInventory(){
 const checkout=INDIAN_LANGUAGE_CODES.filter(code=>!['en','hi'].includes(code)).map(language=>{
  const rows=checkoutTranslationUnits(language);
  const drafts=rows.filter(row=>row.draft!==null).length;
  return {language,total:rows.length,drafts,missing:rows.length-drafts};
 });
 const legalSources=englishLegalSourceReviewPacket().documents.map(document=>({
  id:document.id,revision:document.sourceRevision,sourceSha256:document.sourceSha256,sourceReviewFingerprint:document.reviewFingerprint,
  requiredRoles:['language',...document.specialistRoles],decisionIds:document.decisionIds,
  sourceEvidenceChecks:document.evidence.length,sourceMarkersPresent:document.evidence.filter(row=>row.status==='repository_marker_present_not_live_verified').length,
  status:document.status,translationReady:false
 }));
 return {market:'IN',checkout,legalSources,customerActivation:false,status:'offline_inventory_not_release_approval'};
}
function loadLocalJson(path){
 const stat=statSync(path);
 if(!stat.isFile()||stat.size>5*1024*1024)throw Error('Review file must be local JSON under 5 MiB.');
 return JSON.parse(readFileSync(path,'utf8'));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [mode,language,...args]=process.argv.slice(2);
  let result;
  if(mode==='--inventory'&&!language&&!args.length)result=translationReviewInventory();
  else{
   if(mode!=='--plan'||!language||!(args.length===0||(args.length===4&&args[0]==='--memory'&&args[2]==='--trusted')))throw Error('Invalid review command.');
   const options=args.length?{memory:loadLocalJson(args[1]),trustedReviewers:loadLocalJson(args[3])}:{};
   result=createCheckoutTranslationReviewPlan(language,options);
  }
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
 }catch{process.stderr.write('Translation review plan failed. Use --inventory or --plan <language> [--memory <local.json> --trusted <operator-trust.json>].\n');process.exitCode=1;}
}
