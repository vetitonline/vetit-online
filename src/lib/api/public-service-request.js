/** A location POST is a public, anonymous read, not an account mutation.
 * Native requests have no Origin; browsers must be same-origin. Never accept
 * coordinates or other search parameters in the URL for this operation. */
export function serviceLocationPostStatus(request){
  const url=new URL(request.url);
  if(url.search)return 400;
  if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return 415;
  const origin=request.headers.get('origin');
  if(request.headers.get('sec-fetch-site')?.toLowerCase()==='cross-site'||origin!==null&&origin!==url.origin)return 403;
  return 0;
}
