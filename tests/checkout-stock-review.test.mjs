import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as checkoutHold from '../src/lib/commerce/checkout-hold.js';
import * as stock from '../src/lib/commerce/stock-review.js';
import * as returnPolicyPreview from '../src/lib/commerce/return-policy-preview.js';
import * as quoteContract from '../src/lib/commerce/checkout-quote.js';
import * as selections from '../src/lib/commerce/selection-quote.js';
import {requestCheckoutQuote,QuoteClientError} from '../src/lib/commerce/quote-client.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {createNativeCheckoutReview} from '../mobile/src/checkout-review.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import {formatWorkspaceMoney} from '../src/lib/marketplace/workspace-copy.js';
const source=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const listing=id(1),variant=id(2),large=id(3),base=id(4),actor=id(5),origin='https://test.example.invalid';
const lines=[{listingId:listing,variantId:variant,quantity:2},{listingId:listing,variantId:large,quantity:1},{listingId:base,quantity:1}];
const products=[{id:listing,title:'Dog food',category:'Food',sellerName:'Shop',priceMinor:1000,priceIsFrom:true,currencyCode:'INR',variants:[{id:variant,label:'Small',active:true,priceMinor:1000,currencyCode:'INR'},{id:large,label:'Large',active:true,priceMinor:2000,currencyCode:'INR'}]},
 {id:base,title:'Bowl',category:'Bowls',sellerName:'Shop',priceMinor:500,priceIsFrom:false,currencyCode:'INR'}];
const quote=selections.calculateSelectionQuote({lines},products);
const reviewedRows=[{listingId:listing,variantId:variant,quantity:2,state:'available'},{listingId:listing,variantId:large,quantity:1,state:'insufficient'}];
const reviewed={...quote,apiVersion:1,lines:quote.lines.map((line,i)=>({...line,stockAvailability:['available','insufficient','unverified'][i]}))};
test('stock review is a separate exact Test flag; no inference from catalogue prices',()=>{
 assert.equal(stock.allowTestCheckoutAvailability(TEST_SUPABASE_ORIGIN,'true'),true);
 assert.equal(stock.allowTestCheckoutAvailability(TEST_SUPABASE_ORIGIN,'false'),false);
 assert.equal(stock.allowTestCheckoutAvailability('https://aaqnglzqcfdytythqzju.supabase.co','true'),false);
 assert.equal(stock.stockReviewLabel(undefined),'Stock has not been checked.');
 assert.equal(stock.normalizeStockReviewState('available',null),'unverified');
 assert.equal(stock.normalizeStockReviewState('available',variant),'available');
});
test('review groups exact variant requests, reports availability without inventory or holds',async()=>{
 let calls=0;
 const result=await stock.reviewCheckoutStock(quote,async args=>{calls++;assert.deepEqual(args,{p_lines:[{listing_id:listing,variant_id:variant,quantity:2},{listing_id:listing,variant_id:large,quantity:1}]});return{data:[{...reviewedRows[1],quantityOnHand:32},{...reviewedRows[0],stockId:id(6)}],error:null};});
 assert.equal(calls,1);assert.deepEqual(result.lines.map(row=>row.stockAvailability),['available','insufficient','unverified']);assert.equal(result.subtotalMinor,quote.subtotalMinor);
 assert.equal(result.checkoutEnabled,false);assert.equal(result.totalMinor,null);assert.doesNotMatch(JSON.stringify(result),/quantityOnHand|stockId/);
 const baseQuote=selections.calculateSelectionQuote({lines:[lines[2]]},products);
 const baseResult=await stock.reviewCheckoutStock(baseQuote,()=>{throw Error('Must not call');});assert.equal(baseResult.lines[0].stockAvailability,'unverified');
});
test('partial, duplicate, foreign, changed quantity, malformed or failed RPC returns all unverified',async()=>{
 for(const data of [[reviewedRows[0]],[reviewedRows[0],reviewedRows[0]],[reviewedRows[0],{...reviewedRows[1],listingId:base}],[reviewedRows[0],{...reviewedRows[1],quantity:99}],[reviewedRows[0],{...reviewedRows[1],state:'paid'}],null]){
  const r=await stock.reviewCheckoutStock(quote,async()=>({data,error:null}));assert.deepEqual(r.lines.map(x=>x.stockAvailability),['unverified','unverified','unverified']);
 }
 const error=await stock.reviewCheckoutStock(quote,async()=>{throw Error('private');});assert.equal(error.subtotalMinor,quote.subtotalMinor);assert.ok(error.lines.every(r=>r.stockAvailability==='unverified'));
});
test('actual authenticated quote route calls only the read RPC when Test flag is enabled',async()=>{
 const output=ts.transpileModule(source('src/pages/api/checkout/quote.ts').replaceAll('import.meta.env','env'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const env={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_CHECKOUT_STOCK_REVIEW:'true'},exports={};let calls=0,policyCalls=0,signed=true;
 const modules={'../../../lib/api/read-bounded-body':{readBoundedBody:request=>request.text()},'../../../lib/commerce/checkout-quote.js':quoteContract,'../../../lib/commerce/selection-quote.js':selections,'../../../lib/commerce/stock-review.js':stock,'../../../lib/commerce/return-policy-preview.js':returnPolicyPreview,'../../../lib/commerce/checkout-hold.js':checkoutHold,'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>signed?{state:'authenticated',user:{id:actor},supabase:{}}:{state:'unauthenticated'}},'../../../lib/marketplace/featured-products':{getMarketplaceProducts:async()=>({state:'available',products})},'../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(_client,name,args)=>{if(name==='vetit_return_policy_previews'){policyCalls++;assert.equal(args.p_lines.length,2);return{data:{state:'available',rows:args.p_lines.map(l=>({listingId:l.listing_id,variantId:l.variant_id,state:'review_required'}))},error:null};}calls++;assert.equal(name,'review_buyer_variant_availability');assert.equal(args.p_lines.length,2);return{data:reviewedRows,error:null};}}};
 new Function('require','exports','env',output)(name=>modules[name],exports,env);
 const post=async()=>exports.POST({request:new Request(origin+'/api/checkout/quote',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({lines})}),cookies:{}});
 let r=await post();assert.equal(r.status,200);assert.deepEqual((await r.json()).lines.map(l=>l.stockAvailability),['available','insufficient','unverified']);assert.equal(calls,1);
 env.VETIT_TEST_CHECKOUT_STOCK_REVIEW='false';r=await post();assert.ok((await r.json()).lines.every(l=>l.stockAvailability===undefined));assert.equal(calls,1);
 env.VETIT_TEST_CHECKOUT_STOCK_REVIEW='true';env.PUBLIC_SUPABASE_URL='https://aaqnglzqcfdytythqzju.supabase.co';r=await post();assert.ok((await r.json()).lines.every(l=>l.stockAvailability===undefined));assert.equal(calls,1);
 env.VETIT_TEST_RETURN_POLICY_RELEASES='true';r=await post();assert.ok((await r.json()).lines.every(l=>l.returnPolicyPreview===undefined));assert.equal(policyCalls,0);
 env.PUBLIC_SUPABASE_URL=TEST_SUPABASE_ORIGIN;env.VETIT_TEST_CHECKOUT_STOCK_REVIEW='false';r=await post();assert.ok((await r.json()).lines.every(l=>l.returnPolicyPreview.state==='review_required'));assert.equal(policyCalls,1);
 signed=false;assert.equal((await post()).status,401);assert.equal(calls,1);assert.equal(policyCalls,1);
});
test('shared client displays only validated states and treats legacy or base product as unconfirmed',async()=>{
 const read=body=>requestCheckoutQuote(lines,{baseUrl:origin,fetchImpl:async()=>Response.json(body)});
 assert.deepEqual((await read(reviewed)).lines.map(l=>l.stockAvailability),['available','insufficient','unverified']);
 const wrong={...reviewed,lines:[{...reviewed.lines[0],stockAvailability:'paid'},reviewed.lines[1],{...reviewed.lines[2],stockAvailability:'available'}]};
 assert.deepEqual((await read(wrong)).lines.map(l=>l.stockAvailability),['unverified','insufficient','unverified']);
 assert.ok((await read({...quote,apiVersion:1})).lines.every(l=>l.stockAvailability===undefined));
 await assert.rejects(read({...reviewed,checkoutEnabled:true}),{status:503});
});
test('actual native checkout presents availability without payment and clears on cart change',async()=>{
 const session={snapshot:()=>({userId:actor}),getSession:async()=>({userId:actor,accessToken:'token'}),subscribe:()=>()=>{}};
 const props={session,lines,apiBaseUrl:origin,testApiOrigin:origin,language:'en'};
 const ui=mountNativeComponent('NativeCheckoutReview.tsx','NativeCheckoutReview',props,{'./NativeCheckoutDestination':{NativeCheckoutDestination:'NativeCheckoutDestination'},'./checkout-review.js':{createNativeCheckoutReview:options=>createNativeCheckoutReview({...options,read:async()=>reviewed})}});
 ui.button('Check current prices').props.onPress();await drainNativeTasks();ui.render();
 assert.match(ui.text(),/appears available.*not reserved/);assert.match(ui.text(),/Not enough stock/);assert.match(ui.text(),/Stock could not be confirmed/);
 props.lines=[{...lines[0],quantity:3}];ui.render();assert.doesNotMatch(ui.text(),/Not enough stock/);ui.unmount();
});
test('actual browser checkout script renders all stock labels and clears them when cart changes',async()=>{
 const code=source('src/pages/checkout.astro').split('<script>')[1].split('</script>')[0];
 const output=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const el=()=>({children:[],textContent:'',events:{},replaceChildren(){this.children=[];},append(...nodes){this.children.push(...nodes);},addEventListener(name,fn){this.events[name]=fn;}});
 const ids=new Map(['quote-status','quote-lines','quote-subtotal','quote-signin','quote-refresh'].map(id=>[id,el()]));
 const window={events:{},addEventListener(n,fn){this.events[n]=fn;},setTimeout,clearTimeout};
 const modules={'../lib/commerce/stock-review.js':stock,'../lib/commerce/return-policy-preview.js':returnPolicyPreview,'../lib/commerce/quote-client.js':{requestCheckoutQuote:async input=>{assert.deepEqual(input,lines);return reviewed;},QuoteClientError},'../lib/commerce/selection-quote.js':selections,'../lib/marketplace/workspace-copy.js':{formatWorkspaceMoney}};
 new Function('require','exports','document','window','localStorage',output)(name=>modules[name],{},{getElementById:id=>ids.get(id),createElement:el},window,{getItem:()=>JSON.stringify(lines.map(l=>({id:l.listingId,variantId:l.variantId,quantity:l.quantity})))});
 await ids.get('quote-refresh').events.click();const dom=ids.get('quote-lines');assert.deepEqual(dom.children.map(row=>row.children[2].textContent),reviewed.lines.map(l=>stock.stockReviewLabel(l.stockAvailability)));
 window.events.storage({key:'vetit-cart-v1'});assert.equal(dom.children.length,0);assert.match(ids.get('quote-status').textContent,/cart changed/);
});
test('unapplied read RPC uses authorized publication, India price and default unreserved quantity, no mutation',()=>{
 const sql=source('supabase/test-project/buyer-stock-review.proposal.sql');
 assert.match(sql,/auth.uid\(\) is null/);assert.match(sql,/jsonb_array_length\(p_lines\) not between 1 and 50/);assert.match(sql,/having count\(\*\)>1/);
 for(const condition of [/b.verification_status='verified'/,/c.moderation_status='active'/,/lm.market_code='IN'/,/lm.compliance_status='approved'/,/m.currency_code='INR'/,/v.active_status/,/i.stock_location is null/,/l.moderation_status='published'/,/quantity_on_hand-i.quantity_reserved/])assert.match(sql,condition);
 assert.match(sql,/case when s.id is null then 'unverified' when s.available>=r.quantity then 'available' else 'insufficient' end/);
 assert.doesNotMatch(sql,/insert into|update public\.|delete from/);assert.match(sql,/revoke all on function public.review_buyer_variant_availability\(jsonb\) from public,anon,authenticated;\s*grant execute[\s\S]*to authenticated/);
 assert.match(source('.env.example'),/VETIT_TEST_CHECKOUT_STOCK_REVIEW=false/);
});
