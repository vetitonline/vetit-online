import type {ReporterCorrectionCommand,AdminCorrectionCommand,CorrectionReceipt,CorrectionQueue} from './directory-corrections.js';
type Command=ReporterCorrectionCommand|AdminCorrectionCommand;
type WithoutActor<C> = C extends {expectedActor:string}?Omit<C,'expectedActor'>:never;
export type CorrectionWorkspaceView={phase:'idle'|'loading'|'ready'|'review'|'saving'|'uncertain'|'confirmed'|'error';receipt:CorrectionReceipt|null;queue:CorrectionQueue|null;command:Command|null;message:string|null};
export function createDirectoryCorrectionWorkspace(options:{mode:'reporter'|'admin';actorId:string;request:(command:Command,signal:AbortSignal)=>Promise<CorrectionReceipt|CorrectionQueue>;render?:(state:CorrectionWorkspaceView)=>void}):{snapshot():CorrectionWorkspaceView;read(requestId:string):Promise<void>;page(next?:boolean):Promise<void>;prepare(input:WithoutActor<Command>):boolean;confirm():Promise<void>;cancel():void;reset():boolean;dispose():void};
