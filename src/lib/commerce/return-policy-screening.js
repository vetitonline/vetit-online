// Category signals are review prompts, never a legal return policy or SKU approval.
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
const groups={
 consumable:['dog-food','puppy-food','adult-dog-food','senior-dog-food','cat-food','kitten-food','adult-cat-food','senior-cat-food','pet-treats','aquatic-feed','bird-food','small-animal-food','herp-food','livestock-feed','cattle-buffalo-feed','calf-feed','sheep-goat-feed','pig-feed','livestock-supplements','equine-feed','poultry-feed'],
 sensitive:['pet-health','pet-grooming','cat-litter','aquatic-water-care','small-animal-care','livestock-care','dairy-supplies','equine-care','veterinary-medicines','medicines','vaccines','live-animals','perishables','hazardous-products'],
 ordinary_candidate:['pet-toys','pet-walking','aquatic-tanks','aquatic-filtration','bird-housing','bird-enrichment','small-animal-housing','herp-lighting','farm-equipment','equine-tack','poultry-housing','poultry-feeding-equipment']
};
const categories=new Map(Object.entries(groups).flatMap(([classification,slugs])=>slugs.map(slug=>[slug,classification])));
export const returnSafetyEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const nativeReturnSafetyEnabled=(origin,flag,revision)=>returnSafetyEnabled(origin,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
export const returnCategorySignal=slug=>typeof slug==='string'?categories.get(slug)??'unclassified':'unclassified';
export const returnSafetyLane=(slug,reason)=>{
 const signal=returnCategorySignal(slug);
 // Product problems must retain an accessible remedy route even for sensitive goods.
 if(['damaged','wrong_item','not_as_described','other'].includes(reason))return {signal,lane:'problem_review'};
 if(reason!=='changed_mind')return {signal,lane:'policy_review'};
 return {signal,lane:signal==='consumable'||signal==='sensitive'?'special_handling':signal==='ordinary_candidate'?'sku_policy_review':'policy_review'};
};
const en={
 title:'Return eligibility check',
 ordinary_candidate:'Return eligibility depends on the specific product, condition and approved purchase policy.',
 consumable:'Food, feed and supplements may require seal, expiry and safe-handling checks. Do not send an item back until instructions are confirmed.',
 sensitive:'Health, hygiene and other sensitive goods may require special handling or an alternative remedy. Do not send an item back without confirmed instructions.',
 unclassified:'Return conditions for this product require product-level policy review.',
 rights:'Damaged, incorrect, or misdescribed goods can still be reported to customer support.',
 pending:'Product-specific purchase terms must be confirmed before launch.',
 problem_review:'Product problem — review the claim and safe remedy, not an automatic decline.',
 special_handling:'Sensitive or consumable goods — no routine automated return or restock.',
 sku_policy_review:'Potential routine category — approved SKU policy and purchase evidence required.',
 policy_review:'Unclassified or mixed category — verify the exact product and purchase policy.',
 current:'Current category signal only; it is not the policy accepted at purchase.'
};
const hi={
 title:'वापसी पात्रता की जाँच',
 ordinary_candidate:'वापसी की पात्रता विशेष उत्पाद, उसकी स्थिति और स्वीकृत खरीद नीति पर निर्भर करती है।',
 consumable:'भोजन, चारा और सप्लीमेंट में सील, समाप्ति तिथि और सुरक्षित वापसी की जाँच आवश्यक हो सकती है। निर्देश मिलने तक सामान न भेजें।',
 sensitive:'स्वास्थ्य, स्वच्छता और संवेदनशील वस्तुओं के लिए विशेष प्रक्रिया या वैकल्पिक समाधान आवश्यक हो सकता है। पुष्टि किए गए निर्देशों के बिना सामान न भेजें।',
 unclassified:'इस उत्पाद की वापसी शर्तों के लिए उत्पाद-स्तर की नीति समीक्षा आवश्यक है।',
 rights:'क्षतिग्रस्त, गलत या विवरण से अलग वस्तुओं की शिकायत ग्राहक सहायता से की जा सकती है।',
 pending:'लॉन्च से पहले उत्पाद की खरीद शर्तों की पुष्टि आवश्यक है।',
 problem_review:'उत्पाद की समस्या — शिकायत और सुरक्षित समाधान की समीक्षा करें, स्वतः अस्वीकार न करें।',
 special_handling:'संवेदनशील या उपभोग्य वस्तुएँ — नियमित स्वतः वापसी या स्टॉक में वापसी नहीं।',
 sku_policy_review:'संभावित सामान्य श्रेणी — स्वीकृत उत्पाद नीति और खरीद प्रमाण आवश्यक।',
 policy_review:'अवर्गीकृत या मिश्रित श्रेणी — उत्पाद और खरीद नीति की पुष्टि करें।',
 current:'यह केवल वर्तमान श्रेणी का संकेत है; खरीद के समय की स्वीकृत नीति नहीं।'
};
export const returnSafetyCopy=language=>language==='hi'?hi:en;
