import type {DirectoryClaimCommand,DirectoryClaimReceipt} from './directory-claims.js';
type Phase='idle'|'loading'|'ready'|'review'|'saving'|'confirmed'|'uncertain'|'error';
export type DirectoryClaimView={phase:Phase;receipt:DirectoryClaimReceipt|null;command:DirectoryClaimCommand|null;message:string|null};
export function createDirectoryClaimWorkspace(options:{mode:'admin'|'owner';actorId:string;request:(command:DirectoryClaimCommand,signal:AbortSignal)=>Promise<DirectoryClaimReceipt>;render?:(view:DirectoryClaimView)=>void}):{snapshot:()=>DirectoryClaimView;read:(input:Record<string,unknown>)=>Promise<void>;prepare:(input:Record<string,unknown>)=>boolean;confirm:()=>Promise<void>;cancel:()=>void;reset:()=>boolean;dispose:()=>void};
