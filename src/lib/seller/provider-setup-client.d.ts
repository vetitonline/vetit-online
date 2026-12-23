import type {ProviderSetupDetails,ProviderSetupStatus,ProviderSetupReceipt} from './provider-setup.js';
type Options={apiBaseUrl:string;testApiOrigin:string;accessToken:string;expectedUserId:string;signal?:AbortSignal;fetchImpl?:typeof fetch};
export function requestProviderSetup(options:Options & {details:ProviderSetupDetails}):Promise<ProviderSetupReceipt>;
export function requestProviderSetup(options:Options & {details?:undefined}):Promise<ProviderSetupStatus>;
