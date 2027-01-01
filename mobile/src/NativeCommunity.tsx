import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import {communityQuery,communityCommand,createCommunityClient,nextCommunityQuery,LABELS,GUIDELINES,SPECIES,TOPICS,RELATIONSHIPS,REASONS,type CommunityQuery,type CommunityPage,type CommunityCommand,type Species,type Topic,type Relationship,type Reason,type Entry} from '../../src/lib/community/community.js';
import type {NativeModerationSession} from './moderation-session.js';
export function NativeCommunity({session,apiBaseUrl,testApiOrigin,requestId,language='en'}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;requestId:()=>string;language?:'en'|'hi'}){
 const hi=language==='hi';
 const [page,setPage]=useState<CommunityPage|null>(null),[query,setQuery]=useState(communityQuery()),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [species,setSpecies]=useState<Species>('dogs'),[topic,setTopic]=useState<Topic>('experiences'),[relationship,setRelationship]=useState<Relationship|null>(null),[title,setTitle]=useState(''),[body,setBody]=useState(''),[accepted,setAccepted]=useState(false),[blockTarget,setBlockTarget]=useState<string|null>(null),[report,setReport]=useState<{entry:Entry;reason:Reason|null}|null>(null);
 const host=useRef<{client:ReturnType<typeof createCommunityClient>;owner:string;op:AbortController|null}|null>(null);
 const resetDraft=()=>{setTitle('');setBody('');setAccepted(false);setRelationship(null);setReport(null);setBlockTarget(null);};
 const clear=()=>{host.current?.op?.abort();if(host.current)host.current.op=null;setPage(null);setBusy(false);setNotice('');resetDraft();};
 const load=async(q:CommunityQuery)=>{
  const h=host.current;if(!h||h.op||session.snapshot()?.userId!==h.owner)return;
  const op=new AbortController();h.op=op;setBusy(true);setPage(null);setQuery(q);setReport(null);setBlockTarget(null);setNotice('');
  try{const p=await h.client.read(q,op.signal);if(host.current===h&&!op.signal.aborted&&session.snapshot()?.userId===h.owner)setPage(p);}
  catch{if(host.current===h&&!op.signal.aborted)setNotice(hi?'समुदाय उपलब्ध नहीं है। ईमेल सत्यापित करें और फिर प्रयास करें।':'Community unavailable. Verify your email and try again.');}
  finally{if(host.current===h&&h.op===op){h.op=null;setBusy(false);}}
 };
 useEffect(()=>{
  const owner=session.snapshot()?.userId;if(!owner)return;
  try{host.current={client:createCommunityClient({session,apiBaseUrl,testApiOrigin}),owner,op:null};}catch{setNotice('Test connection unavailable.');return;}
  void load(communityQuery());
  const unsub=session.subscribe(identity=>{if(identity?.userId!==owner)clear();});
  const sub=AppState.addEventListener('change',state=>{if(state!=='active')clear();else if(session.snapshot()?.userId===owner)void load(communityQuery());});
  return()=>{unsub();sub.remove();host.current?.op?.abort();host.current=null;};
 },[session,apiBaseUrl,testApiOrigin]);
 const send=async(c:CommunityCommand)=>{
  const h=host.current;if(!h||h.op||session.snapshot()?.userId!==h.owner)return;
  const op=new AbortController();h.op=op;setBusy(true);setNotice('');
  try{
   await h.client.command(c,op.signal);
   if(host.current!==h||op.signal.aborted||session.snapshot()?.userId!==h.owner)return;
   resetDraft();h.op=null;
   await load(communityQuery({view:c.action==='report'||c.action==='block'?'feed':c.action==='unblock'?'blocked':'mine'}));
  }catch{
   if(host.current===h&&!op.signal.aborted){resetDraft();setPage(null);setNotice(hi?'कार्रवाई की पुष्टि नहीं हुई। दोबारा भेजने से पहले अपने आवेदन जाँचें।':'Action not confirmed. Check My submissions, Blocked members or refresh discussions before another attempt.');}
  }finally{if(host.current===h&&h.op===op){h.op=null;setBusy(false);}}
 };
 const submit=()=>{
  try{const root=page?.root;const c=communityCommand({action:'submit',clientRequestId:requestId(),parentId:root?.id??null,species:root?.species??species,topic:root?.topic??topic,title:root?null:title.trim(),body:body.trim().replace(/\s+/g,' '),relationship,guidelinesAccepted:accepted});void send(c);}
  catch{setNotice(hi?'शीर्षक, अनुभव, संबंध और दिशानिर्देश जाँचें।':'Check the title (5–100 characters), experience (10–1000), relationship and guidelines. Do not include links or contact information.');}
 };
 const button=(label:string,onPress:()=>void,disabled=busy)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} style={[styles.button,disabled&&styles.disabled]} onPress={onPress}><Text style={styles.label}>{label}</Text></Pressable>;
 function choose<T extends string>(values:readonly T[],selected:T|null,onChange:(v:T)=>void){return <View style={styles.options}>{values.map(v=><Pressable key={v} accessibilityRole="radio" accessibilityState={{checked:selected===v,disabled:busy}} disabled={busy} onPress={()=>onChange(v)} style={[styles.button,selected===v&&styles.selected]}><Text style={styles.label}>{(selected===v?'✓ ':'')+(LABELS[v]??v)}</Text></Pressable>)}</View>;}
 const card=(row:Entry)=><View key={row.id} style={styles.card}><Text style={styles.title}>{row.title??(hi?'उत्तर':'Reply')}</Text><Text style={styles.body}>{LABELS[row.species]} · {LABELS[row.topic]}</Text><Text style={styles.body}>{row.own?(hi?'आप':'You'):LABELS[row.relationship]}{row.own&&row.relationship==='seller_provider'?' · '+LABELS[row.relationship]:''}</Text><Text style={styles.body}>{row.body}</Text>
  {query.view==='mine'&&<><Text style={styles.label}>{LABELS[row.status]}</Text>{row.status!=='withdrawn'&&button(hi?'वापस लें':'Withdraw submission',()=>void send({action:'withdraw',entryId:row.id,expectedRevision:row.revision}))}</>}
  {query.view==='feed'&&button(hi?'चर्चा देखें और उत्तर दें':'Read discussion and reply',()=>{resetDraft();void load(communityQuery({view:'thread',thread:row.id}));})}
  {query.view!=='mine'&&!row.own&&button(hi?'रिपोर्ट करें':'Report and hide from my view',()=>{setBlockTarget(null);setReport({entry:row,reason:null});})}
  {(query.view==='feed'||query.view==='thread')&&!row.own&&button(hi?'सदस्य को ब्लॉक करें':'Block this member',()=>{setReport(null);setBlockTarget(row.id);})}
  {blockTarget===row.id&&<View style={styles.card}><Text style={styles.body}>{hi?'आप दोनों एक दूसरे की सामुदायिक पोस्ट नहीं देखेंगे। यह रिपोर्ट नहीं भेजता।':"You and this member will no longer see each other's community posts or replies. This does not submit a report."}</Text>{button(hi?'ब्लॉक की पुष्टि करें':'Confirm block',()=>void send({action:'block',entryId:row.id}))}{button(hi?'रद्द करें':'Cancel',()=>setBlockTarget(null))}</View>}
  {report?.entry.id===row.id&&<View style={styles.card}><Text style={styles.label}>{hi?'रिपोर्ट का कारण':'Report reason'}</Text>{choose(REASONS,report.reason,reason=>setReport({entry:row,reason}))}{button(hi?'रिपोर्ट भेजें':'Submit report',()=>{if(report.reason)void send({action:'report',entryId:row.id,reason:report.reason});},busy||!report.reason)}{button(hi?'रद्द करें':'Cancel',()=>setReport(null))}</View>}
 </View>;
 const next=page&&nextCommunityQuery(query,page);
 return <View style={styles.panel}><Text accessibilityRole="header" style={styles.title}>{hi?'वेटिट समुदाय':'Vetit Community'}</Text>
 <Text style={styles.body}>{hi?'पालतू जानवरों, पशुधन, उत्पादों और पशु चिकित्सा सेवाओं के अनुभव साझा करें।':'Share experiences with pets and livestock, products and veterinary services.'}</Text>
 <Text style={styles.body}>{GUIDELINES}</Text>
 {button(hi?'चर्चाएँ':'Discussions',()=>{resetDraft();void load(communityQuery());})}{button(hi?'मेरे आवेदन':'My submissions',()=>{resetDraft();void load(communityQuery({view:'mine'}));})}
 {button(hi?'ब्लॉक किए गए सदस्य':'Blocked members',()=>{resetDraft();void load(communityQuery({view:'blocked'}));})}
 {busy&&<Text accessibilityLiveRegion="polite" style={styles.body}>{hi?'लोड हो रहा है':'Loading…'}</Text>}{notice&&<Text accessibilityRole="alert" style={styles.body}>{notice}</Text>}
 {page&&<>
  {query.view==='feed'&&<View style={styles.card}><Text style={styles.label}>{hi?'जानवर के अनुसार':'Filter by animal'}</Text>{choose(['all',...SPECIES],query.species,v=>void load(communityQuery({species:v,topic:query.topic})))}<Text style={styles.label}>{hi?'विषय के अनुसार':'Filter by topic'}</Text>{choose(['all',...TOPICS],query.topic,v=>void load(communityQuery({species:query.species,topic:v})))}</View>}
  {page.root&&card(page.root)}
  {query.view==='blocked'&&<View style={styles.card}><Text style={styles.body}>{hi?'ब्लॉक किए गए सदस्यों को यहाँ अनब्लॉक करें।':'Manage your blocked members here.'}</Text>{!page.blocks?.length&&<Text style={styles.body}>{hi?'कोई ब्लॉक किया गया सदस्य नहीं है।':'No blocked members on this page.'}</Text>}{page.blocks?.map(b=><View key={b.id} style={styles.card}><Text style={styles.body}>{b.title??(hi?'समुदाय सदस्य':'Community member')} · {new Date(b.createdAt).toLocaleString(hi?'hi-IN':'en-IN')}</Text>{button(hi?'अनब्लॉक करें':'Unblock member',()=>void send({action:'unblock',blockId:b.id}))}</View>)}</View>}
  {query.view!=='blocked'&&!page.rows.length&&<Text style={styles.body}>{query.view==='mine'?'No submissions on this page.':query.view==='thread'?'No approved replies yet.':'No approved discussions on this page.'}</Text>}
  {page.rows.map(card)}{next&&button(hi?'पुराने संदेश':'Older items',()=>void load(next))}
  {(query.view==='feed'||query.view==='thread')&&<View style={styles.card}><Text style={styles.title}>{page.root?(hi?'उत्तर लिखें':'Write a reply'):(hi?'चर्चा शुरू करें':'Start a discussion')}</Text>
   {!page.root&&<><Text style={styles.label}>Animal</Text>{choose(SPECIES,species,setSpecies)}<Text style={styles.label}>Topic</Text>{choose(TOPICS,topic,setTopic)}<TextInput accessibilityLabel="Title" placeholder="Title" value={title} onChangeText={v=>{setTitle(v);setAccepted(false);}} maxLength={100} editable={!busy} style={styles.input}/></>}
   <TextInput accessibilityLabel="Your experience" placeholder="Your experience" value={body} onChangeText={v=>{setBody(v);setAccepted(false);}} maxLength={1000} editable={!busy} multiline style={[styles.input,{minHeight:90}]}/>
   <Text style={styles.label}>Your relationship</Text>{choose(RELATIONSHIPS,relationship,v=>{setRelationship(v);setAccepted(false);})}
   <Pressable accessibilityRole="checkbox" accessibilityState={{checked:accepted,disabled:busy}} disabled={busy} onPress={()=>setAccepted(v=>!v)} style={styles.button}><Text style={styles.label}>{accepted?'☑ ':'☐ '}I accept the guidelines and understand staff must review my submission.</Text></Pressable>
   {button(hi?'समीक्षा के लिए भेजें':'Submit for review',submit,busy||!accepted||!relationship)}
  </View>}
 </>}
 </View>;
}
const styles=StyleSheet.create({panel:{gap:12},card:{borderWidth:1,borderColor:'#e8e1ed',borderRadius:8,padding:12,gap:8},title:{fontWeight:'700',fontSize:20,color:'#452779'},body:{fontSize:16,lineHeight:23,color:'#292431'},label:{fontWeight:'600',color:'#452779',fontSize:15},button:{minHeight:48,borderWidth:1,borderColor:'#6339a8',borderRadius:8,padding:10,justifyContent:'center'},disabled:{opacity:.5},selected:{backgroundColor:'#ede3fa'},options:{flexDirection:'row',flexWrap:'wrap',gap:6},input:{fontSize:16,borderWidth:1,borderColor:'#6339a8',borderRadius:8,padding:10,minHeight:48,color:'#292431'}});
