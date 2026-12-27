import type {DirectoryContactPage} from './directory-public.js';
export function requestDirectoryContacts(input:{filters:unknown;apiBaseUrl?:string;testApiOrigin?:string;signal?:AbortSignal;fetchImpl?:typeof fetch}):Promise<DirectoryContactPage>;
