import type {ProviderSetupStatus,ProviderSetupReceipt} from './provider-setup.js';
export function loadProviderSetup(client:unknown,userId:string):Promise<ProviderSetupStatus>;
export function createProviderSetup(client:unknown,userId:string,input:unknown):Promise<ProviderSetupReceipt>;
