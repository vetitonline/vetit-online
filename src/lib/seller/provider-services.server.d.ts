import type {ProviderServices,ServiceDraftReceipt,ServiceEditReceipt} from './provider-services.js';
export function loadProviderServices(client:any,userId:string):Promise<ProviderServices>;
export function createProviderService(client:any,userId:string,input:unknown):Promise<ServiceDraftReceipt>;
export function editProviderService(client:any,userId:string,input:unknown):Promise<ServiceEditReceipt>;
export function changeProviderServiceReview(client:any,userId:string,input:unknown):Promise<import('./provider-service-review.js').ServiceReviewReceipt>;
