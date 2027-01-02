import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {createNativeSellerOnboarding,type SellerOnboardingView} from './seller-onboarding.js';
import {sellerBusinessTypes,sellerVerificationContactPresent,type SellerOnboardingDetails,type SellerOnboardingBusiness} from '../../src/lib/seller/onboarding.js';
import type {NativeModerationSession} from './moderation-session.js';
import {sellerVerificationLabel,sellerVerificationContactCopy} from '../../src/lib/seller/verification-copy.js';
const blank=():SellerOnboardingDetails=>({display_name:'',legal_name:'',business_type:'individual',public_email:'',public_phone:'',website_url:''});
const idle:SellerOnboardingView={phase:'idle',data:null,review:null,contactReview:null,receipt:null,message:null};
const copy={
 en:{title:'Seller business profile',name:'Business display name',legal:'Legal name (optional)',type:'Business type',email:'Public email (optional)',phone:'Public phone (optional)',website:'Website (optional)',individual:'Individual seller',company:'Company',farm:'Farm or livestock business',other:'Other seller',clinic:'Clinic',service_provider:'Service provider',loading:'Checking your seller profile…',signin:'Sign in to manage your seller profile.',error:'Seller onboarding is temporarily unavailable.',uncertain:'Profile change was not confirmed. Refresh to check your existing profile before trying again.',restricted:'Your existing seller ownership requires administrator review. A replacement profile cannot be created here.',intro:'Create an India seller profile. Verification is reviewed by Vetit administrators; this does not publish products.',review:'Review seller profile',reviewText:'Check your details before creating your profile. Retrying does not replace an existing seller business.',confirm:'Confirm and create profile',back:'Edit details',refresh:'Refresh seller profile',openCase:'View business verification',closeCase:'Close verification',caseIntro:'Review your verification status or submit your application to the Vetit review team. This does not verify the business or publish products.',created:'Seller profile created. Refresh your catalogue if it has not updated.',reused:'Existing seller profile recovered. No details were replaced.',saving:'Saving seller profile…',paused:'Refresh to resume seller onboarding.'},
 hi:{title:'विक्रेता व्यवसाय प्रोफ़ाइल',name:'व्यवसाय का नाम',legal:'कानूनी नाम (वैकल्पिक)',type:'व्यवसाय प्रकार',email:'सार्वजनिक ईमेल (वैकल्पिक)',phone:'सार्वजनिक फ़ोन (वैकल्पिक)',website:'वेबसाइट (वैकल्पिक)',individual:'व्यक्तिगत विक्रेता',company:'कंपनी',farm:'फ़ार्म या पशुधन व्यवसाय',other:'अन्य विक्रेता',clinic:'क्लिनिक',service_provider:'सेवा प्रदाता',loading:'विक्रेता प्रोफ़ाइल जाँच रहे हैं…',signin:'प्रोफ़ाइल प्रबंधित करने के लिए साइन इन करें।',error:'विक्रेता प्रोफ़ाइल अभी उपलब्ध नहीं है।',uncertain:'प्रोफ़ाइल में बदलाव की पुष्टि नहीं हुई। दोबारा प्रयास करने से पहले रीफ़्रेश करें।',restricted:'मौजूदा व्यवसाय के स्वामित्व की समीक्षा आवश्यक है। यहाँ नया प्रोफ़ाइल नहीं बनाया जा सकता।',intro:'भारत के लिए विक्रेता प्रोफ़ाइल बनाएँ। सत्यापन प्रशासक करेंगे; उत्पाद अभी प्रकाशित नहीं होते।',review:'प्रोफ़ाइल की समीक्षा करें',reviewText:'बनाने से पहले विवरण जाँचें। मौजूदा व्यवसाय का विवरण बदला नहीं जाएगा।',confirm:'प्रोफ़ाइल बनाने की पुष्टि करें',back:'विवरण संपादित करें',refresh:'प्रोफ़ाइल रीफ़्रेश करें',openCase:'व्यवसाय सत्यापन देखें',closeCase:'सत्यापन बंद करें',caseIntro:'सत्यापन स्थिति देखें या Vetit समीक्षा टीम को आवेदन भेजें। इससे व्यवसाय सत्यापित या उत्पाद प्रकाशित नहीं होते।',created:'विक्रेता प्रोफ़ाइल बनाई गई। आवश्यकता होने पर कैटलॉग रीफ़्रेश करें।',reused:'मौजूदा प्रोफ़ाइल मिल गई। विवरण बदला नहीं गया।',saving:'प्रोफ़ाइल सहेज रहे हैं…',paused:'विक्रेता प्रोफ़ाइल रीफ़्रेश करें।'}
};
export function NativeSellerOnboarding({session,apiBaseUrl,testApiOrigin,language='en',onConfirmed,renderReview,onEditContact}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string;onConfirmed?:()=>void;renderReview?:(business:SellerOnboardingBusiness)=>React.ReactNode;onEditContact?:(businessId:string)=>void}){
 const contactCopy=sellerVerificationContactCopy(language);
 const c=copy[language==='hi'?'hi':'en'],source=apiBaseUrl+'|'+testApiOrigin;
 const actor=session.snapshot()?.userId??null;
 const [saved,setSaved]=useState({session,source,actor,value:idle});
 const [form,setForm]=useState(blank);
 const [contactForm,setContactForm]=useState({public_email:'',public_phone:''});
 const [editingContact,setEditingContact]=useState<{actor:string;business:string}|null>(null);
 const [opened,setOpened]=useState<{actor:string;business:string}|null>(null);
 const value=saved.session===session&&saved.source===source&&saved.actor===actor?saved.value:idle;
 const host=useRef<ReturnType<typeof createNativeSellerOnboarding>|null>(null);
 const confirmed=useRef(onConfirmed);confirmed.current=onConfirmed;
 useEffect(()=>{
  let active=true;setForm(blank());setOpened(null);setContactForm({public_email:'',public_phone:''});setEditingContact(null);
  const controller=createNativeSellerOnboarding({session,apiBaseUrl,testApiOrigin,render:state=>{
   if(!active)return;setSaved({session,source,actor:session.snapshot()?.userId??null,value:state});
   if(state.phase!=='ready'||state.data?.state!=='existing')setOpened(null);
   if(['signin','paused','idle'].includes(state.phase)||state.data?.state==='existing'){setForm(blank());}
   if(!['ready','contact_review'].includes(state.phase)||state.data?.state!=='existing'||state.data.business.verificationContactPresent!==false||state.data.business.verificationStatus==='verified'){
    setContactForm({public_email:'',public_phone:''});setEditingContact(null);
   }
   if(state.receipt)confirmed.current?.();
  }});
  host.current=controller;void controller.load();
  const listener=AppState.addEventListener('change',state=>{if(state==='active')void controller.load();else controller.clear();});
  return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin]);
 const currentBusiness=value.phase==='ready'&&value.data?.state==='existing'?value.data.business:null;
 const editing=Boolean(actor&&currentBusiness&&editingContact?.actor===actor&&editingContact.business===currentBusiness.id);
 const reviewOpen=Boolean(actor&&currentBusiness&&opened?.actor===actor&&opened.business===currentBusiness.id);
 const button=(label:string,run:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={run} style={{minHeight:48,justifyContent:'center'}}><Text>{label}</Text></Pressable>;
 const contactField=(key:'public_email'|'public_phone',label:string,maxLength:number,keyboardType:'email-address'|'phone-pad')=><View><Text>{label}</Text><TextInput accessibilityLabel={label} value={contactForm[key]} maxLength={maxLength} keyboardType={keyboardType} autoCapitalize="none" autoCorrect={false} onChangeText={v=>setContactForm(current=>({...current,[key]:v}))} style={{minHeight:48,borderWidth:1,borderColor:'#ddd',borderRadius:8,padding:8}}/></View>;
 const field=(key:Exclude<keyof SellerOnboardingDetails,'business_type'>,label:string,maxLength:number,keyboardType:'default'|'email-address'|'phone-pad'|'url'='default')=><View><Text>{label}</Text><TextInput accessibilityLabel={label} value={form[key]} maxLength={maxLength} keyboardType={keyboardType} autoCapitalize={keyboardType==='default'?'words':'none'} onChangeText={v=>setForm(current=>({...current,[key]:v}))} style={{minHeight:48,borderWidth:1,borderColor:'#ddd',borderRadius:8,padding:8}}/></View>;
 return <View style={{gap:8}}>
  <Text accessibilityRole="header">{c.title}</Text>
  {['loading','idle'].includes(value.phase)&&<Text accessibilityLiveRegion="polite">{c.loading}</Text>}
  {value.phase==='signin'&&<Text>{c.signin}</Text>}
  {value.phase==='paused'&&<Text>{c.paused}</Text>}
  {value.phase==='error'&&<Text accessibilityRole="alert">{c.error}</Text>}
  {value.phase==='uncertain'&&<Text accessibilityRole="alert">{c.uncertain}</Text>}
  {value.phase==='saving'&&<Text accessibilityLiveRegion="polite">{c.saving}</Text>}
  {value.phase==='ready'&&value.data?.state==='review_required'&&<Text accessibilityRole="alert">{c.restricted}</Text>}
  {value.phase==='ready'&&value.data?.state==='existing'&&<>
   <Text style={{fontWeight:'700'}}>{value.data.business.displayName}</Text>
   <Text>{c[value.data.business.businessType]} · {sellerVerificationLabel(value.data.business.verificationStatus,language)}</Text>
   {currentBusiness&&currentBusiness.verificationStatus!=='verified'&&currentBusiness.verificationContactPresent===false&&<>
    <Text accessibilityRole="alert">{contactCopy.missing}</Text>
    {actor&&(!editing?<>
     {button(contactCopy.add,()=>{if(session.snapshot()?.userId===actor){setOpened(null);setContactForm({public_email:'',public_phone:''});setEditingContact({actor,business:currentBusiness.id});}})}
     {onEditContact&&button(contactCopy.editWebsite,()=>{if(session.snapshot()?.userId===actor)onEditContact(currentBusiness.id);})}
    </>:<>
     <Text>{contactCopy.confirmation}</Text>
     {contactField('public_email',c.email,254,'email-address')}{contactField('public_phone',c.phone,32,'phone-pad')}
     {value.message==='invalid_contact'&&<Text accessibilityRole="alert">{contactCopy.invalid}</Text>}
     {button(contactCopy.review,()=>{if(session.snapshot()?.userId===actor)host.current?.prepareContact({businessId:currentBusiness.id,...contactForm});})}
     {button(contactCopy.cancel,()=>{setContactForm({public_email:'',public_phone:''});setEditingContact(null);})}
    </>)}
   </>}
   {renderReview&&actor&&currentBusiness&&!editing&&<>
    <Text>{c.caseIntro}</Text>
    {button(reviewOpen?c.closeCase:c.openCase,()=>{if(session.snapshot()?.userId===actor)setOpened(reviewOpen?null:{actor,business:currentBusiness.id});})}
    {reviewOpen&&renderReview(currentBusiness)}
   </>}
   {value.receipt&&<Text accessibilityLiveRegion="polite">{value.receipt.outcome==='contact_added'?contactCopy.saved:value.receipt.outcome==='created'?c.created:c.reused}</Text>}
  </>}
  {value.phase==='ready'&&value.data?.state==='can_create'&&<>
   <Text>{c.intro}</Text><Text>{contactCopy.guidance}</Text>
   {field('display_name',c.name,120)}{field('legal_name',c.legal,180)}
   <Text>{c.type}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
    {sellerBusinessTypes.map(type=><Pressable key={type} accessibilityRole="radio" accessibilityState={{checked:form.business_type===type}} onPress={()=>setForm(current=>({...current,business_type:type}))} style={{minHeight:48,justifyContent:'center'}}><Text>{form.business_type===type?'✓ ':''}{c[type]}</Text></Pressable>)}
   </View>
   {field('public_email',c.email,254,'email-address')}{field('public_phone',c.phone,32,'phone-pad')}{field('website_url',c.website,2048,'url')}
   {value.message&&<Text accessibilityRole="alert">{value.message}</Text>}
   {button(c.review,()=>host.current?.prepare(form))}
  </>}
  {value.phase==='review'&&value.review&&<>
   <Text accessibilityRole="header">{c.review}</Text><Text>{c.reviewText}</Text>
   <Text>{c.name}: {value.review.display_name}</Text><Text>{c.type}: {c[value.review.business_type]}</Text>
   {value.review.legal_name&&<Text>{c.legal}: {value.review.legal_name}</Text>}
   {value.review.public_email&&<Text>{c.email}: {value.review.public_email}</Text>}
   {value.review.public_phone&&<Text>{c.phone}: {value.review.public_phone}</Text>}
   {value.review.website_url&&<Text>{c.website}: {value.review.website_url}</Text>}
   {!sellerVerificationContactPresent(value.review)&&<Text accessibilityRole="alert">{contactCopy.missing}</Text>}
   {button(c.confirm,()=>void host.current?.confirm())}{button(c.back,()=>host.current?.cancel())}
  </>}
  {value.phase==='contact_review'&&value.contactReview&&value.data?.state==='existing'&&<>
   <Text accessibilityRole="header">{contactCopy.review}</Text><Text>{value.data.business.displayName}</Text>
   <Text>{contactCopy.confirmation}</Text>
   {value.contactReview.public_email&&<Text>{c.email}: {value.contactReview.public_email}</Text>}
   {value.contactReview.public_phone&&<Text>{c.phone}: {value.contactReview.public_phone}</Text>}
   {button(contactCopy.confirm,()=>{if(session.snapshot()?.userId===actor)void host.current?.confirmContact();})}{button(c.back,()=>host.current?.cancel())}
  </>}
  {['ready','paused','error','uncertain','signin'].includes(value.phase)&&button(c.refresh,()=>void host.current?.load())}
 </View>;
}
