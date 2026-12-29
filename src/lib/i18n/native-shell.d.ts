export type NativeSurface='home'|'shop'|'services'|'cart'|'account'|'product'|'provider'|'directory';
export function nativeInterfaceLocale(requested:unknown,surface:NativeSurface):{language:'en'|'hi';requestedLanguage:string;fallback:boolean};
export type NativeCartMessage='limit'|'maximum'|'added';
export function nativeShellCopy(language:unknown):{
 readonly tabs:Readonly<Record<'home'|'shop'|'services'|'cart'|'account',string>>;
 readonly language:string;readonly chooseLanguage:string;readonly fallback:string;
 readonly emptyCart:string;readonly clearCart:string;readonly cartMemory:string;
 readonly cartMessages:Readonly<Record<NativeCartMessage,string>>;
 readonly websiteFailed:string;readonly openingWebsite:string;readonly secureWebsite:string;readonly websiteRetryHint:string;
 readonly websiteHandoff:string;readonly retryWebsite:string;readonly stay:string;
};
