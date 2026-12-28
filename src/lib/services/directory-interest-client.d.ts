import type {ProviderInterestCommand,AdminInterestCommand,InterestReceipt,InterestQueue} from './directory-interest.js';
type Common={signal?:AbortSignal;fetchImpl?:typeof fetch};
export function requestDirectoryInterest(input:Common&{mode:'admin';command:Extract<AdminInterestCommand,{action:'queue'}>;apiBaseUrl?:never;testApiOrigin?:never;accessToken?:never}):Promise<InterestQueue>;
export function requestDirectoryInterest(input:Common&({mode:'admin';command:Exclude<AdminInterestCommand,{action:'queue'}>;apiBaseUrl?:never;testApiOrigin?:never;accessToken?:never}|{mode?:'provider';command:ProviderInterestCommand;apiBaseUrl?:string;testApiOrigin?:string;accessToken?:string})):Promise<InterestReceipt>;
