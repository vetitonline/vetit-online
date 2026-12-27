import type {DirectoryAdminCommand,DirectoryOwnerCommand,DirectoryClaimReceipt} from './directory-claims.js';
type Common={signal?:AbortSignal;fetchImpl?:typeof fetch};
export function requestDirectoryClaim(input:Common&({mode:'admin';command:DirectoryAdminCommand;apiBaseUrl?:never;testApiOrigin?:never;accessToken?:never}|{mode?:'owner';command:DirectoryOwnerCommand;apiBaseUrl?:string;testApiOrigin?:string;accessToken?:string})):Promise<DirectoryClaimReceipt>;
