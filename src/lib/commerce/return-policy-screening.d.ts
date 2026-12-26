export type ReturnCategorySignal='consumable'|'sensitive'|'ordinary_candidate'|'unclassified';
export type ReturnSafetyLane='problem_review'|'special_handling'|'sku_policy_review'|'policy_review';
export function returnSafetyEnabled(origin:unknown,flag:unknown):boolean;
export function nativeReturnSafetyEnabled(origin:unknown,flag:unknown,revision:unknown):boolean;
export function returnCategorySignal(slug:unknown):ReturnCategorySignal;
export function returnSafetyLane(slug:unknown,reason:unknown):{signal:ReturnCategorySignal;lane:ReturnSafetyLane};
export function returnSafetyCopy(language?:string):Record<ReturnCategorySignal|ReturnSafetyLane|'title'|'rights'|'pending'|'current',string>;
