// Parcel references are support context only, never evidence of delivery,
// refund entitlement or a financial instruction.
import {orderId} from '../buyer/order-contract.js';
import {requestBuyerOrders} from '../buyer/orders-client.js';
export function parcelSupportTarget(order,parcel){
 try{if(order?.market_code!=='IN'||!['pending','packed','shipped','delivered'].includes(parcel?.status))return null;
  return Object.freeze({orderId:orderId(order.id),parcelId:orderId(parcel.id)});
 }catch{return null;}
}
export function parcelSupportHref(target){
 try{return '/support#'+new URLSearchParams({orderId:orderId(target.orderId),parcelId:orderId(target.parcelId)}).toString();}catch{return null;}
}
export function parseParcelSupportFragment(hash){
 try{
  const p=new URLSearchParams(hash.startsWith('#')?hash.slice(1):hash);
  if([...p.keys()].sort().join(',')!=='orderId,parcelId')return null;
  return {orderId:orderId(p.get('orderId')),parcelId:orderId(p.get('parcelId'))};
 }catch{return null;}
}
export async function verifyParcelSupportReference({target,expectedUserId,baseUrl,getIdentity,signal,read=requestBuyerOrders}){
 const wanted=parseParcelSupportFragment(parcelSupportHref(target)?.split('#')[1]??'');
 if(!wanted||signal?.aborted)throw Error('Parcel unavailable');
 const actor=orderId(expectedUserId);
 const before=await getIdentity(signal);if(signal?.aborted||before?.userId!==actor)throw Error('Account changed');
 const detail=await read({baseUrl,orderId:wanted.orderId,expectedUserId:actor,accessToken:before.accessToken,signal});
 const after=await getIdentity(signal);if(signal?.aborted||after?.userId!==actor)throw Error('Account changed');
 if(detail?.order?.id!==wanted.orderId||detail.truncated!==false||!Array.isArray(detail.fulfilments)||detail.fulfilments.filter(p=>p.id===wanted.parcelId).length!==1)throw Error('Parcel unavailable');
 const parcel=detail.fulfilments.find(p=>p.id===wanted.parcelId);
 if(!parcelSupportTarget(detail.order,parcel))throw Error('Parcel unavailable');
 return 'Order '+wanted.orderId+'; parcel '+wanted.parcelId+'; ';
}
export const parcelSupportCopy=language=>language==='hi'?{report:'इस पार्सल की समस्या बताएं',verify:'पार्सल संदर्भ सत्यापित करें',checking:'पार्सल की जाँच हो रही है…',verified:'पार्सल संदर्भ जोड़ा गया है। समस्या लिखें और अनुरोध भेजने से पहले जाँचें।',unavailable:'पार्सल सत्यापित नहीं हो सका। सामान्य सहायता अनुरोध भेज सकते हैं।'}:{report:'Report a problem with this parcel',verify:'Verify parcel reference',checking:'Checking parcel…',verified:'Parcel reference added. Describe the problem and review before sending.',unavailable:'Parcel could not be verified. You can still create a general support request.'};
