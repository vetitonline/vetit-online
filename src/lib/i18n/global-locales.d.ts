export const GLOBAL_LANGUAGE_CODES:readonly string[];
export function normalizeGlobalLanguageTag(value:unknown):string|null;
export function resolveMarketLocale(value:unknown,options?:{marketCode?:string;reviewedLanguages?:readonly string[];defaultLanguage?:string}):{
 marketCode:string;requestedLanguage:string;language:string;contentLanguage:string;formatLocale:string;
 direction:'ltr'|'rtl';requestedDirection:'ltr'|'rtl';fallback:boolean;supported:boolean;
};
