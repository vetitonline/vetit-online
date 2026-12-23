import type {NativeModerationSession} from './moderation-session.js';
import type {SellerOnboardingDetails,SellerOnboardingStatus,SellerOnboardingReceipt} from '../../src/lib/seller/onboarding.js';
export type SellerOnboardingView={phase:'idle'|'loading'|'ready'|'review'|'saving'|'signin'|'paused'|'error'|'uncertain';data:SellerOnboardingStatus|null;review:SellerOnboardingDetails|null;receipt:SellerOnboardingReceipt|null;message:string|null};
export function createNativeSellerOnboarding(options:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;render:(state:SellerOnboardingView)=>void;timeoutMs?:number;request?:Function}):{load():Promise<void>;prepare(details:SellerOnboardingDetails):boolean;confirm():Promise<void>;cancel():void;clear():void;dispose():void};
