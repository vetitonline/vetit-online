type Base={expectedActor:string;claimId:string};
export type DirectoryOwnerCommand=Base&({action:'read';businessId:string}|{action:'accept';businessId:string;confirmed:true});
export type DirectoryAdminCommand=Base&({action:'read'}|{action:'offer';intakeId:string;businessId:string;claimantId:string;confirmed:true}|{action:'decide';decisionId:string;outcome:'associated'|'rejected';reason:'ownership-confirmed'|'ownership-not-established'|'duplicate-or-conflict'|'withdrawn'|'account-ineligible';evidenceRef:string;ownershipChecked:boolean;identityChecked:boolean;conflictsChecked:boolean;confirmed:true});
export type DirectoryClaimCommand=DirectoryOwnerCommand|DirectoryAdminCommand;
export type DirectoryClaimReceipt={scope:'private-claim-coordination';claimId:string;businessId:string;status:'offered'|'expired'|'awaiting-review'|'associated'|'rejected';expiresAt:string;acceptedAt:string|null;decidedAt:string|null;published:false;providerVerified:false;bookingEnabled:false;feesActivated:false};
export function normalizeDirectoryClaimCommand(mode:'owner',input:unknown):DirectoryOwnerCommand;
export function normalizeDirectoryClaimCommand(mode:'admin',input:unknown):DirectoryAdminCommand;
export function normalizeDirectoryClaimCommand(mode:'owner'|'admin',input:unknown):DirectoryClaimCommand;
export function projectDirectoryClaimReceipt(value:unknown,command:DirectoryClaimCommand):DirectoryClaimReceipt;
