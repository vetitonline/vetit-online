export type ServiceSearch = {
  category?: string; city?: string; locality?: string; postalCode?: string; countryCode?: string;
  latitude?: number | null; longitude?: number | null; radiusKm?: number | null; limit?: number;
};
export class ServiceSearchError extends Error {}
export function normalizeServiceSearch(input?: URLSearchParams | ServiceSearch | Record<string, unknown>): Required<ServiceSearch>;
export function approximateServiceLocation(latitude:number,longitude:number,radiusKm:number):{latitude:number;longitude:number;radiusKm:number};
export function haversineDistanceKm(latitudeA: number, longitudeA: number, latitudeB: number, longitudeB: number): number;
export function normalizePostalCode(value: unknown): string;
export function matchServiceLocation(location: Record<string, unknown> | null, search: Required<ServiceSearch>): { matches: boolean; distanceKm: number | null };

export function serviceCategoryBranch(rows: ReadonlyArray<{id:string;slug:string;parent_id:string|null}>, selectedSlug:string): string[];
export function serviceCategoryOptions<T extends {slug:string;name:string;parentSlug:string|null}>(categories:ReadonlyArray<T>): Array<T & {label:string}>;
export function hasServiceLocationFilter(search:Required<ServiceSearch>):boolean;
export function serviceSearchBounds(search:Required<ServiceSearch>):{minLatitude:number;maxLatitude:number;minLongitude:number|null;maxLongitude:number|null}|null;
export function serviceCoverageNotice(truncated:boolean,resultCount:number):string|null;
export function serviceEmptyNotice(options?:{truncated?:boolean;filtered?:boolean;nearby?:boolean}):{title:string;message:string};
