import type {ReturnReason,ReturnInspectionDisposition} from './return-intake.js';
export type ReturnEvidenceScope={orderId:string;orderItemId:string;requestId:string};
export type ReturnEvidenceSnapshot=ReturnEvidenceScope&{reportedReason:ReturnReason;quantityReceived:number;inspectedAt:string;inspectionReference:string;inspectionPolicyReference:string;inspectionDisposition:ReturnInspectionDisposition;decisionPolicyReference:string};
export type ReturnEvidenceOutcome='claim_corroborated'|'manual_review';
export type ReturnEvidenceWorkspace=ReturnEvidenceSnapshot&({state:'pending';mayReview:boolean}|{state:'recorded';evidenceId:string;outcome:ReturnEvidenceOutcome;reviewedAt:string});
export type ReturnEvidenceReadArgs={p_order:string;p_item:string;p_request:string};
export type ReturnEvidenceWriteArgs=ReturnEvidenceReadArgs&{p_expected_actor:string;p_reason:ReturnReason;p_quantity:number;p_inspected_at:string;p_inspection_reference:string;p_inspection_policy:string;p_inspection_disposition:ReturnInspectionDisposition;p_decision_policy:string;p_outcome:ReturnEvidenceOutcome;p_confirmed:true};
type StaffAuth={state:string;user?:{id:string;is_anonymous?:boolean;app_metadata?:Record<string,unknown>}};
type EvidenceResponse={status:number;state:string;workspace?:ReturnEvidenceWorkspace;redirectHref?:string};
type RpcResult={data:unknown;error?:unknown};
export function allowTestReturnEvidence(origin:unknown,intake:unknown,decisions:unknown,progress:unknown,safety:unknown,evidence:unknown):boolean;
export function canReviewReturnEvidence(auth:StaffAuth):boolean;
export function canCorroborateReturnEvidence(v:Pick<ReturnEvidenceSnapshot,'reportedReason'|'inspectionDisposition'|'inspectionPolicyReference'>):boolean;
export function returnEvidenceQuery(params:URLSearchParams):ReturnEvidenceReadArgs;
export function returnEvidenceHref(row:ReturnEvidenceScope):string;
export function normalizeReturnEvidence(v:unknown,args:ReturnEvidenceReadArgs):ReturnEvidenceWorkspace;
export function returnEvidencePage(request:Request,auth:StaffAuth,enabled:boolean,readBody:(r:Request,max:number)=>Promise<string>,
 invoke:(...args:['read',ReturnEvidenceReadArgs]|['write',ReturnEvidenceWriteArgs])=>Promise<RpcResult>):Promise<EvidenceResponse>;
