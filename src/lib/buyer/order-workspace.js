import { requestBuyerOrders, BuyerOrderError } from './orders-client.js';

/** Request cancellation and stale-result protection shared by order UI adapters. */
export function createOrderWorkspace({ read = requestBuyerOrders, render }) {
  let revision = 0, active, disposed = false;
  let state = { phase: 'idle', mode: 'list', orders: [], detail: null, nextCursor: null };
  function publish(next) { state = next; render(state); }
  async function load({ orderId, more = false } = {}) {
    if (disposed || more && (!state.nextCursor || state.phase === 'loading')) return;
    active?.abort();
    const request = new AbortController(), version = ++revision;
    active = request;
    const previous = more ? state.orders : [];
    const cursor = more ? state.nextCursor : null;
    publish({ phase: 'loading', mode: orderId ? 'detail' : 'list', orders: previous, detail: null, nextCursor: cursor });
    let timer;
    try {
      const result = await Promise.race([read({ ...(orderId ? { orderId } : { limit: 20, ...(cursor ? { cursor } : {}) }), signal: request.signal }),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('Order request timed out'));
            request.abort();
          }, 10000);
          request.signal.addEventListener('abort', () => reject(new Error('Order request cancelled')), { once: true });
        }),
      ]);
      if (disposed || version !== revision) return;
      if (orderId) publish({ phase: 'ready', mode: 'detail', orders: [], detail: result, nextCursor: null });
      else {
        const orders = [...new Map([...previous, ...result.orders].map(order => [order.id, order])).values()];
        // A repeated cursor cannot make a load-more loop.
        publish({ phase: orders.length ? 'ready' : 'empty', mode: 'list', orders, detail: null, nextCursor: result.nextCursor === cursor ? null : result.nextCursor });
      }
    } catch (error) {
      if (disposed || version !== revision) return;
      const phase = error?.status === 401 ? 'signin' : error?.status === 404 ? 'notfound' : 'error';
      publish({ phase, mode: orderId ? 'detail' : 'list', orders: phase === 'signin' ? [] : previous, detail: null, nextCursor: phase === 'signin' ? null : cursor });
    } finally {
      clearTimeout(timer);
      if (active === request) active = undefined;
    }
  }
  return { load, dispose() { disposed = true; revision++; active?.abort(); } };
}


// Browser cookies can change between list pages or during a request. Bind
// each read to a verified principal, not a browser-provided customer scope.
export function createWebBuyerOrders({getIdentity,read=requestBuyerOrders,render}){
  let principal=null,epoch=0,disposed=false,workspace;
  const denied=()=>new BuyerOrderError('Session changed or unavailable.',401);
  const blank=()=>({phase:'idle',mode:'list',orders:[],detail:null,nextCursor:null});
  function make(){return createOrderWorkspace({render:state=>{
    // No previously loaded orders are visible while the cookie identity is uncertain.
    render(['loading','error'].includes(state.phase)?{...state,orders:[],detail:null}:state);
  },read:async options=>{
    const generation=epoch;
    const current=()=>!disposed&&generation===epoch&&!options.signal?.aborted;
    async function identity(){
      try{
        const user=await getIdentity(options.signal);
        if(!current()||typeof user?.userId!=='string'||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(user.userId))throw denied();
        return user.userId.toLowerCase();
      }catch{throw denied();}
    }
    try{
      const before=await identity();
      if(principal!==null&&principal!==before)throw denied();
      principal=before;
      let result;
      try{result=await read({...options,expectedUserId:before});}
      catch(error){if(await identity()!==before)throw denied();throw error;}
      if(await identity()!==before)throw denied();
      return result;
    }catch(error){if(current()&&error?.status===401)principal=null;throw error;}
  }});}
  workspace=make();
  return{
    load:options=>disposed?Promise.resolve():workspace.load(options),
    owner:()=>disposed?null:principal,
    clear(){if(disposed)return;epoch++;principal=null;workspace.dispose();workspace=make();render(blank());},
    dispose(){disposed=true;epoch++;principal=null;workspace.dispose();}
  };
}
