import type { APIRoute } from 'astro';
import { authenticateApiRequest } from '../../../lib/supabase/api-auth';
import { allowTestFulfilmentActions } from '../../../lib/seller/fulfilment-actions.js';
import {allowTestDispatchAddress} from '../../../lib/seller/dispatch-address.js';
import {allowTestInitialStock} from '../../../lib/seller/initial-stock.js';
import {allowTestInventoryActions} from '../../../lib/seller/inventory-actions.js';
import { sellerOperationsResponse } from '../../../lib/seller/operations-api.js';

export const prerender = false;
export const GET: APIRoute = async ({request,cookies}) => {
 const auth = await authenticateApiRequest(request,cookies);
 return sellerOperationsResponse(request,auth,allowTestFulfilmentActions(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_FULFILMENT_ACTIONS),undefined,allowTestInventoryActions(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_INVENTORY_ACTIONS),allowTestInitialStock(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_INITIAL_STOCK_ACTIONS),allowTestDispatchAddress(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_DISPATCH_ADDRESS));
};
