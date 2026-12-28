import {isServiceReviewAction,serviceReviewBlockers} from '../../src/lib/seller/provider-service-review.js';
import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {createNativeProviderServices,type ProviderServicesView} from './provider-services.js';
import {deliveryModes,deliveryLabels,rupeesToMinor,isServiceEdit,type DeliveryMode,type EditableService} from '../../src/lib/seller/provider-services.js';
import type {NativeModerationSession} from './moderation-session.js';
const blank=()=>({title:'',description:'',categoryId:'',speciesIds:[] as string[],rupees:'',durationMinutes:'30',locationId:'',deliveryMode:'at_provider' as DeliveryMode});
const idle:ProviderServicesView={phase:'idle',data:null,review:null,receipt:null,message:null};
const hiDelivery={at_provider:'प्रदाता के स्थान पर',mobile:'मोबाइल सेवा',remote:'दूरस्थ परामर्श',farm_visit:'फार्म पर सेवा'};
export function NativeProviderServices({session,apiBaseUrl,testApiOrigin,language='en',onPhotos}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string;onPhotos?:(listingId:string)=>void}){
 const hi=language==='hi',t=(en:string,h:string)=>hi?h:en,labels=hi?hiDelivery:deliveryLabels;
 const source=apiBaseUrl+'|'+testApiOrigin,actor=session.snapshot()?.userId??null;
 const [stored,setStored]=useState({session,source,actor,value:idle}),[form,setForm]=useState(blank),[issue,setIssue]=useState(''),[categorySearch,setCategorySearch]=useState(''),[editing,setEditing]=useState<EditableService|null>(null);
 const state=stored.session===session&&stored.source===source&&stored.actor===actor?stored.value:idle;
 const host=useRef<ReturnType<typeof createNativeProviderServices>|null>(null);
 useEffect(()=>{
  let active=true;setForm(blank());setIssue('');setCategorySearch('');setEditing(null);
  const controller=createNativeProviderServices({session,apiBaseUrl,testApiOrigin,render:value=>{
   if(!active)return;setStored({session,source,actor:session.snapshot()?.userId??null,value});
   if(['idle','signin','paused','loading'].includes(value.phase)||value.receipt){setForm(blank());setIssue('');setCategorySearch('');setEditing(null);}
  }});
  host.current=controller;void controller.load();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')void controller.load();else controller.clear();});
  return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin]);
 const button=(label:string,run:()=>void)=><Pressable accessibilityRole="button" onPress={run} style={{minHeight:48,justifyContent:'center'}}><Text style={{color:'#673ab7'}}>{label}</Text></Pressable>;
 const field=(key:'title'|'description'|'rupees'|'durationMinutes',label:string,maxLength:number,keyboardType:'default'|'decimal-pad'|'number-pad'='default')=><View><Text>{label}</Text><TextInput accessibilityLabel={label} value={form[key]} maxLength={maxLength} keyboardType={keyboardType} multiline={key==='description'} onChangeText={value=>setForm(s=>({...s,[key]:value}))} style={{padding:8,minHeight:48,borderWidth:1,borderColor:'#ddd',borderRadius:8}}/></View>;
 const ready=state.phase==='ready'?state.data:null;
 const selection=ready?.state==='ready'?ready.categories.find(x=>x.id===form.categoryId):null;
 const reviewCommand=state.review&&isServiceReviewAction(state.review)?state.review:null;
 const reviewDetails=state.review&&!isServiceReviewAction(state.review)?(isServiceEdit(state.review)?state.review.details:state.review):null;
 const hasUnsavedForm=editing!==null||JSON.stringify(form)!==JSON.stringify(blank());
 const startReview=(item:NonNullable<Extract<NonNullable<typeof ready>,{state:'ready'}>>['services'][number])=>{
  if(hasUnsavedForm){setIssue(t('Save or discard your service draft before starting review.','समीक्षा से पहले ड्राफ्ट सहेजें या रद्द करें।'));return;}
  if(ready?.state!=='ready'||!item.review?.revision)return;
  host.current?.prepare({action:item.review.canResume?'resume_corrections':'submit_review',businessId:ready.business.id,listingId:item.id,expectedRevision:item.review.revision});
 };
 const startEdit=(edit:EditableService)=>{if(hasUnsavedForm){setIssue(t('Save or discard your service draft before opening another listing.','दूसरी सेवा खोलने से पहले ड्राफ्ट सहेजें या रद्द करें।'));return;}const d=edit.details;setEditing(edit);setForm({title:d.title,description:d.description,categoryId:d.categoryId,speciesIds:d.speciesIds,rupees:(d.amountMinor/100).toFixed(2),durationMinutes:String(d.durationMinutes),locationId:d.locationId,deliveryMode:d.deliveryMode});setIssue('');setCategorySearch('');};
 return <View style={{gap:8,borderTopWidth:1,borderColor:'#ddd',paddingTop:10}}>
  <Text accessibilityRole="header" style={{fontWeight:'700'}}>{t('Service listings','सेवा सूची')}</Text>
  {['idle','loading'].includes(state.phase)&&<Text>{t('Checking service listings…','सेवाएँ जाँच रहे हैं…')}</Text>}
  {ready?.state==='setup_required'&&<Text>{t('Complete your provider setup, then refresh to add services.','सेवा जोड़ने से पहले प्रदाता पंजीकरण पूरा करें और रीफ़्रेश करें।')}</Text>}
  {ready?.state==='review_required'&&<Text>{t('Provider or market requires review before adding services.','सेवाएँ जोड़ने से पहले समीक्षा आवश्यक है।')}</Text>}
  {state.phase==='signin'&&<Text>{t('Sign in to manage services.','सेवाएँ प्रबंधित करने के लिए साइन इन करें।')}</Text>}
  {state.phase==='error'&&<Text accessibilityRole="alert">{t('Service workspace unavailable.','सेवा कार्यक्षेत्र उपलब्ध नहीं है।')}</Text>}
  {state.phase==='uncertain'&&<Text accessibilityRole="alert">{t('Draft was not confirmed. Refresh and check your service list before submitting again.','ड्राफ्ट की पुष्टि नहीं हुई। दोबारा भेजने से पहले सूची जाँचें।')}</Text>}
  {state.phase==='saving'&&<Text accessibilityLiveRegion="polite">{t('Saving private service draft…','निजी सेवा ड्राफ्ट बना रहे हैं…')}</Text>}
  {ready?.state==='ready'&&<>
   {ready.services.map(item=><View key={item.id}><Text style={{fontWeight:'600'}}>{item.title}</Text><Text>{t('Status','स्थिति')}: {item.status}</Text>{item.photos&&<Text>{`${item.photos.uploaded}/5 ${t('photos uploaded','फ़ोटो अपलोड')}`}{item.photos.pending>0?` · ${item.photos.pending} ${t('pending','लंबित')}`:''}</Text>}{item.photos&&onPhotos&&button(t('Manage photos online: '+item.title,item.title+' फ़ोटो ऑनलाइन प्रबंधित करें'),()=>{if(hasUnsavedForm){setIssue(t('Save or discard your service draft before opening photos.','फ़ोटो खोलने से पहले सेवा ड्राफ्ट सहेजें या रद्द करें।'));return;}onPhotos(item.id);})}{item.review&&<View><Text>{t('Review','समीक्षा')}: {item.review.caseState??t('Not submitted','नहीं भेजा')}</Text>{item.review.blockers.map(code=><Text key={code}>{serviceReviewBlockers[code]}</Text>)}{item.review.caseReasons.map(code=><Text key={code}>{code}</Text>)}{!!item.review.correction&&<Text>{item.review.correction}</Text>}{(item.review.canSubmit||item.review.canResume)&&button((item.review.canResume?t('Resume corrections: ','सुधार शुरू करें: '):t('Submit for review: ','समीक्षा के लिए भेजें: '))+item.title,()=>startReview(item))}</View>}{item.edit&&button(t('Edit '+item.title,item.title+' संपादित करें'),()=>startEdit(item.edit!))}</View>)}
   {!ready.services.length&&<Text>{t('No service listings yet.','अभी कोई सेवा सूची नहीं है।')}</Text>}
   {state.receipt&&<Text accessibilityLiveRegion="polite">{'action' in state.receipt?(state.receipt.action==='submit_review'?t('Service submitted for review. Not published.','सेवा समीक्षा के लिए भेजी गई। प्रकाशित नहीं हुई।'):t('Private correction draft reopened.','निजी सुधार ड्राफ्ट फिर खुल गया।')):t('Private service draft confirmed. Not published or available for booking.','निजी सेवा ड्राफ्ट की पुष्टि हुई। अभी प्रकाशित या बुकिंग के लिए उपलब्ध नहीं है।')}</Text>}
   <Text accessibilityRole="header">{editing?t('Edit private service draft','निजी सेवा ड्राफ्ट संपादित करें'):t('New appointment service','नई अपॉइंटमेंट सेवा')}</Text>
   {hasUnsavedForm&&button(editing?t('Cancel draft editing','ड्राफ्ट संपादन रद्द करें'):t('Discard unsaved details','न सहेजे गए विवरण रद्द करें'),()=>{setEditing(null);setForm(blank());setIssue('');setCategorySearch('');})}
   {field('title',t('Service name','सेवा का नाम'),160)}
   {field('description',t('Description (optional)','विवरण (वैकल्पिक)'),5000)}
   <Text>{t('Service category','सेवा श्रेणी')}</Text>
   {ready.categories.length>12&&<TextInput accessibilityLabel={t('Search service categories','सेवा श्रेणी खोजें')} placeholder={t('Search categories','श्रेणी खोजें')} value={categorySearch} onChangeText={setCategorySearch} style={{padding:8,minHeight:48,borderWidth:1,borderColor:'#ddd',borderRadius:8}}/>}
   {ready.categories.filter(x=>x.id===form.categoryId||x.label.toLowerCase().includes(categorySearch.trim().toLowerCase())).map(item=><Pressable key={item.id} accessibilityRole="radio" accessibilityState={{checked:form.categoryId===item.id}} onPress={()=>setForm(s=>s.categoryId===item.id?s:{...s,categoryId:item.id,speciesIds:[]})} style={{minHeight:44,justifyContent:'center'}}><Text>{form.categoryId===item.id?'✓ ':''}{item.label}</Text></Pressable>)}
   {selection&&<><Text>{t('Animals served (up to eight)','पशु (अधिकतम आठ)')}</Text>{ready.animals.filter(a=>!selection.speciesIds.length||selection.speciesIds.includes(a.id)).map(a=><Pressable key={a.id} accessibilityRole="checkbox" accessibilityState={{checked:form.speciesIds.includes(a.id)}} onPress={()=>setForm(s=>({...s,speciesIds:s.speciesIds.includes(a.id)?s.speciesIds.filter(x=>x!==a.id):s.speciesIds.length<8?[...s.speciesIds,a.id]:s.speciesIds}))} style={{minHeight:44,justifyContent:'center'}}><Text>{form.speciesIds.includes(a.id)?'✓ ':''}{a.label}</Text></Pressable>)}</>}
   {field('rupees',t('Price (INR ₹)','मूल्य (₹)'),10,'decimal-pad')}
   {field('durationMinutes',t('Duration (minutes)','अवधि (मिनट)'),4,'number-pad')}
   <Text>{t('Business location','व्यवसाय का स्थान')}</Text>
   {ready.locations.map(item=><Pressable key={item.id} accessibilityRole="radio" accessibilityState={{checked:form.locationId===item.id}} onPress={()=>setForm(s=>({...s,locationId:item.id}))} style={{minHeight:44,justifyContent:'center'}}><Text>{form.locationId===item.id?'✓ ':''}{item.label}</Text></Pressable>)}
   <Text>{t('Delivery mode','सेवा प्रकार')}</Text>
   {deliveryModes.map(mode=><Pressable key={mode} accessibilityRole="radio" accessibilityState={{checked:form.deliveryMode===mode}} onPress={()=>setForm(s=>({...s,deliveryMode:mode}))} style={{minHeight:44,justifyContent:'center'}}><Text>{form.deliveryMode===mode?'✓ ':''}{labels[mode]}</Text></Pressable>)}
   {(issue||state.message)&&<Text accessibilityRole="alert">{issue||state.message}</Text>}
   {button(t('Review service draft','सेवा ड्राफ्ट की समीक्षा करें'),()=>{try{setIssue('');const {rupees,...fields}=form;const draft={...fields,businessId:ready.business.id,amountMinor:rupeesToMinor(rupees)};host.current?.prepare(editing?{listingId:editing.listingId,expectedRevision:editing.revision,details:draft}:draft);}catch(error){setIssue(error instanceof Error?error.message:'Invalid details.');}})}
  </>}
  {state.phase==='review'&&reviewCommand&&state.data?.state==='ready'&&<>
   <Text accessibilityRole="header">{reviewCommand.action==='submit_review'?t('Confirm service submission','सेवा जमा करने की पुष्टि करें'):t('Confirm private correction draft','निजी सुधार ड्राफ्ट की पुष्टि करें')}</Text>
   <Text>{state.data.services.find(s=>s.id===reviewCommand.listingId)?.title}</Text><Text>{reviewCommand.action==='submit_review'?t('The submitted listing is locked for review, not published.','सूची समीक्षा के लिए लॉक होगी, प्रकाशित नहीं होगी।'):t('Return to private editing. Previous review history is kept.','निजी संपादन पर लौटें। पिछली समीक्षा सुरक्षित है।')}</Text>
   {button(t('Confirm review action','समीक्षा कार्रवाई की पुष्टि करें'),()=>void host.current?.confirm())}{button(t('Cancel review action','समीक्षा कार्रवाई रद्द करें'),()=>host.current?.cancel())}
  </>}
  {state.phase==='review'&&reviewDetails&&state.data?.state==='ready'&&<>
   <Text accessibilityRole="header">{t('Check service draft','सेवा ड्राफ्ट जाँचें')}</Text><Text>{reviewDetails.title}</Text><Text>{reviewDetails.description}</Text>
   <Text>{state.data.categories.find(x=>x.id===reviewDetails.categoryId)?.label} · {state.data.animals.filter(x=>reviewDetails.speciesIds.includes(x.id)).map(x=>x.label).join(', ')}</Text>
   <Text>₹{(reviewDetails.amountMinor/100).toFixed(2)} · {reviewDetails.durationMinutes} {t('minutes','मिनट')}</Text><Text>{labels[reviewDetails.deliveryMode]} · {state.data.locations.find(x=>x.id===reviewDetails.locationId)?.label}</Text>
   <Text>{t('This saves a private draft only. Review, images and availability are still required.','यह केवल निजी ड्राफ्ट है। समीक्षा, चित्र और उपलब्धता अभी आवश्यक हैं।')}</Text>
   {button(t('Confirm private service draft','निजी सेवा ड्राफ्ट की पुष्टि करें'),()=>void host.current?.confirm())}{button(t('Edit details','विवरण संपादित करें'),()=>host.current?.cancel())}
  </>}
  {['ready','error','uncertain','paused','signin'].includes(state.phase)&&button(t('Refresh service listings','सेवा सूची रीफ़्रेश करें'),()=>{if(state.phase==='ready'&&hasUnsavedForm){setIssue(t('Save or discard your service draft before refreshing.','रीफ़्रेश करने से पहले ड्राफ्ट सहेजें या रद्द करें।'));return;}void host.current?.load();})}
 </View>;
}
