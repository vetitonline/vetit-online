import type {NativeModerationSession} from './moderation-session.js';
import type {ReturnHistoryPage,requestReturnHistory} from '../../src/lib/buyer/return-history.js';
export type NativeReturnHistoryState={phase:'idle'|'loading'|'unavailable'}|{phase:'ready';page:ReturnHistoryPage};
export function createNativeReturnHistory(options:{session:NativeModerationSession;owner:string;apiBaseUrl:string;testApiOrigin:string;isCurrent:()=>boolean;render:(state:NativeReturnHistoryState)=>void;read?:typeof requestReturnHistory;timeoutMs?:number}):{
 newest:()=>Promise<void>;older:(page:ReturnHistoryPage)=>Promise<void>|undefined;orderFor:(requestId:string,page:ReturnHistoryPage)=>string|null;clear:()=>void;dispose:()=>void;
};
