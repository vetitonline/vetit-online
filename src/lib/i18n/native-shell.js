// Surface-level fallback: the marketplace browse and service results still have
// incomplete Hindi copy. Keep those screens English rather than blending labels.
// This never changes navigation, authentication, market, or currency.
import {languagePreference} from './language-preference.js';
const hindiSurfaces=new Set(['account','cart','directory']);
export function nativeInterfaceLocale(requested,surface){
 const choice=languagePreference(requested);
 const language=hindiSurfaces.has(surface)?choice.contentLanguage:'en';
 return {language,requestedLanguage:choice.requestedLanguage,fallback:choice.fallback||language!==choice.contentLanguage};
}
const copy=Object.freeze({
 en:Object.freeze({
  tabs:Object.freeze({home:'Home',shop:'Shop',services:'Services',cart:'Cart',account:'Account'}),
  language:'Language',chooseLanguage:'Choose language preference',fallback:'English is shown on this screen until its translation is available.',
  emptyCart:'Your cart is empty',clearCart:'Clear preview cart',cartMemory:'This basket stays in memory while the app is open.',
  cartMessages:Object.freeze({limit:'The preview cart supports up to 50 selections.',maximum:'Maximum quantity is 99.',added:'Product added to the local preview cart.'}),
  websiteFailed:'Website could not be opened',openingWebsite:'Opening Vetit Online…',secureWebsite:'Account pages require a secure HTTPS Test website.',
  websiteRetryHint:'Check that a browser is available, then retry. Your catalogue filters and local preview cart are unchanged. Browser sign-in is separate from the app.',
  websiteHandoff:'Your browser may ask you to sign in separately.',retryWebsite:'Retry opening website',stay:'Stay in app',
 }),
 hi:Object.freeze({
  tabs:Object.freeze({home:'होम',shop:'दुकान',services:'सेवाएँ',cart:'कार्ट',account:'खाता'}),
  language:'भाषा',chooseLanguage:'पसंदीदा भाषा चुनें',fallback:'इस पृष्ठ का अनुवाद उपलब्ध होने तक अंग्रेज़ी दिखेगी।',
  emptyCart:'आपकी कार्ट खाली है',clearCart:'स्थानीय कार्ट खाली करें',cartMemory:'यह कार्ट केवल ऐप खुला रहने तक रहती है।',
  cartMessages:Object.freeze({limit:'कार्ट में अधिकतम 50 चयन रख सकते हैं।',maximum:'अधिकतम मात्रा 99 है।',added:'उत्पाद स्थानीय कार्ट में जोड़ा गया।'}),
  websiteFailed:'वेबसाइट नहीं खुल सकी',openingWebsite:'Vetit Online खोल रहे हैं…',secureWebsite:'खाते के पृष्ठों के लिए सुरक्षित HTTPS टेस्ट वेबसाइट आवश्यक है।',
  websiteRetryHint:'ब्राउज़र की उपलब्धता जाँचें और फिर प्रयास करें। आपके फ़िल्टर और स्थानीय कार्ट नहीं बदले हैं। ब्राउज़र में साइन इन अलग है।',
  websiteHandoff:'ब्राउज़र में अलग से साइन इन करना पड़ सकता है।',retryWebsite:'वेबसाइट फिर खोलें',stay:'ऐप में रहें',
 }),
});
export function nativeShellCopy(language){return copy[language==='hi'?'hi':'en'];}
