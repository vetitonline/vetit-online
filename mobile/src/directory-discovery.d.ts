import type {DirectoryContactPage,DirectoryContactQuery} from '../../src/lib/services/directory-public.js';
import type {requestDirectoryPrivacyContact} from '../../src/lib/services/directory-privacy.js';
import type {requestDirectoryContacts} from '../../src/lib/services/directory-public-client.js';
export type NativeDirectoryView={phase:'idle'|'loading'|'checking-contact'|'ready'|'error'|'paused'|'checking-privacy'|'privacy';query:DirectoryContactQuery|null;page:DirectoryContactPage|null;message:string|null;privacyEmail?:string|null;privacyReference?:string|null;privacyBusiness?:string|null};
export function nativeDirectoryPublicEnabled(url:unknown,flag:unknown,revision:unknown):boolean;
export function createNativeDirectoryDiscovery(options:{apiBaseUrl:string;testApiOrigin:string;render:(view:NativeDirectoryView)=>void;open:(url:string)=>Promise<unknown>;request?:typeof requestDirectoryContacts;requestPrivacy?:typeof requestDirectoryPrivacyContact}):{
 snapshot():NativeDirectoryView;search(input:unknown):Promise<void>;next():Promise<void>;openContact(id:string,field:'businessPhone'|'website'):Promise<void>;privacyContact(id?:string|null):Promise<void>;openPrivacyEmail():Promise<void>;clear():void;pause():void;resume():void;dispose():void;
};
