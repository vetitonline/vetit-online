import type {NativeModerationSession} from './moderation-session.js';
import type {ActivationCommand,ActivationQueue,OwnerActivation,ActivationCase} from '../../src/lib/seller/provider-activation.js';
import type {requestProviderActivation} from '../../src/lib/seller/provider-activation-client.js';
export type ActivationWorkspace={phase:'idle'|'signin'|'paused'|'loading'|'saving'|'ready'|'review'|'forbidden'|'error'|'uncertain';data:OwnerActivation|ActivationQueue|null;prepared:ActivationCommand|null;receipt:OwnerActivation|ActivationCase|null;message:string|null};
export function createNativeProviderActivation(options:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;reviewer?:boolean;render:(view:ActivationWorkspace)=>void;request?:typeof requestProviderActivation;timeoutMs?:number}):{load():Promise<void>;prepare(input:unknown):boolean;confirm():Promise<void>;cancel():void;clear():void;dispose():void};
