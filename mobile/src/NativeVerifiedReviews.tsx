import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {createReviewClient,nextReviewQuery,reviewCommand,REVIEW_GUIDELINES,REVIEW_STATUS,type ReviewEvidence,type ReviewCommand,type ReviewPage,type ReviewQuery} from '../../src/lib/buyer/verified-reviews.js';
import type {NativeModerationSession} from './moderation-session.js';
const mine:ReviewQuery={view:'mine'};
export function NativeVerifiedReviews({session,apiBaseUrl,testApiOrigin,language,initialEvidence}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language:'en'|'hi';initialEvidence?:ReviewEvidence}){
 const owner=session.snapshot()?.userId;
 const [query,setQuery]=useState<ReviewQuery>(initialEvidence?{view:'evidence',...initialEvidence}:mine);
 const [page,setPage]=useState<ReviewPage|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [score,setScore]=useState<number|null>(null),[comment,setComment]=useState(''),[accepted,setAccepted]=useState(false);
 const task=useRef<AbortController|null>(null),generation=useRef(0);
 const resetDraft=()=>{setScore(null);setComment('');setAccepted(false);};
 const clear=()=>{generation.current++;task.current?.abort();task.current=null;setPage(null);setBusy(false);setNotice('');resetDraft();};
 const run=async(q:ReviewQuery,c?:ReviewCommand)=>{
  if(task.current||!owner||session.snapshot()?.userId!==owner)return;
  const controller=new AbortController();task.current=controller;const id=++generation.current;
  const current=()=>generation.current===id&&session.snapshot()?.userId===owner;
  const timeout=setTimeout(()=>controller.abort(),12000);
  setBusy(true);setPage(null);setNotice('');
  try{
   const client=createReviewClient({session,apiBaseUrl,testApiOrigin});
   if(c){await client.write(c,controller.signal);if(current()&&!controller.signal.aborted)resetDraft();}
   if(!current()||controller.signal.aborted)throw Error();
   const p=await client.read(q,controller.signal);
   if(current()&&!controller.signal.aborted){setPage(p);if(c)setNotice(c.action==='submit'?'Review recorded. Current moderation status shown below.':'Review withdrawn.');}
  }catch{if(current()){resetDraft();setNotice('Review not confirmed or unavailable. Check your completed experience, verified email and My reviews before trying again.');}}
  finally{clearTimeout(timeout);if(generation.current===id){task.current=null;setBusy(false);}}
 };
 useEffect(()=>{
  clear();void run(query);
  const unsubscribe=session.subscribe(identity=>{if(identity?.userId!==owner)clear();});
  const lifecycle=AppState.addEventListener('change',state=>{clear();if(state==='active')void run(query);});
  return()=>{generation.current++;task.current?.abort();task.current=null;unsubscribe();lifecycle.remove();};
 },[session,owner,apiBaseUrl,testApiOrigin,query]);
 const button=(label:string,onPress:()=>void,disabled=busy)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={{minHeight:48,justifyContent:'center',paddingHorizontal:8}}><Text style={{fontWeight:'600',color:'#5034a0'}}>{label}</Text></Pressable>;
 const visible=page?.actorId===owner&&session.snapshot()?.userId===owner?page:null;
 const rows=visible?.view==='evidence'?(visible.entry?[visible.entry]:[]):visible?.rows??[];
 const eligible=visible?.view==='evidence'?visible.eligible:null;
 const next=visible?nextReviewQuery(visible,query):null;
 return <View style={{gap:10}}>
  <Text accessibilityRole="header" style={{fontSize:22,fontWeight:'700'}}>{language==='hi'?'मेरी समीक्षाएँ':'My reviews'}</Text>
  <Text>Write a review from a delivered purchase or completed appointment. One active review per product or provider. All reviews are moderated.</Text>
  {query.view==='evidence'&&button('My reviews',()=>setQuery(mine))}
  {busy&&<Text accessibilityLiveRegion="polite">Loading reviews…</Text>}
  {!!notice&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
  {eligible&&<View style={{gap:6,borderWidth:1,borderColor:'#e0dce7',borderRadius:8,padding:10}}>
   <Text style={{fontWeight:'700'}}>{eligible.title}</Text><Text>{eligible.kind==='product'?'Verified purchase':'Verified appointment'}</Text>
   <Text>{REVIEW_GUIDELINES}</Text>
   <Text>Rating (out of 5)</Text><View style={{flexDirection:'row',flexWrap:'wrap'}}>{[1,2,3,4,5].map(r=><Pressable key={r} accessibilityRole="radio" accessibilityLabel={r+' out of 5'} accessibilityState={{checked:score===r,disabled:busy}} disabled={busy} onPress={()=>{setScore(r);setAccepted(false);}} style={{minHeight:48,minWidth:48,justifyContent:'center',borderWidth:1,borderColor:'#6b4aa5',borderRadius:8,margin:3,backgroundColor:score===r?'#ede3fa':'transparent'}}><Text style={{textAlign:'center'}}>{r} ★</Text></Pressable>)}</View>
   <TextInput accessibilityLabel="Your review comment" placeholder="Optional comment, 10–500 characters" multiline maxLength={500} value={comment} editable={!busy} onChangeText={v=>{setComment(v);setAccepted(false);}} style={{borderWidth:1,borderColor:'#6b4aa5',padding:10,minHeight:90,borderRadius:8}}/>
   <Pressable accessibilityRole="checkbox" accessibilityState={{checked:accepted,disabled:busy}} disabled={busy} onPress={()=>setAccepted(v=>!v)} style={{minHeight:48,justifyContent:'center'}}><Text>{accepted?'☑ ':'☐ '}I confirm this is my experience and accept the guidelines.</Text></Pressable>
   {button('Submit for moderation',()=>{try{const c=reviewCommand({action:'submit',kind:eligible.kind,evidenceId:eligible.evidenceId,rating:score,comment:comment.trim().replace(/\s+/g,' ')||null,guidelinesAccepted:accepted});void run(query,c);}catch{setNotice('Choose a rating and check the comment and guidelines.');}},busy||!score||!accepted)}
  </View>}
  {visible&&!eligible&&!rows.length&&<Text>No reviews on this page.</Text>}
  {rows.map(r=><View key={r.id} style={{borderWidth:1,borderColor:'#e0dce7',borderRadius:8,padding:12,gap:4}}>
   <Text style={{fontWeight:'700'}}>{r.title??'Product or provider unavailable'}</Text><Text>{r.rating} out of 5 · {REVIEW_STATUS[r.status]}</Text>
   {!!r.comment&&<Text>{r.comment}</Text>}{!!r.reason&&<Text>Moderation reason: {r.reason}</Text>}
   {r.own&&r.status!=='withdrawn'&&button('Withdraw review',()=>void run(query,{action:'withdraw',reviewId:r.id,revision:r.revision}))}
  </View>)}
  {next&&button('Older reviews',()=>setQuery(next))}
  {button('Refresh reviews',()=>void run(query))}
 </View>;
}
