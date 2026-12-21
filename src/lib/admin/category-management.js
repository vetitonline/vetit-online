import {isSameOriginFormMutation} from '../api/request-security.js';

export const CATEGORY_INVENTORY_LIMIT=500;
const states=new Set(['draft','pending','active','archived']);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const slug=value=>typeof value==='string'&&value.length<=120&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const label=value=>typeof value==='string'&&value.trim().length>0&&value.length<=120&&!/[\p{Cc}]/u.test(value);
const authorized=auth=>auth?.state==='authenticated'&&[true,'true'].includes(auth.user?.app_metadata?.vetit_admin);
const error=(status,message)=>({status,message});
const denied=()=>error(403,'Administrator access required.');
const unavailable=()=>error(503,'Category management is temporarily unavailable.');

export function normalizeCategoryDraft(form){
 const keys=['name','slug','parent_id'];
 if([...form.keys()].some(key=>!keys.includes(key))||keys.some(key=>form.getAll(key).length!==1))return error(400,'Complete the category name, link and parent fields.');
 const name=form.get('name').trim(),link=form.get('slug').trim(),parent=form.get('parent_id').trim();
 if(!label(name)||!slug(link)||(parent&&!uuid(parent)))return error(400,'Enter a name up to 120 characters, a lowercase URL link and a valid parent.');
 // The caller cannot supply status, kind, ID, or any other database field.
 return {status:200,draft:{name,slug:link,parent_id:parent?parent.toLowerCase():null,kind:'product',moderation_status:'draft'}};
}
export async function readAdminCategoryForm(request){
 if(request.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='application/x-www-form-urlencoded')return error(415,'Unsupported form.');
 const max=4096;
 if(Number(request.headers.get('content-length'))>max)return error(413,'Category form is too large.');
 if(!request.body)return error(400,'Missing category form.');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,body='';
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return error(413,'Category form is too large.');}body+=decoder.decode(value,{stream:true});}
  body+=decoder.decode();return {status:200,form:new URLSearchParams(body)};
 }catch{return error(400,'Invalid category form.');}
}
export async function loadAdminCategoryInventory(auth){
 if(!authorized(auth))return denied();
 try{
  const {data,count,error:failure}=await auth.supabase.from('categories')
   .select('id,name,slug,parent_id,kind,moderation_status',{count:'exact'})
   .in('kind',['product','both']).order('name').limit(CATEGORY_INVENTORY_LIMIT+1);
  if(failure||!Array.isArray(data)||count!==data.length||data.length>CATEGORY_INVENTORY_LIMIT)return unavailable();
  const seen=new Set(),categories=[];
  for(const row of data){
   if(!uuid(row?.id)||seen.has(row.id.toLowerCase())||!label(row.name)||!slug(row.slug)||!(row.parent_id===null||uuid(row.parent_id))||!['product','both'].includes(row.kind)||!states.has(row.moderation_status))return unavailable();
   seen.add(row.id.toLowerCase());categories.push({id:row.id,name:row.name,slug:row.slug,parentId:row.parent_id,kind:row.kind,status:row.moderation_status});
  }
  return {status:200,categories};
 }catch{return unavailable();}
}
export function filterAdminCategoryInventory(categories,{state='all',query=''}={}){
 const needle=query.trim().normalize('NFKC').toLowerCase().slice(0,120);
 return categories.filter(row=>(state==='all'||row.status===state)&&(!needle||`${row.name} ${row.slug}`.normalize('NFKC').toLowerCase().includes(needle)));
}
export async function createAdminCategoryDraft(auth,request){
 if(!authorized(auth))return denied();
 if(request.method!=='POST')return error(405,'Use the category draft form.');
 if(!isSameOriginFormMutation(request))return error(403,'Cross-origin category changes are not allowed.');
 const body=await readAdminCategoryForm(request);
 if(body.status!==200)return body;
 const parsed=normalizeCategoryDraft(body.form);
 if(parsed.status!==200)return parsed;
 const draft=parsed.draft;
 try{
  if(draft.parent_id){
   const {data,error:failure}=await auth.supabase.from('categories').select('id').eq('id',draft.parent_id)
    .in('kind',['product','both']).eq('moderation_status','active').maybeSingle();
   if(failure)return unavailable();
   if(data?.id!==draft.parent_id)return error(422,'Choose an active product category as the parent, or create a top-level draft.');
  }
  const {data,error:failure}=await auth.supabase.from('categories').insert(draft).select('id,moderation_status').single();
  if(failure?.code==='23505')return error(409,'That category link already exists. Choose a different link.');
  if(failure?.code==='42501')return denied();
  if(failure||!uuid(data?.id)||data.moderation_status!=='draft')return unavailable();
  return {status:201,id:data.id};
 }catch{return unavailable();}
}
