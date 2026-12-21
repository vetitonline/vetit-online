import type {NativeModerationSession} from './moderation-session.js';
type Section<T>={state:'available'|'restricted'|'unavailable';rows:T[];more:boolean};
type Shared={id:string;business_id:string;business_name:string|null};
export type SellerOperationsData={apiVersion:1;inventory:Section<Shared & {product_variant_id:string;seller_sku:string|null;stock_location:string|null;quantity_on_hand:number;quantity_reserved:number}>;fulfilments:Section<Shared & {order_id:string;status:string;created_at:string;carrier:string|null;tracking_reference:string|null;shipped_at:string|null;delivered_at:string|null}>};
export type SellerOperationsState={phase:'idle'|'loading'|'signin'|'error'}|{phase:'ready';data:SellerOperationsData};
export function createNativeSellerOperations(options:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;render:(state:SellerOperationsState)=>void}):{load():Promise<void>;clear():void;dispose():void};
