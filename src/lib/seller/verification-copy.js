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
