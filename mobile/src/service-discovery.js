import {requestServices} from '../../src/lib/services/service-client.js';
import {approximateServiceLocation} from '../../src/lib/services/service-search.js';

export const SERVICE_RADII=[5,10,25,50,100];
const blank={loading:false,data:null,error:null,nearby:false,radiusKm:null,stage:'idle'};
// Coordinates are local to one explicit foreground search; they are never
// retained in controller state, storage, URLs, or repeated on refresh.
export function createServiceDiscovery({baseUrl,requestPermission,getPosition,render,read=requestServices,timeoutMs=45000}){
 let active=true,current=null;
 function clear(){current?.abort();current=null;if(active)render({...blank});}
 async function run(filters={},radius=null){
  if(!active)return;
  current?.abort();
  const task=new AbortController();current=task;
  const nearby=radius!==null;
  const valid=()=>active&&current===task&&!task.signal.aborted;
  const emit=state=>{if(valid())render({...blank,nearby,radiusKm:radius,...state});};
  let timer,stop;
  emit({loading:true,stage:nearby?'permission':'search'});
  try{
   const work=async()=>{
    let location=null;
    if(nearby){
     if(new URL(baseUrl).protocol!=='https:'||!SERVICE_RADII.includes(radius))throw Error('Nearby search requires a secure API and supported radius.');
     if(!(await requestPermission()).granted){if(valid())emit({stage:'denied',error:'Location permission was not granted. Search by city or postcode instead.'});return;}
     if(!valid())return;
     emit({loading:true,stage:'locating'});
     const point=await getPosition();
     if(!valid())return;
     const {latitude,longitude}=point?.coords??{};
     location=approximateServiceLocation(latitude,longitude,radius);
     emit({loading:true,stage:'search'});
    }
    const data=await read({baseUrl,filters,location,signal:task.signal});
    if(data.state!=='available')throw Error('Service discovery unavailable');
    emit({data,stage:'ready'});
   };
   await Promise.race([work(),new Promise((resolve,reject)=>{
    stop=resolve;task.signal.addEventListener('abort',stop,{once:true});
    timer=setTimeout(()=>reject(Error('Search timed out')),timeoutMs);
   })]);
  }catch{
   emit({stage:'error',error:nearby?'Nearby services could not be loaded. Try again or search by city or postcode.':'Service discovery is unavailable. Please try again.'});
  }finally{
   clearTimeout(timer);if(stop)task.signal.removeEventListener('abort',stop);
   if(current===task){task.abort();current=null;}
  }
 }
 return {manual:filters=>run(filters),nearby:(category,radius)=>run({category,countryCode:'IN'},radius),clear,dispose(){active=false;clear();}};
}
