import {repeatTarget} from './order-repeat.js';
import {selectionKey} from '../commerce/selection-quote.js';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const quantity=v=>Number.isInteger(v)&&v>=1&&v<=99;
// Never treat a truncated order, oversized quantity or partial receipt as the whole order.
export function wholeOrderLines(detail){
 if(detail?.truncated!==false||!Array.isArray(detail.items)||!detail.items.length||detail.items.length>100)return null;
 const grouped=new Map(),ids=new Set();
 for(const item of detail.items){
  const t=repeatTarget(detail.order,item);
  if(!t||!uuid(item.id)||ids.has(item.id)||!quantity(item.quantity))return null;
  ids.add(item.id);const key=selectionKey(t.listingId,t.variantId),n=(grouped.get(key)?.quantity??0)+item.quantity;
  if(!quantity(n))return null;grouped.set(key,{...t,quantity:n});
 }
 return grouped.size<=50?[...grouped.values()]:null;
}
// Display historical titles only in the private review UI. The selected
// quote request still contains public listing/option keys and quantities only.
export function repeatBasketLabels(detail,lines){
 if(!Array.isArray(lines)||!lines.length||!Array.isArray(detail?.items))return null;
 const labels=new Map();
 for(const item of detail.items){
  const target=repeatTarget(detail.order,item);
  if(!target||typeof item.title_snapshot!=='string'||!item.title_snapshot.trim())return null;
  const key=selectionKey(target.listingId,target.variantId);
  if(!labels.has(key))labels.set(key,item.title_snapshot);
 }
 const result=lines.map(line=>labels.get(selectionKey(line.listingId,line.variantId)));
 return result.every(label=>typeof label==='string')?result:null;
}
export function validateWholeOrderQuote(lines,quote){
 if(!Array.isArray(lines)||!lines.length||lines.length>50||quote?.apiVersion!==1||quote.state!=='quote_only'||quote.checkoutEnabled!==false||quote.marketCode!=='IN'||quote.currencyCode!=='INR'||quote.deliveryMinor!==null||quote.feesMinor!==null||quote.totalMinor!==null||!Array.isArray(quote.lines)||quote.lines.length!==lines.length)throw Error('Invalid repeat quote');
 const expected=new Map(lines.map(l=>[selectionKey(l.listingId,l.variantId),l.quantity])),seen=new Set();let total=0;
 if(expected.size!==lines.length)throw Error('Duplicate requested selections');
 for(const row of quote.lines){
  const key=selectionKey(row.listingId,row.variantId);
  if(!uuid(row.listingId)||!(row.variantId==null||uuid(row.variantId))||!quantity(row.quantity)||expected.get(key)!==row.quantity||seen.has(key)||row.currencyCode!=='INR'||!Number.isSafeInteger(row.unitAmountMinor)||row.unitAmountMinor<=0||!Number.isSafeInteger(row.lineAmountMinor)||row.lineAmountMinor!==row.unitAmountMinor*row.quantity||!['title','category','sellerName'].every(k=>typeof row[k]==='string'&&row[k].trim()&&row[k].length<=1000)||!(row.variantId?typeof row.variantLabel==='string'&&row.variantLabel.trim()&&row.variantLabel.length<=1000:row.variantLabel==null)||!['available','insufficient','unverified',undefined].includes(row.stockAvailability))throw Error('Invalid quote line');
  seen.add(key);total+=row.lineAmountMinor;
 }
 if(!Number.isSafeInteger(total)||total!==quote.subtotalMinor)throw Error('Invalid repeat subtotal');
 return quote;
}
export const repeatBasketAllowed=quote=>quote?.lines?.length>0&&quote.lines.every(row=>row.stockAvailability!=='insufficient');
// Merge the complete reviewed selection atomically, with no silent quantity caps,
// partial addition, or replacement of unrelated cart contents.
function merge(current,quote,identity,build,combine=(a,b)=>a+b){
 if(!Array.isArray(current)||current.length>50||!repeatBasketAllowed(quote))return null;
 try{validateWholeOrderQuote(quote.lines,quote);}catch{return null;}
 const map=new Map();
 for(const row of current){
  const id=identity(row);if(!id||!quantity(row.quantity)||map.has(id))return null;map.set(id,row);
 }
 for(const line of quote.lines){
  const key=selectionKey(line.listingId,line.variantId),previous=map.get(key),n=combine(previous?.quantity??0,line.quantity);
  if(!quantity(n))return null;
  map.set(key,build(line,n,previous));if(map.size>50)return null;
 }
 return [...map.values()];
}
export function mergeNativeRepeatBasket(current,quote,combine){
 return merge(current,quote,row=>typeof row?.product?.id==='string'&&row.product.id?selectionKey(row.product.id,row.variant?.id):null,(line,n,previous)=>{
  const variant=line.variantId?{id:line.variantId,label:line.variantLabel,priceMinor:line.unitAmountMinor,currencyCode:'INR',active:true}:undefined;
  // A quote-backed preview line has no invented photo, category URL or inventory data.
  const p=previous?.product;
  const product={id:line.listingId,slug:p?.slug??line.listingId,title:line.title,description:p?.description??'',category:line.category,categorySlug:p?.categorySlug??'',categoryId:p?.categoryId??'',species:p?.species??[],brand:null,sellerName:line.sellerName,priceMinor:variant?null:line.unitAmountMinor,priceIsFrom:!!variant,currencyCode:'INR',imageUrl:p?.imageUrl??null,imageAlt:p?.imageAlt??null,variants:variant?[variant]:[]};
  return {product,quantity:n,...(variant?{variant}:{})};
 },combine);
}
export function mergeBrowserRepeatBasket(current,quote,combine){
 return merge(current,quote,row=>typeof row?.id==='string'&&row.id&&(row.variantId==null||typeof row.variantId==='string')?selectionKey(row.id,row.variantId):null,(line,n,previous)=>({id:line.listingId,variantId:line.variantId??null,variantLabel:line.variantLabel??null,title:line.title,category:line.category,seller:line.sellerName,image:previous?.image??null,pricePaise:line.unitAmountMinor,quantity:n}),combine);
}
export const mergeNativeSavedBasket=(current,quote)=>mergeNativeRepeatBasket(current,quote,Math.max);
export const mergeBrowserSavedBasket=(current,quote)=>mergeBrowserRepeatBasket(current,quote,Math.max);
export function addBrowserRepeatBasket(storage,quote,merger=mergeBrowserRepeatBasket){
 try{
  const raw=storage.getItem('vetit-cart-v1');const next=merger(JSON.parse(raw??'[]'),quote);
  if(!next||storage.getItem('vetit-cart-v1')!==raw)return false;
  storage.setItem('vetit-cart-v1',JSON.stringify(next));return true;
 }catch{return false;}
}
export const restoreBrowserSavedBasket=(storage,quote)=>addBrowserRepeatBasket(storage,quote,mergeBrowserSavedBasket);
// Shared account-bound review. Only a second, explicit confirmation invokes a
// synchronous local-cart merge. No payment, stock hold, or saved-cart write.
export function createRepeatBasketReview({lines,actorId,getIdentity,request,commit,render,timeoutMs=12000,maxReviewMs=120000,clock=Date.now,selectable=false}){
 let generation=0,disposed=false,active=null,quote=null,expires=0,busy=false,done=false;
 const sourceLines=lines.map(line=>({...line}));
 const allIndices=()=>sourceLines.map((_,index)=>index);
 let selectedIndices=allIndices();
 const publish=state=>{if(!disposed)render(selectable?{...state,selectedIndices:[...selectedIndices]}:state);};
 const reset=()=>{generation++;active?.abort();active=null;quote=null;expires=0;busy=false;done=false;publish({phase:'idle'});};
 const clear=()=>{selectedIndices=allIndices();reset();};
 const toggleSelection=index=>{
  if(!selectable||disposed||busy||done||!Number.isInteger(index)||index<0||index>=sourceLines.length)return;
  selectedIndices=selectedIndices.includes(index)?selectedIndices.filter(i=>i!==index):[...selectedIndices,index].sort((a,b)=>a-b);
  // Changing a selection destroys any previous quote and confirmation.
  reset();
 };
 async function operation(mode,displayedQuote){
  if(disposed||busy||done||!selectedIndices.length||!uuid(actorId)||mode==='confirm'&&(!quote||!repeatBasketAllowed(quote)||(displayedQuote!==undefined&&displayedQuote!==quote)))return;
  const reviewed=quote,selected=selectable?selectedIndices.map(index=>({...sourceLines[index]})):sourceLines.map(line=>({...line}));quote=null;
  if(mode==='confirm'&&clock()>=expires){publish({phase:'expired'});return;}
  busy=true;const version=++generation,controller=new AbortController();active=controller;
  const valid=()=>!disposed&&version===generation&&!controller.signal.aborted;
  const verify=async()=>{const auth=await getIdentity(controller.signal);if(!valid()||auth?.userId!==actorId)throw Error('Session changed');return auth;};
  const work=async()=>{const auth=await verify();if(mode==='confirm')return reviewed;const response=await request(selected.map(line=>({...line})),{expectedUserId:actorId,accessToken:auth.accessToken,signal:controller.signal});await verify();return validateWholeOrderQuote(selected,response);};
  publish({phase:mode==='confirm'?'confirming':'loading'});
  let timer;
  try{
   const result=await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Timeout'));},timeoutMs);})]);
   if(!valid())return;
   if(mode==='confirm'){
    if(clock()>=expires){publish({phase:'expired'});return;}
    if(commit(result)!==true){publish({phase:'cart_conflict'});return;}
    done=true;publish({phase:'added'});
   }else{quote=result;expires=clock()+maxReviewMs;publish({phase:'ready',quote});}
  }catch{if(!disposed&&generation===version)publish({phase:'error'});}
  finally{clearTimeout(timer);if(generation===version){active=null;busy=false;}}
 }
 return {review:()=>operation('review'),confirm:displayedQuote=>operation('confirm',displayedQuote),toggleSelection,clear,dispose(){disposed=true;clear();}};
}
const en={selectionHeading:'Buy previous items again',selectionIntro:'Keep all items selected to buy the whole order again, or uncheck anything you do not need. Review the current prices before adding the selected quantities to your cart. No order or payment is created.',reviewSelected:'Review selected items',confirmSelected:'Add selected items to cart',noneSelected:'Select at least one item.',selectionError:'The selected items could not be reviewed. Try again or buy items individually; nothing was added.',selectionInsufficient:'One or more selected quantities are insufficient. Uncheck unavailable items and review again. Nothing has been added.',selectionConflict:'The selected items cannot fit in your current cart or cart storage is unavailable. Nothing was added. Review your cart.',previousQuantity:'Previous quantity',heading:'Buy entire order again',review:'Review whole order',intro:'Review every previous quantity at current prices. The items will be added to this device’s existing cart only after you confirm. No order or payment is created.',loading:'Checking current prices and stock…',confirm:'Add whole order to cart',confirming:'Checking sign-in…',added:'All reviewed items were added to your cart.',error:'The entire order could not be reviewed. Refresh or buy items individually; nothing was added.',expired:'Review expired. Check current prices again.',cart_conflict:'The whole order cannot fit in your current cart or cart storage is unavailable. Nothing was added. Review your cart.',insufficient:'One or more quantities are insufficient. Nothing will be added; use Buy again individually.',subtotal:'Current items subtotal',viewCart:'View cart',unavailable:'Use individual Buy again links if the previous order is incomplete or exceeds cart limits.'};
const hi={selectionHeading:'पिछली वस्तुएँ फिर खरीदें',selectionIntro:'पूरा ऑर्डर फिर खरीदने के लिए सभी वस्तुएँ चुनी रहने दें, या जिनकी ज़रूरत नहीं है उन्हें हटा दें। चुनी हुई मात्राएँ कार्ट में जोड़ने से पहले वर्तमान कीमतें देखें। कोई ऑर्डर या भुगतान नहीं होगा।',reviewSelected:'चुनी हुई वस्तुएँ देखें',confirmSelected:'चुनी हुई वस्तुएँ कार्ट में जोड़ें',noneSelected:'कम से कम एक वस्तु चुनें।',selectionError:'चुनी हुई वस्तुओं की जाँच नहीं हुई। फिर जाँचें या अलग-अलग खरीदें; कुछ नहीं जोड़ा गया।',selectionInsufficient:'कुछ चुनी हुई मात्राओं का पर्याप्त स्टॉक नहीं है। अनुपलब्ध वस्तुएँ हटाकर फिर जाँचें। कुछ नहीं जोड़ा गया है।',selectionConflict:'चुनी हुई वस्तुएँ मौजूदा कार्ट में नहीं जुड़ सकतीं। कुछ नहीं जोड़ा गया। कार्ट देखें।',previousQuantity:'पिछली मात्रा',heading:'पूरा ऑर्डर फिर खरीदें',review:'पूरा ऑर्डर देखें',intro:'वर्तमान कीमतों पर पिछली सभी मात्राएँ देखें। पुष्टि के बाद ही इस डिवाइस के मौजूदा कार्ट में वस्तुएँ जुड़ेंगी। कोई ऑर्डर या भुगतान नहीं होगा।',loading:'मौजूदा कीमत और स्टॉक जाँच रहे हैं…',confirm:'पूरा ऑर्डर कार्ट में जोड़ें',confirming:'साइन इन जाँच रहे हैं…',added:'सभी जाँची गई वस्तुएँ कार्ट में जुड़ गईं।',error:'पूरे ऑर्डर की जाँच नहीं हुई। फिर जाँचें या अलग-अलग खरीदें; कुछ नहीं जोड़ा गया।',expired:'समीक्षा समाप्त हुई। कीमतें फिर जाँचें।',cart_conflict:'पूरा ऑर्डर मौजूदा कार्ट में नहीं जुड़ सकता। कुछ नहीं जोड़ा गया। कार्ट देखें।',insufficient:'कुछ मात्राओं का पर्याप्त स्टॉक नहीं है। कुछ नहीं जोड़ा जाएगा; अलग-अलग खरीदें।',subtotal:'वस्तुओं का वर्तमान मूल्य',viewCart:'कार्ट देखें',unavailable:'अधूरे ऑर्डर या कार्ट सीमा से अधिक होने पर अलग-अलग फिर खरीदें।'};
export const repeatBasketCopy=language=>language==='hi'?hi:en;
