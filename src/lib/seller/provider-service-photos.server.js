import {loadSellerOnboarding} from './onboarding.server.js';
import {SellerOnboardingError} from './onboarding.js';
import {isSellerUuid} from './validation.js';
import {normalizeServicePhotoUpload,servicePhotoExtension,servicePhotoPath,projectServicePhotoStates,hasServicePhotoSignature,projectServicePhotoReceipt} from './provider-service-photos.js';
const fail=status=>{throw new SellerOnboardingError(status);};
const rpcFailure=e=>fail(e.code==='42501'?403:['21000','23505','40001','40P01'].includes(e.code)?409:['22023','23514','22P02'].includes(e.code)?422:503);
export async function readProviderServicePhotos(client,businessId,listingId=null){
 const {data,error}=await client.rpc('read_provider_service_photos_v1',{p_business:businessId,p_listing:listingId});
 if(error)rpcFailure(error);
 const photos=projectServicePhotoStates(data,businessId);
 if(listingId!==null&&photos.some(p=>p.listingId!==listingId))fail(503);
 return photos;
}
export async function loadProviderPhotoWorkspace(client,userId,listingId){
 if(!isSellerUuid(listingId))fail(400);listingId=listingId.toLowerCase();
 const owner=await loadSellerOnboarding(client,userId);
 if(owner.state!=='existing')fail(403);
 const states=await readProviderServicePhotos(client,owner.business.id,listingId);
 if(states.length!==1)fail(403);
 return{business:owner.business,state:states[0]};
}
export async function uploadProviderServicePhoto(client,userId,input,bytes){
 const d=normalizeServicePhotoUpload(input);
 if(!hasServicePhotoSignature(bytes,d.contentType))fail(422);
 const {business,state}=await loadProviderPhotoWorkspace(client,userId,d.listingId);
 if(business.id!==d.businessId||state.status!=='draft'||state.revision===null)fail(403);
 if(state.revision!==d.expectedRevision)fail(409);
 const path=servicePhotoPath(d),same=state.images.find(i=>i.path===path);
 if((same&&!same.retryable)||(!same&&(state.images.length>=5||state.images.some(i=>i.objectId===d.objectId))))fail(409);
 const {data,error}=await client.rpc('reserve_provider_service_photo_v1',{p_business:d.businessId,p_listing:d.listingId,p_revision:d.expectedRevision,p_object:d.objectId,p_extension:servicePhotoExtension(d.contentType)});
 if(error)rpcFailure(error);
 if(data?.apiVersion!==1||data.listingId!==d.listingId||data.path!==path||!isSellerUuid(data.imageId)||(same&&same.id!==data.imageId))fail(503);
 // Never replace or delete bytes. On loss of acknowledgement, the reservation
 // remains recoverable through a fresh owner-scoped state read.
 const {data:saved,error:storageError}=await client.storage.from('listing-images').upload(path,bytes,{contentType:d.contentType,upsert:false});
 if(storageError||saved?.path!==path)fail(503);
 const after=await loadProviderPhotoWorkspace(client,userId,d.listingId);
 if(after.business.id!==d.businessId||!after.state.images.some(i=>i.id===data.imageId&&i.path===path&&i.uploaded&&i.visibility==='visible'))fail(503);
 return projectServicePhotoReceipt({apiVersion:1,listingId:d.listingId,imageId:data.imageId,uploaded:true},d);
}
