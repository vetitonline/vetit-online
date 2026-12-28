import type {ReporterCorrectionCommand,AdminCorrectionCommand,CorrectionReceipt,CorrectionQueue} from './directory-corrections.js';
type Common={signal?:AbortSignal;fetchImpl?:typeof fetch};
export function requestDirectoryCorrection(input:Common&{mode:'admin';command:Extract<AdminCorrectionCommand,{action:'queue'}>;apiBaseUrl?:never;testApiOrigin?:never;accessToken?:never}):Promise<CorrectionQueue>;
export function requestDirectoryCorrection(input:Common&({mode:'admin';command:Exclude<AdminCorrectionCommand,{action:'queue'}>;apiBaseUrl?:never;testApiOrigin?:never;accessToken?:never}|{mode?:'reporter';command:ReporterCorrectionCommand;apiBaseUrl?:string;testApiOrigin?:string;accessToken?:string})):Promise<CorrectionReceipt>;
