import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {selectionKey} from './selection-quote.js';
const states=new Set(['available','insufficient','unverified']);
export const allowTestCheckoutAvailability=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
export const normalizeStockReviewState=(state,variantId)=>states.has(state)&&(variantId||state==='unverified')?state:'unverified';

/** Advisory default-location stock check, separate from the current price quote.
 * Never infer stock from catalogue visibility or return exact inventory counts. */
export async function reviewCheckoutStock(quote,invoke){
 const requested=quote.lines.filter(line=>line.variantId).map(line=>({listing_id:line.listingId,variant_id:line.variantId,quantity:line.quantity}));
 let statuses=new Map();
 if(requested.length){
  try{
   const{data,error}=await invoke({p_lines:requested});
   if(error||!Array.isArray(data)||data.length!==requested.length)throw Error();
   const expected=new Map(requested.map(r=>[selectionKey(r.listing_id,r.variant_id),r.quantity]));
   for(const result of data){
    const key=selectionKey(result?.listingId,result?.variantId);
    if(!expected.has(key)||statuses.has(key)||result.quantity!==expected.get(key)||!states.has(result.state))throw Error();
    statuses.set(key,result.state);
   }
  }catch{statuses=new Map();}
 }
 return {...quote,lines:quote.lines.map(line=>({...line,stockAvailability:line.variantId?statuses.get(selectionKey(line.listingId,line.variantId))??'unverified':'unverified'}))};
}
const copy={
 en:{available:'Requested quantity appears available. Stock is not reserved.',insufficient:'Not enough stock for this quantity. Review your cart.',unverified:'Stock could not be confirmed. No stock is reserved.',not_checked:'Stock has not been checked.'},
 hi:{available:'माँगी गई मात्रा उपलब्ध दिख रही है। स्टॉक आरक्षित नहीं है।',insufficient:'इस मात्रा के लिए पर्याप्त स्टॉक नहीं है। कार्ट देखें।',unverified:'स्टॉक की पुष्टि नहीं हो सकी। स्टॉक आरक्षित नहीं है।',not_checked:'स्टॉक की जाँच नहीं हुई है।'}
};
export function stockReviewLabel(state,language='en'){
 const key=states.has(state)?state:'not_checked';return copy[language==='hi'?'hi':'en'][key];
}
