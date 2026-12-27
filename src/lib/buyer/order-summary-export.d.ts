import type {OrderDetail} from './orders-client.js';
export type OrderSummaryExport={readonly filename:string;readonly text:string};
export function buildOrderSummaryExport(detail:OrderDetail,language?:string):OrderSummaryExport|null;
export function orderSummaryExportCopy(language?:string):Record<'heading'|'notInvoice'|'reference'|'action'|'share'|'notice'|'unavailable',string>;
export function authorizeOrderSummaryExport(options:{summary:OrderSummaryExport;actorId:string;getIdentity:(signal:AbortSignal)=>Promise<{userId:string}>;isCurrent:()=>boolean;emit:(summary:OrderSummaryExport)=>unknown;timeoutMs?:number}):Promise<boolean>;
export function downloadOrderSummary(summary:OrderSummaryExport,options?:{document?:Document;urlApi?:typeof URL;schedule?:typeof setTimeout}):void;
