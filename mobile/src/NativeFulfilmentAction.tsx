import React,{useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {nextFulfilmentStatus} from '../../src/lib/seller/fulfilment-actions.js';
import {orderStatusLabel} from '../../src/lib/marketplace/workspace-copy.js';
export function NativeFulfilmentAction({status,language,onConfirm}:{status:string;language:string;onConfirm:(carrier?:string,trackingReference?:string)=>void}){
 const [review,setReview]=useState(false);
 const [carrier,setCarrier]=useState('');
 const [tracking,setTracking]=useState('');
 const next=nextFulfilmentStatus(status),hi=language==='hi';
 if(!next)return null;
 const label=orderStatusLabel(next,language);
 const button=(text:string,press:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} style={{minHeight:48,justifyContent:'center'}} onPress={press}><Text>{text}</Text></Pressable>;
 if(!review)return button(hi?'अगली स्थिति की समीक्षा करें: '+label:'Review next status: '+label,()=>setReview(true));
 const shipping=next==='shipped';
 return <View style={{gap:6}}>
  <Text>{hi?'पैकिंग सूची जाँचें और पुष्टि करें कि ऑर्डर वास्तव में इस स्थिति में है: ':'Confirm you checked the allocated packing list and the shipment is actually: '}{label}</Text>
  {shipping&&<>
   <Text>{hi?'वाहक':'Carrier'}</Text>
   <TextInput accessibilityLabel={hi?'वाहक':'Carrier'} maxLength={80} value={carrier} onChangeText={setCarrier} style={{borderWidth:1,minHeight:48,padding:8}} />
   <Text>{hi?'ट्रैकिंग संदर्भ':'Tracking reference'}</Text>
   <TextInput accessibilityLabel={hi?'ट्रैकिंग संदर्भ':'Tracking reference'} maxLength={120} value={tracking} onChangeText={setTracking} autoCapitalize="none" style={{borderWidth:1,minHeight:48,padding:8}} />
  </>}
  {button(hi?'स्थिति की पुष्टि करें':'Confirm status update',()=>{setReview(false);onConfirm(shipping?carrier.trim():undefined,shipping?tracking.trim():undefined);},shipping&&(!carrier.trim()||!tracking.trim()))}
  {button(hi?'वापस':'Cancel review',()=>{setReview(false);setCarrier('');setTracking('');})}
 </View>;
}
