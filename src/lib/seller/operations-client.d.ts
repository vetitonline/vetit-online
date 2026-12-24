import type {SellerOperationsData} from './operations-contract.js';
export function requestSellerOperations(options:{baseUrl:string;accessToken?:string;expectedUserId:string;signal?:AbortSignal;fetchImpl?:typeof fetch}):Promise<SellerOperationsData>;
