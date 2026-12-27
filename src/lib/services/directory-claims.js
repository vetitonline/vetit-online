// Shared web/native client contract; deliberately no publication or payment command.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const base=['action','expectedActor','claimId'];
const fields={
 owner:{read:[...base,'businessId'],accept:[...base,'businessId','confirmed']},
 admin:{read:base,offer:[...base,'intakeId','businessId','claimantId','confirmed'],decide:[...base,'decisionId','outcome','reason','evidenceRef','ownershipChecked','identityChecked','conflictsChecked','confirmed']}
};
const invalid=()=>{throw new Error('Invalid directory claim request.');};
export function normalizeDirectoryClaimCommand(mode,input){
 const keys=Object.hasOwn(fields,mode)&&typeof input?.action==='string'&&Object.hasOwn(fields[mode],input.action)?fields[mode][input.action]:null;
 if(!keys||!exact(input,keys)||!uuid(input.expectedActor)||!uuid(input.claimId))invalid();
 for(const k of ['businessId','intakeId','claimantId','decisionId','evidenceRef'])if(keys.includes(k)&&!uuid(input[k]))invalid();
 if(keys.includes('confirmed')&&input.confirmed!==true)invalid();
 if(input.action==='offer'&&input.claimantId===input.expectedActor)invalid();
 if(input.action==='decide'){
  if(['ownershipChecked','identityChecked','conflictsChecked'].some(k=>typeof input[k]!=='boolean'))invalid();
  if(input.outcome==='associated'){
   if(input.reason!=='ownership-confirmed'||!input.ownershipChecked||!input.identityChecked||!input.conflictsChecked)invalid();
  }else if(input.outcome!=='rejected'||!['ownership-not-established','duplicate-or-conflict','withdrawn','account-ineligible'].includes(input.reason))invalid();
 }
 return Object.fromEntries(keys.map(k=>[k,input[k]]));
}
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
const receiptKeys=['scope','claimId','businessId','status','expiresAt','acceptedAt','decidedAt','published','providerVerified','bookingEnabled','feesActivated'];
export function projectDirectoryClaimReceipt(value,command){
 if(!exact(value,receiptKeys)||value.scope!=='private-claim-coordination'||value.claimId!==command.claimId||
  !uuid(value.businessId)||(command.businessId!==undefined&&value.businessId!==command.businessId)||
  !['offered','expired','awaiting-review','associated','rejected'].includes(value.status)||!date(value.expiresAt)||
  !(value.acceptedAt===null||date(value.acceptedAt))||!(value.decidedAt===null||date(value.decidedAt))||
  ['published','providerVerified','bookingEnabled','feesActivated'].some(k=>value[k]!==false))invalid();
 if(['offered','expired'].includes(value.status)&&(value.acceptedAt!==null||value.decidedAt!==null)||
  value.status==='awaiting-review'&&(!date(value.acceptedAt)||value.decidedAt!==null)||
  value.status==='associated'&&(!date(value.acceptedAt)||!date(value.decidedAt))||
  value.status==='rejected'&&!date(value.decidedAt)||
  command.action==='accept'&&!date(value.acceptedAt)||
  command.action==='decide'&&value.status!==command.outcome)invalid();
 return Object.fromEntries(receiptKeys.map(k=>[k,value[k]]));
}
