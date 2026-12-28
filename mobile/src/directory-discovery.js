import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {normalizeDirectoryContactQuery,projectDirectoryContactPage} from '../../src/lib/services/directory-public.js';
import {requestDirectoryPrivacyContact,validDirectoryPrivacyEmail} from '../../src/lib/services/directory-privacy.js';
import {requestDirectoryContacts} from '../../src/lib/services/directory-public-client.js';
export const nativeDirectoryPublicEnabled=(url,flag,revision)=>url===TEST_SUPABASE_ORIGIN&&flag==='true'&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const blank=phase=>({phase,query:null,page:null,message:null});
/** Contact discovery has no account, device location or booking identifiers. */
export function createNativeDirectoryDiscovery({apiBaseUrl,testApiOrigin,render,open,request=requestDirectoryContacts,requestPrivacy=requestDirectoryPrivacyContact}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 let state=blank('idle'),active=true,foreground=true,pending=null,epoch=0;
 const publish=s=>{state=s;if(active)render(s);};
 function invalidate(phase){epoch++;pending?.abort();pending=null;publish(blank(phase));}
 async function run(query,contact=null){
  if(!active||!foreground)return;
  if(pending){if(contact)return;pending.abort();}
  const controller=new AbortController(),generation=++epoch;pending=controller;
  const live=()=>active&&foreground&&pending===controller&&epoch===generation&&!controller.signal.aborted;
  publish({phase:contact?'checking-contact':'loading',query,page:null,message:null});
  const timer=setTimeout(()=>{controller.abort();if(active&&foreground&&pending===controller&&epoch===generation){pending=null;publish({phase:'error',query,page:null,message:'The contact directory request timed out. Search again.'});}},15000);
  try{
   const result=await request({filters:query,apiBaseUrl:base,testApiOrigin:base,signal:controller.signal});
   if(!live())return;
   const page=projectDirectoryContactPage(result,query);
   if(contact){
    const fresh=page.items.find(row=>row.directoryId===contact.directoryId),value=fresh?.[contact.field];
    if(!fresh||value!==contact.value){
     publish({phase:'ready',query,page,message:'Contact details changed or were withdrawn. Review the updated directory.'});return;
    }
    // The only externally opened targets are validated public values from
    // the newly read contact page, not user-entered URLs or booking links.
    try{await open(contact.field==='businessPhone'?'tel:'+value:value);}
    catch{if(live())publish({phase:'ready',query,page,message:'Unable to open the business contact on this device.'});return;}
    if(!live())return;
   }
   publish({phase:'ready',query,page,message:null});
  }catch{
   if(active&&foreground&&pending===controller&&epoch===generation)publish({phase:'error',query,page:null,message:'The contact directory is temporarily unavailable. Search again.'});
  }finally{clearTimeout(timer);if(pending===controller)pending=null;}
 }
 return {
  snapshot:()=>state,
  search(input){
   if(!active||!foreground)return Promise.resolve();
   try{return run(normalizeDirectoryContactQuery(input));}
   catch{invalidate('idle');publish({...state,message:'Choose a valid state and enter a city.'});return Promise.resolve();}
  },
  next(){
   if(pending||state.phase!=='ready'||!state.page?.hasMore)return Promise.resolve();
   return run({...state.query,after:state.page.items.at(-1).directoryId});
  },
  openContact(directoryId,field){
   if(pending||state.phase!=='ready'||!['businessPhone','website'].includes(field))return Promise.resolve();
   const entry=state.page.items.find(row=>row.directoryId===directoryId),value=entry?.[field];
   if(!value)return Promise.resolve();
   return run(state.query,{directoryId,field,value});
  },
  async privacyContact(directoryId=null){
   if(!active||!foreground||pending)return;
   const entry=directoryId!==null&&state.phase==='ready'?state.page?.items.find(row=>row.directoryId===directoryId):null;
   if(directoryId!==null&&!entry)return;
   const context={privacyReference:directoryId,privacyBusiness:entry?entry.name+' · '+entry.city+', '+entry.state:null};
   const controller=new AbortController(),generation=++epoch;pending=controller;
   const live=()=>active&&foreground&&pending===controller&&epoch===generation&&!controller.signal.aborted;
   publish({...blank('checking-privacy'),...context});
   const unavailable=()=>publish({...blank('privacy'),...context,privacyEmail:null});
   const timer=setTimeout(()=>{if(live()){unavailable();controller.abort();pending=null;}},10000);
   try{
    const email=await requestPrivacy({apiBaseUrl:base,testApiOrigin:base,signal:controller.signal});
    if(live()){if(validDirectoryPrivacyEmail(email))publish({...blank('privacy'),...context,privacyEmail:email});else unavailable();}
   }catch{if(live())unavailable();}
   finally{clearTimeout(timer);if(pending===controller)pending=null;}
  },
  async openPrivacyEmail(){
   if(!active||!foreground||pending||state.phase!=='privacy'||!validDirectoryPrivacyEmail(state.privacyEmail))return;
   const generation=epoch;
   try{await open('mailto:'+state.privacyEmail);}
   catch{if(active&&foreground&&epoch===generation)publish({...state,message:'Unable to open email. Copy the displayed address into your email app.'});}
  },
  clear(){if(active)invalidate(foreground?'idle':'paused');},
  pause(){foreground=false;invalidate('paused');},
  resume(){if(!active)return;foreground=true;if(state.phase==='paused')publish(blank('idle'));},
  dispose(){active=false;epoch++;pending?.abort();pending=null;}
 };
}
