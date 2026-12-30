export function sellerVerificationCopy(language?:string):Record<'pending'|'verified'|'rejected'|'suspended'|'unknown',string>;
export function sellerVerificationLabel(status:unknown,language?:string):string;
