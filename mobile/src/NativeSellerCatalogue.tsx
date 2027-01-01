import React,{useEffect,useRef,useState} from 'react';
import {AppState,Linking,Pressable,Text,TextInput,View} from 'react-native';
import {createNativeSellerCatalogue,filterNativeSellerCatalogue,type SellerCatalogueState,type SellerCatalogueAction} from './seller-catalogue.js';
import {NativeCatalogueImport} from './NativeCatalogueImport';
import {sellerCatalogueCopy} from '../../src/lib/seller/catalogue-copy.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import type {CatalogueFields,SellerFieldIssue} from '../../src/lib/seller/catalogue-contract.js';
import type {NativeModerationSession} from './moderation-session.js';
const blankFields=():CatalogueFields=>({title:'',description:'',category_id:'',base_amount_minor:'',species_ids:[],variant_sku:[],variant_name:[],variant_value:[],variant_amount_minor:[]});
const blankView:SellerCatalogueState={phase:'idle',businesses:[],animals:[],categories:[],products:[]};
const idle:SellerCatalogueAction={phase:'idle',command:null};
type WebsiteHandoff={phase:'idle'|'blocked'|'opening'|'error';path:string|null};
export function NativeSellerCatalogue({session,apiBaseUrl,testApiOrigin,webOrigin,language='en',nativeOnboarding=false,refreshToken=0}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;webOrigin?:string;language?:string;nativeOnboarding?:boolean;refreshToken?:number}){
 const hi=language==='hi';
 const nextStep=(status:string)=>{
  switch(status){
   case 'draft':return hi?'ड्राफ्ट निजी है। समीक्षा से पहले कीमत और फ़ोटो जाँचें।':'Private draft. Check prices and photos before submitting.';
   case 'submitted':return hi?'समीक्षा जारी है। स्थिति देखने के लिए रीफ़्रेश करें।':'In review. Refresh to check the decision.';
   case 'rejected':return hi?'सुधार सहेजें और फिर से भेजें।':'Save your corrections, then submit again.';
   case 'published':return hi?'प्रकाशित':'Published';
   default:return hi?'स्थिति जाँचने के लिए रीफ़्रेश करें।':'Refresh to check the listing status.';
  }
 };
 const copy=sellerCatalogueCopy(language),sourceKey=apiBaseUrl+'|'+testApiOrigin;
 const initial=()=>({source:session,sourceKey,view:blankView,action:idle,businessId:'',listingId:null as string|null,revision:undefined as string|undefined,importBusiness:null as string|null,fields:blankFields(),dirty:false,editing:false,filters:{query:'',status:'',business:''},handoff:{phase:'idle',path:null} as WebsiteHandoff,fieldIssue:null as SellerFieldIssue|null});
 const [saved,setSaved]=useState(initial);
 const state=saved.source===session&&saved.sourceKey===sourceKey?saved:initial();
 const host=useRef<ReturnType<typeof createNativeSellerCatalogue>|null>(null);
 const linkAttempt=useRef({epoch:0,pending:false});
 useEffect(()=>{
  let active=true;linkAttempt.current.epoch++;linkAttempt.current.pending=false;setSaved(initial());
  const invalidateLink=()=>{linkAttempt.current.epoch++;linkAttempt.current.pending=false;};
  const controller=createNativeSellerCatalogue({session,apiBaseUrl,testApiOrigin,render:view=>{if(active){if(view.phase==='signin')invalidateLink();setSaved(s=>view.phase==='signin'?{...initial(),view}:{...s,source:session,sourceKey,view});}},renderValidation:fieldIssue=>{if(active)setSaved(s=>({...s,fieldIssue}));},renderAction:action=>{if(active)setSaved(s=>({...s,source:session,sourceKey,action,...(action.phase==='success'?{dirty:false,editing:false,fields:blankFields(),listingId:null,revision:undefined,fieldIssue:null}:{})}));}});
  host.current=controller;void controller.load();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')void controller.load();else{invalidateLink();controller.clear();}});
  return()=>{active=false;invalidateLink();listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin]);
 const {view,action,fields}=state,busy=!['idle','success','invalid'].includes(action.phase)||state.handoff.phase==='opening',disabled=busy||view.phase!=='ready';
 useEffect(()=>{if(refreshToken&&!state.dirty&&!busy&&!state.importBusiness)void host.current?.load();},[refreshToken]);
 const button=(label:string,run:()=>void,force=false)=><Pressable accessibilityRole="button" disabled={force?action.phase==='saving':disabled} onPress={run}><Text>{label}</Text></Pressable>;
 const currentProduct=view.products.find(p=>p.id===state.listingId&&p.businessId===state.businessId);
 const selectionCurrent=view.businesses.some(b=>b.id===state.businessId)&&(!state.listingId||!!currentProduct?.editable&&currentProduct.revision===state.revision);
 const editorButton=(label:string,run:()=>void)=>selectionCurrent?button(label,run):<Pressable accessibilityRole="button" disabled><Text>{label}</Text></Pressable>;
 const change=(key:keyof CatalogueFields,value:string|string[])=>setSaved(s=>({...s,fields:{...s.fields,[key]:value},dirty:true,fieldIssue:null}));
 const issueFor=(key:keyof CatalogueFields,index?:number)=>state.fieldIssue?.field===key&&(state.fieldIssue.index===undefined||state.fieldIssue.index===index)?state.fieldIssue.message:undefined;
 const fieldError=(key:keyof CatalogueFields,index?:number)=>issueFor(key,index)?<Text accessibilityRole="alert" accessibilityLiveRegion="polite">{issueFor(key,index)}</Text>:null;
 const input=(label:string,key:keyof CatalogueFields,value:string,onChange=(text:string)=>change(key,text),index?:number)=><View><Text>{label}</Text><TextInput accessibilityLabel={label} accessibilityHint={issueFor(key,index)} value={value} editable={!disabled&&selectionCurrent} onChangeText={onChange} autoCapitalize="none" multiline={key==='description'} maxLength={key==='description'?5000:key==='title'?160:120}/>{fieldError(key,index)}</View>;
 const choose=(businessId:string,product?:SellerCatalogueState['products'][number])=>{if(state.dirty||busy)return;setSaved(s=>({...s,businessId,listingId:product?.id??null,revision:product?.revision,fields:product?JSON.parse(JSON.stringify(product.fields)):blankFields(),editing:true,dirty:false,handoff:{phase:'idle',path:null},fieldIssue:null}));};
 const openOnline=async(path:string,discard=false)=>{
  if(busy||linkAttempt.current.pending)return;
  if(state.dirty&&!discard){setSaved(s=>({...s,handoff:{phase:'blocked',path}}));return;}
  const attempt=++linkAttempt.current.epoch;linkAttempt.current.pending=true;
  setSaved(s=>({...s,handoff:{phase:'opening',path}}));
  try{
   const origin=resolveMobileApiBase(webOrigin??apiBaseUrl,webOrigin??testApiOrigin);
   if(webOrigin&&!origin.startsWith('https://'))throw new Error('Seller website requires HTTPS.');
   await Linking.openURL(new URL(path,origin).toString());
   if(linkAttempt.current.epoch===attempt)setSaved(s=>({...s,handoff:{phase:'idle',path:null},...(discard?{dirty:false,editing:false,fields:blankFields(),listingId:null,revision:undefined,fieldIssue:null}:{})}));
  }catch{
   // Never display platform errors/URLs or clear a draft after a failed launch.
   if(linkAttempt.current.epoch===attempt)setSaved(s=>({...s,handoff:{phase:'error',path}}));
  }finally{if(linkAttempt.current.epoch===attempt)linkAttempt.current.pending=false;}
 };
 const variantKeys=['variant_sku','variant_name','variant_value','variant_amount_minor'] as const;
 const selectedCategory=view.categories.find(c=>c.id===fields.category_id);
 const visibleProducts=filterNativeSellerCatalogue(view.products,view.categories,state.filters);
 const workCount=filterNativeSellerCatalogue(view.products,view.categories,{...state.filters,status:'needs-work'}).length;
 const reviewCount=filterNativeSellerCatalogue(view.products,view.categories,{...state.filters,status:'submitted'}).length;
 const filtersLocked=busy||state.editing||view.phase!=='ready';
 const filterButton=(label:string,selected:boolean,run:()=>void)=><Pressable accessibilityRole="button" accessibilityState={{selected,disabled:filtersLocked}} disabled={filtersLocked} onPress={run}><Text>{selected?'✓ ':''}{label}</Text></Pressable>;
 const setFilter=(key:'query'|'status'|'business',value:string)=>{if(!filtersLocked)setSaved(s=>({...s,filters:{...s.filters,[key]:value}}));};
 if(state.importBusiness&&view.phase==='ready'&&view.businesses.some(b=>b.id===state.importBusiness))return <NativeCatalogueImport session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language} businessId={state.importBusiness} onBack={()=>{setSaved(v=>({...v,importBusiness:null}));void host.current?.load();}}/>;
 return <View style={{gap:12}}><Text accessibilityRole="header">{copy.title}</Text><Text>{copy.intro}</Text>
 {view.phase==='loading'&&<Text accessibilityLiveRegion="polite">{copy.loading}</Text>}{view.phase==='signin'&&<Text>{copy.signin}</Text>}{view.phase==='error'&&<Text accessibilityRole="alert">{copy.error}</Text>}
 {view.phase==='ready'&&!view.businesses.length&&<Text>{nativeOnboarding?(hi?'कैटलॉग की अनुमति वाला सक्रिय व्यवसाय नहीं मिला। ऊपर विक्रेता प्रोफ़ाइल देखें।':'No active business with catalogue access. Check your seller profile above.') : copy.empty}</Text>}
 {!nativeOnboarding&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>void openOnline('/seller/onboarding')}><Text>{copy.online}</Text></Pressable>}
 {webOrigin&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>void openOnline('/seller')}><Text>{language==='hi'?'विक्रेता डैशबोर्ड ऑनलाइन':'Open seller dashboard online'}</Text></Pressable>}
 {state.handoff.phase!=='idle'&&<View style={{gap:8}}>
 <Text accessibilityRole={state.handoff.phase==='error'?'alert':undefined} accessibilityLiveRegion="polite">{state.handoff.phase==='opening'?copy.handoffOpening:state.handoff.phase==='error'?copy.handoffFailed:state.dirty?copy.handoffSave:copy.handoffReady}</Text>
 {state.handoff.phase!=='opening'&&<>
 {state.dirty&&state.handoff.phase==='error'&&<Text>{copy.handoffSave}</Text>}
 <Text>{copy.handoffSignin}</Text>
 {!state.dirty&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>{if(state.handoff.path)void openOnline(state.handoff.path);}}><Text>{state.handoff.phase==='error'?copy.handoffRetry:copy.handoffOpen}</Text></Pressable>}
 {state.dirty&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>{if(state.handoff.path)void openOnline(state.handoff.path,true);}}><Text>{copy.handoffDiscard}</Text></Pressable>}
 <Pressable accessibilityRole="button" disabled={busy} onPress={()=>{if(!busy)setSaved(s=>({...s,handoff:{phase:'idle',path:null}}));}}><Text>{copy.handoffKeep}</Text></Pressable>
 </>}
 </View>}
 {view.phase==='ready'&&view.businesses.length>0&&<View style={{gap:8}}>
 <Text accessibilityRole="header">{hi?'कैटलॉग कार्य सूची':'Catalogue work queues'}</Text>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:12}}>{filterButton((hi?'ड्राफ्ट और सुधार':'Drafts and changes requested')+' ('+workCount+')',state.filters.status==='needs-work',()=>setFilter('status','needs-work'))}{filterButton((hi?'समीक्षा में':'Awaiting review')+' ('+reviewCount+')',state.filters.status==='submitted',()=>setFilter('status','submitted'))}</View>
 <Text>{hi?'गिनती लोड किए गए और खोज से मेल खाने वाले उत्पादों की है। यह लॉन्च की स्वीकृति नहीं है।':'Counts reflect loaded products matching your business and search filters, not approval to launch or stock availability.'}</Text>
 <Text accessibilityRole="header">{copy.search}</Text><TextInput accessibilityLabel={copy.search} value={state.filters.query} maxLength={160} editable={!filtersLocked} onChangeText={value=>setFilter('query',value)}/>
 <Text>{copy.filterHelp}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:12}}>{filterButton(copy.allStatuses,!state.filters.status,()=>setFilter('status',''))}{(['draft','submitted','published','rejected'] as const).map(status=><View key={status}>{filterButton(copy.statusLabels[status],state.filters.status===status,()=>setFilter('status',status))}</View>)}</View>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:12}}>{filterButton(copy.allBusinesses,!state.filters.business,()=>setFilter('business',''))}{view.businesses.map(b=><View key={b.id}>{filterButton(b.name,state.filters.business===b.id,()=>setFilter('business',b.id))}</View>)}</View>
 {filterButton(copy.clearFilters,false,()=>{if(!filtersLocked)setSaved(s=>({...s,filters:{query:'',status:'',business:''}}));})}
 <Text accessibilityLiveRegion="polite">{copy.results(visibleProducts.length,view.products.length)}</Text>{!visibleProducts.length&&<Text>{view.products.length===0?copy.firstDraft:copy.noMatches}</Text>}
 </View>}
 {view.businesses.filter(b=>!state.filters.business||state.filters.business===b.id).map(b=><View key={b.id}><Text accessibilityRole="header">{b.name}</Text>{button(copy.new+': '+b.name,()=>choose(b.id))}{!state.editing&&button((hi?'उत्पाद ड्राफ्ट आयात करें':'Import product drafts')+': '+b.name,()=>setSaved(v=>({...v,importBusiness:b.id}))) }{visibleProducts.filter(p=>p.businessId===b.id).map(p=><View key={p.id}><Text>{p.fields.title} · {p.imageCount}/5 {hi?'फ़ोटो':'photos'}</Text><Text>{nextStep(p.status)}</Text>{p.editable?button(copy.edit+': '+p.fields.title,()=>choose(b.id,p)):<Text>{copy.readonly}</Text>}{button(copy.photos+': '+p.fields.title,()=>void openOnline('/seller/products/'+p.id))}</View>)}</View>)}
 {(state.dirty||(state.editing&&view.phase==='ready'&&!selectionCurrent))&&<View>{state.dirty&&<Text>{copy.dirty}</Text>}{button(copy.discard,()=>setSaved(s=>({...s,editing:false,dirty:false,fields:blankFields(),listingId:null,revision:undefined,fieldIssue:null})))}</View>}
 {state.editing&&view.phase==='ready'&&<View style={{gap:10}}>
 {!selectionCurrent&&<Text accessibilityRole="alert">{copy.staleEditor}</Text>}
 {input(copy.name,'title',fields.title)}{input(copy.description,'description',fields.description)}
 <Text accessibilityRole="header">{copy.categories}</Text>{view.categories.map(c=><View key={c.id}>{editorButton(`${fields.category_id===c.id?'✓ ':''}${c.label}`,()=>{change('category_id',c.id);change('species_ids',fields.species_ids.filter(id=>view.animals.some(a=>a.id===id)&&(!c.species.length||c.species.includes(id))));})}</View>)}
 {fieldError('category_id')}
 {(!selectedCategory||fields.species_ids.some(id=>!view.animals.some(a=>a.id===id)||!!selectedCategory.species.length&&!selectedCategory.species.includes(id)))&&<Text accessibilityRole="alert">{copy.missingCategory}</Text>}
 <Text accessibilityRole="header">{copy.species}</Text>{selectedCategory&&view.animals.filter(a=>!selectedCategory.species.length||selectedCategory.species.includes(a.id)).map(a=><View key={a.id}>{editorButton(`${fields.species_ids.includes(a.id)?'✓ ':''}${a.label}`,()=>change('species_ids',fields.species_ids.includes(a.id)?fields.species_ids.filter(id=>id!==a.id):[...fields.species_ids,a.id]))}</View>)}
 {fieldError('species_ids')}
 <Text>{copy.pricing}</Text>{input(copy.price,'base_amount_minor',fields.base_amount_minor)}
 {fields.variant_sku.map((_sku,index)=><View key={index}>{variantKeys.map((key,k)=><View key={key}>{input(`${[copy.sku,copy.option,copy.value,copy.variantPrice][k]} ${index+1}`,key,fields[key][index]??'',text=>change(key,fields[key].map((v,i)=>i===index?text:v)),index)}</View>)}{editorButton(`${copy.remove} ${index+1}`,()=>setSaved(s=>({...s,dirty:true,fieldIssue:null,fields:{...s.fields,...Object.fromEntries(variantKeys.map(key=>[key,s.fields[key].filter((_,i)=>i!==index)]))}})))}</View>)}
 {fields.variant_sku.length<20&&editorButton(copy.add,()=>setSaved(s=>({...s,dirty:true,fieldIssue:null,fields:{...s.fields,...Object.fromEntries(variantKeys.map(key=>[key,[...s.fields[key],'']]))}})))}
 <Text>{copy.photoHelp}</Text>{state.listingId&&editorButton(copy.photos,()=>void openOnline('/seller/products/'+state.listingId))}
 {editorButton(copy.save,()=>host.current?.prepare({action:'save',businessId:state.businessId,listingId:state.listingId,expectedRevision:state.revision,fields}))}
 {state.listingId&&!state.dirty&&editorButton(copy.submit,()=>host.current?.prepare({action:'submit',businessId:state.businessId,listingId:state.listingId,expectedRevision:state.revision}))}<Text>{copy.submitHelp}</Text>
 </View>}
 {action.phase==='confirm'&&<View><Text accessibilityRole="header">{copy.question}</Text><Text>{action.command?.action==='submit'?copy.submit:copy.save}</Text><Text>{action.command?.fields?.title??view.products.find(p=>p.id===action.command?.listingId)?.fields.title}</Text>{action.command?.fields&&<Text selectable>{JSON.stringify(action.command.fields,null,2)}</Text>}{button(copy.apply,()=>void host.current?.confirm(),true)}{button(copy.back,()=>host.current?.cancel(),true)}</View>}
 {['invalid','saving','success','uncertain','rejected'].includes(action.phase)&&<Text accessibilityLiveRegion="polite">{copy[action.phase as 'invalid'|'saving'|'success'|'uncertain'|'rejected']}</Text>}
 {['uncertain','rejected'].includes(action.phase)&&button(copy.check,()=>void host.current?.reconcile(),true)}
 {!busy&&<Pressable accessibilityRole="button" disabled={state.dirty||view.phase==='loading'} onPress={()=>void host.current?.load()}><Text>{copy.refresh}</Text></Pressable>}
 </View>;
}
