export const SPECIES:readonly ['dogs','cats','fish','livestock','other_pets'];
export const TOPICS:readonly ['experiences','products','veterinary_services','care','local_community'];
export const REASONS:readonly ['privacy','medical_claim','harassment','spam','animal_welfare','other'];
export const RELATIONSHIPS:readonly ['member','seller_provider'];
export const STATUSES:readonly ['pending','published','rejected','hidden','withdrawn'];
export type Species=typeof SPECIES[number];export type Topic=typeof TOPICS[number];export type Reason=typeof REASONS[number];export type Relationship=typeof RELATIONSHIPS[number];export type Status=typeof STATUSES[number];
export type CommunityQuery={view:'feed'|'thread'|'mine'|'admin'|'blocked';species:Species|'all';topic:Topic|'all';thread:string|null;beforeAt:string|null;beforeId:string|null};
export type CommunityCommand=
 {action:'submit';clientRequestId:string;parentId:string|null;species:Species;topic:Topic;title:string|null;body:string;relationship:Relationship;guidelinesAccepted:true}|
 {action:'block';entryId:string}|{action:'unblock';blockId:string}|
 {action:'report';entryId:string;reason:Reason}|{action:'withdraw';entryId:string;expectedRevision:number}|
 {action:'moderate';entryId:string;expectedRevision:number;expectedReports:number;decision:'approve'|'reject'|'hide'|'dismiss_reports';reason:Reason|'suitable'|'report_reviewed'};
export type Entry={id:string;parentId:string|null;species:Species;topic:Topic;title:string|null;body:string;relationship:Relationship;status:Status;revision:number;createdAt:string;sortAt:string;own:boolean;openReports?:number;reportReasons?:Reason[]};
export type CommunityBlock={id:string;createdAt:string;title:string|null};
export type CommunityPage={view:CommunityQuery['view'];root:Entry|null;rows:Entry[];blocks?:CommunityBlock[];more:boolean};
export type CommunityReceipt={state:'blocked'|'already_blocked';entryId:string;blockId:string}|{state:'unblocked';blockId:string}|{state:'submitted'|'already_submitted'|'reported'|'already_reported'|'withdrawn'|'moderated';entryId:string;revision:number;status:Status};
export const GUIDELINES:string;export const LABELS:Record<string,string>;
export function communityEnabled(origin:unknown,flag:unknown):boolean;
export function nativeCommunityEnabled(origin:unknown,flag:unknown,revision:unknown):boolean;
export function safeCommunityText(v:unknown,min:number,max:number):v is string;
export function communityQuery(input?:unknown):CommunityQuery;
export function communityCommand(input:unknown):CommunityCommand;
export function normalizeCommunityPage(v:unknown,q:CommunityQuery,actor:string):CommunityPage;
export function normalizeCommunityReceipt(v:unknown,c:CommunityCommand,actor:string):CommunityReceipt;
export function communityForm(params:URLSearchParams):{actor:string;command:CommunityCommand};
export function queryString(q:Partial<CommunityQuery>):string;
export function nextCommunityQuery(q:CommunityQuery,p:CommunityPage):CommunityQuery|null;
export function failureStatus(state:unknown):number;
export function createCommunityClient(o:{session:import('../../../mobile/src/moderation-session.js').NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;fetchImpl?:typeof fetch}):{read(q:Partial<CommunityQuery>,signal?:AbortSignal):Promise<CommunityPage>;command(c:CommunityCommand,signal?:AbortSignal):Promise<CommunityReceipt>};
