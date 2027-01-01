import type {SellerOperationsData} from './operations-contract.js';
export function requestSellerOperations(options:{baseUrl:string;accessToken?:string;expectedUserId:string;signal?:AbortSignal;fulfilmentQuery?:import('./fulfilment-queue.js').FulfilmentQuery|null;fetchImpl?:typeof fetch}):Promise<SellerOperationsData>;
