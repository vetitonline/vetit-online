import type {NativeModerationSession} from './moderation-session.js';
import type {FulfilmentQuery} from '../../src/lib/seller/fulfilment-queue.js';
import type {SellerOperationsData,InventoryStockRow} from '../../src/lib/seller/operations-contract.js';
export type {SellerOperationsData} from '../../src/lib/seller/operations-contract.js';
export type SellerOperationsState={phase:'idle'|'loading'|'signin'|'error'|'updating'|'uncertain'|'refresh_required'}|{phase:'ready';data:SellerOperationsData;fulfilmentQuery?:FulfilmentQuery|null};
export function createNativeSellerOperations(options:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;render:(state:SellerOperationsState)=>void}):{load(query?:FulfilmentQuery|null):Promise<void>;advance(input:{fulfilmentId:string;expectedStatus:string;carrier?:string;trackingReference?:string}):Promise<void>;adjustStock(input:{reviewedRow:InventoryStockRow;quantityOnHand:number}):Promise<void>;initializeStock(input:{candidate:import('../../src/lib/seller/initial-stock.js').InitialStockCandidate;quantityOnHand:number}):Promise<void>;clear():void;dispose():void};
