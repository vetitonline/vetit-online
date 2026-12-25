export type CancellationDisposition='refer_for_validation'|'support_review';
export type CancellationReview={disposition:CancellationDisposition;reviewedAt:string};
export const cancellationDispositions:CancellationDisposition[];
export type CancellationReason='changed_mind'|'incorrect_order'|'delivery_concern'|'other';
export type CancellationState={state:'unavailable'}|{state:'eligible'|'not_eligible';orderId:string}|{state:'requested';orderId:string;requestId:string;reason:CancellationReason;requestedAt:string;review?:CancellationReview};
export type CancellationUIState={phase:'submitting'|'uncertain'}|{phase:'requested';value:Extract<CancellationState,{state:'requested'}>};
export const cancellationReasons:CancellationReason[];
export function allowTestCancellationIntake(url:unknown,flag:unknown):boolean;
export function normalizeCancellation(value:unknown,id:string):CancellationState;
export function normalizeCancellationQueue(value:unknown):{rows:{requestId:string;orderId:string;reason:CancellationReason;requestedAt:string;orderStatus:string;eligibleNow:boolean;review?:CancellationReview}[];more:boolean};
export function cancellationResponse(request:Request,auth:{state:'authenticated';user:{id:string}}|{state:'unavailable'|'unauthenticated'},enabled:boolean,invoke:(args:{p_order_id:string;p_reason?:string},submit:boolean)=>Promise<{data:unknown;error:unknown}>):Promise<Response>;
export function requestBuyerCancellation(opts:{baseUrl:string;expectedUserId:string;orderId:string;reason?:CancellationReason;accessToken?:string;signal?:AbortSignal;fetchImpl?:typeof fetch}):Promise<CancellationState>;
export function createCancellationIntake(opts:{orderId:string;baseUrl:string;getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;render:(state:CancellationUIState)=>void;request?:typeof requestBuyerCancellation;timeoutMs?:number}):{submit(reason:CancellationReason):Promise<void>;dispose():void};
export function cancellationCopy(language:string):{title:string;intro:string;choose:string;submit:string;confirm:string;requested:string;validation:string;support:string;unavailable:string;notEligible:string;uncertain:string;submitting:string;reasons:Record<CancellationReason,string>};

export function normalizeCancellationReview(value:unknown):CancellationReview;
export function cancellationRequestMessage(value:CancellationState,language:string):string;
export function reviewCancellationForm(request:Request,auth:{state:'authenticated';user:{id:string;app_metadata?:Record<string,unknown>}}|{state:'unavailable'|'unauthenticated'},enabled:boolean,readBody:(request:Request,maxBytes:number)=>Promise<string>,invoke:(args:{p_order_id:string;p_request_id:string;p_disposition:CancellationDisposition})=>Promise<{data:unknown;error:unknown}>):Promise<{status:number;state:string}>;
