// Offline extraction from an explicit source allowlist. No page, component,
// runtime configuration or account code is executed. TSX is parsed as syntax.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const sha=text=>createHash('sha256').update(text,'utf8').digest('hex');
const keyOf=value=>value.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
const unwrap=node=>ts.isAsExpression(node)||ts.isParenthesizedExpression(node)||ts.isSatisfiesExpression(node)?unwrap(node.expression):node;
function parse(path,source=read(path)){
 const file=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,path.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
 if(file.parseDiagnostics.length)throw Error('Could not parse fixed UI source: '+path);
 return file;
}
function variable(file,name){
 const matches=file.statements.filter(ts.isVariableStatement).flatMap(s=>s.declarationList.declarations.filter(d=>ts.isIdentifier(d.name)&&d.name.text===name));
 if(matches.length!==1||!matches[0].initializer)throw Error('Missing or ambiguous source dictionary: '+name);
 return unwrap(matches[0].initializer);
}
function properties(node){
 node=unwrap(node);
 if(!ts.isObjectLiteralExpression(node))throw Error('Expected literal UI dictionary.');
 const result=new Map();
 for(const entry of node.properties){
  if(!ts.isPropertyAssignment(entry)||!(ts.isIdentifier(entry.name)||ts.isStringLiteral(entry.name)))throw Error('Nonliteral UI property.');
  const key=entry.name.text;
  if(result.has(key))throw Error('Duplicate UI dictionary property.');
  result.set(key,unwrap(entry.initializer));
 }
 return result;
}
const literal=node=>node&&ts.isStringLiteral(node)?node.text:null;
function entry(key,source,hindi){
 if(typeof source!=='string'||!source.trim()||source!==source.trim()||hindi!==null&&(typeof hindi!=='string'||!hindi.trim()||hindi!==hindi.trim()))throw Error('Invalid UI literal '+key);
 return {key,source,hindiDraft:hindi===source?null:hindi};
}
function pairedObjects(en,hi){
 function walk(en,hi,prefix=''){
  const a=properties(en),b=properties(hi);
  if(a.size!==b.size||[...a.keys()].some(key=>!b.has(key)))throw Error('Mismatched UI dictionary keys.');
  return [...a].flatMap(([k,v])=>{
   const key=prefix+keyOf(k),h=b.get(k);
   if(ts.isObjectLiteralExpression(v))return walk(v,h,key+'.');
   return [entry(key,literal(v),literal(h))];
  });
 }
 return walk(en,hi);
}
export function pairedDictionary(file,name='copy'){
 const root=properties(variable(file,name));
 if(root.size!==2||!root.has('en')||!root.has('hi'))throw Error('Expected English and Hindi dictionaries.');
 return pairedObjects(root.get('en'),root.get('hi'));
}
function conditionalDictionary(path,name){
 const file=parse(path),fn=variable(file,name);
 if(!ts.isArrowFunction(fn)||!ts.isConditionalExpression(fn.body)||fn.body.condition.getText(file).replace(/\s+/g,'')!=="language==='hi'")throw Error('Changed bilingual dictionary function: '+name);
 return {entries:pairedObjects(fn.body.whenFalse,fn.body.whenTrue),deferred:[]};
}
function sections(file){
 const node=variable(file,'sections');
 if(!ts.isArrayLiteralExpression(node))throw Error('Expected literal account sections.');
 return node.elements.map(element=>{
  const row=properties(element),id=literal(row.get('id'));
  if(!id||!row.has('en')||!row.has('hi'))throw Error('Invalid section.');
  return entry('sections.'+id,literal(row.get('en')),literal(row.get('hi')));
 });
}
function pairedArrays(file,name){
 return [...properties(variable(file,name))].map(([key,arr])=>{
  if(!ts.isArrayLiteralExpression(arr)||arr.elements.length!==2)throw Error('Expected literal paired moderation labels.');
  return entry('labels.'+keyOf(key),literal(arr.elements[0]),literal(arr.elements[1]));
 });
}
// Inline keys bind the literal source and occurrence within its own surface.
// File-local context digest is used for inline strings because extracting a
// single expression cannot prove meaning elsewhere in a component unchanged.
// This deliberately requeues inline copy on edits rather than reusing unsafe
// approval. Dictionaries have stable explicit keys and per-segment reuse.
function inlinePairs(file,{calls=false,conditionals=true}={}){
 const found=[],deferred=[];
 const visit=node=>{
  let en=null,hi=null,matched=false;
  if(calls&&ts.isCallExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text==='t'){
   matched=true;if(node.arguments.length===2){en=literal(node.arguments[0]);hi=literal(node.arguments[1]);}
  }else if(conditionals&&ts.isConditionalExpression(node)){
   const condition=node.condition.getText(file).replace(/\s+/g,'');
   if(condition==='hi'||condition==="language==='hi'"||condition==='language==="hi"'){
    matched=true;en=literal(node.whenFalse);hi=literal(node.whenTrue);
   }
  }
  if(matched){
   if(en!==null&&hi!==null&&en.trim()===en&&hi.trim()===hi&&en&&hi)found.push([en,hi]);
   else deferred.push('inline-expression-'+sha(node.getText(file)).slice(0,16));
  }
  ts.forEachChild(node,visit);
 };
 visit(file);return {found,deferred};
}
function inlineEntries(found){
 const occurrences=new Map();
 return found.map(([en,hi])=>{
  const hash=sha(en).slice(0,24),number=(occurrences.get(hash)??0)+1;occurrences.set(hash,number);
  return entry('inline.'+hash+'.'+number,en,hi);
 });
}
function astro(path){
 const raw=read(path),front=raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
 if(!front)throw Error('Expected Astro frontmatter.');
 const file=parse(path+'-front.ts',front[1]);
 // Only literal t(English,Hindi) syntax is extracted from the trusted fixed
 // template. Decode individual literals through the TS parser, never eval.
 const template=raw.slice(front[0].length),found=[],deferred=[];
 const string=String.raw`("(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*')`;
 const pattern=new RegExp(String.raw`\bt\(\s*`+string+String.raw`\s*,\s*`+string+String.raw`\s*\)`,'g');
 const frontPairs=inlinePairs(file,{calls:true,conditionals:false});
 found.push(...frontPairs.found);deferred.push(...frontPairs.deferred);
 // Explicitly skip script blocks and parse them normally.
 let rest=template.replace(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi,(_,script)=>{
  const p=inlinePairs(parse(path+'-script.ts',script),{calls:true,conditionals:false});
  found.push(...p.found);deferred.push(...p.deferred);return '';
 });
 rest=rest.replace(/<!--[\s\S]*?-->|<style(?:\s[^>]*)?>[\s\S]*?<\/style>/gi,'');
 const matches=[...rest.matchAll(pattern)];
 for(const match of matches){
  const parsed=parse('literal-pair.ts','t('+match[1]+','+match[2]+');');
  const p=inlinePairs(parsed,{calls:true,conditionals:false});
  if(p.found.length!==1||p.deferred.length)throw Error('Unrecognised Astro literal.');
  found.push(p.found[0]);
 }
 // Any nonliteral call in markup is explicitly deferred, not trusted.
 const dynamic=rest.replace(pattern,'').match(/\bt\(/g)?.length??0;
 for(let i=0;i<dynamic;i++)deferred.push('astro-nonliteral-'+(i+1));
 return {file,entries:inlineEntries(found),deferred,sourceDigest:sha(raw)};
}
function native(path,{dictionary=false,sectionList=false,calls=false}={}){
 const raw=read(path),file=parse(path,raw),{found,deferred}=inlinePairs(file,{calls});
 return {entries:[...(dictionary?pairedDictionary(file):[]),...(sectionList?sections(file):[]),...inlineEntries(found)],deferred,sourceDigest:sha(raw)};
}
// Selected English-only DOM copy with stable semantic identifiers. Each
// anchor is checked verbatim against the actual file, not a hand-written
// substitute translation. Untargeted markup and dynamic text remain deferred.
function selectedEnglish(path,pairs){
 const raw=read(path);
 return pairs.map(([key,source,anchor=source])=>{
  if(!anchor.includes(source)||!raw.includes(anchor))throw Error('Selected source changed: '+path+': '+key);
  return {...entry(key,source,null),contextSuffix:'; selected page source digest '+sha(raw)};
 });
}
const group=(name,context,risk,data,notes={})=>({namespace:'interface.'+name,context,entries:data.entries.map(row=>({...row,risk:typeof risk==='function'?risk(row):risk,
 ...(row.key.startsWith('inline.')&&data.sourceDigest?{contextSuffix:'; inline source digest '+data.sourceDigest}:{}),...(notes[row.key]?{reviewNote:notes[row.key]}:{})})),deferred:data.deferred??[]});
const privacyNote='Confirm the approved English privacy and account-handling meaning first; an account deletion request is not deletion or anonymisation. Preserve exact user confirmation phrases and limitations.';
const bookingNote='A waiting-list entry, request and provider confirmation are different. Preserve time zones, notice periods, saved terms, authorisation/refund distinctions and numerical conditions. No collection or refund is implied by a displayed status.';
const moderationNote='Preserve separate staff permissions, screening, review, verification, approval and publication. Do not imply safety clearance or automatic publication; preserve legal and animal-welfare distinctions.';
const criticalBooking=row=>/price|refund|charge|notice|terms|policy|cancel|reschedul|payment|same-price|allow|not-allowed|historical/i.test(row.key+' '+row.source)?'legal_payment':'general';
const criticalAccount=row=>/deletion|privacy|legal|private|permission|staff|sign.in|session|account access/i.test(row.key+' '+row.source)?'legal':/payment|refund/i.test(row.key+' '+row.source)?'payment':'general';
const sourceRows=(path,name='copy')=>({entries:pairedDictionary(parse(path),name),deferred:[]});
export function operationalInterfaceSources(){
 const account=native('mobile/src/NativeAccount.tsx',{sectionList:true});
 const signIn=native('mobile/src/NativeSignIn.tsx',{calls:true});
 const booking=native('mobile/src/NativeServiceBooking.tsx',{dictionary:true});
 const appointments=native('mobile/src/NativeCustomerAppointments.tsx',{dictionary:true});
 const queue=astro('src/pages/admin/cases.astro');
 queue.entries.unshift(...pairedArrays(queue.file,'names'));
 const panel=astro('src/components/seller/ModerationPanel.astro');
 const nativeQueue=native('mobile/src/NativeModeration.tsx');
 const nativePanel=native('mobile/src/ModerationWorkspace.tsx');
 const webAccount=selectedEnglish('src/pages/account.astro',[
  ['title','Your Vetit account','<h1>Your Vetit account</h1>'],['access-unavailable','Account access is temporarily unavailable.'],['try-again','Try again','>Try again</a>'],
  ['signed-in','Signed in','<p>Signed in</p>'],['signin','Sign in','>Sign in</a>'],['customer','Customer',"title: 'Customer'"],['business','Business',"title: 'Business'"],['staff','Staff',"title: 'Staff'"],
  ['delivery-addresses','Delivery addresses',"label: 'Delivery addresses'"],['orders','Orders',"label: 'Orders'"],['appointments','Appointments',"label: 'Appointments'"],['appointment-notifications','Appointment notifications'],
  ['order-notifications','Order notifications'],['payment-notifications','Payment and refund notifications'],['care-reminders','Care reminders'],['animals','My pets and livestock'],['reviews','My reviews'],['favourites','Favourites'],['community','Vetit Community'],['support','Support requests'],
  ['seller','Seller dashboard'],['onboarding','Seller and provider onboarding'],['provider-schedule','Provider schedule'],['staff-access','Staff access'],['legal','Legal and privacy'],['legal-preview','Legal and privacy review — draft'],['deletion','Request account deletion'],
 ]);
 const webLogin=selectedEnglish('src/pages/login.astro',[
  ['welcome','Welcome back'],['join','Join Vetit for free'],['create','Create your account with email or an Indian mobile number.'],['otp','Log in securely with a one-time code.'],
  ['email','Email address'],['send-code','Send email code'],['password-option','Use an email password or reset it'],['password','Password'],['password-signin','Sign in with password'],['recovery','Recovery email address'],['reset','Send password reset email'],['phone','Indian mobile number'],['mobile-hint','10-digit mobile number'],['sms','Send SMS code'],['privacy-preview','Privacy policy — draft'],['terms-preview','Marketplace terms — draft'],
 ]);
 const webAdmin=selectedEnglish('src/pages/admin/login.astro',[
  ['title','Admin sign in','<h1>Admin sign in</h1>'],['staff','Vetit staff access'],['unavailable','Staff sign-in is temporarily unavailable. Try again shortly.'],['no-access','Your account has no approved staff access. Ask the owner to review the required role and scope.'],['permissions','Sign in with your Vetit account. Reviewer access is separate from general administration and requires approved business permissions.'],['secure','Continue to secure sign in'],['seller-roles','Seller profiles and editable profile roles do not grant access to Vetit administration.'],
 ]);
 const adminDashboard=selectedEnglish('src/pages/admin/index.astro',[
  ['title','Marketplace controls'],['intro','Protected foundation for the Vetit master taxonomy and marketplace moderation.'],['permissions','Categories are managed through protected backend permissions; seller accounts can select categories when creating listings but cannot change the master taxonomy.'],
  ['orders','Order overview'],['return-policies','Product return policies'],['review-moderation','Customer review moderation'],['returns','Item return requests'],['community','Community review'],['appointment-payment','Appointment payment review'],['pricing','Commercial pricing drafts'],['cancellation','Cancellation requests'],['deletion','Account deletion requests'],['support','Support requests'],
  ['directory','Service provider directory'],['private-research','Review and record private research candidates'],['taxonomy','Master category overview'],['categories','Manage categories and create private drafts'],['find','Find category'],['no-categories','No categories match this search.'],
  ['moderation','Open moderation cases'],['evidence','Decisions require the durable Test candidate, current reviewer permission and trusted screening evidence.'],['review-controls','Seller and listing review controls'],['approval','Missing policy, screening or credentials blocks approval. Automatic publication is disabled.'],['verification','Seller verification applications'],['all-cases','All moderation cases'],['access','Admin access required'],['denied','This account is signed in but does not have the trusted Vetit administrator claim.'],
 ]);
 const webAppointment=selectedEnglish('src/pages/appointments.astro',[
  ['replacement','Your agreed service price and saved terms stay unchanged. A replacement time is not reserved until the change is verified.'],
  ['replacement-date','Replacement date (IST)'],['date-availability','Show date availability'],['next-days','Show next 14 days'],['previous-page','Previous page'],['next-page','Next page'],
  ['replacement-review','Review replacement time'],['no-payment','No payment is collected here; your original terms remain in force.'],['confirm-change','Confirm appointment change'],['unchanged','Keep unchanged'],['bookings','Return to bookings'],['waitlist','Waiting list and offers'],['confirm-decision','Confirm decision'],['notifications','Notifications'],['provider-schedule','Provider schedule'],['customer-appointments','My customer appointments'],['service-policy','Service policy'],['before-booking','Choose explicit terms before booking is enabled. Existing bookings keep their saved policy.'],
  ['cancel','Allow customer cancellation'],['reschedule','Allow rescheduling'],['late-cancel','Allow late cancellation'],['notice','Required notice (minutes)'],['timely-refund','Timely refund (%)'],['late-refund','Late refund (%)'],['offer-expiry','Offer expiry (minutes)'],['late-charge',"Late cancellation charge is permitted under the provider's agreed terms"],['disclosure','Late charge disclosure'],['refund-only','Charges and refunds remain review-only; this page collects no cancellation charge.'],['save-policy','Save policy'],['availability','Publish appointment availability'],
 ]);
 const results=[
  group('native-account','Native account navigation and authenticated section access; iOS and Android.',criticalAccount,account),
  group('native-signin','Native Test one-time-code sign-in and recovery; no credentials or personal data enter the review packet.', 'legal',signIn),
  group('native-service-booking','Native appointment booking, waitlist, availability and saved terms. '+bookingNote,criticalBooking,booking),
  group('native-customer-appointments','Native booking changes, offers, cancellation and rescheduling. '+bookingNote,criticalBooking,appointments),
  group('appointment-finance','Appointment finance display only, provider-reported status is not independent settlement verification. '+bookingNote,'payment',sourceRows('src/lib/services/appointment-finance.js')),
  group('native-provider-actions','Native provider booking confirmation, completion and cancellation. '+bookingNote,criticalBooking,sourceRows('mobile/src/provider-appointment-actions.js')),
  group('native-moderation-queue','Native listing review queue. '+moderationNote,'legal_veterinary',nativeQueue),
  group('native-moderation-panel','Native review actions. '+moderationNote,'legal_veterinary',nativePanel),
  group('web-moderation-queue','Web listing review queue and classification. '+moderationNote,'legal_veterinary',queue),
  group('web-moderation-panel','Web review actions. '+moderationNote,'legal_veterinary',panel),
  group('web-account','Selected English-only account dashboard text. '+privacyNote,criticalAccount,{entries:webAccount,deferred:['remaining-inline-and-dynamic']}),
  group('web-login','Selected English-only sign-in, recovery and draft policy links; no credentials. '+privacyNote,'legal',{entries:webLogin,deferred:['remaining-inline-and-client-feedback']}),
  group('web-admin-login','Selected English-only staff access page; no change to roles or permissions. '+moderationNote,'legal',{entries:webAdmin,deferred:['remaining-inline']}),
  group('web-admin-dashboard','Selected English-only admin dashboard. '+moderationNote,'legal_veterinary',{entries:adminDashboard,deferred:['remaining-inline-and-dynamic']}),
  group('shared-support','Web and native support intake and case history; not emergency response or resolution. '+privacyNote,row=>row.key==='notice'?'legal_veterinary':'legal',conditionalDictionary('src/lib/support/intake.js','supportCopy')),
  group('shared-support-notifications','Web and native support notifications; in-app only, not an email, SMS or push delivery claim.','legal',conditionalDictionary('src/lib/support/notifications.js','supportNotificationCopy')),
  group('shared-account-deletion','Test web and native deletion-request intake. '+privacyNote,'legal',conditionalDictionary('src/lib/legal/account-deletion.js','deletionCopy'),{confirmation:'Keep the exact confirmation token REQUEST DELETION unchanged.', 'withdraw-confirmation':'Keep the exact confirmation token WITHDRAW REQUEST unchanged.'}),
  group('web-appointments','Selected English-only booking and provider availability controls. '+bookingNote,criticalBooking,{entries:webAppointment,deferred:['remaining-inline-and-client-feedback']}),
 ];
 return results;
}
