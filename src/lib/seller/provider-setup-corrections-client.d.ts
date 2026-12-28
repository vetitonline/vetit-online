import type {CorrectionTarget,SetupCorrectionCommand,SetupCorrectionSnapshot} from './provider-setup-corrections.js';
type Common={expectedUserId:string;apiBaseUrl?:string;testApiOrigin?:string;accessToken?:string;signal?:AbortSignal;fetchImpl?:typeof fetch};
export function requestProviderSetupCorrection(options:Common&({target:CorrectionTarget;command?:never}|{command:SetupCorrectionCommand;target?:never})):Promise<SetupCorrectionSnapshot>;
