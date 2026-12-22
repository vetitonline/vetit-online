export const LANGUAGE_PREFERENCE_KEY:string;
export const languageOptions:readonly {code:string;label:string}[];
export type LanguagePreference={requestedLanguage:string;contentLanguage:'en'|'hi';fallback:boolean;requestedDirection:'ltr'|'rtl'};
export type LanguagePreferenceState=LanguagePreference&{persistence:'loading'|'saving'|'saved'|'session_only'};
export function languagePreference(value:unknown):LanguagePreference;
export function readBrowserLanguage(storage?:Pick<Storage,'getItem'>):LanguagePreference;
export function saveBrowserLanguage(value:unknown,storage?:Pick<Storage,'setItem'>):boolean;
export function createLanguagePreference(options:{storage:{getItem:(key:string)=>Promise<string|null>;setItem:(key:string,value:string)=>Promise<void>};render:(state:LanguagePreferenceState)=>void}):{restore():Promise<void>;choose(value:unknown):Promise<boolean>;dispose():void};
