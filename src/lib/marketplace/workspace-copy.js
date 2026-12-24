import {resolveIndianLocale} from '../i18n/locales.js';
const copy = {
  en: {
    orders: 'Your orders', ordersIntro: 'View saved order details and seller-provided tracking. No payment or delivery action is performed here.',
    loading: 'Loading…', empty: 'No orders yet.', signin: 'Sign in to view your orders.', notfound: 'Order not found for this account.', error: 'Orders are temporarily unavailable. Please retry.',
    retry: 'Retry', more: 'Load more', back: 'All orders', view: 'View order', date: 'Placed', total: 'Order total', subtotal: 'Items subtotal', delivery: 'Delivery', tax: 'Tax',
    items: 'Items at the saved order price', tracking: 'Seller-provided fulfilment updates', noTracking: 'No fulfilment updates have been recorded.', noItems: 'No item details were returned.',
    parcelItems:'Recorded parcel contents',parcelUnallocated:'No parcel items have been recorded yet.',parcelUnavailable:'Parcel contents unavailable. Refresh to check again.',refresh:'Refresh',carrier: 'Carrier', reference: 'Tracking reference', shipped: 'Shipped', delivered: 'Delivered', partial: 'This order has more records than can be displayed. Contact the seller for the remaining details.',
    shop: 'Browse products', qty: 'Quantity', cart: 'Your cart', preview: 'Local preview only. Stock is not reserved.', checkout: 'Review checkout availability', unavailable: 'Checkout and payments are not enabled. No order will be placed.',
    unknownTotal: 'Delivery, tax and final total are not calculated.', remove: 'Remove', increase: 'Increase quantity', decrease: 'Decrease quantity', account: 'Orders and tracking online', options: 'Choose options online', unpriced: 'Price unavailable',
  },
  hi: {
    orders: 'आपके ऑर्डर', ordersIntro: 'सहेजे गए ऑर्डर और विक्रेता की ट्रैकिंग जानकारी देखें। यहाँ भुगतान या डिलीवरी की कोई कार्रवाई नहीं होती।',
    loading: 'लोड हो रहा है…', empty: 'अभी कोई ऑर्डर नहीं है।', signin: 'अपने ऑर्डर देखने के लिए लॉग इन करें।', notfound: 'इस खाते में यह ऑर्डर नहीं मिला।', error: 'ऑर्डर अभी उपलब्ध नहीं हैं। फिर कोशिश करें।',
    retry: 'फिर कोशिश करें', more: 'और देखें', back: 'सभी ऑर्डर', view: 'ऑर्डर देखें', date: 'ऑर्डर की तारीख', total: 'ऑर्डर का कुल मूल्य', subtotal: 'वस्तुओं का मूल्य', delivery: 'डिलीवरी', tax: 'कर',
    items: 'ऑर्डर के समय की कीमत पर वस्तुएँ', tracking: 'विक्रेता द्वारा दी गई डिलीवरी स्थिति', noTracking: 'डिलीवरी की कोई जानकारी दर्ज नहीं है।', noItems: 'वस्तुओं की जानकारी नहीं मिली।',
    parcelItems:'दर्ज पार्सल की वस्तुएँ',parcelUnallocated:'इस पार्सल में अभी कोई वस्तु दर्ज नहीं है।',parcelUnavailable:'पार्सल की वस्तुओं की जानकारी उपलब्ध नहीं है। फिर से जाँचें।',refresh:'फिर लोड करें',carrier: 'डिलीवरी सेवा', reference: 'ट्रैकिंग संदर्भ', shipped: 'भेजा गया', delivered: 'पहुँचा दिया गया', partial: 'इस ऑर्डर की कुछ जानकारी यहाँ नहीं दिखाई जा सकती। बाकी जानकारी के लिए विक्रेता से संपर्क करें।',
    shop: 'उत्पाद देखें', qty: 'मात्रा', cart: 'आपकी कार्ट', preview: 'केवल स्थानीय पूर्वावलोकन। स्टॉक आरक्षित नहीं है।', checkout: 'चेकआउट की उपलब्धता देखें', unavailable: 'चेकआउट और भुगतान अभी उपलब्ध नहीं हैं। कोई ऑर्डर नहीं बनेगा।',
    unknownTotal: 'डिलीवरी, कर और अंतिम कुल मूल्य की गणना नहीं हुई है।', remove: 'हटाएँ', increase: 'मात्रा बढ़ाएँ', decrease: 'मात्रा घटाएँ', account: 'ऑर्डर और ट्रैकिंग ऑनलाइन', options: 'विकल्प ऑनलाइन चुनें', unpriced: 'कीमत उपलब्ध नहीं है',
  },
};
export function workspaceCopy(language = 'en') { return copy[resolveIndianLocale(language,Object.keys(copy)).language]; }
const statuses = {
  pending: ['Pending', 'लंबित'], confirmed: ['Confirmed', 'पुष्टि हुई'], processing: ['Processing', 'तैयार हो रहा है'], fulfilled: ['Fulfilled', 'पूरा हुआ'], cancelled: ['Cancelled', 'रद्द'], refunded: ['Refunded', 'रिफंड हुआ'], packed: ['Packed', 'पैक हुआ'], shipped: ['Shipped', 'भेजा गया'], delivered: ['Delivered', 'पहुँच गया'],
};
export function orderStatusLabel(status, language = 'en') { const hindi=resolveIndianLocale(language).language==='hi';return statuses[status]?.[hindi ? 1 : 0] ?? (hindi ? 'स्थिति उपलब्ध नहीं है' : 'Status unavailable'); }
export function formatWorkspaceMoney(minor, currency = 'INR', language = 'en') {
  if (!Number.isSafeInteger(minor) || minor < 0 || !/^[A-Z]{3}$/.test(currency)) return '—';
  try{
    const locale=resolveIndianLocale(language).locale;
    const formatter=new Intl.NumberFormat(locale,{style:'currency',currency});
    const digits=formatter.resolvedOptions().maximumFractionDigits;
    const scale=10n**BigInt(digits),amount=BigInt(minor);
    const whole=Number(amount/scale),fraction=(amount%scale).toString().padStart(digits,'0');
    const digitFormatter=new Intl.NumberFormat(locale,{useGrouping:false,maximumFractionDigits:0});
    return formatter.formatToParts(whole).map(part=>part.type==='fraction'?Array.from(fraction,d=>digitFormatter.format(Number(d))).join(''):part.value).join('');
  }catch{return '—';}
}


// UI language follows the existing reviewed-copy/English fallback registry.
const paymentCopy={
 en:{title:'Recorded payment status',unavailable:'Payment status is unavailable.',not_recorded:'No payment status was returned.',review_required:'Payment records need review.',pending:'Pending',authorized:'Authorised',captured:'Captured',failed:'Failed',refunded:'Refunded',cancelled:'Cancelled',note:'Saved status only, not a live payment check. Partial refunds are not shown.'},
 hi:{title:'दर्ज भुगतान स्थिति',unavailable:'भुगतान स्थिति उपलब्ध नहीं है।',not_recorded:'भुगतान की स्थिति नहीं मिली।',review_required:'भुगतान रिकॉर्ड की समीक्षा आवश्यक है।',pending:'लंबित',authorized:'अधिकृत',captured:'भुगतान प्राप्त हुआ',failed:'विफल',refunded:'रिफंड हुआ',cancelled:'रद्द',note:'यह केवल सहेजी गई स्थिति है, लाइव भुगतान जाँच नहीं। आंशिक रिफंड नहीं दिखाए गए हैं।'}
};
export function recordedPaymentCopy(payment,language='en'){
 const copy=paymentCopy[resolveIndianLocale(language,Object.keys(paymentCopy)).language];
 if(!payment)return null;
 const key=payment.state==='recorded'?payment.status:payment.state;
 const status=Object.hasOwn(copy,key)&&!['title','note'].includes(key)?copy[key]:copy.unavailable;
 return {title:copy.title,status,note:copy.note};
}
