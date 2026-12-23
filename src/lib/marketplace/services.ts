import type { AstroCookies } from "astro";
import {createClient} from "@supabase/supabase-js";
import type {Database} from "../supabase/database.types";
import { getSupabasePublicConfig } from "../supabase/config";
import { matchServiceLocation, normalizeServiceSearch, serviceCategoryBranch, hasServiceLocationFilter, serviceSearchBounds } from "../services/service-search.js";

export type ServiceCategory = { slug: string; name: string; parentSlug: string | null; requiresProfessionalVerification: boolean; requiresLegalReview: boolean };
export type PublicService = {
  id: string; businessId: string; title: string; description: string; categorySlug: string | null; categoryName: string;
  mode: string | null; city: string | null; locality: string | null; pricePaise: number | null; durationMinutes: number | null;
  appointmentRequired: boolean | null; currencyCode: string; providerName: string; providerSlug: string | null; distanceKm: number | null;
};
export type ServicesResult = { state: "unconfigured" | "available" | "error"; services: PublicService[]; categories: ServiceCategory[]; truncated: boolean };
export type ServiceSearch = {
  category?: string; city?: string; locality?: string; postalCode?: string; countryCode?: string;
  latitude?: number | null; longitude?: number | null; radiusKm?: number | null; limit?: number;
};

const unavailable = (state: ServicesResult["state"], categories: ServiceCategory[] = []): ServicesResult => ({ state, services: [], categories, truncated: false });

/** Read public service categories and published, verified provider listings from the shared marketplace schema. */
export async function getPublicServices(_request: Request, _cookies: AstroCookies, filters: ServiceSearch = {}): Promise<ServicesResult> {
  const config=getSupabasePublicConfig();
  if (!config) return unavailable("unconfigured");
  try {
    const search = normalizeServiceSearch(filters);
    // Public, cacheable results must not depend on a caller's account.
    const supabase=createClient<Database>(config.url,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const [{ data: categoryRows, error: categoryError }, { data: market, error: marketError }] = await Promise.all([
      supabase.from("categories").select("id, slug, name, parent_id, moderation_status").in("kind", ["service", "both"]).eq("moderation_status", "active").order("sort_order"),
      supabase.from("markets").select("currency_code, market_status").eq("country_code", search.countryCode).maybeSingle(),
    ]);
    if (categoryError) throw categoryError;
    if (marketError) throw marketError;
    const categories: ServiceCategory[] = (categoryRows ?? []).map((row) => ({ slug: row.slug, name: row.name, parentSlug: categoryRows?.find((parent) => parent.id === row.parent_id)?.slug ?? null, requiresProfessionalVerification: false, requiresLegalReview: false }));
    if (!market || market.market_status !== "active") return unavailable("available", categories);
    const now = new Date().toISOString();
    const locationFiltered = hasServiceLocationFilter(search);
    // Restrict the database candidate window before the local exact-distance and
    // text checks; unfiltered discovery must still include services without a public site.
    const locationJoin = locationFiltered ? "provider_locations!inner" : "provider_locations";
    let query = supabase.from("listings").select(`
      id, business_id, title, description, created_at, category_id,
      categories!inner(id, slug, name, moderation_status),
      businesses!inner(id, display_name, is_active, archived_at, verification_status),
      listing_prices!inner(amount_minor, currency_code, market_code, status, valid_from, valid_to, product_variant_id),
      listing_markets!inner(market_code, availability_status, compliance_status),
      service_offerings!inner(duration_minutes, delivery_mode, appointment_required, provider_location_id, ${locationJoin}(city, locality, postal_code, country_code, latitude, longitude, is_public, is_active))
    ` as const).eq("kind", "service").eq("moderation_status", "published").is("archived_at", null)
      .eq("categories.moderation_status", "active").eq("businesses.is_active", true).is("businesses.archived_at", null)
      .eq("businesses.verification_status", "verified").eq("listing_prices.market_code", search.countryCode).eq("listing_prices.currency_code", market.currency_code)
      .eq("listing_prices.status", "active").is("listing_prices.product_variant_id", null).lte("listing_prices.valid_from", now)
      .or(`valid_to.is.null,valid_to.gt.${now}`, { referencedTable: "listing_prices" })
      .eq("listing_markets.market_code", search.countryCode).eq("listing_markets.availability_status", "available").eq("listing_markets.compliance_status", "approved")
      .order("created_at", { ascending: false }).order("id", { ascending: true })
      .order("valid_from", { referencedTable: "listing_prices", ascending: false })
      .order("created_at", { referencedTable: "listing_prices", ascending: false }).order("id", { referencedTable: "listing_prices", ascending: true })
      .limit(1000);
    if (locationFiltered) {
      query = query.eq("service_offerings.provider_locations.is_public", true)
        .eq("service_offerings.provider_locations.is_active", true)
        .eq("service_offerings.provider_locations.country_code", search.countryCode);
      // Common literal Latin-script city/area filters can narrow the database
      // window safely. Leave other scripts and wildcard-like input to the exact
      // application matcher rather than changing their text semantics.
      if (search.city && /^[A-Za-z0-9 -]+$/.test(search.city))
        query = query.ilike("service_offerings.provider_locations.city", `%${search.city}%`);
      if (search.locality && /^[A-Za-z0-9 -]+$/.test(search.locality))
        query = query.ilike("service_offerings.provider_locations.locality", `%${search.locality}%`);
      const bounds = serviceSearchBounds(search);
      if (bounds) {
        query = query.gte("service_offerings.provider_locations.latitude", bounds.minLatitude)
          .lte("service_offerings.provider_locations.latitude", bounds.maxLatitude);
        if (bounds.minLongitude !== null && bounds.maxLongitude !== null) {
          query = query.gte("service_offerings.provider_locations.longitude", bounds.minLongitude)
            .lte("service_offerings.provider_locations.longitude", bounds.maxLongitude);
        }
      }
    }
    const matching = search.category ? serviceCategoryBranch(categoryRows ?? [], search.category) : null;
    if (matching) {
      if (!matching.length) return unavailable("available", categories);
      query = query.in("category_id", matching);
    }
    const matchingCategories = matching ? new Set(matching) : null;
    const { data: rows, error } = await query;
    if (error) throw error;
    const businessIds = [...new Set((rows ?? []).map((row) => row.business_id))];
    if (!businessIds.length) return unavailable("available", categories);
    // A URL with one thousand UUIDs can exceed the proxy/API request limit.
    // Check the existing bounded candidate set in small batches, retaining the
    // same publication and verification constraints for every read.
    const publicProviders = new Set<string>();
    for (let start = 0; start < businessIds.length; start += 100) {
      const { data: providerProfiles, error: profileError } = await supabase.from("provider_profiles")
        .select("business_id")
        .in("business_id", businessIds.slice(start, start + 100))
        .eq("published_status", "published").eq("credential_verification_status", "verified");
      if (profileError) throw profileError;
      for (const profile of providerProfiles ?? []) publicProviders.add(profile.business_id);
    }
    const categoryNames = new Map(categories.map((item) => [item.slug, item.name]));
    const candidates = (rows ?? []).flatMap((row) => {
      if (!publicProviders.has(row.business_id)) return [];
      const category = Array.isArray(row.categories) ? row.categories[0] : row.categories;
      if (matchingCategories && (!category || !matchingCategories.has(category.id))) return [];
      const business = Array.isArray(row.businesses) ? row.businesses[0] : row.businesses;
      const price = Array.isArray(row.listing_prices) ? row.listing_prices[0] : row.listing_prices;
      const offering = Array.isArray(row.service_offerings) ? row.service_offerings[0] : row.service_offerings;
      if (!offering) return [];
      const location = (Array.isArray(offering.provider_locations) ? offering.provider_locations[0] : offering.provider_locations);
      const locationMatch = matchServiceLocation(location, search);
      if (!locationMatch.matches) return [];
      const city = location?.is_public === true && location.is_active === true && location.country_code === search.countryCode ? location.city : null;
      const locality = location?.is_public === true && location.is_active === true && location.country_code === search.countryCode ? location.locality : null;
      return [{ id: row.id, businessId: row.business_id, title: row.title, description: row.description ?? "", categorySlug: category?.slug ?? null,
        categoryName: categoryNames.get(category?.slug ?? "") ?? category?.name ?? "", mode: offering?.delivery_mode ?? null, city, locality,
        pricePaise: price?.amount_minor ?? null, durationMinutes: offering.duration_minutes ?? null,
        appointmentRequired: typeof offering.appointment_required === "boolean" ? offering.appointment_required : null, providerName: business?.display_name ?? "", providerSlug: row.business_id,
        currencyCode: price?.currency_code ?? market.currency_code, distanceKm: locationMatch.distanceKm }];
    });
    if (search.latitude !== null) candidates.sort((a, b) => (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY));
    const truncated = (rows?.length ?? 0) >= 1000 || candidates.length > search.limit;
    return { state: "available", services: candidates.slice(0, search.limit), categories, truncated };
  } catch (error) {
    console.error("[services] Could not load published service listings.", error instanceof Error ? error.message : "Unknown Supabase error");
    return unavailable("error");
  }
}
