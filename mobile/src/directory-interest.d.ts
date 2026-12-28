import type {NativeModerationSession} from './moderation-session.js';
import type {InterestWorkspaceView} from '../../src/lib/services/directory-interest-workspace.js';
import type {requestDirectoryInterest} from '../../src/lib/services/directory-interest-client.js';
export type NativeDirectoryInterestView=Omit<InterestWorkspaceView,'phase'>&{phase:InterestWorkspaceView['phase']|'paused'|'signin'|'verifying';actorId:string|null;recoveryRef:string|null;recoveryDecisionId:string|null};
export function nativeDirectoryInterestEnabled(url:unknown,flag:unknown,revision:unknown):boolean;
export function createNativeDirectoryInterest(options:{session:NativeModerationSession;directoryId:string|null;apiBaseUrl:string;testApiOrigin:string;render:(view:NativeDirectoryInterestView)=>void;request?:typeof requestDirectoryInterest}):{
 snapshot():NativeDirectoryInterestView;verify():Promise<void>;read(requestId:string):Promise<void>;prepare(input:{requestId:string;confirmed:boolean}):boolean;prepareWithdraw(input:{requestId:string;decisionId:string;confirmed:boolean}):boolean;refreshConfirmed():Promise<void>;confirm():Promise<void>;cancel():void;pause():void;resume():void;dispose():void;
};
