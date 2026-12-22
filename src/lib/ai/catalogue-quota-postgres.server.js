// Disposable DB only. The trusted authenticator supplies the verified account.
// A successful autocommitted receipt is required; unknown results fail closed.
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function createPostgresTestCatalogueQuota({pool,enabled=false,databaseMode}={}){
 return async({userId,signal}={})=>{
  if(enabled!==true||databaseMode!=='disposable-test'||!signal||signal.aborted||
     typeof userId!=='string'||!UUID.test(userId)||typeof pool?.query!=='function')return false;
  try{
   const identity=await pool.query("select current_database() name, host(inet_server_addr()) address");
   if(signal.aborted||identity.rows?.length!==1||identity.rows[0].name!=='vetit_payment_inbox_scratch'||identity.rows[0].address!=='127.0.0.1')return false;
   const result=await pool.query('select vetit_ai.reserve_catalogue_request($1::uuid) as admitted',[userId]);
   return !signal.aborted&&result.rows?.length===1&&result.rows[0].admitted===true;
  }catch{return false;}
 };
}
