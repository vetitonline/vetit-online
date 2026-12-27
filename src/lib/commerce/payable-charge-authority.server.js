// Private, disposable-Test-only charge review. No browser RPC, real tariff,
// provider request, order, stock mutation, or payment action.
import {preparePayableChargeRequest,finalizePayableCheckout} from './payable-checkout.server.js';
import {isAddressRevision} from '../buyer/address-edit.js';
import {validPolicyUuid as uuid} from './product-return-policy.js';
const fail=()=>{throw Error('Authoritative Test charge review unavailable');};
const sameKeys=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys;
const selectionValid=s=>sameKeys(s,'id,revision')&&uuid(s.id)&&isAddressRevision(s.revision);
const validKey=x=>sameKeys(x,'buyerId,holdAttempt,selection')&&uuid(x.buyerId)&&uuid(x.holdAttempt)&&selectionValid(x.selection);
async function checkTarget(client){const {rows:[target]}=await client.query('select current_database() as name,host(inet_server_addr()) as host');if(target?.name!=='vetit_payment_inbox_scratch'||target.host!=='127.0.0.1')fail();}
// Hold before address, matching the checkout reader and payment intent lock order.
async function lockedInput(client,{holdAttempt,buyerId,selection},secret){
 const {rows:[h]}=await client.query('select * from vetit_stock.authoritative_holds where attempt=$1 and buyer=$2 for update',[holdAttempt,buyerId]);
 if(!h)fail();
 const {rows:[a]}=await client.query(`select *,to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as revision from public.addresses where id=$1 and profile_id=$2 for share`,[selection.id,buyerId]);
 if(!a||a.revision!==selection.revision)fail();
 const {rows:[clock]}=await client.query('select floor(extract(epoch from clock_timestamp())*1000)::bigint as now_ms');
 return {environment:'test',secret,buyerId,nowMs:Number(clock?.now_ms),hold:{attempt:h.attempt,buyer:h.buyer,acceptedQuote:h.accepted_quote,expiresAtMs:new Date(h.expires_at).getTime(),releasedAt:h.released_at,consumedOrderId:h.consumed_order_id},selection,
  address:{id:a.id,ownerId:a.profile_id,updatedAt:a.revision,countryCode:a.country_code,recipientName:a.recipient_name,phone:a.phone,addressLine1:a.address_line1,addressLine2:a.address_line2,locality:a.locality,city:a.city,stateRegion:a.state_region,postalCode:a.postal_code,latitude:a.latitude,longitude:a.longitude}};
}
async function stored(client,key){const {rows:[r]}=await client.query('select * from vetit_stock.reviewed_checkouts where attempt=$1 for update',[key.holdAttempt]);if(r&&(r.buyer!==key.buyerId||r.address_id!==key.selection.id||r.address_revision!==key.selection.revision))fail();return r;}
// Persist only the expected charge fields, not arbitrary provider extras or PII.
function chargeSnapshot(c){
 if(!sameKeys(c,'currency,delivery,environment,expiresAtMs,marketCode,policyVersion,quoteId,requestDigest,state,tax')||!Array.isArray(c.delivery)||!Array.isArray(c.tax)||c.delivery.length>50||c.tax.length>50||
  c.delivery.some(d=>!sameKeys(d,'amountBasis,amountMinor,sellerId,serviceable'))||c.tax.some(t=>!sameKeys(t,'additionalTaxMinor,inventoryId,treatment')))fail();
 return JSON.parse(JSON.stringify(c));
}
export function createTestPayableChargeAuthority({enabled=false,environment,databaseMode,pool,secret,calculate,calculatorTimeoutMs=10000}={}){
 if(enabled!==true||environment!=='test'||databaseMode!=='disposable-test'||typeof pool?.connect!=='function'||!Buffer.isBuffer(secret)||secret.length<32||typeof calculate!=='function'||!Number.isSafeInteger(calculatorTimeoutMs)||calculatorTimeoutMs<1||calculatorTimeoutMs>30000)fail();
 const keySecret=Buffer.from(secret);
 async function tx(work){const client=await pool.connect();let begun=false,committed=false;try{
  await checkTarget(client);await client.query('begin isolation level read committed');begun=true;
  await client.query("set local lock_timeout='2s'");await client.query("set local statement_timeout='5s'");await client.query("set local idle_in_transaction_session_timeout='8s'");
  const result=await work(client);await client.query('commit');committed=true;return result;
 }catch(e){if(begun&&!committed)try{await client.query('rollback');}catch{}throw e;}finally{client.release(!committed);}}
 // Called only by the trusted checkout service with a verified buyer and a
 // checked saved-address revision. Never accept browser-supplied charges.
 async function review(key){
  if(!validKey(key))fail();const requestKey={holdAttempt:key.holdAttempt,buyerId:key.buyerId,selection:{...key.selection}};
  const first=await tx(async client=>{const input=await lockedInput(client,requestKey,keySecret),prior=await stored(client,requestKey);
   if(prior)return {review:finalizePayableCheckout(input,chargeSnapshot(prior.charges))};
   return {request:preparePayableChargeRequest(input)};
  });
  if(first.review)return first.review;
  // No network or external calculator work inside a stock/address lock. The
  // approved calculator is supplied by trusted server configuration only.
  const request=structuredClone(first.request),abort=new AbortController();let timer,charges;
  try{charges=chargeSnapshot(await Promise.race([Promise.resolve().then(()=>calculate(request,{signal:abort.signal})),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error('Charge calculator timed out'));},calculatorTimeoutMs);})]));}finally{clearTimeout(timer);}
  return tx(async client=>{
   const input=await lockedInput(client,requestKey,keySecret),fresh=preparePayableChargeRequest(input);
   if(fresh.requestDigest!==first.request.requestDigest)fail();
   const candidate=finalizePayableCheckout(input,charges),prior=await stored(client,requestKey);
   if(prior){const existing=finalizePayableCheckout(input,chargeSnapshot(prior.charges));if(existing.checkoutDigest!==candidate.checkoutDigest)fail();return existing;}
   const {rows}=await client.query('insert into vetit_stock.reviewed_checkouts(attempt,buyer,address_id,address_revision,charges) values($1,$2,$3,$4,$5) returning attempt',[requestKey.holdAttempt,requestKey.buyerId,requestKey.selection.id,requestKey.selection.revision,JSON.stringify(charges)]);
   if(rows.length!==1||rows[0].attempt!==requestKey.holdAttempt)fail();return candidate;
  });
 }
 return Object.freeze({review});
}
