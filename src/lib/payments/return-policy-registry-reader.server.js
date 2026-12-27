// Private reader for a disposable payment checkout transaction only.
// No new role grants, public RPC, hosted configuration, or policy mutations.
import {validPolicyUuid as uuid} from '../commerce/product-return-policy.js';
const fail=()=>{throw Error('Locked Test return policy unavailable');};
export function createLockedReturnPolicyRegistryReader({readLockedCatalogue}={}){
 if(typeof readLockedCatalogue!=='function')fail();
 return async(client,lines)=>{
  const {rows:[target]}=await client.query("select current_database() as name,host(inet_server_addr()) as host,to_regclass('vetit_stock.return_policy_registry_fixture') is not null as fixture");
  if(target?.name!=='vetit_payment_inbox_scratch'||target.host!=='127.0.0.1'||target.fixture!==true)fail();
  if(!Array.isArray(lines)||!lines.length||lines.length>50||
   lines.some(l=>![l.inventoryId,l.listingId,l.variantId,l.sellerId].every(uuid)||!Number.isSafeInteger(l.unitMinor)||l.unitMinor<=0)||
   new Set(lines.map(l=>l.variantId)).size!==lines.length)fail();
  // Same transaction advisory lock as draft, review, release and withdrawal.
  const ordered=[...lines].sort((a,b)=>a.variantId.localeCompare(b.variantId));
  for(const l of ordered)await client.query("select pg_advisory_xact_lock(hashtextextended('vetit-return-policy:'||$1::uuid::text,0))",[l.variantId]);
  const catalogue=await readLockedCatalogue(client,ordered);
  if(catalogue.length!==ordered.length)return [];
  const out=[];
  for(const l of ordered){
   const c=catalogue.find(r=>r.variantId===l.variantId);
   if(!c||c.eligible!==true||c.inventoryId!==l.inventoryId||c.sellerId!==l.sellerId||c.listingId!==l.listingId||c.unitMinor!==l.unitMinor)return [];
   const {rows:[r]}=await client.query(`select d.scope,a.release_id,a.locale,a.disclosure_text,a.disclosure_digest,a.release_reference,
    b.approval_reference,r.review_reference,d.policy_reference,d.classification,d.change_mind,d.window_days,d.automation_enabled,d.auto_limit_minor,
    'RETURN-'||upper(d.revision_id::text) policy_revision,vetit_return_policy.scope_token(d.scope) scope_token
    from vetit_return_policy.drafts d
    join vetit_return_policy.reviews r on r.revision_id=d.revision_id and r.decision='approved_candidate'
    join vetit_return_policy.release_drafts a on a.revision_id=d.revision_id and a.variant_id=d.variant_id
    join vetit_return_policy.release_decisions b on b.release_id=a.release_id and b.decision='released'
    where d.variant_id=$1 and d.scope=vetit_return_policy.scope($1) and vetit_return_policy.release_eligible(d.scope)
    and not exists(select 1 from vetit_return_policy.drafts n where n.variant_id=d.variant_id and n.revision_no>d.revision_no)
    and not exists(select 1 from vetit_return_policy.release_drafts n where n.variant_id=a.variant_id and n.release_no>a.release_no)
    and not exists(select 1 from vetit_return_policy.release_withdrawals w where w.release_id=a.release_id)`,[l.variantId]);
   if(!r||r.scope?.listingId!==l.listingId||r.scope?.businessId!==l.sellerId||r.scope?.variantId!==l.variantId||
    r.scope.title!==c.title||r.scope.sku!==c.sellerSku)return [];
   out.push({state:'published_test_policy',inventoryId:l.inventoryId,listingId:l.listingId,variantId:l.variantId,sellerId:l.sellerId,
    marketCode:'IN',currencyCode:'INR',title:c.title,sellerSku:c.sellerSku,categorySlug:r.scope.categorySlug,scopeToken:r.scope_token,
    policyRevision:r.policy_revision,policyReference:r.policy_reference,reviewReference:r.review_reference,releaseReference:r.release_reference,
    releaseId:r.release_id,locale:r.locale,approvalReference:r.approval_reference,classification:r.classification,changeMind:r.change_mind,
    windowDays:r.window_days,automationEnabled:r.automation_enabled,autoLimitMinor:r.auto_limit_minor===null?null:Number(r.auto_limit_minor),
    disclosureText:r.disclosure_text,disclosureDigest:r.disclosure_digest});
  }
  return out;
 };
}
