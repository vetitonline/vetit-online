import type {LanguagePreference} from './language-preference.js';
export const WEB_LANGUAGE_COOKIE:string;
export function readLanguageCookie(header:unknown):string|null;
export function webInterfaceLocale(cookieHeader:unknown,hindiAvailable?:boolean):{requestedLanguage:string;contentLanguage:'en'|'hi';direction:'ltr';fallback:boolean};
export function webText(language:unknown,en:string,hi:string):string;
export function readWebLanguage(options?:{doc?:Pick<Document,'cookie'>;storage?:Pick<Storage,'getItem'>}):LanguagePreference;
export function saveWebLanguage(value:unknown,options?:{doc?:Pick<Document,'cookie'>;storage?:Pick<Storage,'setItem'>;secure?:boolean}):{cookieSaved:boolean;storageSaved:boolean};
export function setWebLanguageOption(select:HTMLSelectElement,tag:unknown):void;
