import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';

// Review material only. Nothing in this registry is an effective policy,
// consent to terms, account deletion service or regulatory certification.
export const LEGAL_PREVIEW_REVISION='draft-2026-12-30.1';
export const LEGAL_PREVIEW_NOTICE='Development draft — not an approved or effective policy. Do not treat this preview as legal terms or consent.';
export const legalPreviewEnabled=(supabaseOrigin,flag)=>supabaseOrigin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const nativeLegalPreviewEnabled=(supabaseOrigin,flag,buildRevision)=>legalPreviewEnabled(supabaseOrigin,flag)&&typeof buildRevision==='string'&&/^[a-f0-9]{40}$/.test(buildRevision);
const policy=(id,title,paragraphs,review)=>Object.freeze({id,title,status:'draft',paragraphs:Object.freeze(paragraphs),review:Object.freeze(review)});
export const legalPreviewDocuments=Object.freeze([
 policy('privacy','Privacy policy',[
  'Vetit Online is being developed as a marketplace for pet and livestock products and animal-care services. This draft describes the areas a final notice must explain, not a promise about practices that have not been verified.',
  'Account information, contact details, authentication records, delivery addresses, order and appointment information, provider or seller business records, and moderation or support information may be needed for the relevant marketplace features. Optional location-based search must explain the requested permission, purpose and controls. Payment, delivery, hosting, authentication and notification providers may process information as needed for their approved roles.',
  'The effective notice must explain what is actually collected, how and why it is used or shared, how users can exercise their privacy choices, how information is protected, and what is retained or removed. It must distinguish required information from optional information and explain any cookies, analytics, device permissions, cross-border transfers and third-party processing that are actually used.'
 ],['Confirm the responsible legal entity, registered address and privacy/grievance contact.','Reconcile the data inventory with the production web and mobile clients, backend, processors, SDKs, cookies, access controls, retention and deletion.','Obtain market-specific legal review, including applicable Indian data protection requirements and any child-related obligations.']),
 policy('terms','Marketplace terms and conditions',[
  'Vetit is intended to help customers discover and purchase goods and book services from participating businesses. The final terms must clearly explain the roles of Vetit, each seller or provider, and the customer, including who supplies each item or service.',
  'Before commitment, customers need accurate prices, fees, taxes, availability, delivery or appointment arrangements, and the applicable cancellation or refund terms. The terms must distinguish an enquiry, a booking request, an accepted booking, an order and a completed transaction.',
  'The terms must establish fair procedures for account use, payment issues, disputes, prohibited conduct, changes to terms and termination. They must not seek to remove rights or remedies that cannot lawfully be excluded.'
 ],['Confirm the business identity and the actual contracting, payment and fulfilment model.','Review all acceptance points, mandatory disclosures, customer rights and dispute processes.','Approve the final revision before collecting acceptance; do not treat a visit to this preview as agreement. Existing Test payable-amount and return-policy acceptance is not acceptance of these marketplace terms.']),
 policy('seller-terms','Seller agreement',[
  'The proposed seller agreement must define onboarding and verification, listing accuracy, permitted goods, inventory, pricing, packaging, dispatch, handling complaints and responsibility for product quality and safety.',
  'Financial terms must explain the agreed commission or fees, tax and invoice responsibilities, payment provider onboarding, settlements, reversals, refunds and chargebacks. No payout schedule or commission is promised by this draft.'
 ],['Verify seller eligibility, registration, tax and product-specific requirements with legal and finance advisers.','Approve the marketplace settlement model, fees, seller disclosures, service levels and suspension/review procedures.']),
 policy('provider-terms','Service provider agreement',[
  'The proposed agreement must define provider verification and credentials, services offered, locations, pricing, availability, customer information, booking acceptance, rescheduling, cancellations and complaints.',
  'Providers must meet the applicable requirements for the services they offer. Any vet, animal-health or regulated service needs appropriate review before being published.'
 ],['Validate applicable professional and market-specific requirements, insurance and verification evidence.','Approve booking and payment responsibilities, safeguarding, confidentiality, escalation and provider suspension rules.']),
 policy('delivery','Shipping and delivery policy',[
  'The effective policy must describe serviceable locations, fulfilment responsibility, charges and estimated delivery information shown before an order is placed.',
  'Customers need understandable information about split shipments, tracking, missed or damaged deliveries, unavailable items and how to report delivery problems. Actual timing and charges must match the approved carrier integration and transaction records.'
 ],['Confirm shipping partners, supported regions, pricing, service levels and exception handling.','Verify the buyer and seller workflows against the approved delivery policy.']),
 policy('returns-refunds','Returns, cancellations and refunds',[
  'The final policy must explain how a customer can request a cancellation, report a problem or return eligible goods, and the available remedies and review process. A cancellation request by itself does not cancel an order or confirm a refund.',
  'The policy must distinguish payment reversals, confirmed refunds, return receipt and inspection, and settlement adjustments. The information shown before purchase and in order history must match the actual verified outcomes.',
  'Any product-specific limitations, refund timelines or charges need legal and operational review. This draft sets no deadlines and does not limit statutory rights.'
 ],['Approve the product eligibility, returns process, refund terms and consumer-law treatment. The Test return workflow distinguishes a request, arranging a return, receipt and inspection; none by itself confirms a refund.','Validate actual payment-provider refunds, shipment/stock reconciliation and customer notifications before launch.']),
 policy('appointments','Appointment and service cancellation policy',[
  'Customers need to see the provider, service, location, appointment price, payment requirements, and the applicable rescheduling or cancellation terms before committing.',
  'A waiting-list entry or booking request is not a confirmed appointment. The effective policy must explain acceptance, confirmation, availability changes, provider and customer cancellations, missed appointments and any refunds.'
 ],['Agree provider-specific policy rules, time limits, any charges and the remedy where a service is not delivered.','Verify the customer-visible terms, immutable booking snapshots and actual service lifecycle/payment outcomes. Test payment-status and refund projections are not independent evidence of settlement or funds reaching a customer.']),
 policy('animal-care','Animal care and veterinary disclaimer',[
  'General marketplace information is not a substitute for examination, diagnosis or treatment by an appropriately qualified veterinary professional. For an urgent animal-care concern, contact a suitable veterinary professional or emergency service.',
  'The final disclaimer must accurately describe Vetit’s role and the role of independently participating providers. It must not imply verification, endorsement or clinical guarantees that have not been established, or attempt to exclude non-excludable duties.'
 ],['Review veterinary and regulated product or service requirements before publication.','Confirm credential verification, urgent-care messaging, prohibited listings and the handling of animal welfare or safety reports.']),
 policy('support','Support and grievance procedure',[
  'The effective procedure must tell customers, sellers and providers how to raise a complaint, which team is responsible, how a complaint is acknowledged and tracked, and the escalation routes available.',
  'The final page must identify verified support and grievance contacts and applicable business details. No contact address or response deadline is invented in this preview.'
 ],['Confirm support and grievance contact details, ownership, escalation and legally applicable response expectations.','Validate the separately gated Test complaint intake, case-history, follow-up and staff status transitions end to end. Confirm production contact, staffing, access, escalation, retention and evidence handling before publishing the effective procedure.']),
 policy('account-deletion','Account and personal data deletion',[
  'A user who creates an account must be able to find a straightforward way to request account and associated data deletion, with identity verification and protection against accidental or unauthorised deletion.',
  'The final workflow must explain processing times, what information is deleted, what must legitimately be retained, and how the user is notified of completion. It must handle pending orders, appointments, seller or provider obligations, records and sessions appropriately.',
  'This preview does not accept or execute deletion requests. The separately gated Test account workflow can record or withdraw a request for review; it does not itself delete an account or personal data. Account closure and deletion are separate launch-blocking development and operational work; sign-out or temporary deactivation is not deletion.'
 ],['Validate the existing Test request and withdrawal intake, then implement and verify actual controlled deletion or anonymisation, lawful retention, session revocation, completion evidence and a public request path.','Verify Apple and Google account-deletion submission requirements, privacy disclosures and retention exceptions with legal review.']),
]);
export function getLegalPreviewDocument(id){
 return typeof id==='string'?legalPreviewDocuments.find(item=>item.id===id)??null:null;
}
export const legalPreviewPath=id=>getLegalPreviewDocument(id)?'/legal/'+id:null;
