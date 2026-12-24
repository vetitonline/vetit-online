export type PackingItem={id:string;orderItemId:string;title:string;sku:string|null;variantId:string|null;quantity:number};
export type PackingList={state:'available'|'unallocated'|'unavailable';items:PackingItem[]};
export type ReviewedShipment={id:string;business_id:string;order_id:string;status:string;carrier:string|null;tracking_reference:string|null;packing_list:PackingList};
export function normalizePackingList(value:unknown):PackingList;
export function samePackingList(a:unknown,b:unknown):boolean;
export function sameShipmentPacking(reviewed:ReviewedShipment,current:ReviewedShipment|null|undefined):boolean;
export function reviewedShipment(data:unknown,reviewed:ReviewedShipment):ReviewedShipment|null;
export function verifiedShipmentOutcome(data:unknown,reviewed:ReviewedShipment,command:{nextStatus:string;carrier?:string|null;trackingReference?:string|null}):boolean;
