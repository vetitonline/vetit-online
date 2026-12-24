import {isSellerUuid,isCanonicalSellerImagePath} from './validation.js';
import {SellerOnboardingError} from './onboarding.js';
export const MAX_SERVICE_PHOTO_BYTES=3*1024*1024;
const mimeExtensions=new Map([['image/jpeg','jpg'],['image/png','png'],['image/webp','webp'],['image/avif','avif']]);
const extensionMime=new Map([...mimeExtensions].map(([mime,ext])=>[ext,mime]).concat([['jpeg','image/jpeg']]));
const fail=(status=503,message='Service photo could not be confirmed.')=>{throw new SellerOnboardingError(status,message);};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=v=>isSellerUuid(v)?v.toLowerCase():fail(400);
const revision=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const servicePhotoExtension=mime=>mimeExtensions.get(mime)??null;
export function normalizeServicePhotoUpload(value){
 if(!object(value)||Object.keys(value).some(k=>!['businessId','listingId','expectedRevision','objectId','contentType'].includes(k))||!revision(value.expectedRevision))fail(400,'Refresh the service photo workspace.');
 const extension=servicePhotoExtension(value.contentType);if(!extension)fail(415,'Select JPEG, PNG, WebP or AVIF.');
 return{businessId:id(value.businessId),listingId:id(value.listingId),expectedRevision:value.expectedRevision,objectId:id(value.objectId),contentType:value.contentType};
}
export function servicePhotoPath(v){const d=normalizeServicePhotoUpload(v);return d.businessId+'/'+d.listingId+'/'+d.objectId+'.'+servicePhotoExtension(d.contentType);}
export function projectServicePhotoStates(value,businessId){
 const business=id(businessId);if(!Array.isArray(value)||value.length>100)fail();
 const data=value.map(row=>{
  if(!object(row)||!isSellerUuid(row.listingId)||typeof row.title!=='string'||row.title.length<1||row.title.length>160
   ||!['draft','submitted','published','rejected'].includes(row.status)||!(row.revision===null||row.status==='draft'&&revision(row.revision))
   ||!Array.isArray(row.images)||row.images.length>5)fail();
  const listingId=id(row.listingId),images=row.images.map(img=>{
   if(!object(img)||!isSellerUuid(img.id)||typeof img.uploaded!=='boolean'||!['visible','hidden','rejected'].includes(img.visibility)||!isCanonicalSellerImagePath(img.path,business,listingId))fail();
   const filename=img.path.split('/')[2],[objectId,extension]=filename.split('.');
   const contentType=extensionMime.get(extension);
   if(!contentType||img.path!==business+'/'+listingId+'/'+id(objectId)+'.'+extension)fail();
   return{id:id(img.id),path:img.path,objectId:id(objectId),contentType,extension,uploaded:img.uploaded,visibility:img.visibility,retryable:!img.uploaded&&img.visibility==='visible'&&extension===servicePhotoExtension(contentType)};
  });
  if(new Set(images.map(x=>x.id)).size!==images.length||new Set(images.map(x=>x.path)).size!==images.length)fail();
  return{listingId,title:row.title,status:row.status,revision:row.revision,images};
 });
 if(new Set(data.map(x=>x.listingId)).size!==data.length)fail();
 return data;
}
export function summarizeServicePhotos(state){
 return projectServicePhotoSummary({reserved:state.images.length,uploaded:state.images.filter(x=>x.uploaded&&x.visibility==='visible').length,pending:state.images.filter(x=>!x.uploaded&&x.visibility==='visible').length,canUpload:state.revision!==null});
}
export function projectServicePhotoSummary(v){
 if(!object(v)||![v.reserved,v.uploaded,v.pending].every(x=>Number.isInteger(x)&&x>=0&&x<=5)||v.uploaded+v.pending>v.reserved||typeof v.canUpload!=='boolean')fail();
 return{reserved:v.reserved,uploaded:v.uploaded,pending:v.pending,canUpload:v.canUpload};
}
/** Type identification only; full decoding/malware review stays at moderation. */
export function hasServicePhotoSignature(bytes,mime){
 if(!(bytes instanceof Uint8Array)||bytes.length<12||bytes.length>MAX_SERVICE_PHOTO_BYTES)return false;
 const n=bytes.length,at=(i,...a)=>a.every((b,j)=>bytes[i+j]===b),ascii=(i,s)=>at(i,...Array.from(s,c=>c.charCodeAt(0)));
 const be=i=>bytes[i]*16777216+bytes[i+1]*65536+bytes[i+2]*256+bytes[i+3],le=i=>bytes[i]+bytes[i+1]*256+bytes[i+2]*65536+bytes[i+3]*16777216;
 if(mime==='image/jpeg')return at(0,255,216,255)&&at(n-2,255,217);
 if(mime==='image/png')return n>=45&&at(0,137,80,78,71,13,10,26,10)&&be(8)===13&&ascii(12,'IHDR')&&be(16)>0&&be(20)>0&&be(n-12)===0&&ascii(n-8,'IEND');
 if(mime==='image/webp')return n>=20&&ascii(0,'RIFF')&&le(4)===n-8&&ascii(8,'WEBP')&&['VP8 ','VP8L','VP8X'].some(x=>ascii(12,x));
 if(mime==='image/avif'){const size=be(0);if(size<16||size>n||size>4096||size%4||!ascii(4,'ftyp'))return false;return ascii(8,'avif')||ascii(8,'avis')||Array.from({length:(size-16)/4},(_,i)=>16+i*4).some(i=>ascii(i,'avif')||ascii(i,'avis'));}
 return false;
}
export async function readServicePhotoBytes(request){
 const declared=request.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_SERVICE_PHOTO_BYTES))fail(413,'Choose a photo up to 3 MB.');
 if(!request.body)fail(400);
 const reader=request.body.getReader(),chunks=[];let size=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_SERVICE_PHOTO_BYTES){await reader.cancel();fail(413,'Choose a photo up to 3 MB.');}chunks.push(value);}}
 catch(error){if(error instanceof SellerOnboardingError)throw error;fail(400);}
 if(size===0)fail(400);
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 return bytes;
}
export function projectServicePhotoReceipt(v,details){
 const d=normalizeServicePhotoUpload(details);
 if(!object(v)||v.apiVersion!==1||v.listingId!==d.listingId||!isSellerUuid(v.imageId)||v.uploaded!==true)fail();
 return{apiVersion:1,listingId:d.listingId,imageId:id(v.imageId),uploaded:true};
}
