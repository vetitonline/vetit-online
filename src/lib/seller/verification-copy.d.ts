export function sellerVerificationCopy(language?:string):Record<'pending'|'verified'|'rejected'|'suspended'|'unknown',string>;
export function sellerVerificationLabel(status:unknown,language?:string):string;

export function sellerVerificationContactCopy(language?:string):Record<'guidance'|'missing'|'edit'|'editWebsite'|'websiteHelp'|'add'|'review'|'confirm'|'invalid'|'confirmation'|'saved'|'cancel',string>;
