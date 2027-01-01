import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {createCatalogueImport,CATALOGUE_CSV_HEADER,CATALOGUE_CSV_SIZE,type ImportView} from '../../src/lib/seller/catalogue-import.js';
import {catalogueImportCopy} from '../../src/lib/seller/catalogue-import-copy.js';
import type {NativeModerationSession} from './moderation-session.js';
export function NativeCatalogueImport({session,apiBaseUrl,testApiOrigin,businessId,language='en',onBack}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;businessId:string;language?:string;onBack:()=>void}){
 const copy=catalogueImportCopy(language),[view,setView]=useState<ImportView>({phase:'loading',error:null,rows:[],businessName:'',categories:[],animals:[]}),[csv,setCsv]=useState(''),[showTaxonomy,setShowTaxonomy]=useState(false);
 const host=useRef<ReturnType<typeof createCatalogueImport>|null>(null);
 useEffect(()=>{
  let active=true;setCsv('');setShowTaxonomy(false);
  try{const controller=createCatalogueImport({session,apiBaseUrl,testApiOrigin,businessId,render:next=>{if(active){setView(next);if(next.phase==='closed'||next.phase==='unavailable')setCsv('');}}});host.current=controller;void controller.load();}
  catch{setView({phase:'unavailable',error:'catalogue_unavailable',rows:[],businessName:'',categories:[],animals:[]});}
  const app=AppState.addEventListener('change',state=>{if(state==='active')void host.current?.load();else{setCsv('');host.current?.clear();}});
  return()=>{active=false;app.remove();host.current?.dispose();host.current=null;};
 },[session,businessId,apiBaseUrl,testApiOrigin]);
 const paste=view.phase==='ready'&&!view.rows.some(r=>r.status==='saved');
 const button=(label:string,fn:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={fn} style={{minHeight:44,padding:8,borderWidth:1,borderColor:'#6339a8',opacity:disabled ? 0.5 : 1}}><Text>{label}</Text></Pressable>;
 return <View style={{gap:12}}><Text accessibilityRole="header">{copy.title}</Text><Text>{view.businessName}</Text><Text>{copy.intro}</Text><Text>{copy.header}</Text><Text selectable>{CATALOGUE_CSV_HEADER}</Text>
 {button(copy.categories+' / '+copy.animals,()=>setShowTaxonomy(v=>!v),view.phase!=='ready')}
 {showTaxonomy&&<><Text>{copy.categories}: {view.categories.join(', ')}</Text><Text>{copy.animals}: {view.animals.join(', ')}</Text></>}
 <Text>{copy.paste}</Text><TextInput accessibilityLabel={copy.paste} multiline autoCapitalize="none" autoCorrect={false} editable={paste} maxLength={CATALOGUE_CSV_SIZE} value={csv} onChangeText={value=>{setCsv(value);host.current?.clearPreview();}} style={{minHeight:100,borderWidth:1,borderColor:'#9385aa',padding:8}}/>
 {button(copy.preview,()=>host.current?.preview(csv),!paste)}
 <Text accessibilityLiveRegion="polite">{view.error?copy.errors[view.error]??copy.blocked:view.phase==='loading'?copy.loading:view.phase==='saving'?copy.saving:view.phase==='closed'?copy.closed:''}</Text>
 {view.rows.map(row=><View key={row.index} style={{gap:6,padding:10,borderWidth:1,borderColor:'#e8e1ed'}}>
 <Text accessibilityRole="header">{copy.row} {row.index}{row.title?' — '+row.title:''}</Text>{row.category&&<Text>{row.category} · {row.species?.join(', ')} · ₹{row.price}</Text>}{row.description&&<Text>{row.description}</Text>}
 <Text>{row.error?copy.errors[row.error]??copy.invalid:row.status==='saved'?copy.saved:copy.ready}</Text>
 {row.status==='ready'&&button(copy.save+' — '+copy.row+' '+row.index,()=>void host.current?.save(row.index),view.phase!=='ready')}
 </View>)}
 {button(copy.back,onBack,view.phase==='saving')}
 </View>;
}
