import {normalizeAddressId,normalizeAddressInput,BuyerInputError} from './validation.js';
export function isAddressRevision(value){
 return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value));
}
export function normalizeAddressEdit(input){
 const id=normalizeAddressId(input?.id).toLowerCase();
 if(!isAddressRevision(input.expectedUpdatedAt))throw new BuyerInputError('invalid_address','Refresh the saved address before editing.');
 const address=normalizeAddressInput({...input,id,countryCode:'IN',latitude:null,longitude:null});
 if(!address.postalCode||!address.stateRegion)throw new BuyerInputError('invalid_address','State and PIN code are required.');
 return {...address,expectedUpdatedAt:input.expectedUpdatedAt};
}
/** Request-scoped authenticated client. Compare-and-swap preserves the
 * current default flag and avoids overwriting concurrent edits. */
export async function updateExistingDeliveryAddress(client,owner,input,now=Date.now()){
 const a=normalizeAddressEdit(input);
 const scoped=query=>query.eq('id',a.id).eq('profile_id',owner).eq('country_code','IN').eq('updated_at',a.expectedUpdatedAt);
 const current=await scoped(client.from('addresses').select('address_line1,address_line2,locality,city,state_region,postal_code')).maybeSingle();
 if(current.error)return {status:current.error.code==='42501'?403:503};
 if(!current.data)return {status:409};
 const fields={label:a.label,recipient_name:a.recipientName,phone:a.phone,address_line1:a.addressLine1,address_line2:a.addressLine2,locality:a.locality,city:a.city,state_region:a.stateRegion,postal_code:a.postalCode};
 const moved=['address_line1','address_line2','locality','city','state_region','postal_code'].some(key=>current.data[key]!==fields[key]);
 const timestamp=new Date(Math.max(now,Date.parse(a.expectedUpdatedAt)+1)).toISOString();
 const result=await scoped(client.from('addresses').update({...fields,updated_at:timestamp,...(moved?{latitude:null,longitude:null}:{})})).select('id,updated_at').maybeSingle();
 if(result.error)return {status:result.error.code==='42501'?403:503};
 if(!result.data)return {status:409};
 if(result.data.id!==a.id||!isAddressRevision(result.data.updated_at)||Date.parse(result.data.updated_at)<=Date.parse(a.expectedUpdatedAt))return {status:503};
 return {status:200,addressId:a.id};
}
