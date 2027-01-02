// This is the business verification record, not the moderation case outcome.
// Both a rejection and a request for corrections set that record to rejected.
// The existing authorised application review remains the source of the decision.
const copy={
 en:{pending:'Pending verification',verified:'Verified business',rejected:'Not verified — view application review',suspended:'Verification suspended',unknown:'Verification status unavailable'},
 hi:{pending:'सत्यापन लंबित',verified:'सत्यापित व्यवसाय',rejected:'सत्यापित नहीं — आवेदन की समीक्षा देखें',suspended:'सत्यापन निलंबित',unknown:'सत्यापन की स्थिति उपलब्ध नहीं है'},
};

export function sellerVerificationCopy(language='en'){
 return {...copy[language==='hi'?'hi':'en']};
}

export function sellerVerificationLabel(status,language='en'){
 const labels=sellerVerificationCopy(language);
 return typeof status==='string'&&Object.hasOwn(labels,status)?labels[status]:labels.unknown;
}

const contactCopy={
 en:{
  guidance:'You can create a profile without contact details. Before verification, add at least one authorised public business email or phone. A website alone is not enough. Do not enter private identity documents here.',
  missing:'A public business email or phone is required before verification. Add one to your existing business profile; do not create another profile.',
  edit:'Edit business contact details',
  editWebsite:'Edit contact details on website',
  add:'Add public business contact',
  review:'Review public contact',
  confirm:'Confirm and save contact',
  invalid:'Enter a valid public business email or phone (at least one).',
  confirmation:'These are public business contact details. Saving does not verify your business or submit an application.',
  saved:'Contact saved. Review or resubmit your verification application.',
  cancel:'Cancel contact correction',
  websiteHelp:'Use the matching Vetit seller website and sign in with the same account if asked. Refresh your app profile after saving.',
 },
 hi:{
  guidance:'संपर्क विवरण के बिना प्रोफ़ाइल बना सकते हैं। सत्यापन से पहले कम से कम एक अधिकृत सार्वजनिक व्यवसाय ईमेल या फ़ोन जोड़ें। केवल वेबसाइट पर्याप्त नहीं है। निजी पहचान दस्तावेज़ यहाँ न दें।',
  missing:'सत्यापन से पहले सार्वजनिक व्यवसाय ईमेल या फ़ोन आवश्यक है। अपने मौजूदा व्यवसाय की प्रोफ़ाइल में जोड़ें; नई प्रोफ़ाइल न बनाएँ।',
  edit:'व्यवसाय संपर्क विवरण संपादित करें',
  editWebsite:'वेबसाइट पर संपर्क विवरण संपादित करें',
  add:'सार्वजनिक व्यवसाय संपर्क जोड़ें',
  review:'सार्वजनिक संपर्क की समीक्षा करें',
  confirm:'संपर्क की पुष्टि करके सहेजें',
  invalid:'कम से कम एक वैध सार्वजनिक व्यवसाय ईमेल या फ़ोन दर्ज करें।',
  confirmation:'ये सार्वजनिक व्यवसाय संपर्क विवरण हैं। सहेजने से व्यवसाय सत्यापित नहीं होगा या आवेदन नहीं भेजा जाएगा।',
  saved:'संपर्क सहेजा गया। सत्यापन आवेदन की समीक्षा करें या फिर भेजें।',
  cancel:'संपर्क सुधार रद्द करें',
  websiteHelp:'उसी वेटिट विक्रेता वेबसाइट का उपयोग करें और आवश्यकता होने पर उसी खाते से साइन इन करें। सहेजने के बाद ऐप में प्रोफ़ाइल रीफ़्रेश करें।',
 },
};
export function sellerVerificationContactCopy(language='en'){
 return {...contactCopy[language==='hi'?'hi':'en']};
}
