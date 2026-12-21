import {isSameOriginFormMutation} from '../api/request-security.js';
import {readAdminCategoryForm} from './category-management.js';
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const revision=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value));
const admin=auth=>auth?.state==='authenticated'&&[true,'true'].includes(auth.user?.app_metadata?.vetit_admin);
const fail=(status,message)=>({status,message});
const denied=()=>fail(403,'Administrator access required.');
const unavailable=()=>fail(503,'Species mapping is unavailable. Check the current mapping before retrying.');
const validLabel=value=>typeof value==='string'&&value.trim().length>0&&value.length<=120&&!/[\p{Cc}]/u.test(value);
export async function readCategorySpecies(auth,id){
 if(!admin(auth))return denied();
 if(!uuid(id))return fail(404,'Category not found.');
 try{
  const client=auth.supabase;
  const result=await client.from('categories').select('id,name,kind,moderation_status,updated_at').eq('id',id.toLowerCase()).in('kind',['product','both']).maybeSingle();
  if(result.error)return unavailable();
  const c=result.data;
  if(!c)return fail(404,'Category not found.');
  if(c.id!==id.toLowerCase()||!validLabel(c.name)||!['product','both'].includes(c.kind)||!['draft','pending','active','archived'].includes(c.moderation_status)||!revision(c.updated_at))return unavailable();
  const [species,links]=await Promise.all([
   client.from('animal_species').select('id,display_name,is_active',{count:'exact'}).order('display_name').limit(201),
   client.from('category_species').select('species_id',{count:'exact'}).eq('category_id',c.id).limit(201),
  ]);
  if([species,links].some(r=>r.error||!Array.isArray(r.data)||r.count!==r.data.length||r.data.length>200))return unavailable();
  const catalog=new Map();
  for(const s of species.data){
   if(!uuid(s?.id)||!validLabel(s.display_name)||typeof s.is_active!=='boolean'||catalog.has(s.id))return unavailable();
   catalog.set(s.id,{id:s.id,label:s.display_name,active:s.is_active});
  }
  const mapped=new Set();
  for(const link of links.data){if(!catalog.has(link?.species_id)||mapped.has(link.species_id))return unavailable();mapped.add(link.species_id);}
  return {status:200,category:{id:c.id,name:c.name,state:c.moderation_status,revision:c.updated_at},mapped:[...catalog.values()].filter(s=>mapped.has(s.id)),available:[...catalog.values()].filter(s=>s.active&&!mapped.has(s.id))};
 }catch{return unavailable();}
}
export async function addCategorySpecies(auth,id,request){
 if(!admin(auth))return denied();
 if(!uuid(id))return fail(404,'Category not found.');
 if(request.method!=='POST')return fail(405,'Use the species mapping form.');
 if(!isSameOriginFormMutation(request))return fail(403,'Cross-origin category changes are not allowed.');
 const body=await readAdminCategoryForm(request);
 if(body.status!==200)return body;
 const form=body.form,keys=['species_id','updated_at'];
 if([...form.keys()].some(key=>!keys.includes(key))||keys.some(key=>form.getAll(key).length!==1)||!uuid(form.get('species_id'))||!revision(form.get('updated_at')))return fail(400,'Choose one species and reload the current draft before saving.');
 const speciesId=form.get('species_id').toLowerCase(),categoryId=id.toLowerCase();
 try{
  const {data,error}=await auth.supabase.rpc('admin_add_draft_category_species',{p_category_id:categoryId,p_species_id:speciesId,p_expected_updated_at:form.get('updated_at')});
  if(error?.code==='PT409')return fail(409,'The category changed. Review the current draft before continuing.');
  if(error?.code==='PT422')return fail(422,'Only active species can be added to a product category draft.');
  if(error?.code==='42501')return denied();
  if(error||data?.categoryId!==categoryId||data?.speciesId!==speciesId||data?.state!=='linked')return unavailable();
  return {status:200,linked:true};
 }catch{return unavailable();}
}
