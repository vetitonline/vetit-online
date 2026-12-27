// Never trust a case message as proof of a parcel or delivery. The RPC accepts
// only the case ID and re-checks the current assignment and customer ownership.
import {orderId} from '../buyer/order-contract.js';
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const prefix=new RegExp('^Order ('+uuid+'); parcel ('+uuid+'); ');
const orderStates=['pending','confirmed','processing','fulfilled','cancelled','refunded'];
const parcelStates=['pending','packed','shipped','delivered','cancelled'];
export function parseStaffParcelReference(message){
 const m=typeof message==='string'&&prefix.exec(message);
 return m?{orderId:m[1],parcelId:m[2]}:null;
}
export async function readAssignedParcelContext({thread,assignment,actorId,invoke}){
 if(thread?.topic!=='delivery'||assignment?.ownership!=='mine'||!Number.isSafeInteger(assignment.version)||assignment.version<1||thread.accountId===actorId)return null;
 const ref=parseStaffParcelReference(thread.initialMessage);
 if(!ref)return null;
 try{
  const caseId=orderId(thread.caseId);orderId(actorId);orderId(thread.accountId);
  const {data,error}=await invoke(caseId);
  if(error||!data||Object.keys(data).sort().join(',')!=='caseId,orderId,orderStatus,parcelId,parcelStatus,state'||data.state!=='verified'||data.caseId!==caseId||data.orderId!==ref.orderId||data.parcelId!==ref.parcelId||!orderStates.includes(data.orderStatus)||!parcelStates.includes(data.parcelStatus))return {state:'unverified'};
  return {state:'verified',orderId:ref.orderId,parcelId:ref.parcelId,orderStatus:data.orderStatus,parcelStatus:data.parcelStatus};
 }catch{return {state:'unverified'};}
}
