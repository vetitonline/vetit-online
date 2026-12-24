import type {ActivationCommand,ActivationData,ActivationView} from './provider-activation.js';
export function requestProviderActivation(options:{apiBaseUrl:string;testApiOrigin:string;accessToken:string;expectedUserId:string;view?:ActivationView;command?:ActivationCommand;signal?:AbortSignal;fetchImpl?:typeof fetch}):Promise<ActivationData>;
