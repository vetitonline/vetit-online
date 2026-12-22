import type { APIRoute } from 'astro';
import { createCatalogueAssistantHttpHandler } from '../../../lib/ai/catalogue-assistant-http.server.js';
export const prerender=false;
// Explicitly unavailable until an approved server-only provider and durable
// quota backend are configured. No public secret, provider or hosted DB access.
export const POST:APIRoute=createCatalogueAssistantHttpHandler();
