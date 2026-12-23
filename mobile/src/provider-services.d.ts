import type {ProviderServices,ServiceDraft,ServiceDraftReceipt} from '../../src/lib/seller/provider-services.js';
import type {NativeModerationSession} from './moderation-session.js';
export type ProviderServicesView={phase:'idle'|'signin'|'loading'|'ready'|'review'|'saving'|'error'|'uncertain'|'paused';data:ProviderServices|null;review:ServiceDraft|null;receipt:ServiceDraftReceipt|null;message:string|null};
export function createNativeProviderServices(options:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;render:(state:ProviderServicesView)=>void;timeoutMs?:number}):{
 load():Promise<void>;prepare(value:unknown):boolean;confirm():Promise<void>;cancel():void;clear():void;dispose():void;
};
