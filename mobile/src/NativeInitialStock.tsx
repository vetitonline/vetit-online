import React,{useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {stockCountInput} from '../../src/lib/seller/inventory-actions.js';
import type {InitialStockCandidate} from '../../src/lib/seller/initial-stock.js';
export function NativeInitialStock({candidate,language,onConfirm}:{candidate:InitialStockCandidate;language:string;onConfirm:(quantity:number)=>void}){
 const hi=language==='hi',t=(en:string,hindi:string)=>hi?hindi:en;
 const [count,setCount]=useState(''),[review,setReview]=useState<number|null>(null);
 const qty=stockCountInput(count),valid=qty!==null;
 const button=(label:string,action:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={action} style={{minHeight:48,justifyContent:'center'}}><Text>{label}</Text></Pressable>;
 return <View style={{gap:4}}><Text>{candidate.title} · {candidate.sku??candidate.variantId} · {candidate.businessName}</Text>
  <Text>{t('Default stock location','डिफ़ॉल्ट स्टॉक स्थान')}</Text>
  {review===null?<><Text>{t('Enter 0 if this option is out of stock.','यदि यह विकल्प स्टॉक में नहीं है, तो 0 दर्ज करें।')}</Text><TextInput accessibilityLabel={t('Initial stock quantity','शुरुआती स्टॉक मात्रा')} value={count} onChangeText={setCount} maxLength={8} keyboardType="number-pad" style={{minHeight:48,borderWidth:1,padding:8}}/>
  {button(t('Review initial stock','शुरुआती स्टॉक की समीक्षा करें'),()=>{if(valid)setReview(qty);},!valid)}</>:<>
  <Text accessibilityRole="header">{t('Confirm new default stock','नए डिफ़ॉल्ट स्टॉक की पुष्टि करें')}: {review}</Text>
  {review===0&&<Text>{t('This records the option as out of stock.','इससे विकल्प स्टॉक में नहीं के रूप में दर्ज होगा।')}</Text>}
  <Text>{t('This cannot replace existing stock. Reserved: 0.','यह मौजूदा स्टॉक को बदल नहीं सकता। आरक्षित: 0।')}</Text>
  {button(t('Create stock record','स्टॉक रिकॉर्ड बनाएँ'),()=>{const value=review;setReview(null);onConfirm(value);})}
  {button(t('Back to edit','वापस जाएँ'),()=>setReview(null))}
  </>}
 </View>;
}
