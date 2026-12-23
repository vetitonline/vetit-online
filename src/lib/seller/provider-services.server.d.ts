import type {ProviderServices,ServiceDraftReceipt} from './provider-services.js';
export function loadProviderServices(client:any,userId:string):Promise<ProviderServices>;
export function createProviderService(client:any,userId:string,input:unknown):Promise<ServiceDraftReceipt>;
