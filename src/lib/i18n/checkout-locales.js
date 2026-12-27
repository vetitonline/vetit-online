// Active customer copy is per surface, never derived from translation drafts.
// A legal disclosure has its own immutable released language and digest.
import {INDIAN_LANGUAGE_CODES} from './locales.js';
import {resolveMarketLocale} from './global-locales.js';
export const CHECKOUT_LANGUAGE_CODES=INDIAN_LANGUAGE_CODES;
const enabled=Object.freeze(['en','hi']);
export const CHECKOUT_UI_LANGUAGES=Object.freeze({recovery:enabled,consent:enabled,admission:enabled,preparation:enabled});
export function resolveCheckoutUiLocale(requested,surface){
 if(!Object.hasOwn(CHECKOUT_UI_LANGUAGES,surface))throw Error('Unknown checkout translation surface');
 return resolveMarketLocale(requested,{marketCode:'IN',reviewedLanguages:CHECKOUT_UI_LANGUAGES[surface]});
}
