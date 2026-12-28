import type {ProviderInterestCommand,AdminInterestCommand,InterestReceipt,InterestQueue} from './directory-interest.js';
type Command=ProviderInterestCommand|AdminInterestCommand;
type WithoutActor<C> = C extends {expectedActor:string}?Omit<C,'expectedActor'>:never;
export type InterestWorkspaceView={phase:'idle'|'loading'|'ready'|'review'|'saving'|'uncertain'|'confirmed'|'error';receipt:InterestReceipt|null;queue:InterestQueue|null;command:Command|null;message:string|null};
export function createDirectoryInterestWorkspace(options:{mode:'provider'|'admin';actorId:string;request:(command:Command,signal:AbortSignal)=>Promise<InterestReceipt|InterestQueue>;render?:(state:InterestWorkspaceView)=>void}):{snapshot():InterestWorkspaceView;read(requestId:string):Promise<void>;page(next?:boolean):Promise<void>;prepare(input:WithoutActor<Command>):boolean;confirm():Promise<void>;cancel():void;reset():boolean;dispose():void};
