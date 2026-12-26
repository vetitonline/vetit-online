// Shared public-facing projection. A quote preview is NOT a payable checkout,
// acceptance record, claim decision or promise of an automatic refund.
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {selectionKey} from './selection-quote.js';
import {validPolicyUuid as uuid} from './product-return-policy.js';
export const returnPolicyReleaseEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const policyRevision=v=>typeof v==='string'&&/^RETURN-[A-F0-9]{8}(?:-[A-F0-9]{4}){3}-[A-F0-9]{12}$/.test(v);
const required=()=>({state:'review_required'});
export const validDisclosureText=v=>typeof v==='string'&&!!v.trim()&&Array.from(v).reduce((n,c)=>{const p=c.codePointAt(0);return n+(p<=127?1:p<=2047?2:p<=65535?3:4);},0)<=8192&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff]/u.test(v);
export function normalizeReturnPolicyPreview(value,variantId){
 if(value?.state!=='released'||!uuid(variantId)||!uuid(value.releaseId)||!policyRevision(value.policyRevision)||
  value.locale!=='en-IN'||!validDisclosureText(value.disclosureText)||!digest(value.disclosureDigest))return required();
 return {state:'released',releaseId:value.releaseId,policyRevision:value.policyRevision,locale:'en-IN',disclosureText:value.disclosureText,disclosureDigest:value.disclosureDigest};
}
export async function reviewCheckoutReturnPolicies(quote,invoke){
 const requested=quote.lines.filter(l=>uuid(l.variantId)).map(l=>({listing_id:l.listingId,variant_id:l.variantId}));
 let statuses=new Map();
 if(requested.length)try{
  const {data,error}=await invoke({p_lines:requested});
  if(error||data?.state!=='available'||!Array.isArray(data.rows)||data.rows.length!==requested.length)throw Error();
  const expected=new Set(requested.map(l=>selectionKey(l.listing_id,l.variant_id)));
  for(const row of data.rows){
   const key=selectionKey(row?.listingId,row?.variantId);
   if(!expected.has(key)||statuses.has(key)||!['released','review_required'].includes(row.state))throw Error();
   // If the backend sent an invalid release, fail closed for the whole review.
   const normalized=normalizeReturnPolicyPreview(row,row.variantId);
   if(row.state!==normalized.state)throw Error();
   statuses.set(key,normalized);
  }
 }catch{statuses=new Map();}
 return {...quote,lines:quote.lines.map(l=>({...l,returnPolicyPreview:statuses.get(selectionKey(l.listingId,l.variantId))??required()}))};
}
const copy={
 en:{heading:'Return conditions preview',review_required:'Product-specific return conditions need review. Product problems can still be reported to support.',released:'Test release — English (India)',note:'For review only. No purchase acceptance, order or payment has been recorded.'},
 hi:{heading:'वापसी शर्तों का पूर्वावलोकन',review_required:'उत्पाद की वापसी शर्तों की समीक्षा आवश्यक है। उत्पाद की समस्या सहायता को बताई जा सकती है।',released:'टेस्ट संस्करण — अंग्रेज़ी (भारत)',note:'केवल समीक्षा के लिए। खरीद की स्वीकृति, ऑर्डर या भुगतान दर्ज नहीं हुआ है।'}
};
export const returnPolicyPreviewCopy=language=>copy[language==='hi'?'hi':'en'];
