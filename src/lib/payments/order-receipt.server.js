// The reference is derived solely from the random internal hold UUID,
// not from the buyer, address, cart contents or any credentials. It is
// an opaque correlation key, NOT an idempotency guarantee or a credential.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export const isTestOrderReceipt=v=>typeof v==='string'&&/^vt_[0-9a-f]{32}$/.test(v);
export function testOrderReceipt(holdAttempt){
 if(!uuid(holdAttempt))throw Error('Invalid Test checkout intent.');
 return 'vt_'+holdAttempt.replaceAll('-','');
}
export function validOrderAmounts(order){
 const {amountMinor:amount,paidMinor:paid,dueMinor:due,attempts,status}=order??{};
 return Number.isSafeInteger(amount)&&amount>0&&Number.isSafeInteger(paid)&&paid>=0&&paid<=amount&&
  Number.isSafeInteger(due)&&due===amount-paid&&Number.isSafeInteger(attempts)&&attempts>=0&&
  ['created','attempted','paid'].includes(status)&&
  (status!=='created'||(attempts===0&&paid===0))&&
  (status!=='paid'||(attempts>0&&paid===amount))&&
  (status!=='attempted'||attempts>0);
}
