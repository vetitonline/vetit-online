import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {appointmentId,AppointmentLifecycleError} from '../../src/lib/services/appointment-lifecycle.js';
import {getAppointmentNotifications,sendAppointmentCommand} from '../../src/lib/services/appointment-lifecycle-client.js';
import {normalizeAppointmentNotifications} from '../../src/lib/services/appointment-notifications.js';

const blank=phase=>({phase,notifications:[],truncated:false});
export function createNativeAppointmentNotifications({session,apiBaseUrl,testApiOrigin,render,read=getAppointmentNotifications,send=sendAppointmentCommand,timeoutMs=8000}){
 const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>10000)throw Error('Invalid timeout');
 let owner=session.snapshot()?.userId??null,epoch=0,controller,disposed=false,busy=false,latest=null;
 function invalidate(){epoch++;controller?.abort();controller=undefined;busy=false;latest=null;}
 function clear(){invalidate();if(!disposed)render(blank('signin'));}
 const unsubscribe=session.subscribe(identity=>{const next=identity?.userId??null;if(next!==owner){owner=next;clear();}});
 async function run(notificationId){
  if(disposed||busy)return;
  if(!owner){clear();return;}
  if(notificationId!==undefined){
   try{notificationId=appointmentId(notificationId);}catch{return;}
   if(!latest?.notifications.some(n=>n.id===notificationId&&n.read_at===null))return;
  }
  invalidate();busy=true;
  const initial=owner,generation=epoch,current=new AbortController();controller=current;
  const valid=()=>!disposed&&epoch===generation&&owner===initial&&!current.signal.aborted;
  const verify=async()=>{
   const auth=await session.getSession();
   if(!valid()||auth.userId!==initial)throw new AppointmentLifecycleError('Session changed.',401);
   return {baseUrl,accessToken:auth.accessToken,expectedUserId:initial,signal:current.signal};
  };
  render(blank(notificationId?'updating':'loading'));
  let timer;
  try{
   const value=await Promise.race([(async()=>{
    const options=await verify();
    if(!valid())throw Error('Cancelled');
    if(notificationId){
     const receipt=await send({action:'readNotification',notificationId},options);
     if(!valid()||receipt?.status!=='read')throw Error('Unconfirmed notification');
    }
    const readOptions=await verify();
    if(!valid())throw Error('Cancelled');
    const inbox=normalizeAppointmentNotifications(await read(readOptions));
    await verify();
    if(notificationId&&!inbox.notifications.some(n=>n.id===notificationId&&n.read_at!==null))throw Error('Unconfirmed notification');
    return inbox;
   })(),new Promise((_,reject)=>{timer=setTimeout(()=>{current.abort();reject(Error('Timeout'));},timeoutMs);})]);
   if(!valid())return;
   latest=value;render({phase:'ready',...value});
  }catch(error){
   if(!disposed&&epoch===generation)render(blank(error?.status===401?'signin':notificationId?'uncertain':'error'));
  }finally{
   clearTimeout(timer);
   if(epoch===generation){busy=false;if(controller===current)controller=undefined;}
  }
 }
 return {load:()=>run(),markRead:id=>run(id),clear,dispose(){disposed=true;invalidate();unsubscribe();}};
}
const copy={
 en:{loading:'Loading notifications…',signin:'Sign in to view appointment notifications.',error:'Notifications are temporarily unavailable.',empty:'No appointment notifications recorded.',updating:'Marking notification as read…',uncertain:'Read status could not be confirmed. Refresh to check current records.',refresh:'Refresh notifications',unread:'Unread',read:'Read',mark:'Mark as read',more:'Showing a limited set of notifications.',note:'In-app appointment notifications only. Email and push delivery are not enabled here.',unknown:'Appointment update',booked:'Appointment requested',confirm:'Appointment confirmed',complete:'Appointment completed',cancelled:'Appointment cancelled',rescheduled:'Appointment rescheduled',slot_offered:'Appointment slot offered',offer_expired:'Slot offer expired',waitlist_expired:'Waiting-list request expired',offer_withdrawn:'Slot offer withdrawn',payment_recorded:'Appointment payment recorded',refund_processed_recorded:'Provider-reported refund processed'},
 hi:{loading:'सूचनाएँ लोड हो रही हैं…',signin:'अपॉइंटमेंट सूचनाएँ देखने के लिए साइन इन करें।',error:'सूचनाएँ अभी उपलब्ध नहीं हैं।',empty:'कोई अपॉइंटमेंट सूचना दर्ज नहीं है।',updating:'सूचना को पढ़ा हुआ दर्ज किया जा रहा है…',uncertain:'पढ़ने की स्थिति की पुष्टि नहीं हुई। फिर से लोड करें।',refresh:'सूचनाएँ फिर लोड करें',unread:'अपठित',read:'पढ़ी गई',mark:'पढ़ा हुआ दर्ज करें',more:'सीमित सूचनाएँ दिखाई जा रही हैं।',note:'केवल ऐप में अपॉइंटमेंट सूचनाएँ। ईमेल और पुश वितरण यहाँ चालू नहीं हैं।',unknown:'अपॉइंटमेंट अपडेट',booked:'अपॉइंटमेंट का अनुरोध',confirm:'अपॉइंटमेंट की पुष्टि',complete:'अपॉइंटमेंट पूरा हुआ',cancelled:'अपॉइंटमेंट रद्द',rescheduled:'अपॉइंटमेंट का समय बदला',slot_offered:'अपॉइंटमेंट का समय प्रस्तावित',offer_expired:'समय का प्रस्ताव समाप्त',waitlist_expired:'प्रतीक्षा सूची का अनुरोध समाप्त',offer_withdrawn:'समय का प्रस्ताव वापस लिया गया',payment_recorded:'अपॉइंटमेंट भुगतान दर्ज',refund_processed_recorded:'भुगतान प्रदाता के अनुसार रिफंड संसाधित'},
};
const events=new Set(['booked','confirm','complete','cancelled','rescheduled','slot_offered','offer_expired','waitlist_expired','offer_withdrawn','payment_recorded','refund_processed_recorded']);
export function notificationCopy(language='en'){return copy[language.toLowerCase().split('-')[0]==='hi'?'hi':'en'];}
export function notificationLabel(event,language='en'){const c=notificationCopy(language);return events.has(event)?c[event]:c.unknown;}
