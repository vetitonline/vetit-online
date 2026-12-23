import {ModerationError,moderationSubject,normalizeModerationCommand} from './workflow.js';

/** Session-injected UI coordinator. Never supplies identity, roles or publication
 * authority. Server authorization remains mandatory for every request. */
export function createModerationWorkspace({client,getSession,kind,subject,requestId=()=>crypto.randomUUID()}){
 moderationSubject(kind,subject);
 let data=null,busy=false,blocked=true,lastPayload='',lastKey='',principal=null,refreshing=null,activeRequest=null;
 const check=signal=>{if(signal.aborted)throw new ModerationError('The review was closed. Refresh before continuing.',401);};
 async function session(signal){check(signal);const value=await getSession();check(signal);if(!value?.accessToken||typeof value.userId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.userId))throw new ModerationError('Sign in to the Test environment.',401);return value;}
 function sameUser(value,expected){if(value.userId!==expected)throw new ModerationError('Account changed. Refresh the case.',401);}
 async function run(operation){
  if(busy)throw new ModerationError('An operation is already running.',409);
  busy=true;const controller=new AbortController();activeRequest=controller;
  try{return await operation(controller.signal);}catch(error){if([401,403,409].includes(error?.status))blocked=true;if([401,403].includes(error?.status))data=null;throw error;}finally{if(activeRequest===controller){activeRequest=null;busy=false;}}
 }
 return{
  snapshot:()=>({data,busy,refreshRequired:blocked}),
  cancel:()=>{activeRequest?.abort();data=null;blocked=true;principal=null;},
  refresh:()=>{
   if(refreshing)return refreshing;
   const attempt=run(async signal=>{data=null;blocked=true;principal=null;const before=await session(signal);check(signal);const result=await client.status(kind,subject,{...before,signal});sameUser(await session(signal),before.userId);check(signal);data=result;principal=before.userId;blocked=false;lastPayload='';lastKey='';return result;}).finally(()=>{if(refreshing===attempt)refreshing=null;});
   refreshing=attempt;return attempt;
  },
  submit:(action,fields={})=>run(async signal=>{
   if(blocked)throw new ModerationError('Refresh the case before making changes.',409);
   const c=data?.case;
   if(action==='open'&&c&&!['rejected','corrections'].includes(c.state))throw new ModerationError('Only corrected or unsubmitted subjects may be submitted.');
   const payload=action==='open'?{action,kind,subject}:{action,caseId:c?.caseId,version:c?.version,reasons:fields.reasons??[],note:fields.note??'',correction:fields.correction??''};
   const serialized=JSON.stringify(payload);
   if(serialized!==lastPayload){lastPayload=serialized;lastKey=requestId();}
   const command=normalizeModerationCommand(action==='open'?payload:{...payload,requestId:lastKey});
   const before=await session(signal);sameUser(before,principal);check(signal);
   // The open RPC does not accept a request key; never retry its uncertain
   // delivery until a fresh read confirms the current case. Other decisions
   // preserve the request key for the existing idempotent RPC.
   if(action==='open')blocked=true;
   const result=await client.command(command,{...before,signal});sameUser(await session(signal),principal);check(signal);
   blocked=true; // Never decide from a stale snapshot after any accepted mutation.
   return result;
  }),
 };
}
