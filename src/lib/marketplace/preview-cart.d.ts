import type { FeaturedProduct, ProductVariant } from './catalog-types.js';
export type PreviewCartLine = {product: FeaturedProduct; quantity: number; variant?: ProductVariant};
export function canAddPreviewProduct(product: FeaturedProduct, variantId?: string): boolean;
export function changePreviewCart(lines: PreviewCartLine[], action: ({action:'add';product:FeaturedProduct}|{action:'quantity';id:string;quantity:number}|{action:'remove';id:string}) & {variantId?: string}): PreviewCartLine[];
export function previewCartSubtotal(lines: PreviewCartLine[]): number | null;
