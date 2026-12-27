import type {NativeModerationSession} from './moderation-session.js';
import type {DirectoryClaimView} from '../../src/lib/services/directory-claim-workspace.js';
import type {requestDirectoryClaim} from '../../src/lib/services/directory-claims-client.js';
export type NativeDirectoryClaimView=Omit<DirectoryClaimView,'phase'>&{phase:DirectoryClaimView['phase']|'paused'|'signin'};
export function nativeDirectoryClaimsEnabled(url:unknown,flag:unknown,revision:unknown):boolean;
export function createNativeDirectoryClaim(options:{session:NativeModerationSession;actorId:string;businessId:string;apiBaseUrl:string;testApiOrigin:string;render:(view:NativeDirectoryClaimView)=>void;request?:typeof requestDirectoryClaim}):{
 snapshot():NativeDirectoryClaimView;read(claimId:string):Promise<void>;prepare(claimId:string):boolean;confirm():Promise<void>;cancel():void;reset():boolean;pause():void;resume():void;dispose():void;
};
