import type {ProviderSetupStatus,ProviderSetupDetails,ProviderSetupReceipt} from '../../src/lib/seller/provider-setup.js';
import type {NativeModerationSession} from './moderation-session.js';
export type ProviderSetupView={phase:'idle'|'signin'|'loading'|'ready'|'review'|'saving'|'error'|'uncertain'|'paused';data:ProviderSetupStatus|null;review:ProviderSetupDetails|null;receipt:ProviderSetupReceipt|null;message:string|null};
export function createNativeProviderSetup(options:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;render:(state:ProviderSetupView)=>void;timeoutMs?:number}):{
 load():Promise<void>;prepare(value:unknown):boolean;confirm():Promise<void>;cancel():void;clear():void;dispose():void;
};
