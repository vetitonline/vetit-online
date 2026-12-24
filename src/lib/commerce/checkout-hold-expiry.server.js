// Private, disposable-PostgreSQL-only unpaid hold worker. No HTTP route,
// hosted connection, credentials, cron, payment-aware release or auto-start.
const dbName='vetit_checkout_hold_scratch';
const safeCount=n=>Number.isSafeInteger(n)&&n>=0&&n<=25;
const knownFailure=new Set(['42501','55000','42P01','42883','40001','40P01','55P03','57014']);
const result=(state,batches=[],reason)=>({state,batches,released:batches.reduce((n,b)=>n+b.released,0),...(reason?{reason}:{})});
const privateError=code=>Object.assign(Error('Unpaid expiry cycle unavailable.'),{code});

/** One bounded batch transaction. The private SQL function holds the gate
 * row lock through the receipt read and commit. Only committed counts escape.
 * If COMMIT is ambiguous, do not claim success or retry within this cycle. */
async function batch(pool){
 let client,begun=false,committing=false,committed=false,discard=false;
 try{
  client=await pool.connect();
  const {rows:[target]}=await client.query("select current_database() as name, (inet_server_addr() is null or inet_server_addr() in ('127.0.0.1'::inet,'::1'::inet)) as local");
  if(target?.name!==dbName||target.local!==true)throw privateError('TARGET');
  await client.query('begin isolation level read committed');begun=true;
  await client.query("set local lock_timeout='2s'");
  await client.query("set local statement_timeout='5s'");
  await client.query("set local idle_in_transaction_session_timeout='8s'");
  // The bridge itself denies coexistence with payment bindings. Check as
  // well before draining, to stop earlier and give a private safe outcome.
  const {rows:[scope]}=await client.query("select to_regclass('vetit_payments.checkout_bindings') is null as unpaid");
  if(scope?.unpaid!==true)throw privateError('PAYMENT');
  const {rows:drained}=await client.query('select vetit_stock.drain_unpaid_api_expiries() as released');
  if(drained.length!==1||!safeCount(drained[0]?.released))throw privateError('RECEIPT');
  // Separate statement in this transaction reads the committed-to-be gate
  // update, not a stale pre-function statement snapshot.
  const {rows:gate}=await client.query(`select enabled, last_drained_at is null as has_more,
    coalesce(last_drained_at between clock_timestamp()-interval '90 seconds' and clock_timestamp(),false) as fresh
    from vetit_stock.checkout_hold_api_gate where singleton`);
  if(gate.length!==1||!['enabled','has_more','fresh'].every(k=>typeof gate[0][k]==='boolean')||
    gate[0].has_more===gate[0].fresh)throw privateError('RECEIPT');
  const receipt={released:drained[0].released,hasMore:gate[0].has_more,gateEnabled:gate[0].enabled,drainVerified:gate[0].fresh};
  committing=true;await client.query('commit');committed=true;
  return{state:'committed',receipt};
 }catch(error){
  if(begun&&!committed){try{await client.query('rollback');}catch{discard=true;}}
  if(committing){discard=true;return{state:'uncertain',reason:'commit_not_confirmed'};}
  if(!client||!begun)discard=true;
  const code=error?.code;
  return{state:'attention_required',reason:code==='TARGET'?'not_disposable_local_database':code==='PAYMENT'?'payment_aware_recovery_required':
    code==='RECEIPT'?'invalid_batch_receipt':knownFailure.has(code)?'database_guard_or_transaction_failure':'worker_unavailable'};
 }finally{if(client){try{client.release(discard||!committed&&committing);}catch{/* Pool cleanup cannot turn an unconfirmed write into success. */}}}
}

/** A gate-off scheduler must still drain outstanding unpaid holds if explicitly
 * started: enabled is the worker's separate configuration, not the DB gate.
 * This worker cannot open the creation gate or change the payment subsystem. */
export function createUnpaidHoldExpiryWorker({pool,enabled=false,environment,databaseMode,maxBatches=4}={}){
 if(!enabled)return{runCycle:async()=>result('disabled')};
 if(environment!=='test'||databaseMode!=='disposable-local'||typeof pool?.connect!=='function'||
   !Number.isSafeInteger(maxBatches)||maxBatches<1||maxBatches>4)throw Error('Disposable local expiry worker configuration required.');
 let active=null;
 async function run(){
  const batches=[];
  for(let i=0;i<maxBatches;i++){
   const b=await batch(pool);
   if(b.state!=='committed')return result(b.state,batches,b.reason);
   batches.push(b.receipt);
   if(b.receipt.drainVerified&&!b.receipt.hasMore)return result('drained',batches);
  }
  // Backlog remains; SQL heartbeat is null and reserve stays closed.
  return result('bounded',batches,'expiry_backlog_remains');
 }
 return{runCycle(){if(active)return active;active=run().finally(()=>{active=null;});return active;}};
}

/** Explicit supervisor for a disposable rehearsal. No timer until start().
 * A new tick is scheduled only after the previous cycle settles. A stop
 * cancels the queued tick but leaves a started transaction to settle. */
export function createUnpaidHoldExpiryLoop({worker,enabled=false,intervalMs=30000,onResult=()=>{},schedule=setTimeout,cancel=clearTimeout}={}){
 if(enabled&&(!worker||typeof worker.runCycle!=='function'||!Number.isSafeInteger(intervalMs)||intervalMs<10000||intervalMs>45000||typeof onResult!=='function'))throw Error('Invalid expiry loop configuration.');
 let running=false,timer=null,active=null;
 function tick(){
  if(!running||active)return;
  active=Promise.resolve().then(()=>running?worker.runCycle():result('disabled')).catch(()=>result('attention_required',[],'worker_unavailable')).then(value=>{
   try{onResult(value);}catch{/* An observer cannot alter a committed result. */}
   return value;
  }).finally(()=>{active=null;if(running)timer=schedule(()=>{timer=null;tick();},intervalMs);});
 }
 return{
  start(){if(!enabled||running)return false;running=true;tick();return true;},
  async stop(){running=false;if(timer!==null){cancel(timer);timer=null;}if(active)await active;},
  snapshot(){return{running,cycleActive:active!==null,scheduled:timer!==null};}
 };
}
