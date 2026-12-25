type Section<T>={state:'available'|'restricted'|'unavailable';rows:T[];more:boolean};
type Shared={id:string;business_id:string;business_name:string|null};
export type InventoryStockRow=Shared & {product_variant_id:string;seller_sku:string|null;stock_location:string|null;quantity_on_hand:number;quantity_reserved:number;updated_at:string|null};
export type SellerOperationsData={apiVersion:1;dispatchAddress?:true;forwardActions:boolean;inventoryActions:boolean;initialStock?:import('./initial-stock.js').InitialStockSection;inventory:Section<InventoryStockRow>;fulfilments:Section<Shared & {order_id:string;status:string;created_at:string;carrier:string|null;tracking_reference:string|null;shipped_at:string|null;delivered_at:string|null;packing_list:import('./packing-list.js').PackingList}>};
export function normalizeSellerOperations(value:unknown):SellerOperationsData;
