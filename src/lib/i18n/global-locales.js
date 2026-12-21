// Future-market language registry. Inclusion is not translation availability,
// model accuracy, legal approval, or activation of a country's marketplace.
import {INDIAN_LANGUAGE_CODES} from './locales.js';

export const GLOBAL_LANGUAGE_CODES=Object.freeze([...new Set([
  ...INDIAN_LANGUAGE_CODES,
  'af','am','ar','az','be','bg','bs','ca','ceb','ckb','cs','cy','da','de','dv','el','es','et','eu','fa','fi','fil','fr','ga','gl','ha','he','hr','ht','hu','hy','id','ig','is','it','ja','jv','ka','kk','km','ko','ku','ky','lo','lt','lv','mg','mk','mn','ms','mt','my','nl','no','nb','nn','pl','ps','pt','ro','ru','rw','sk','sl','so','sq','sr','sv','sw','syr','tg','th','ti','tk','tr','uk','uz','vi','xh','yi','yo','zh','zu','ug',
])]);
const registered=new Set(GLOBAL_LANGUAGE_CODES);
const rtlLanguages=new Set(['ar','ckb','dv','fa','he','ks','ps','sd','syr','ug','ur','yi']);
const rtlScripts=new Set(['adlm','arab','hebr','mand','nkoo','rohg','samr','syrc','thaa']);
const shape=/^([a-z]{2,3})(?:-([a-z]{4}))?(?:-([a-z]{2}|[0-9]{3}))?$/;
const country=/^[A-Z]{2}$/;

// Deliberately accept a bounded language/script/region subset of BCP 47.
// Market and currency are never derived from the language tag.
export function normalizeGlobalLanguageTag(value){
  if(typeof value!=='string'||value.length>32)return null;
  const tag=value.trim().replace(/_/g,'-').toLowerCase();
  const match=shape.exec(tag);
  if(!match||!registered.has(match[1]))return null;
  return tag;
}
function parts(tag){
  const [,language,script,region]=shape.exec(tag);
  return{language,script,region};
}
function regionalScript({language,script,region}){
  if(script)return script;
  if(language==='zh'&&['tw','hk','mo'].includes(region))return 'hant';
  if(language==='zh'&&['cn','sg'].includes(region))return 'hans';
  if(language==='pa'&&region==='pk')return 'arab';
  if(language==='pa'&&region==='in')return 'guru';
  return null;
}
function direction(tag){
  const content=parts(tag),script=regionalScript(content);
  return script?rtlScripts.has(script)?'rtl':'ltr':rtlLanguages.has(content.language)?'rtl':'ltr';
}

// Only reviewed translations may be used for interface copy. The requested
// language (including future AI use) is retained separately from actual copy.
// A selected language never enables a market, changes currency or selects
// regional compliance rules. Callers must supply an independently chosen market.
export function resolveMarketLocale(value,{marketCode='IN',reviewedLanguages=['en','hi'],defaultLanguage='en'}={}){
  if(typeof marketCode!=='string'||!country.test(marketCode)||!Array.isArray(reviewedLanguages))throw Error('Explicit market and reviewed languages required');
  const defaultTag=normalizeGlobalLanguageTag(defaultLanguage);
  const reviewed=new Set(reviewedLanguages.map(normalizeGlobalLanguageTag).filter(Boolean));
  if(!defaultTag||!reviewed.has(defaultTag))throw Error('Default language must have reviewed copy');
  const normalized=normalizeGlobalLanguageTag(value);
  const requestedLanguage=normalized??defaultTag;
  const p=parts(requestedLanguage),script=regionalScript(p);
  // Never substitute unreviewed generic Chinese or Punjabi copy for a requested
  // explicit script. A region alone can also imply a distinct writing system.
  const candidates=[requestedLanguage,...(script?[p.language+'-'+script]:[p.language])];
  const language=candidates.find(tag=>reviewed.has(tag))??defaultTag;
  const selected=parts(language);
  const formatLocale=[selected.language,regionalScript(selected),marketCode.toLowerCase()].filter(Boolean).join('-');
  return{marketCode,requestedLanguage,language,contentLanguage:selected.language,formatLocale,
    direction:direction(language),requestedDirection:direction(requestedLanguage),
    fallback:normalized===null||!candidates.includes(language),supported:normalized!==null};
}
