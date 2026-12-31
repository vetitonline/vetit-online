import type {ReturnQueueStage} from './return-intake.js';
export type WorkloadStage=Exclude<ReturnQueueStage,'all'>;
export const returnWorkloadStages:readonly WorkloadStage[];
export type ReturnWorkload={state:'available';total:number;stages:{stage:WorkloadStage;count:number;ownCount:number;oldestRequestedAt:string|null}[]};
export function allowTestReturnWorkload(origin:unknown,intake:unknown,decisions:unknown,progress:unknown,safety:unknown,workload:unknown):boolean;
export function normalizeReturnWorkload(v:unknown):ReturnWorkload;
