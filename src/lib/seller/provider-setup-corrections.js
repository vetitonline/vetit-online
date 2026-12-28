import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {isSellerUuid} from './validation.js';
import {normalizeProviderSetup} from './provider-setup.js';
import {SellerOnboardingError} from './onboarding.js';
const fail=(status=400)=>{throw new SellerOnboardingError(status,'Provider correction could not be confirmed.');};
const keys=(v,expected)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const detailKeys=['providerType','biography','addressLine1','locality','city','stateRegion','postalCode','latitude','longitude'];
const id=(v,status=400)=>isSellerUuid(v)?v.toLowerCase():fail(status);
const revision=(v,status=400)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)?v:fail(status);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const providerSetupCorrectionsEnabled=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
export function providerSetupCorrectionQuery(params){
 if(params.size!==2||params.getAll('businessId').length!==1||params.getAll('locationId').length!==1)fail();
 return {businessId:id(params.get('businessId')),locationId:id(params.get('locationId'))};
}
function details(v,b,status=400){
 if(!keys(v,detailKeys))fail(status);
 for(const key of detailKeys.slice(0,7))if(typeof v[key]!=='string')fail(status);
 for(const key of ['latitude','longitude'])if(v[key]!==null&&typeof v[key]!=='number')fail(status);
 try{const {businessId,...result}=normalizeProviderSetup({businessId:b,...v});return result;}catch{fail(status===503?503:422);}
}
export function normalizeProviderSetupCorrection(v){
 if(!keys(v,['businessId','locationId','expectedRevision','details']))fail();
 const businessId=id(v.businessId);
 return {businessId,locationId:id(v.locationId),expectedRevision:revision(v.expectedRevision),details:details(v.details,businessId)};
}
export function projectProviderSetupCorrection(v,target,outcomes=['preview']){
 if(!keys(v,['apiVersion','scope','businessId','locationId','revision','details','outcome'])||v.apiVersion!==1||v.scope!=='private_setup_only'||!outcomes.includes(v.outcome))fail(503);
 const businessId=id(v.businessId,503),locationId=id(v.locationId,503);
 if(businessId!==target.businessId||locationId!==target.locationId)fail(503);
 const result=details(v.details,businessId,503);
 if(!detailKeys.every(k=>v.details[k]===result[k]))fail(503);
 return {apiVersion:1,scope:'private_setup_only',businessId,locationId,revision:revision(v.revision,503),details:result,outcome:v.outcome};
}
const rpcError=error=>fail(error?.code==='42501'?403:['40001','40P01','21000'].includes(error?.code)?409:['22023','22003','23514'].includes(error?.code)?422:503);
export async function readProviderSetupCorrection(client,target){
 const {data,error}=await client.rpc('read_provider_setup_correction_v1',{p_business:target.businessId,p_location:target.locationId});
 if(error)rpcError(error);
 return projectProviderSetupCorrection(data,target);
}
export async function editProviderSetupCorrection(client,command,readExact){
 const c=normalizeProviderSetupCorrection(command);
 const {data,error}=await client.rpc('edit_provider_setup_correction_v1',{p_business:c.businessId,p_location:c.locationId,p_expected:c.expectedRevision,p_details:c.details});
 if(error)rpcError(error);
 const saved=projectProviderSetupCorrection(data,c,['updated','unchanged']);
 if((saved.outcome==='unchanged')!==(saved.revision===c.expectedRevision)||!equal(saved.details,c.details))fail(503);
 const fresh=projectProviderSetupCorrection(await readExact(c),c);
 if(fresh.revision!==saved.revision||!equal(fresh.details,saved.details))fail(503);
 return saved;
}
