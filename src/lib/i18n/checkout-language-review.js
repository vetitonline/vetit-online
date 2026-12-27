// Internal review inventory: not a customer translation provider. Every
// scheduled language must have its required screens and separately reviewed
// policy release before multilingual launch can be signed off.
import {CHECKOUT_LANGUAGE_CODES,CHECKOUT_UI_LANGUAGES} from './checkout-locales.js';
import {consentDrafts} from './checkout-consent-drafts.js';
import {recoveryDrafts} from './checkout-recovery-drafts.js';
import {admissionDrafts,preparationDrafts} from './checkout-stage-drafts.js';
export function checkoutLanguageReview(){
 return CHECKOUT_LANGUAGE_CODES.map(code=>{
  const draftTag=Object.keys(recoveryDrafts).find(tag=>tag.split('-')[0]===code)??null;
  const consentDraftTag=Object.keys(consentDrafts).find(tag=>tag.split('-')[0]===code)??null;
  const admissionDraftTag=Object.keys(admissionDrafts).find(tag=>tag.split('-')[0]===code)??null;
  const preparationDraftTag=Object.keys(preparationDrafts).find(tag=>tag.split('-')[0]===code)??null;
  return Object.freeze({code,recovery:CHECKOUT_UI_LANGUAGES.recovery.includes(code)?'existing_copy':draftTag?'draft_needs_review':'missing',
   recoveryDraftTag:draftTag,consent:CHECKOUT_UI_LANGUAGES.consent.includes(code)?'existing_copy':consentDraftTag?'draft_needs_review':'missing',consentDraftTag,
   admission:CHECKOUT_UI_LANGUAGES.admission.includes(code)?'existing_copy':admissionDraftTag?'draft_needs_review':'missing',admissionDraftTag,
   preparation:CHECKOUT_UI_LANGUAGES.preparation.includes(code)?'existing_copy':preparationDraftTag?'draft_needs_review':'missing',preparationDraftTag,
   legalDisclosure:'separate_release_review_required'});
 });
}
