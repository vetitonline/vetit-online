// Private disposable Test checkout acceptance and purchase evidence.
// No user-facing endpoint, policy publication, money movement or live terms.
import {createHash} from 'node:crypto';
import {validatePolicyTerms,validPolicyUuid as uuid} from '../commerce/product-return-policy.js';

const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const ref=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const clock=v=>Number.isSafeInteger(v)&&v>=0;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=()=>{throw Error('Test return policy acceptance unavailable');};
const same=(a,b)=>a?.listingId===b.listingId&&a.variantId===b.variantId&&a.sellerId===b.sellerId;
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':plain(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
const sha=v=>createHash('sha256').update(v,'utf8').digest('hex');
export const returnPolicyManifestDigest=manifest=>sha('vetit-test-return-policy-acceptance-v1\0'+canonical(manifest));
function lineScope(l){
 if(![l?.inventoryId,l?.listingId,l?.variantId,l?.sellerId].every(uuid)||!positive(l.quantity)||l.quantity>99||!positive(l.unitMinor)||!positive(l.quantity*l.unitMinor))fail();
 return {inventoryId:l.inventoryId,listingId:l.listingId,variantId:l.variantId,sellerId:l.sellerId,quantity:l.quantity,unitMinor:l.unitMinor};
}
function policyProjection(p,l){
 if(!p||p.state!=='published_test_policy'||p.inventoryId!==l.inventoryId||!same(p,l)||p.marketCode!=='IN'||p.currencyCode!=='INR'||
  !uuid(p.releaseId)||p.locale!=='en-IN'||!ref(p.approvalReference)||!ref(p.policyRevision)||!ref(p.policyReference)||!ref(p.reviewReference)||!ref(p.releaseReference)||!digest(p.scopeToken)||
  typeof p.categorySlug!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.categorySlug)||p.categorySlug.length>128||
  typeof p.title!=='string'||!p.title.trim()||p.title.length>512||typeof p.sellerSku!=='string'||!p.sellerSku.trim()||p.sellerSku.length>256||
  typeof p.disclosureText!=='string'||!p.disclosureText.trim()||Buffer.byteLength(p.disclosureText,'utf8')>8192||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(p.disclosureText))fail();
 const terms=validatePolicyTerms({classification:p.classification,changeMind:p.changeMind,windowDays:p.windowDays,automationEnabled:p.automationEnabled,autoLimitMinor:p.autoLimitMinor,policyReference:p.policyReference},p.categorySlug);
 // Only explicitly released Test policy text; an admin-reviewed draft is NOT sufficient.
 const textDigest=sha(p.disclosureText);
 if(p.disclosureDigest!==textDigest)fail();
 return {...l,state:p.state,marketCode:'IN',currencyCode:'INR',categorySlug:p.categorySlug,scopeToken:p.scopeToken,policyRevision:p.policyRevision,
  title:p.title,sellerSku:p.sellerSku,releaseId:p.releaseId,locale:p.locale,approvalReference:p.approvalReference,
  ...terms,reviewReference:p.reviewReference,releaseReference:p.releaseReference,disclosureText:p.disclosureText,disclosureDigest:textDigest};
}
export function buildReturnPolicyManifest(checkout,lines,policies){
 if(checkout?.state!=='payable_reviewed'||checkout.holdState!=='active'||checkout.marketCode!=='IN'||checkout.currency!=='INR'||
  !uuid(checkout.holdAttempt)||!uuid(checkout.buyerId)||!digest(checkout.checkoutDigest)||!positive(checkout.expiresAtMs)||
  !Array.isArray(lines)||lines.length<1||lines.length>50||!Array.isArray(policies)||policies.length!==lines.length)fail();
 const scoped=lines.map(lineScope).sort((a,b)=>a.inventoryId.localeCompare(b.inventoryId));
 if(new Set(scoped.map(l=>l.inventoryId)).size!==scoped.length||new Set(scoped.map(l=>l.variantId)).size!==scoped.length)fail();
 const policiesById=new Map(policies.map(p=>[p?.inventoryId,p]));if(policiesById.size!==scoped.length)fail();
 const total=scoped.reduce((n,l)=>n+l.quantity*l.unitMinor,0);
 if(!positive(total)||total!==checkout.subtotalMinor||!clock(checkout.deliveryMinor)||!clock(checkout.taxMinor)||
  !positive(checkout.totalMinor)||checkout.totalMinor!==total+checkout.deliveryMinor+checkout.taxMinor)fail();
 return {schemaVersion:1,holdAttempt:checkout.holdAttempt,buyerId:checkout.buyerId,checkoutDigest:checkout.checkoutDigest,
  expiresAtMs:checkout.expiresAtMs,marketCode:'IN',currencyCode:'INR',subtotalMinor:total,deliveryMinor:checkout.deliveryMinor,taxMinor:checkout.taxMinor,totalMinor:checkout.totalMinor,
  lines:scoped.map(l=>policyProjection(policiesById.get(l.inventoryId),l))};
}
function validateStoredManifest(manifest){
 if(manifest?.schemaVersion!==1)fail();
 const rebuilt=buildReturnPolicyManifest({state:'payable_reviewed',holdState:'active',marketCode:manifest.marketCode,currency:manifest.currencyCode,
  holdAttempt:manifest.holdAttempt,buyerId:manifest.buyerId,checkoutDigest:manifest.checkoutDigest,expiresAtMs:manifest.expiresAtMs,subtotalMinor:manifest.subtotalMinor,deliveryMinor:manifest.deliveryMinor,taxMinor:manifest.taxMinor,totalMinor:manifest.totalMinor},manifest.lines,manifest.lines);
 if(canonical(rebuilt)!==canonical(manifest))fail();
 return rebuilt;
}
function holdLines(hold){
 const quote=typeof hold.accepted_quote==='string'?JSON.parse(hold.accepted_quote):hold.accepted_quote;
 if(!plain(quote))fail();
 return Object.entries(quote).map(([inventoryId,l])=>lineScope({inventoryId,listingId:l?.listing,variantId:l?.variant,sellerId:l?.seller,quantity:l?.qty,unitMinor:l?.unitPaise}));
}
const storedProjection=r=>{
 if(!r)return null;
 const manifest=validateStoredManifest(typeof r.manifest==='string'?JSON.parse(r.manifest):r.manifest);
 const acceptedAtMs=Number(r.accepted_at_ms);
 if(r.hold_attempt!==manifest.holdAttempt||r.buyer_id!==manifest.buyerId||r.checkout_digest!==manifest.checkoutDigest||
  r.manifest_digest!==returnPolicyManifestDigest(manifest)||!clock(acceptedAtMs)||acceptedAtMs>=manifest.expiresAtMs)fail();
 return {manifest,manifestDigest:r.manifest_digest,acceptedAtMs};
};
async function readStored(client,holdAttempt){
 const {rows:[r]}=await client.query('select * from vetit_payments.return_policy_acceptances where hold_attempt=$1',[holdAttempt]);
 return storedProjection(r);
}
async function now(client){
 const {rows:[r]}=await client.query('select floor(extract(epoch from clock_timestamp())*1000)::bigint as now_ms');
 const n=Number(r?.now_ms);if(!clock(n))fail();return n;
}
const keyValid=x=>uuid(x?.holdAttempt)&&uuid(x?.buyerId);
const matchesCheckout=(a,c)=>a&&a.manifest.holdAttempt===c.holdAttempt&&a.manifest.buyerId===c.buyerId&&a.manifest.checkoutDigest===c.checkoutDigest&&a.manifest.expiresAtMs===c.expiresAtMs&&['subtotalMinor','deliveryMinor','taxMinor','totalMinor'].every(k=>a.manifest[k]===c[k]);
export function createTestReturnPolicyAcceptance({pool,enabled=false,databaseMode,environment,readLockedCheckout,readLockedPublishedPolicies}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||environment!=='test'||typeof pool?.connect!=='function'||typeof readLockedCheckout!=='function'||typeof readLockedPublishedPolicies!=='function')fail();
 async function tx(work){
  const c=await pool.connect();let committed=false;
  try{
   await c.query('begin isolation level read committed');
   const {rows:[target]}=await c.query('select current_database() as database_name, host(inet_server_addr()) as host');
   if(target?.database_name!=='vetit_payment_inbox_scratch'||target.host!=='127.0.0.1')fail();
   const r=await work(c);await c.query('commit');committed=true;return r;
  }catch(e){try{await c.query('rollback');}catch{}throw e;}finally{c.release(!committed);}
 }
 async function resolve(client,checkout){
  if(!keyValid(checkout))fail();
  const {rows:[h]}=await client.query('select * from vetit_stock.authoritative_holds where attempt=$1 and buyer=$2 for update',[checkout.holdAttempt,checkout.buyerId]);
  if(!h||h.released_at!==null||h.consumed_order_id!==null||checkout.expiresAtMs>new Date(h.expires_at).getTime()||checkout.expiresAtMs<=await now(client))fail();
  const lines=holdLines(h);
  // The configured release reader must lock exact catalogue and reviewed release
  // rows on THIS connection, in deterministic order. No seller/client policy blobs.
  const manifest=buildReturnPolicyManifest(checkout,lines,await readLockedPublishedPolicies(client,lines));
  return {manifest,manifestDigest:returnPolicyManifestDigest(manifest)};
 }
 async function load(client,x){
  const checkout=await readLockedCheckout(client,x);
  if(checkout?.holdAttempt!==x.holdAttempt||checkout?.buyerId!==x.buyerId)fail();
  return resolve(client,checkout);
 }
 // Buyer identity must be supplied by a future authenticated server endpoint.
 // The review's exact text is a plain-text display contract for all clients.
 async function review(x){
  if(!keyValid(x)||Object.keys(x).sort().join(',')!=='buyerId,holdAttempt')fail();
  return tx(async client=>{
   const a=await load(client,x),prior=await readStored(client,x.holdAttempt);
   if(prior&&prior.manifestDigest!==a.manifestDigest)return {state:'new_checkout_required'};
   const m=a.manifest;
   return {state:prior?'already_accepted':'review_required',holdAttempt:m.holdAttempt,marketCode:m.marketCode,currencyCode:m.currencyCode,
    manifestDigest:a.manifestDigest,checkoutDigest:m.checkoutDigest,expiresAtMs:m.expiresAtMs,acceptedAtMs:prior?.acceptedAtMs??null,
    subtotalMinor:m.subtotalMinor,deliveryMinor:m.deliveryMinor,taxMinor:m.taxMinor,totalMinor:m.totalMinor,
    lines:m.lines.map(({listingId,variantId,title,sellerSku,quantity,unitMinor,policyRevision,releaseId,locale,disclosureText,disclosureDigest})=>({listingId,variantId,title,sellerSku,quantity,unitMinor,lineMinor:quantity*unitMinor,policyRevision,releaseId,locale,disclosureText,disclosureDigest}))};
  });
 }
 async function accept(x){
  if(!keyValid(x)||Object.keys(x).sort().join(',')!=='accepted,buyerId,checkoutDigest,holdAttempt,manifestDigest'||x.accepted!==true||!digest(x.checkoutDigest)||!digest(x.manifestDigest))fail();
  return tx(async client=>{
   const a=await load(client,{holdAttempt:x.holdAttempt,buyerId:x.buyerId});
   if(a.manifestDigest!==x.manifestDigest||a.manifest.checkoutDigest!==x.checkoutDigest)return {state:'review_changed'};
   const prior=await readStored(client,x.holdAttempt);
   if(prior)return prior.manifestDigest===a.manifestDigest?{state:'already_accepted',manifestDigest:prior.manifestDigest,acceptedAtMs:prior.acceptedAtMs}:{state:'new_checkout_required'};
   const acceptedAtMs=await now(client);if(acceptedAtMs>=a.manifest.expiresAtMs)fail();
   const {rows}=await client.query('insert into vetit_payments.return_policy_acceptances(hold_attempt,buyer_id,checkout_digest,manifest_digest,manifest,accepted_at_ms) values($1,$2,$3,$4,$5,$6) returning hold_attempt',
    [x.holdAttempt,x.buyerId,x.checkoutDigest,x.manifestDigest,JSON.stringify(a.manifest),acceptedAtMs]);
   if(rows.length!==1)fail();
   return {state:'accepted',manifestDigest:a.manifestDigest,acceptedAtMs};
  });
 }
 // Same hold/checkout transaction used for payment intent and provider binding.
 // Before binding, reject withdrawn/superseded or stale catalogue release terms.
 async function verifyCurrent(client,checkout){
  const prior=await readStored(client,checkout.holdAttempt);
  if(!matchesCheckout(prior,checkout))fail();
  const a=await resolve(client,checkout);
  if(a.manifestDigest!==prior.manifestDigest)fail();
  return prior.manifestDigest;
 }
 return Object.freeze({review,accept,verifyCurrent});
}
// After binding, never reconstruct past terms from the current catalogue.
export async function acceptedPoliciesForOrder(client,binding,checkout,lines){
 if(binding.policy_acceptance_digest==null)return null; // old orders have no proof
 const stored=await readStored(client,binding.hold_attempt);
 if(!matchesCheckout(stored,checkout)||stored.manifestDigest!==binding.policy_acceptance_digest||
  stored.acceptedAtMs>Number(binding.bound_at_ms)||lines.length!==stored.manifest.lines.length)fail();
 const byId=new Map(stored.manifest.lines.map(l=>[l.inventoryId,l]));
 for(const line of lines){
  const l=byId.get(line.inventoryId);if(!l||canonical(lineScope(line))!==canonical(lineScope(l)))fail();
 }
 return stored;
}
// Linked to the exact committed line, payment binding, and immutable acceptance.
export async function readPurchasedReturnPolicy(client,{orderId,orderItemId,listingId,variantId,businessId,quantity,unitPriceMinor,purchasedAtMs},inventoryId,binding){
 if(!digest(binding.policy_acceptance_digest))return null;
 const {rows:[s]}=await client.query('select * from vetit_payments.order_return_policy_links where order_item_id=$1 and order_id=$2',[orderItemId,orderId]);
 if(!s||s.order_item_id!==orderItemId||s.order_id!==orderId||s.hold_attempt!==binding.hold_attempt||s.inventory_id!==inventoryId||s.manifest_digest!==binding.policy_acceptance_digest)return null;
 const a=await readStored(client,s.hold_attempt);
 const l=a?.manifest.lines.find(l=>l.inventoryId===inventoryId);
 if(!a||a.manifestDigest!==s.manifest_digest||a.manifest.checkoutDigest!==binding.checkout_digest||a.manifest.buyerId!==binding.buyer_id||
  a.acceptedAtMs>Number(binding.bound_at_ms)||!clock(purchasedAtMs)||a.acceptedAtMs>purchasedAtMs||!l||!same(l,{listingId,variantId,sellerId:businessId})||l.quantity!==quantity||l.unitMinor!==unitPriceMinor)return null;
 return {orderItemId,listingId,variantId,businessId,snapshotState:'accepted_at_checkout',marketCode:'IN',currencyCode:'INR',revision:l.policyRevision,releaseId:l.releaseId,scopeToken:l.scopeToken,disclosureDigest:l.disclosureDigest,acceptedAtMs:a.acceptedAtMs,
  returnWindowMs:l.windowDays===null?null:l.windowDays*86400000,eligibleReasons:l.automationEnabled?['changed_mind']:[],autoLimitMinor:l.autoLimitMinor,classification:l.classification,categorySlug:l.categorySlug,automationEnabled:l.automationEnabled};
}
