import type {CatalogApiResponse,CatalogRequestFilters} from '../marketplace/catalog-client.js';
export type AssistantDestination={filters:CatalogRequestFilters;webPath:string;apiUrl:string};
type Input={query:string;language:string;consent:boolean};
type Identity={userId:string;accessToken?:string};
export type AssistantPreviewState={phase:'idle'|'loading'|'invalid'|'preview'|'signin'|'unsupported'|'unavailable';destination:AssistantDestination|null};
export const assistantMessages:Record<AssistantPreviewState['phase'],string>;
export const assistantLanguages:readonly {code:string;label:string}[];
export function assistantPreviewLines(destination:AssistantDestination,taxonomy:CatalogApiResponse['taxonomy']):string[];
export function createAssistantPreview(options:{getIdentity:(signal:AbortSignal)=>Promise<Identity>;read:(input:Input,options:{identity:Identity;signal:AbortSignal})=>Promise<{state:string;destination:AssistantDestination|null}>;render:(state:AssistantPreviewState)=>void;onApply:(destination:AssistantDestination)=>void;timeoutMs?:number}):{submit:(input:Input)=>Promise<void>;apply:()=>Promise<void>;clear:()=>void;dispose:()=>void};
