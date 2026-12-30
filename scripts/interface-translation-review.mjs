// Offline, source-pinned review inventory for selected shared UI dictionaries.
// No customer runtime import, translation vendor, database, or release action.
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {INDIAN_LANGUAGE_CODES} from '../src/lib/i18n/locales.js';
import {nativeShellCopy} from '../src/lib/i18n/native-shell.js';
import {workspaceCopy,orderStatusLabel,recordedPaymentCopy} from '../src/lib/marketplace/workspace-copy.js';
import {sellerCatalogueCopy} from '../src/lib/seller/catalogue-copy.js';
import {sellerVerificationCopy} from '../src/lib/seller/verification-copy.js';
import {bulkStockCopy} from '../src/lib/seller/bulk-stock.js';
import {stockHealthCopy} from '../src/lib/seller/stock-health.js';
import {createCheckoutReviewerTemplate} from './export-checkout-language-review.mjs';
import {createTranslationReviewUnit,verifyTranslationMemory,requiredTranslationReviewRoles} from './translation-review-memory.mjs';
import {operationalInterfaceSources} from './operational-interface-sources.mjs';

const markets='IN';
const languages=INDIAN_LANGUAGE_CODES.filter(code=>code!=='en');
const orderStates=['pending','confirmed','processing','fulfilled','cancelled','refunded','packed','shipped','delivered','unknown'];
const paymentStates=['unavailable','not_recorded','review_required','pending','authorized','captured','failed','refunded','cancelled'];
const buyerPaymentKeys=new Set(['ordersintro','total','subtotal','delivery','tax','items','preview','checkout','unavailable','unknowntotal','unpriced']);
const sellerPaymentKeys=new Set(['price','variantprice','pricing','invalid','add','readonly']);
const orderCopy=language=>Object.fromEntries(orderStates.map(state=>[state,orderStatusLabel(state,language)]));
function paymentCopy(language){
 const common=recordedPaymentCopy({state:'unavailable'},language);
 return {title:common.title,note:common.note,...Object.fromEntries(paymentStates.map(state=>[state,recordedPaymentCopy(
  ['unavailable','not_recorded','review_required'].includes(state)?{state}:{state:'recorded',status:state},language
 ).status]))};
}
// Keys are contextual: equal English phrases in different workflows do not
// imply equal meanings or share approval. New nonliteral values fail closed.
const groups=[
 {namespace:'interface.seller-verification',read:sellerVerificationCopy,context:'Shared website and native seller business verification record. Rejected represents both correction requests and rejection; the authorised application review gives the actual outcome. Never imply approval, resubmission rights or publication from these labels.',risk:()=> 'legal'},
 {namespace:'interface.native-shell',read:nativeShellCopy,context:'Native navigation, session/browser handoff and local preview cart; iOS and Android. A preview cart is not stock reservation or an order.',risk:key=>key.startsWith('cart')||key==='emptycart'||key==='clearcart'?'payment':'general'},
 {namespace:'interface.buyer-workspace',read:workspaceCopy,context:'Web and native buyer orders and preview cart. Saved amounts and seller tracking are not new orders or live verification.',risk:key=>buyerPaymentKeys.has(key)?'payment':'general'},
 {namespace:'interface.order-status',read:orderCopy,context:'Buyer order lifecycle labels; order state must not be mistaken for live payment status or delivery confirmation.',risk:key=>key==='refunded'?'payment':'general'},
 {namespace:'interface.recorded-payment',read:paymentCopy,context:'Saved payment status on buyer orders; not live verification, settlement or confirmation of funds received.',risk:()=> 'payment'},
 {namespace:'interface.seller-catalogue',read:sellerCatalogueCopy,context:'Seller catalogue editor and review/website handoff. Saving or submitting a draft is not publishing; preserve quantity, currency and pricing units.',risk:key=>sellerPaymentKeys.has(key)?'payment':'general',deferred:['results']},
 {namespace:'interface.seller-bulk-stock',read:bulkStockCopy,context:'Test seller bulk stock review and mutation receipts. Unconfirmed changes must not be repeated or described as successful.',risk:()=> 'general'},
 {namespace:'interface.seller-stock-health',read:stockHealthCopy,context:'Test seller stock health; reserved, on-hand and available stock are distinct. Threshold editing does not publish listings.',risk:()=> 'general'},
];
const sourceApprovalRequired=risk=>requiredTranslationReviewRoles(risk).includes('legal');
const specialistNote='This operational UI source requires English legal review first; for veterinary-sensitive review also confirm animal-safety meaning with a qualified veterinary reviewer. This is not an approved legal policy or compliance claim.';
const scope='selected_shared_and_operational_static_ui_only';
const paymentNote='Preserve exact distinctions among preview, recorded status, confirmed order, payment authorisation, capture, refund and settlement. Do not suggest another payment or imply confirmation from a display label. Preserve any stated INR/paise units and numerical limits.';
function literalEntries(en,hi,prefix='',deferred=new Set(),seenDeferred=new Set()){
 if(!en||typeof en!=='object'||Array.isArray(en)||!hi||typeof hi!=='object'||Array.isArray(hi))throw Error('Invalid interface dictionary.');
 const rows=[];
 for(const [raw,value] of Object.entries(en)){
  const path=prefix?prefix+'.'+raw:raw,key=path.toLowerCase();
  const candidate=hi[raw];
  if(typeof value==='function'&&typeof candidate==='function'&&deferred.has(path)){seenDeferred.add(path);continue;}
  if(typeof value==='string'&&typeof candidate==='string'){
   if(!value.trim()||value!==value.trim())throw Error('Invalid interface source text.');
   // Explicit English fallback is a missing translation, not a reviewed
   // Hindi candidate; technical labels will need separate reviewer handling.
   rows.push({key,source:value,hindiDraft:value===candidate?null:candidate});
  }else if(value&&typeof value==='object'&&!Array.isArray(value)){
   rows.push(...literalEntries(value,candidate,path,deferred,seenDeferred));
  }else throw Error('Unmapped nonliteral or mismatched interface key: '+path);
 }
 for(const key of Object.keys(hi))if(!Object.hasOwn(en,key))throw Error('Unexpected Hindi key: '+key);
 return rows;
}
export function interfaceSourceInventory(){
 const base=groups.map(group=>{
  const deferred=new Set(group.deferred??[]),seenDeferred=new Set();
  const rows=literalEntries(group.read('en'),group.read('hi'),'',deferred,seenDeferred);
  if(seenDeferred.size!==deferred.size||new Set(rows.map(row=>row.key)).size!==rows.length)throw Error('Changed deferred key or duplicate interface source key.');
  return {namespace:group.namespace,context:group.context,entries:rows.map(({key,source,hindiDraft})=>({key,source,hindiDraft,risk:group.risk(key)})),deferred:[...seenDeferred]};
 });
 const result=[...base,...operationalInterfaceSources()];
 if(new Set(result.map(g=>g.namespace)).size!==result.length||result.some(g=>new Set(g.entries.map(e=>e.key)).size!==g.entries.length))throw Error('Duplicate interface review source.');
 return result;
}
export function interfaceTranslationUnits(language){
 if(!languages.includes(language))throw Error('Select one Indian regional language.');
 const scriptTag=language==='hi'?'hi-deva':createCheckoutReviewerTemplate(language).suggestedScriptTag;
 return interfaceSourceInventory().flatMap(group=>group.entries.map(entry=>({
  unit:createTranslationReviewUnit({market:markets,languageTag:scriptTag,namespace:group.namespace,key:entry.key,source:entry.source,risk:entry.risk,
   context:group.context+'; interface-context-v1'+(entry.contextSuffix??''),
   reviewNote:[requiredTranslationReviewRoles(entry.risk).includes('payment')?paymentNote:null,sourceApprovalRequired(entry.risk)?specialistNote:null,entry.reviewNote??null].filter(Boolean).join(' ')||null}),
  draft:language==='hi'?entry.hindiDraft:null,
  ...(sourceApprovalRequired(entry.risk)?{englishSourceApprovalRequired:true}:{}),
 })));
}
export function interfaceTranslationInventory(){
 const groups=interfaceSourceInventory();
 const total=groups.reduce((sum,g)=>sum+g.entries.length,0);
 const hindiDrafts=groups.reduce((sum,g)=>sum+g.entries.filter(e=>e.hindiDraft!==null).length,0);
 return {version:1,market:markets,scope,sourceStrings:total,
  surfaces:groups.map(g=>({namespace:g.namespace,sourceStrings:g.entries.length,hindiCandidates:g.entries.filter(e=>e.hindiDraft!==null).length,
   paymentReviewStrings:g.entries.filter(e=>requiredTranslationReviewRoles(e.risk).includes('payment')).length,
   englishSourceApprovalRequired:g.entries.filter(e=>sourceApprovalRequired(e.risk)).length,
   veterinaryReviewStrings:g.entries.filter(e=>requiredTranslationReviewRoles(e.risk).includes('veterinary')).length,deferredDynamicKeys:g.deferred})),
  languages:languages.map(language=>({language,total,drafts:language==='hi'?hindiDrafts:0,missing:total-(language==='hi'?hindiDrafts:0)})),
  englishSourceApprovalRequired:groups.reduce((sum,g)=>sum+g.entries.filter(e=>sourceApprovalRequired(e.risk)).length,0),
  excluded:['Remaining inline web/native strings and accessibility labels','Dynamic/pluralised templates (including seller catalogue results)','Legal policy drafts and separate checkout review inventory','Seller/customer generated content and real records'],
  completeInterfaceCoverage:false,customerActivation:false,status:'offline_inventory_not_release_approval'};
}
export function createInterfaceTranslationPlan(language,{memory=[],trustedReviewers=[]}={}){
 if(!Array.isArray(memory)||!Array.isArray(trustedReviewers))throw Error('Invalid review memory or trust registry.');
 const byId=new Map();
 for(const row of memory){
  if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.segmentId!=='string'||byId.has(row.segmentId))throw Error('Invalid or duplicate translation memory entry.');
  byId.set(row.segmentId,row);
 }
 const pending=[],reusable=[];
 for(const {unit,draft,englishSourceApprovalRequired} of interfaceTranslationUnits(language)){
  // Legal-sensitive operational text is inventoried for source review only.
  // A signed translation cannot bypass missing English-source approval.
  if(englishSourceApprovalRequired){
   pending.push({unit,draft,reason:'english_source_requires_approval',englishSourceApprovalRequired:true});continue;
  }
  const saved=byId.get(unit.segmentId);
  if(saved&&verifyTranslationMemory(unit,saved,trustedReviewers))reusable.push({segmentId:unit.segmentId,fingerprint:unit.fingerprint});
  else pending.push({unit,draft,reason:saved?(saved.fingerprint!==unit.fingerprint?'source_or_context_changed':'review_missing_or_invalid'):draft?'draft_needs_review':'translation_missing'});
 }
 return {version:1,market:markets,language,scope,counts:{total:pending.length+reusable.length,pending:pending.length,reusable:reusable.length},
  pending,reusable,completeInterfaceCoverage:false,customerActivation:false,status:'offline_review_plan_not_release_approval'};
}
function localJson(path){
 const stat=statSync(path);if(!stat.isFile()||stat.size>5*1024*1024)throw Error('Review file must be local JSON under 5 MiB.');
 return JSON.parse(readFileSync(path,'utf8'));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [mode,language,...args]=process.argv.slice(2);
  let result;
  if(mode==='--inventory'&&!language&&!args.length)result=interfaceTranslationInventory();
  else{
   if(mode!=='--plan'||!language||!(args.length===0||(args.length===4&&args[0]==='--memory'&&args[2]==='--trusted')))throw Error('Invalid review command.');
   result=createInterfaceTranslationPlan(language,args.length?{memory:localJson(args[1]),trustedReviewers:localJson(args[3])}:{});
  }
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
 }catch{process.stderr.write('Interface translation planning failed. Use --inventory or --plan <language> [--memory <local.json> --trusted <operator-trust.json>].\n');process.exitCode=1;}
}
