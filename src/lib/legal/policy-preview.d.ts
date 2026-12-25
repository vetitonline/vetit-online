export type LegalPreviewId='privacy'|'terms'|'seller-terms'|'provider-terms'|'delivery'|'returns-refunds'|'appointments'|'animal-care'|'support'|'account-deletion';
export type LegalPreviewDocument=Readonly<{id:LegalPreviewId;title:string;status:'draft';paragraphs:readonly string[];review:readonly string[]}>;
export const LEGAL_PREVIEW_REVISION:string;
export const LEGAL_PREVIEW_NOTICE:string;
export const legalPreviewDocuments:readonly LegalPreviewDocument[];
export function legalPreviewEnabled(supabaseOrigin:unknown,flag:unknown):boolean;
export function nativeLegalPreviewEnabled(supabaseOrigin:unknown,flag:unknown,buildRevision:unknown):boolean;
export function getLegalPreviewDocument(id:unknown):LegalPreviewDocument|null;
export function legalPreviewPath(id:unknown):string|null;
