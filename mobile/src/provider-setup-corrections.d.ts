import type {NativeModerationSession} from './moderation-session.js';
import type {CorrectionTarget,CorrectionDetails,SetupCorrectionCommand,SetupCorrectionSnapshot} from '../../src/lib/seller/provider-setup-corrections.js';
import type {requestProviderSetupCorrection} from '../../src/lib/seller/provider-setup-corrections-client.js';
export type NativeSetupCorrectionView={phase:'idle'|'loading'|'ready'|'review'|'saving'|'saved'|'signin'|'paused'|'conflict'|'restricted'|'uncertain'|'error';item:SetupCorrectionSnapshot|null;command:SetupCorrectionCommand|null;receipt:'updated'|'unchanged'|null;message:string|null};
export function nativeProviderSetupCorrectionsEnabled(url:unknown,flag:unknown,revision:unknown):boolean;
export function createNativeProviderSetupCorrection(options:{session:NativeModerationSession;actorId:string;target:CorrectionTarget;apiBaseUrl:string;testApiOrigin:string;render:(view:NativeSetupCorrectionView)=>void;request?:typeof requestProviderSetupCorrection;timeoutMs?:number}):{load():Promise<void>;prepare(details:CorrectionDetails):boolean;confirm():Promise<void>;cancel():void;clear():void;dispose():void};
