import type {ServiceSearchResponse} from '../../src/lib/services/service-client.js';
import type {ServiceSearch} from '../../src/lib/services/service-search.js';
export const SERVICE_RADII:readonly number[];
export type ServiceDiscoveryState={loading:boolean;data:ServiceSearchResponse|null;error:string|null;nearby:boolean;radiusKm:number|null;stage:'idle'|'permission'|'locating'|'search'|'ready'|'denied'|'error'};
export function createServiceDiscovery(options:{
 baseUrl:string;requestPermission:()=>Promise<{granted:boolean}>;getPosition:()=>Promise<{coords:{latitude:number;longitude:number}}>;
 render:(state:ServiceDiscoveryState)=>void;read?:typeof import('../../src/lib/services/service-client.js').requestServices;timeoutMs?:number;
}):{manual:(filters:ServiceSearch)=>Promise<void>;nearby:(category:string,radius:number)=>Promise<void>;clear:()=>void;dispose:()=>void};
