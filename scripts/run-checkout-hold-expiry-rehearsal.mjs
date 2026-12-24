// Deliberately opt-in local-only launcher. Does not install packages,
// create a database, change gates, access hosted Test or auto-start at boot.
import {pathToFileURL} from 'node:url';
import {isAbsolute} from 'node:path';
import {createUnpaidHoldExpiryWorker,createUnpaidHoldExpiryLoop} from '../src/lib/commerce/checkout-hold-expiry.server.js';
export function parseRehearsalOptions(args,env){
 if(args.length!==1||!['--once','--loop'].includes(args[0])||env.VETIT_HOLD_EXPIRY_REHEARSAL!=='1')throw Error('Explicit local rehearsal opt-in required.');
 const port=Number(env.VETIT_HOLD_REHEARSAL_PORT);
 if(!Number.isInteger(port)||port<1||port>65535||!env.VETIT_HOLD_REHEARSAL_USER||!/^\w[\w.-]{0,63}$/.test(env.VETIT_HOLD_REHEARSAL_USER))throw Error('Explicit disposable loopback port and user required.');
 // Reject libpq overrides; the driver is intentionally restricted to an exact
 // host/database and no connection URL is accepted.
 if(['PGHOST','PGHOSTADDR','PGSERVICE','PGSERVICEFILE','PGDATABASE','PGOPTIONS','DATABASE_URL'].some(k=>env[k]))throw Error('Remove inherited database target settings for the disposable rehearsal.');
 const module=env.VETIT_LOCAL_PG_MODULE;
 if(module&&!isAbsolute(module))throw Error('Optional local pg module must be an absolute path.');
 return{mode:args[0],port,user:env.VETIT_HOLD_REHEARSAL_USER,module};
}
async function main(){
 let pool;
 try{
  const config=parseRehearsalOptions(process.argv.slice(2),process.env);
  const pg=await import(config.module?pathToFileURL(config.module).href:'pg');
  const Pool=pg.Pool??pg.default?.Pool;if(typeof Pool!=='function')throw Error('Local pg package required.');
  pool=new Pool({host:'127.0.0.1',database:'vetit_checkout_hold_scratch',port:config.port,user:config.user,
   password:process.env.VETIT_HOLD_REHEARSAL_PASSWORD??'',ssl:false,max:1,connectionTimeoutMillis:4000,query_timeout:7000});
  // Never print pool errors, server diagnostics, environment values or account data.
  pool.on('error',()=>{});
  const worker=createUnpaidHoldExpiryWorker({pool,enabled:true,environment:'test',databaseMode:'disposable-local'});
  const report=r=>console.log(JSON.stringify(r));
  if(config.mode==='--once'){
   const r=await worker.runCycle();report(r);process.exitCode=r.state==='drained'?0:r.state==='bounded'?2:1;
  }else{
   await new Promise(resolve=>{
    let stopping=false;
    const stop=(code=0)=>{if(stopping)return;stopping=true;process.exitCode=code;setImmediate(async()=>{await supervisor.stop();process.off('SIGINT',onSignal);process.off('SIGTERM',onSignal);resolve();});};
    const onSignal=()=>stop();
    const supervisor=createUnpaidHoldExpiryLoop({worker,enabled:true,onResult:r=>{report(r);if(!['drained','bounded'].includes(r.state))stop(1);}});
    process.on('SIGINT',onSignal);process.on('SIGTERM',onSignal);supervisor.start();
   });
  }
 }catch{console.error('Local expiry rehearsal not started or not confirmed. Check explicit local configuration and the installed pg package; no credentials or diagnostics printed.');process.exitCode=1;}
 finally{if(pool)try{await pool.end();}catch{process.exitCode=1;}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
