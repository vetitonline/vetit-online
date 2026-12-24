import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {formatWorkspaceMoney} from '../../src/lib/marketplace/workspace-copy.js';
import {indiaSlotDate,parseAppointmentSlotQuery} from '../../src/lib/services/appointment-slots.js';
import {createNativeServiceBooking,indiaWaitlistWindow,type NativeBookingState} from './service-booking.js';
const blank:NativeBookingState={phase:'idle',view:null,review:null,result:null,pageNumber:1};
const copy={
 en:{title:'Book an appointment',signin:'Sign in to request an appointment or join the waiting list.',signIn:'Sign in',loading:'Checking current availability and terms…',saving:'Submitting request…',error:'Appointment booking is temporarily unavailable.',changed:'Availability or terms changed. Refresh and review them again.',uncertain:'Request not confirmed. Refresh to check your records; do not submit it again.',existing:'You already have an active request or waiting-list entry. Review your appointments.',successBook:'Appointment request verified. Provider confirmation is still required.',successWait:'Waiting-list entry verified. No appointment is booked yet.',refresh:'Refresh availability',manage:'My appointments',close:'Close booking',none:'No available slots in the next 14 days.',partial:'Only a limited set of slots is shown.',choose:'Choose appointment time',wait:'Join waiting list',start:'First date (YYYY-MM-DD)',end:'Last date (YYYY-MM-DD)',dates:'Choose future dates up to 31 days inclusive, in India time, starting tomorrow.',invalid:'Choose a valid future date window.',review:'Review request',confirm:'Confirm request',back:'Keep unchanged',price:'Service price',notice:'Cancellation notice (minutes)',cancel:'Customer cancellation',late:'Late cancellation',reschedule:'Rescheduling',timely:'Timely refund percentage',lateRefund:'Late refund percentage',allowed:'Allowed',no:'Not allowed',lateCharge:'Late cancellation charge terms',noneCharge:'No late charge authorized',note:'No payment is collected here. Refunds require review.',waitTerms:'Waiting-list price and terms are indicative; review the actual offer before accepting.',window:'Requested window (end exclusive)'},
 hi:{title:'अपॉइंटमेंट बुक करें',signin:'अपॉइंटमेंट का अनुरोध करने या प्रतीक्षा सूची में जुड़ने के लिए साइन इन करें।',signIn:'साइन इन करें',loading:'वर्तमान समय और शर्तों की जाँच हो रही है…',saving:'अनुरोध भेजा जा रहा है…',error:'अपॉइंटमेंट बुकिंग अभी उपलब्ध नहीं है।',changed:'समय या शर्तें बदल गई हैं। फिर लोड करें और जाँचें।',uncertain:'अनुरोध की पुष्टि नहीं हुई। रिकॉर्ड फिर लोड करें; दोबारा न भेजें।',existing:'पहले से सक्रिय अनुरोध या प्रतीक्षा सूची रिकॉर्ड मौजूद है। अपने अपॉइंटमेंट देखें।',successBook:'अपॉइंटमेंट अनुरोध की पुष्टि हुई। सेवा प्रदाता की पुष्टि अभी आवश्यक है।',successWait:'प्रतीक्षा सूची में जुड़ने की पुष्टि हुई। अपॉइंटमेंट अभी बुक नहीं हुआ है।',refresh:'उपलब्ध समय फिर लोड करें',manage:'मेरे अपॉइंटमेंट',close:'बुकिंग बंद करें',none:'अगले 14 दिनों में कोई समय उपलब्ध नहीं है।',partial:'सीमित समय दिखाए जा रहे हैं।',choose:'अपॉइंटमेंट का समय चुनें',wait:'प्रतीक्षा सूची में जुड़ें',start:'पहली तारीख (YYYY-MM-DD)',end:'अंतिम तारीख (YYYY-MM-DD)',dates:'कल से शुरू होकर भारतीय समय में अधिकतम 31 दिनों की भविष्य की तारीखें चुनें।',invalid:'भविष्य की मान्य तारीखें चुनें।',review:'अनुरोध की समीक्षा करें',confirm:'अनुरोध की पुष्टि करें',back:'बदलाव न करें',price:'सेवा मूल्य',notice:'रद्द करने की सूचना (मिनट)',cancel:'ग्राहक द्वारा रद्द करना',late:'देर से रद्द करना',reschedule:'समय बदलना',timely:'समय पर रिफंड प्रतिशत',lateRefund:'देर से रिफंड प्रतिशत',allowed:'अनुमति है',no:'अनुमति नहीं है',lateCharge:'देर से रद्द करने के शुल्क की शर्तें',noneCharge:'देर का शुल्क अधिकृत नहीं है',note:'यहाँ भुगतान नहीं लिया जाता। रिफंड की समीक्षा आवश्यक है।',waitTerms:'प्रतीक्षा सूची के मूल्य और शर्तें सांकेतिक हैं; वास्तविक प्रस्ताव स्वीकार करने से पहले जाँचें।',window:'अनुरोधित समय अवधि (अंतिम समय शामिल नहीं)'},
};
export function NativeServiceBooking({session,apiBaseUrl,testApiOrigin,serviceListingId,language='en',onSignIn,onManage,onClose}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;serviceListingId:string;language?:string;onSignIn:()=>void;onManage:()=>void;onClose:()=>void}){
 const hi=language.toLowerCase().split('-')[0]==='hi',c=copy[hi?'hi':'en'],source=apiBaseUrl+'|'+testApiOrigin+'|'+serviceListingId;
 const [saved,setSaved]=useState({session,source,value:blank});
 const [first,setFirst]=useState(''),[last,setLast]=useState(''),[invalid,setInvalid]=useState(false),[day,setDay]=useState(()=>indiaSlotDate()),[calendarInvalid,setCalendarInvalid]=useState(false);
 const state=saved.session===session&&saved.source===source?saved.value:blank;
 const host=useRef<ReturnType<typeof createNativeServiceBooking>|null>(null);
 useEffect(()=>{
  let active=true;
  setFirst('');setLast('');setInvalid(false);setDay(indiaSlotDate());setCalendarInvalid(false);
  const controller=createNativeServiceBooking({session,apiBaseUrl,testApiOrigin,serviceListingId,render:value=>{if(active)setSaved({session,source,value});}});
  host.current=controller;void controller.load();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')void controller.load();else{controller.clear();setFirst('');setLast('');setInvalid(false);setDay(indiaSlotDate());setCalendarInvalid(false);}});
  return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin,serviceListingId]);
 const busy=state.phase==='loading'||state.phase==='saving';
 const button=(label:string,run:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={busy||disabled} accessibilityState={{disabled:busy||disabled}} onPress={run} style={{minHeight:48,justifyContent:'center'}}><Text>{label}</Text></Pressable>;
 const time=(v:string)=>new Intl.DateTimeFormat(hi?'hi-IN':'en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(v));
 const quote=state.view?.quote??state.review?.quote,p=quote?.policy;
 return <View style={{gap:10,padding:12,borderWidth:1,borderColor:'#e8e1ed',borderRadius:12}}>
  <Text accessibilityRole="header">{c.title}</Text>
  {['signin','loading','saving','error','changed','uncertain','existing'].includes(state.phase)&&<Text accessibilityLiveRegion="polite" accessibilityRole={['error','changed','uncertain'].includes(state.phase)?'alert':undefined}>{c[state.phase as keyof typeof c]}</Text>}
  {state.phase==='signin'&&button(c.signIn,onSignIn)}
  {state.phase==='success'&&<Text accessibilityLiveRegion="polite">{state.result?.kind==='book'?c.successBook:c.successWait}</Text>}
  {quote&&p&&<View style={{gap:4}}>
   <Text>{quote.title}</Text><Text>{c.price}: {formatWorkspaceMoney(quote.priceMinor,quote.currencyCode,language)}</Text>
   <Text>{c.notice}: {p.noticeMinutes}</Text><Text>{c.cancel}: {p.allowCustomerCancellation?c.allowed:c.no}</Text><Text>{c.late}: {p.allowLateCancellation?c.allowed:c.no}</Text><Text>{c.reschedule}: {p.allowReschedule?c.allowed:c.no}</Text>
   <Text>{c.timely}: {p.refundBasisPoints/100}% · {c.lateRefund}: {p.lateRefundBasisPoints/100}%</Text>
   <Text>{c.lateCharge}: {p.lateCancellationChargePermitted?p.lateCancellationChargeDisclosure:c.noneCharge}</Text><Text>{c.note}</Text>
  </View>}
  {state.phase==='ready'&&state.view&&<>
   <Text accessibilityRole="header">{c.choose}</Text>
   <Text>{hi?'भारतीय समय के अनुसार तारीख चुनें':'Choose a date (India standard time)'}</Text>
   <TextInput accessibilityLabel={hi?'अपॉइंटमेंट तारीख':'Appointment date (YYYY-MM-DD)'} value={day} onChangeText={v=>{setDay(v);setCalendarInvalid(false);}} maxLength={10} autoCapitalize="none"/>
   {calendarInvalid&&<Text accessibilityRole="alert">{hi?'अगले 30 दिनों में मान्य तारीख चुनें।':'Choose a valid date in the next 30 days.'}</Text>}
   {button(hi?'तारीख के समय दिखाएँ':'Show date availability',()=>{try{parseAppointmentSlotQuery(new URLSearchParams({serviceListingId,localDate:day}));setCalendarInvalid(false);void host.current?.loadDay(day);}catch{setCalendarInvalid(true);}})}
   {state.view.localDate&&<><Text>{state.view.localDate+' · IST · '+(hi?'पृष्ठ ':'Page ')+state.pageNumber}</Text>{button(hi?'पिछला पृष्ठ':'Previous appointment page',()=>void host.current?.previousPage(),state.pageNumber<=1)}{button(hi?'अगला पृष्ठ':'Next appointment page',()=>void host.current?.nextPage(),!state.view.nextCursor)}{button(hi?'अगले 14 दिन':'Show next 14 days',()=>void host.current?.browseDefault())}</>}
   {!state.view.slots.length&&<Text>{state.view.localDate?(hi?'इस तारीख को कोई समय उपलब्ध नहीं है।':'No available times on this date.'):c.none}</Text>}
   {state.view.slots.map(slot=><View key={slot.id}>{button(`${time(slot.startsAt)} – ${time(slot.endsAt)} · IST`,()=>host.current?.prepareBook(slot.id))}</View>)}
   {state.view.truncated&&!state.view.localDate&&<Text>{c.partial} {hi?'अधिक समय के लिए तारीख चुनें।':'Choose a date to see all pages of times.'}</Text>}
   <Text accessibilityRole="header">{c.wait}</Text><Text>{c.dates}</Text>
   <TextInput accessibilityLabel={c.start} placeholder={c.start} value={first} onChangeText={v=>{setFirst(v);setInvalid(false);}} maxLength={10} autoCapitalize="none"/>
   <TextInput accessibilityLabel={c.end} placeholder={c.end} value={last} onChangeText={v=>{setLast(v);setInvalid(false);}} maxLength={10} autoCapitalize="none"/>
   {invalid&&<Text accessibilityRole="alert">{c.invalid}</Text>}
   {button(c.wait,()=>{try{const window=indiaWaitlistWindow(first,last);setInvalid(!host.current?.prepareWaitlist(window.startsAt,window.endsAt));}catch{setInvalid(true);}})}
  </>}
  {state.phase==='review'&&state.review&&<View style={{gap:6}}>
   <Text accessibilityRole="header">{c.review}</Text>
   {state.review.slot?<Text>{time(state.review.slot.startsAt)} – {time(state.review.slot.endsAt)} · IST</Text>:<>
    <Text>{c.waitTerms}</Text><Text>{c.window}: {time(String(state.review.command.startsAt))} – {time(String(state.review.command.endsAt))} · IST</Text>
   </>}
   {button(c.confirm,()=>void host.current?.confirm())}{button(c.back,()=>host.current?.cancel())}
  </View>}
  {['ready','error','changed','uncertain'].includes(state.phase)&&button(c.refresh,()=>void host.current?.load())}
  {['existing','success','uncertain'].includes(state.phase)&&button(c.manage,onManage)}
  {button(c.close,onClose)}
 </View>;
}
