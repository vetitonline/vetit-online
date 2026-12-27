import type {APIRoute} from 'astro';
import {directoryPublicConfigured,invokeDirectoryContactSearch} from '../../../lib/services/directory-public-data';
import {handleDirectoryContactSearch} from '../../../lib/services/directory-public.server.js';
export const prerender=false;
export const GET:APIRoute=({request})=>handleDirectoryContactSearch(request,{enabled:directoryPublicConfigured(),invoke:invokeDirectoryContactSearch});
