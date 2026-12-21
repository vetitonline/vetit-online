// SERVER ONLY. Not exposed by a route or enabled by default. The trusted caller
// must configure a verified identity + durable rate/budget gate before activation.
import {normalizeAssistantRequest,normalizeAssistantSuggestion} from './catalogue-assistant.js';

const unavailable=()=>({apiVersion:1,state:'unavailable',suggestion:null});
const safeLabel=value=>typeof value==='string'&&value.trim()&&value.length<=120&&!/[\p{Cc}\p{Cf}]/u.test(value);
function publicTaxonomy(taxonomy){
  if(taxonomy?.state!=='available'||!Array.isArray(taxonomy.animals)||!Array.isArray(taxonomy.categories)||
    taxonomy.animals.length>100||taxonomy.categories.length>250||
    ![...taxonomy.animals,...taxonomy.categories].every(row=>typeof row?.slug==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug)&&row.slug.length<=120&&safeLabel(row.label)))throw Error('Taxonomy unavailable');
  // Neither database IDs nor seller/customer information leaves the server.
  const select=({slug,label})=>({slug,label});
  return{animals:taxonomy.animals.map(select),categories:taxonomy.categories.map(select)};
}

export function createCatalogueAssistant({enabled=false,provider,authorizeUse,timeoutMs=5000}={}){
  if(!Number.isInteger(timeoutMs)||timeoutMs<10||timeoutMs>10000)throw Error('Invalid assistant timeout');
  return async function assist(input,taxonomy){
    const request=normalizeAssistantRequest(input);
    if(enabled!==true||typeof authorizeUse!=='function'||typeof provider?.suggest!=='function')return unavailable();
    let timer;
    const controller=new AbortController();
    try{
      const publicContext=publicTaxonomy(taxonomy);
      const suggestion=await Promise.race([
        Promise.resolve().then(async()=>{
          // Caller owns verified identity and durable quota; neither is sent to AI.
          if(await authorizeUse({signal:controller.signal})!==true||controller.signal.aborted)throw Error('Unavailable');
          return provider.suggest({...request,taxonomy:publicContext},{signal:controller.signal});
        }),
        new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Unavailable'));},timeoutMs);}),
      ]);
      const validated=normalizeAssistantSuggestion(suggestion,taxonomy);
      return{apiVersion:1,state:validated.intent==='catalogue'?'suggested':'unsupported',suggestion:validated.intent==='catalogue'?suggestion:null};
    }catch{return unavailable();}
    finally{clearTimeout(timer);controller.abort();}
  };
}
