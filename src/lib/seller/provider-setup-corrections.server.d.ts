type Auth={state:'authenticated';user:{id:string}}|{state:'unauthenticated'|'unavailable'};
export function handleProviderSetupCorrection<A extends Auth>(request:Request,options:{enabled:boolean;authenticate:()=>Promise<A>;invoke:(auth:Extract<A,{state:'authenticated'}>,name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>}):Promise<Response>;
