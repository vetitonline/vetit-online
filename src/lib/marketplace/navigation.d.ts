export type MarketplaceDestinationKey='products'|'animals'|'services'|'appointments';
export function marketplaceDestinations(language?:string):{key:MarketplaceDestinationKey;title:string;description:string;href:string;image:string;art:string}[];
export function marketplaceNavigation(key:MarketplaceDestinationKey):{tab:'shop'|'services'|'account';path:null;clearFilters:boolean};
export function isNativeAccountLink(value:unknown):boolean;
