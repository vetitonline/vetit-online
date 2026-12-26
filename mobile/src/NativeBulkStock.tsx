import React,{useState,useRef} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {prepareBulkStock,bulkStockCopy,type BulkStockCommand} from '../../src/lib/seller/bulk-stock.js';
import {stockHealthCopy,type StockHealthRow} from '../../src/lib/seller/stock-health.js';
export function NativeBulkStock({rows,actorId,language,onConfirm}:{rows:StockHealthRow[];actorId:string;language:string;onConfirm:(batch:BulkStockCommand)=>void}){
 const c=bulkStockCopy(language),s=stockHealthCopy(language),[open,setOpen]=useState(false),[values,setValues]=useState<Record<string,string>>({}),[review,setReview]=useState<BulkStockCommand|null>(null),[error,setError]=useState(false);
 const sent=useRef(false);
 const button=(label:string,onPress:()=>void)=><Pressable accessibilityRole="button" onPress={onPress} style={{padding:12,minHeight:48}}><Text style={{fontWeight:'700',color:'#5034a0'}}>{label}</Text></Pressable>;
 const label=(r:StockHealthRow)=>r.title+' · '+r.sku+' · '+r.businessName+' · '+(r.location??s.defaultLocation);
 if(!open)return button(c.heading,()=>setOpen(true));
 return <View style={{gap:8,borderWidth:1,borderColor:'#e0dce7',padding:12,borderRadius:10}}>
  <Text accessibilityRole="header" style={{fontWeight:'700'}}>{c.heading}</Text><Text>{c.intro}</Text>
  {review?<>{review.rows.map(item=>{const r=rows.find(row=>row.id===item.stockId)!;return <Text key={item.stockId}>{label(r)+': '+item.expectedOnHand+' → '+item.quantityOnHand+' · '+s.reserved+': '+item.expectedReserved+' · '+s.unreserved+': '+(item.quantityOnHand-item.expectedReserved)}</Text>;})}
    {button(c.apply,()=>{if(sent.current)return;sent.current=true;setReview(null);setOpen(false);setValues({});onConfirm(review);})}
    {button(c.cancel,()=>setReview(null))}
  </>:<>{rows.map(row=><View key={row.id} style={{gap:4}}><Text>{label(row)} · {s.onHand}: {row.onHand} · {s.reserved}: {row.reserved}</Text>
    <TextInput accessibilityLabel={c.quantity+' · '+label(row)} keyboardType="number-pad" maxLength={8} placeholder={String(row.onHand)} value={values[row.id]??''} onChangeText={value=>setValues(previous=>({...previous,[row.id]:value}))} style={{borderWidth:1,borderColor:'#908a9a',borderRadius:8,padding:10}}/>
  </View>)}
   {button(c.review,()=>{try{setReview(prepareBulkStock(rows,values,actorId));setError(false);}catch{setError(true);}})}
   {button(s.cancel,()=>{setOpen(false);setValues({});setError(false);})}
   {error&&<Text accessibilityLiveRegion="polite">{c.invalid}</Text>}
  </>}
 </View>;
}
