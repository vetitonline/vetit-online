import type {APIRoute} from 'astro';
import {directoryPrivacyEmail,handleDirectoryPrivacyContact} from '../../../lib/services/directory-privacy.js';
export const prerender=false;
export const GET:APIRoute=({request})=>handleDirectoryPrivacyContact(request,directoryPrivacyEmail(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_DIRECTORY_PRIVACY_CONTACT,import.meta.env.VETIT_DIRECTORY_PRIVACY_EMAIL));
