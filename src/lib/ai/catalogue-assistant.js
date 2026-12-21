// Shared web and native contract. Suggestions do not change the cart or place orders.
import {normalizeGlobalLanguageTag} from '../i18n/global-locales.js';
import {parseCatalogParams} from '../marketplace/catalog-contract.js';
import {buildCatalogUrl,buildProductsUrl} from '../marketplace/catalog-client.js';

const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exact=(value,keys)=>object(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const slug=value=>typeof value==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)&&value.length<=120;
const sorts=['newest','price-asc','price-desc','name'];
const money=value=>value===null||Number.isSafeInteger(value)&&value>=0&&value<=10000000000;

export class CatalogueAssistantError extends Error {
  constructor(message,status=400){super(message);this.name='CatalogueAssistantError';this.status=status;}
}

// No customer profile, address, account history, attachment or diagnosis is accepted.
export function normalizeAssistantRequest(value){
  if(!exact(value,['query','language','consent'])||value.consent!==true||
    typeof value.query!=='string'||!normalizeGlobalLanguageTag(value.language))throw new CatalogueAssistantError('A product search, supported language and consent are required.');
  const query=value.query.trim();
  if(!query||query.length>240||/[\p{Cc}\p{Cf}]/u.test(query)||/@|https?:\/\//i.test(query))
    throw new CatalogueAssistantError('Enter a short product search without contact details or links.');
  return{query,language:normalizeGlobalLanguageTag(value.language)};
}

// Only existing public catalogue slugs are accepted. No model-generated IDs,
// prices for specific products, URLs, prose, diagnosis, booking or payment actions.
export function normalizeAssistantSuggestion(value,taxonomy){
  if(!exact(value,['intent','query','animal','category','minPriceMinor','maxPriceMinor','sort'])||
    !['catalogue','unsupported'].includes(value.intent)||typeof value.query!=='string'||
    value.query.length>100||!/^[\p{L}\p{M}\p{N} '\-]*$/u.test(value.query)||
    !(value.animal===null||slug(value.animal))||!(value.category===null||slug(value.category))||
    !money(value.minPriceMinor)||!money(value.maxPriceMinor)||!sorts.includes(value.sort))
    throw new CatalogueAssistantError('Invalid search suggestion.',503);
  if(value.intent==='unsupported'){
    if(value.query!==''||value.animal!==null||value.category!==null||value.minPriceMinor!==null||value.maxPriceMinor!==null||value.sort!=='newest')
      throw new CatalogueAssistantError('Invalid search suggestion.',503);
    return{intent:'unsupported',filters:null};
  }
  if(!(Array.isArray(taxonomy?.animals)&&Array.isArray(taxonomy?.categories)))throw new CatalogueAssistantError('Catalogue taxonomy unavailable.',503);
  const query=value.query.trim();
  if(!query&&value.animal===null&&value.category===null)throw new CatalogueAssistantError('Empty search suggestion.',503);
  const filters={query,animal:value.animal,category:value.category,
    minPriceRupees:value.minPriceMinor===null?null:value.minPriceMinor/100,
    maxPriceRupees:value.maxPriceMinor===null?null:value.maxPriceMinor/100,sort:value.sort};
  const params=new URLSearchParams(buildCatalogUrl(filters).split('?')[1]??'');
  const parsed=parseCatalogParams(params,taxonomy);
  if(parsed.invalid||(value.animal!==null&&!taxonomy.animals.some(row=>row.slug===value.animal))||
    (value.category!==null&&!taxonomy.categories.some(row=>row.slug===value.category))||
    parsed.minPrice!==value.minPriceMinor||parsed.maxPrice!==value.maxPriceMinor)
    throw new CatalogueAssistantError('Search suggestion is not supported by the current catalogue.',503);
  return{intent:'catalogue',filters};
}

// Web and both native apps apply the same reviewed filter contract only after
// the user accepts a suggestion. The existing catalogue remains authoritative.
export function assistantCatalogueDestination(suggestion,taxonomy,{baseUrl=''}={}){
  const result=normalizeAssistantSuggestion(suggestion,taxonomy);
  if(result.intent==='unsupported')return null;
  return{filters:result.filters,webPath:buildProductsUrl(result.filters),apiUrl:buildCatalogUrl(result.filters,baseUrl)};
}
