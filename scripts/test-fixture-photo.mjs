// Read only the exact signed PNG corresponding to the approved fictional Test
// listing. Never persist the object or expose its signed URL or query token.
import {createHash} from 'node:crypto';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
const fail=code=>{throw Object.assign(new Error(code),{code});};

export async function verifyTestFixturePhoto({imageUrl,listingId,expected,fetchImpl=fetch,deadlineMs=6000}={}){
 if(!uuid.test(listingId??'')||!Number.isInteger(deadlineMs)||deadlineMs<10||deadlineMs>10000
  ||!expected||!Number.isInteger(expected.bytes)||expected.bytes<24||expected.bytes>512*1024
  ||!Number.isInteger(expected.width)||expected.width<1||!Number.isInteger(expected.height)||expected.height<1
  ||typeof expected.sha256!=='string'||!/^[a-f0-9]{64}$/.test(expected.sha256))fail('invalid_photo_expectation');
 let url;
 try{
  if(typeof imageUrl!=='string'||imageUrl.length>9000)throw Error();
  url=new URL(imageUrl);
  const path=url.pathname.split('/');
  if(url.origin!==TEST_SUPABASE_ORIGIN||url.username||url.password||url.hash
   ||path.length!==9||path.slice(0,6).join('/')!=='/storage/v1/object/sign/listing-images'
   ||!uuid.test(path[6])||path[7]!==listingId||!path[8].endsWith('.png')||!uuid.test(path[8].slice(0,-4))
   ||[...url.searchParams].length!==1||!url.searchParams.get('token'))throw Error();
 }catch{fail('photo_reference_not_exact_test_png');}
 const abort=new AbortController();let timer;
 const run=async()=>{
  const response=await fetchImpl(url.href,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
   headers:{accept:'image/png'},signal:abort.signal});
  if(response.redirected||response.url&&new URL(response.url).href!==url.href||response.status>=300&&response.status<400)fail('photo_redirect_or_wrong_origin');
  if(response.status!==200||!/^image\/png(?:\s*;|$)/i.test(response.headers.get('content-type')??'')||!response.body)fail('photo_unavailable');
  const declared=response.headers.get('content-length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)!==expected.bytes))fail('photo_byte_count_mismatch');
  const reader=response.body.getReader();const chunks=[];let count=0;
  try{
   while(true){
    const {done,value}=await reader.read();if(done)break;
    count+=value.byteLength;
    if(count>expected.bytes){abort.abort();fail('photo_byte_count_mismatch');}
    chunks.push(Buffer.from(value));
   }
  }finally{reader.releaseLock();}
  if(count!==expected.bytes)fail('photo_byte_count_mismatch');
  const data=Buffer.concat(chunks,count);
  if(!data.subarray(0,8).equals(signature)||data.readUInt32BE(8)!==13||data.toString('ascii',12,16)!=='IHDR'
   ||data.readUInt32BE(16)!==expected.width||data.readUInt32BE(20)!==expected.height)fail('photo_png_metadata_mismatch');
  if(createHash('sha256').update(data).digest('hex')!==expected.sha256)fail('photo_digest_mismatch');
 };
 const codes=new Set(['photo_redirect_or_wrong_origin','photo_unavailable','photo_byte_count_mismatch','photo_png_metadata_mismatch','photo_digest_mismatch','photo_timeout']);
 try{
  await Promise.race([run(),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Object.assign(new Error('photo_timeout'),{code:'photo_timeout'}));},deadlineMs);})]);
 }catch(error){fail(codes.has(error?.code)?error.code:'photo_connection_failed');}
 finally{clearTimeout(timer);abort.abort();}
}
