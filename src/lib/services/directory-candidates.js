// Offline research intake only. These records MUST NOT enter the provider or
// appointment tables or a public response until separate human authorization.
const fields=new Set(['name','category','city','state','businessPhone','website','sourceUrl','sourceType','checkedOn','publicContactConfirmed','reuseBasis']);
const categories=new Set(['veterinary-clinic','animal-hospital','grooming','daycare','boarding','dog-walking','pet-training','livestock-veterinary']);
const sourceTypes=new Set(['business-website','business-provided','licensed-feed','directory-discovery']);
const reuseBases=new Set(['not-reviewed','business-authorised','license-reviewed']);
const states=new Set(['Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Andaman and Nicobar Islands','Chandigarh','Dadra and Nagar Haveli and Daman and Diu','Delhi','Jammu and Kashmir','Ladakh','Lakshadweep','Puducherry']);
export const directoryCategories=Object.freeze([...categories]);
export const directoryStates=Object.freeze([...states]);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const fail=(row,field)=>{throw new Error(row===null?'Invalid directory batch.':`Invalid directory row ${row+1}: ${field}.`);};
function text(v,max,row,field){
 if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/u.test(v)||!v.trim())fail(row,field);
 return v.normalize('NFC').trim().replace(/\s+/gu,' ');
}
function date(v,row,field){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))fail(row,field);
 const t=new Date(v+'T00:00:00Z');
 if(!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==v)fail(row,field);
 return v;
}
function url(v,row,field){
 if(typeof v!=='string'||v.length>2048||/[\s\u0000-\u001f\u007f]/u.test(v))fail(row,field);
 let u;try{u=new URL(v);}catch{fail(row,field);}
 // Store an explicit public source URL, never credentials, query tokens, or fragments.
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.hostname.includes('.')||u.port)fail(row,field);
 return u.href;
}
function phone(v,row){
 if(v==null||v==='')return null;
 if(typeof v!=='string'||v.length>32||!/^[+0-9 ()-]+$/.test(v))fail(row,'businessPhone');
 const n=v.replace(/[ ()-]/g,'');
 const match=n.match(/^(?:\+91|0)?([1-9][0-9]{9})$/);
 if(!match)fail(row,'businessPhone');
 return '+91'+match[1];
}
const fold=v=>v.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu,'');
function normalize(row,index,asOf){
 if(!record(row)||Object.keys(row).some(k=>!fields.has(k)))fail(index,'unsupported fields');
 const name=text(row.name,160,index,'name'),city=text(row.city,100,index,'city');
 if(!categories.has(row.category))fail(index,'category');
 if(!states.has(row.state))fail(index,'state');
 if(!sourceTypes.has(row.sourceType)||!reuseBases.has(row.reuseBasis))fail(index,'source/reuse');
 const checkedOn=date(row.checkedOn,index,'checkedOn');
 if(checkedOn>asOf)fail(index,'checkedOn');
 const businessPhone=phone(row.businessPhone,index);
 const website=row.website==null||row.website===''?null:url(row.website,index,'website');
 if(!businessPhone&&!website)fail(index,'business contact');
 // Researcher's explicit attestation, NOT verified ownership or consent.
 if(row.publicContactConfirmed!==true)fail(index,'publicContactConfirmed');
 if(row.sourceType==='directory-discovery'&&row.reuseBasis!=='not-reviewed')fail(index,'source/reuse');
 return {name,category:row.category,city,state:row.state,countryCode:'IN',businessPhone,website,
  sourceUrl:url(row.sourceUrl,index,'sourceUrl'),sourceType:row.sourceType,checkedOn,reuseBasis:row.reuseBasis,
  reviewState:'research-only',bookingEnabled:false,verified:false,published:false,possibleDuplicateRows:[]};
}
export function prepareDirectoryCandidates(input,{asOf}={}){
 date(asOf,null,'asOf');
 if(!Array.isArray(input)||input.length<1||input.length>500)fail(null);
 const candidates=input.map((row,index)=>normalize(row,index,asOf));
 const indexes=new Map();
 candidates.forEach((row,index)=>{
  const keys=['name:'+fold(row.name)+'|'+fold(row.city)+'|'+row.state];
  if(row.businessPhone)keys.push('phone:'+row.businessPhone);
  if(row.website)keys.push('website:'+row.website);
  for(const key of keys){if(!indexes.has(key))indexes.set(key,[]);indexes.get(key).push(index);}
 });
 // Duplicate clues are not identity proof; retain all rows and never merge.
 const matches=candidates.map(()=>new Set());
 for(const group of indexes.values())if(group.length>1)for(const idx of group)for(const other of group)if(other!==idx)matches[idx].add(other+1);
 candidates.forEach((row,i)=>{row.possibleDuplicateRows=[...matches[i]].sort((a,b)=>a-b);});
 return {schemaVersion:1,asOf,scope:'private-research-only',count:candidates.length,candidates};
}
