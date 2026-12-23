import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {getModerationStatus,getModerationQueue,requestModeration,type ModerationCommand,type SubjectKind} from '../../src/lib/moderation/workflow.js';

/** Native contract adapter, no token storage or implicit production origin.
 * Caller supplies a verified session; native sign-in/screens are separate work.
 */
export function createMobileModerationClient(config:{apiBaseUrl:string;testApiOrigin:string;fetchImpl?:typeof fetch}){
 const baseUrl=resolveMobileApiBase(config.apiBaseUrl,config.testApiOrigin);
 function options(session:{userId:string;accessToken:string;signal?:AbortSignal}){
  if(!session.accessToken?.trim()||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(session.userId))throw new Error('A signed-in Test session is required.');
  return{baseUrl,testOrigin:config.testApiOrigin,fetchImpl:config.fetchImpl,accessToken:session.accessToken,expectedUserId:session.userId,signal:session.signal};
 }
 return{
  queue:(params:URLSearchParams,session:{userId:string;accessToken:string;signal?:AbortSignal})=>getModerationQueue(options(session),params),
  status:(kind:SubjectKind,subject:string,session:{userId:string;accessToken:string;signal?:AbortSignal})=>getModerationStatus(options(session),kind,subject),
  command:(command:ModerationCommand,session:{userId:string;accessToken:string;signal?:AbortSignal})=>requestModeration(options(session),command),
 };
}
