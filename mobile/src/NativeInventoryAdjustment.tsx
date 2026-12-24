import React,{useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {stockCountInput} from '../../src/lib/seller/inventory-actions.js';
import type {InventoryStockRow} from '../../src/lib/seller/operations-contract.js';
export function NativeInventoryAdjustment({row,language,onConfirm}:{row:InventoryStockRow;language:string;onConfirm:(quantity:number)=>void}){
 const hi=language==='hi', [editing,setEditing]=useState(false),[value,setValue]=useState(String(row.quantity_on_hand)),[review,setReview]=useState<number|null>(null);
 const count=stockCountInput(value);
 const valid=count!==null&&count>=row.quantity_reserved&&count!==row.quantity_on_hand;
 const button=(label:string,run:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} style={{minHeight:48,justifyContent:'center'}} onPress={run}><Text>{label}</Text></Pressable>;
 if(!row.updated_at)return null;
 if(!editing)return button(hi?'स्टॉक समायोजित करें':'Adjust stock',()=>setEditing(true));
 return <View style={{gap:6}}>
  <Text>{hi?'नई कुल मात्रा':'New total on-hand quantity'}</Text>
  <TextInput accessibilityLabel={hi?'नई कुल मात्रा':'New total on-hand quantity'} keyboardType="number-pad" maxLength={8} value={value} editable={review===null} onChangeText={setValue} style={{borderWidth:1,minHeight:48,padding:8}}/>
  <Text>{hi?'आरक्षित मात्रा घटाई नहीं जा सकती।':'Reserved stock is protected.'}</Text>
  {review===null?button(hi?'बदलाव की समीक्षा करें':'Review stock adjustment',()=>{if(valid)setReview(count);},!valid):<View>
    <Text accessibilityRole="header">{hi?'स्टॉक बदलाव की पुष्टि करें':'Confirm stock adjustment'}</Text>
    <Text>{hi?'कुल मात्रा':'On hand'}: {row.quantity_on_hand} → {review}</Text>
    <Text>{hi?'आरक्षित':'Reserved'}: {row.quantity_reserved} · {hi?'नई उपलब्ध मात्रा':'New unreserved'}: {review-row.quantity_reserved}</Text>
    {button(hi?'स्टॉक बदलाव लागू करें':'Apply stock adjustment',()=>{const n=review;setReview(null);setEditing(false);onConfirm(n);})}
    {button(hi?'वापस':'Back to edit',()=>setReview(null))}
  </View>}
  {button(hi?'बदलाव न करें':'Keep stock unchanged',()=>{setReview(null);setEditing(false);setValue(String(row.quantity_on_hand));})}
 </View>;
}
