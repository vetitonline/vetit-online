import type {NativeModerationSession} from './moderation-session.js';
import type {CorrectionWorkspaceView} from '../../src/lib/services/directory-corrections-workspace.js';
import type {CorrectionReason} from '../../src/lib/services/directory-corrections.js';
import type {requestDirectoryCorrection} from '../../src/lib/services/directory-corrections-client.js';
export type NativeDirectoryCorrectionView=Omit<CorrectionWorkspaceView,'phase'>&{phase:CorrectionWorkspaceView['phase']|'paused'|'signin'|'verifying';actorId:string|null;recoveryRef:string|null};
export function nativeDirectoryCorrectionsEnabled(url:unknown,flag:unknown,revision:unknown):boolean;
export function createNativeDirectoryCorrection(options:{session:NativeModerationSession;directoryId:string|null;apiBaseUrl:string;testApiOrigin:string;render:(view:NativeDirectoryCorrectionView)=>void;request?:typeof requestDirectoryCorrection}):{
 snapshot():NativeDirectoryCorrectionView;verify():Promise<void>;read(requestId:string):Promise<void>;prepare(input:{requestId:string;requestType:'correct'|'remove';reason:CorrectionReason|'';confirmed:boolean}):boolean;confirm():Promise<void>;cancel():void;pause():void;resume():void;dispose():void;
};
