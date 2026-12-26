import {canAddPreviewProduct} from '../marketplace/preview-cart.js';
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const target=(listingId,variantId)=>uuid(listingId)&&(variantId===null||uuid(variantId))?{listingId:listingId.toLowerCase(),variantId:variantId?.toLowerCase()??null}:null;
// Only public catalogue identifiers leave private, authenticated order history.
export function repeatTarget(order,item){
 if(order?.market_code!=='IN'||order.currency_code!=='INR'||!['confirmed','processing','fulfilled'].includes(order.order_status)||item?.currency_code!=='INR')return null;
 return target(item.listing_id,item.product_variant_id);
}
export function repeatHref(value){
 const t=target(value?.listingId,value?.variantId);return t?'/products/'+t.listingId+'?buyAgain='+(t.variantId??'standard'):null;
}
export function readRepeatTarget(listingId,params){
 const values=params.getAll('buyAgain');
 return values.length===1?target(listingId,values[0]==='standard'?null:values[0]):null;
}
// Never carry over the historical price or quantity; only inspect today's
// offered product/option. This is not a stock check or reservation.
export function repeatOption(product,value){
 const t=target(value?.listingId,value?.variantId);
 if(!t||!uuid(product?.id)||product.id.toLowerCase()!==t.listingId)return null;
 if(!canAddPreviewProduct(product,t.variantId??undefined))return {state:'unavailable'};
 if(t.variantId===null)return {state:'standard'};
 const option=product.variants.find(option=>option.id===t.variantId);
 return {state:'option',label:option.label};
}
const EN={action:'Buy again',intro:'Review the current product, option and price before adding to your cart. Stock and delivery are checked separately.',unavailable:'Your previous option is no longer offered at a current price. Choose another available option if you wish.',standard:'Your previous standard product is currently listed.',option:'Your previous option: '};
const HI={action:'फिर से खरीदें',intro:'कार्ट में जोड़ने से पहले वर्तमान उत्पाद, विकल्प और कीमत देखें। स्टॉक और डिलीवरी की अलग से जाँच होती है।',unavailable:'आपका पिछला विकल्प वर्तमान कीमत पर उपलब्ध नहीं है। चाहें तो दूसरा उपलब्ध विकल्प चुनें।',standard:'आपका पिछला मानक उत्पाद अभी सूचीबद्ध है।',option:'आपका पिछला विकल्प: '};
export const repeatCopy=language=>language==='hi'?HI:EN;
export function repeatOptionMessage(option,language){
 const c=repeatCopy(language);
 return !option?null:option.state==='option'?c.option+option.label:option.state==='standard'?c.standard:c.unavailable;
}
