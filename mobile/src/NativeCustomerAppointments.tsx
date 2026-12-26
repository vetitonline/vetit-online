import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import type {AppointmentPolicy} from '../../src/lib/services/appointment-lifecycle.js';
import {appointmentFinanceLines} from '../../src/lib/services/appointment-finance.js';
import {formatWorkspaceMoney} from '../../src/lib/marketplace/workspace-copy.js';
import {indiaSlotDate,parseAppointmentSlotQuery} from '../../src/lib/services/appointment-slots.js';
import {createCustomerAppointments,customerAppointmentActions,type CustomerAppointmentState,type CustomerAction} from './customer-appointments.js';
const copy={
 en:{reschedule:'Reschedule appointment',selectTime:'Choose a replacement time',availabilityWindow:'Available times in the next 14 days. A time is not reserved until the change is verified.',noTimes:'No replacement times found in the next 14 days.',currentTime:'Current appointment',newTime:'Replacement appointment',samePrice:'Your agreed service price and saved terms stay unchanged.',reference:'Reference',bookings:'Your appointments',waitlist:'Waiting list',offers:'Waiting-list offers',empty:'No appointments or waiting-list records.',loading:'Loading appointments…',saving:'Submitting appointment change…',signin:'Sign in to manage appointments.',error:'Appointment records are temporarily unavailable.',changed:'Appointment or offer changed. Refresh and review the current details.',uncertain:'Change not confirmed. Refresh to check the current records; do not submit it again.',verified:'Change verified in refreshed records.',refresh:'Refresh appointments',cancel:'Cancel appointment',leaveWaitlist:'Leave waiting list',acceptOffer:'Accept offer',declineOffer:'Decline offer',confirm:'Confirm appointment change',back:'Keep unchanged',review:'Review this change',notice:'Cancellation notice (minutes)',timely:'Timely refund percentage',late:'Late refund percentage',lateAllowed:'Late cancellation',rescheduling:'Rescheduling',cancellation:'Customer cancellation',allowed:'Allowed',notAllowed:'Not allowed',lateCharge:'Late charge terms',none:'No late charge authorized',payment:'Refunds require review. This action does not collect charges or issue refunds.',expiry:'Offer expires',partial:'Showing a limited set of records.',requested:'Requested',confirmed:'Confirmed',completed:'Completed',cancelled:'Cancelled',waiting:'Waiting',offered:'Offered',accepted:'Accepted',left:'Left',expired:'Expired',declined:'Declined',unknown:'Status unavailable',historical:'Saved cancellation terms unavailable. Manage this appointment online.'},
 hi:{reschedule:'अपॉइंटमेंट का समय बदलें',selectTime:'नया समय चुनें',availabilityWindow:'अगले 14 दिनों के उपलब्ध समय। बदलाव की पुष्टि होने तक समय आरक्षित नहीं है।',noTimes:'अगले 14 दिनों में कोई नया समय उपलब्ध नहीं है।',currentTime:'वर्तमान अपॉइंटमेंट',newTime:'नया अपॉइंटमेंट',samePrice:'सहमत सेवा मूल्य और सहेजी गई शर्तें नहीं बदलेंगी।',reference:'संदर्भ',bookings:'आपके अपॉइंटमेंट',waitlist:'प्रतीक्षा सूची',offers:'प्रतीक्षा सूची के प्रस्ताव',empty:'कोई अपॉइंटमेंट या प्रतीक्षा सूची रिकॉर्ड नहीं है।',loading:'अपॉइंटमेंट लोड हो रहे हैं…',saving:'अपॉइंटमेंट का बदलाव भेजा जा रहा है…',signin:'अपॉइंटमेंट प्रबंधित करने के लिए साइन इन करें।',error:'अपॉइंटमेंट रिकॉर्ड अभी उपलब्ध नहीं हैं।',changed:'अपॉइंटमेंट या प्रस्ताव बदल गया है। फिर से लोड कर जाँचें।',uncertain:'बदलाव की पुष्टि नहीं हुई। दोबारा भेजने से पहले रिकॉर्ड फिर लोड करें।',verified:'नई जानकारी में बदलाव की पुष्टि हुई।',refresh:'अपॉइंटमेंट फिर लोड करें',cancel:'अपॉइंटमेंट रद्द करें',leaveWaitlist:'प्रतीक्षा सूची छोड़ें',acceptOffer:'प्रस्ताव स्वीकार करें',declineOffer:'प्रस्ताव अस्वीकार करें',confirm:'अपॉइंटमेंट बदलाव की पुष्टि करें',back:'बदलाव न करें',review:'बदलाव की समीक्षा करें',notice:'रद्द करने की सूचना (मिनट)',timely:'समय पर रिफंड प्रतिशत',late:'देर से रिफंड प्रतिशत',lateAllowed:'देर से रद्द करना',rescheduling:'समय बदलना',cancellation:'ग्राहक द्वारा रद्द करना',allowed:'अनुमति है',notAllowed:'अनुमति नहीं है',lateCharge:'देर से रद्द करने के शुल्क की शर्तें',none:'देर का शुल्क अधिकृत नहीं है',payment:'रिफंड की समीक्षा आवश्यक है। इससे शुल्क नहीं लिया जाता या रिफंड जारी नहीं होता।',expiry:'प्रस्ताव समाप्त होगा',partial:'सीमित रिकॉर्ड दिख रहे हैं।',requested:'अनुरोध किया गया',confirmed:'पुष्टि हुई',completed:'पूरा हुआ',cancelled:'रद्द',waiting:'प्रतीक्षा में',offered:'प्रस्तावित',accepted:'स्वीकार',left:'छोड़ दिया',expired:'समाप्त',declined:'अस्वीकार',unknown:'स्थिति उपलब्ध नहीं है',historical:'सहेजी गई रद्द करने की शर्तें उपलब्ध नहीं हैं। अपॉइंटमेंट ऑनलाइन प्रबंधित करें।'},
};
const blank:CustomerAppointmentState={phase:'idle',data:null,review:null,verified:false,alternatives:null};
export function NativeCustomerAppointments({session,apiBaseUrl,testApiOrigin,language='en',onReview}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string;onReview?:(id:string)=>void}){
 const hi=language.toLowerCase().split('-')[0]==='hi',c=copy[hi?'hi':'en'],source=apiBaseUrl+'|'+testApiOrigin;
 const [saved,setSaved]=useState({session,source,value:blank}),[day,setDay]=useState(()=>indiaSlotDate()),[invalidDate,setInvalidDate]=useState(false);
 const state=saved.session===session&&saved.source===source?saved.value:blank;
 const host=useRef<ReturnType<typeof createCustomerAppointments>|null>(null);
 useEffect(()=>{
  let active=true;setDay(indiaSlotDate());setInvalidDate(false);
  const controller=createCustomerAppointments({session,apiBaseUrl,testApiOrigin,render:value=>{if(active)setSaved({session,source,value});}});
  host.current=controller;void controller.load();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')void controller.load();else{controller.clear();setDay(indiaSlotDate());setInvalidDate(false);}});
  return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin]);
 const busy=state.phase==='loading'||state.phase==='saving';
 const button=(label:string,run:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled:disabled||busy}} disabled={disabled||busy} onPress={run} style={{minHeight:48,justifyContent:'center'}}><Text>{label}</Text></Pressable>;
 const action=(kind:CustomerAction,id:string)=>button(c[kind],()=>{if(kind==='reschedule'){setDay(indiaSlotDate());setInvalidDate(false);void host.current?.loadSlots(id);}else host.current?.prepare(kind,id);},state.phase!=='ready');
 const time=(value:string)=>new Intl.DateTimeFormat(hi?'hi-IN':'en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(value));
 const status=(value:string)=>['requested','confirmed','completed','cancelled','waiting','offered','accepted','left','expired','declined'].includes(value)?c[value as keyof typeof c]:c.unknown;
 const terms=(policy:AppointmentPolicy)=><View style={{gap:3}}>
  <Text>{c.cancellation}: {policy.allowCustomerCancellation?c.allowed:c.notAllowed}</Text>
  <Text>{c.notice}: {policy.noticeMinutes}</Text>
  <Text>{c.timely}: {policy.refundBasisPoints/100}%</Text><Text>{c.late}: {policy.lateRefundBasisPoints/100}%</Text>
  <Text>{c.lateAllowed}: {policy.allowLateCancellation?c.allowed:c.notAllowed}</Text><Text>{c.rescheduling}: {policy.allowReschedule?c.allowed:c.notAllowed}</Text>
  <Text>{c.lateCharge}: {policy.lateCancellationChargePermitted?policy.lateCancellationChargeDisclosure:c.none}</Text><Text>{c.payment}</Text>
 </View>;
 const data=state.data,review=state.review,alternatives=state.alternatives;
 return <View style={{gap:12}}>
  {['loading','saving','signin','error','changed','uncertain'].includes(state.phase)&&<Text accessibilityLiveRegion="polite" accessibilityRole={['error','changed','uncertain'].includes(state.phase)?'alert':undefined}>{c[state.phase as keyof typeof c]}</Text>}
  {state.verified&&<Text accessibilityLiveRegion="polite">{c.verified}</Text>}
  {data&&<>
   {!data.bookings.length&&!data.waitlist.length&&!data.offers.length&&<Text>{c.empty}</Text>}
   <Text accessibilityRole="header">{c.bookings}</Text>
   {data.bookings.map(b=><View key={b.id} style={{gap:4}}>
    <Text>{c.reference}: {b.id}</Text><Text>{status(b.status)} · {formatWorkspaceMoney(b.priceMinor,b.currency,language)}</Text>
    <Text>{time(b.startsAt)} – {time(b.endsAt)} · IST</Text>
    {appointmentFinanceLines(b.finance,language).map((line,i)=><Text key={i}>{line}</Text>)}
    {!b.policy&&['requested','confirmed'].includes(b.status)&&<Text>{c.historical}</Text>}
    {onReview&&b.status==='completed'&&button('Check review eligibility',()=>onReview(b.id))}
    {customerAppointmentActions('bookings',b,Date.now(),data).map(kind=><View key={kind}>{action(kind,b.id)}</View>)}
   </View>)}
   <Text accessibilityRole="header">{c.waitlist}</Text>
   {data.waitlist.map(w=><View key={w.id} style={{gap:4}}><Text>{c.reference}: {w.id}</Text><Text>{status(w.status)} · {time(w.startsAt)} – {time(w.endsAt)} · IST</Text>{customerAppointmentActions('waitlist',w,Date.now(),data).map(kind=><View key={kind}>{action(kind,w.id)}</View>)}</View>)}
   <Text accessibilityRole="header">{c.offers}</Text>
   {data.offers.map(o=><View key={o.id} style={{gap:4}}><Text>{c.reference}: {o.id}</Text><Text>{status(o.status)} · {formatWorkspaceMoney(o.priceMinor,o.currency,language)}</Text><Text>{time(o.startsAt)} – {time(o.endsAt)} · IST</Text><Text>{c.expiry}: {time(o.expiresAt)} · IST</Text>{customerAppointmentActions('offers',o,Date.now(),data).map(kind=><View key={kind}>{action(kind,o.id)}</View>)}</View>)}
   {data.truncated&&<Text>{c.partial}</Text>}
  </>}
  {state.phase==='slots'&&alternatives&&<View style={{gap:6}}>
   <Text accessibilityRole="header">{c.selectTime}</Text><Text>{alternatives.localDate?(hi?'बदलाव की पुष्टि होने तक समय आरक्षित नहीं है।':'A time is not reserved until the change is verified.'):c.availabilityWindow}</Text>
   <Text>{c.currentTime}: {time(alternatives.booking.startsAt)} – {time(alternatives.booking.endsAt)} · IST</Text>
   <Text>{hi?'भारतीय समय के अनुसार तारीख चुनें':'Choose a replacement date (India standard time)'}</Text>
   <TextInput accessibilityLabel={hi?'नई अपॉइंटमेंट तारीख':'Replacement date (YYYY-MM-DD)'} value={day} onChangeText={value=>{setDay(value);setInvalidDate(false);}} maxLength={10} autoCapitalize="none"/>
   {invalidDate&&<Text accessibilityRole="alert">{hi?'अगले 30 दिनों में मान्य तारीख चुनें।':'Choose a valid date in the next 30 days.'}</Text>}
   {button(hi?'तारीख के समय दिखाएँ':'Show replacement date availability',()=>{try{parseAppointmentSlotQuery(new URLSearchParams({serviceListingId:alternatives.booking.serviceId,localDate:day}));setInvalidDate(false);void host.current?.loadSlotDay(day);}catch{setInvalidDate(true);}})}
   {alternatives.localDate&&<><Text>{alternatives.localDate+' · IST · '+(hi?'पृष्ठ ':'Page ')+alternatives.pageNumber}</Text>{button(hi?'पिछला पृष्ठ':'Previous replacement page',()=>void host.current?.previousSlotPage(),alternatives.pageNumber<=1)}{button(hi?'अगला पृष्ठ':'Next replacement page',()=>void host.current?.nextSlotPage(),!alternatives.nextCursor)}{button(hi?'अगले 14 दिन':'Show next 14 days',()=>void host.current?.loadDefaultSlots())}</>}
   {!alternatives.slots.length&&<Text>{alternatives.localDate?(hi?'इस तारीख को कोई नया समय उपलब्ध नहीं है।':'No replacement times on this date.'):c.noTimes}</Text>}
   {alternatives.slots.map(slot=><View key={slot.id}>{button(`${c.newTime}: ${time(slot.startsAt)} – ${time(slot.endsAt)} · IST`,()=>host.current?.prepareReplacement(slot.id))}</View>)}
   {alternatives.truncated&&!alternatives.localDate&&<Text>{c.partial} {hi?'अधिक समय के लिए तारीख चुनें।':'Choose a date to see all pages of times.'}</Text>}
   {button(c.back,()=>host.current?.cancel())}
  </View>}
  {state.phase==='review'&&review&&<View style={{gap:6}}>
   <Text accessibilityRole="header">{c.review}: {c[review.action]}</Text><Text>{c.reference}: {review.row.id}</Text><Text>{time(review.row.startsAt)} – {time(review.row.endsAt)} · IST</Text>
   {review.replacement&&<><Text>{c.newTime}: {time(review.replacement.startsAt)} – {time(review.replacement.endsAt)} · IST</Text><Text>{c.samePrice}</Text></>}
   {'expiresAt' in review.row&&<><Text>{c.expiry}: {time(review.row.expiresAt)} · IST</Text><Text>{review.action==='acceptOffer'?(hi?'स्वीकार करने पर इन शर्तों के अनुसार अपॉइंटमेंट का अनुरोध बनेगा।':'Accepting creates an appointment request under these terms.'):(hi?'अस्वीकार करने से प्रस्तावित समय मुक्त होगा और प्रतीक्षा सूची की प्रविष्टि बंद होगी।':'Declining releases the offered time and closes this waiting-list entry.')}</Text></>}
   {review.action==='cancel'&&<Text>{hi?'इससे अपॉइंटमेंट रद्द होगा; रिफंड की अलग समीक्षा आवश्यक है।':'This cancels the appointment; any refund or payment action requires separate review.'}</Text>}
   {review.action==='leaveWaitlist'&&<Text>{hi?'इससे प्रतीक्षा सूची की प्रविष्टि बंद होगी और आरक्षित प्रस्ताव मुक्त होगा।':'Leaving closes this waiting-list entry and releases any held offer. It does not cancel an existing booking.'}</Text>}
   {'priceMinor' in review.row&&<Text>{formatWorkspaceMoney(review.row.priceMinor,review.row.currency,language)}</Text>}
   {'policy' in review.row&&review.row.policy&&terms(review.row.policy)}
   {button(c.confirm,()=>void host.current?.confirm())}{button(c.back,()=>host.current?.cancel())}
  </View>}
  {button(c.refresh,()=>void host.current?.load(),['review','slots'].includes(state.phase))}
 </View>;
}
