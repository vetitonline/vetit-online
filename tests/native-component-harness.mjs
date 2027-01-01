// Offline hook/event harness for actual TSX source. NOT React Native rendering,
// layout, accessibility-engine, secure-storage or device acceptance.
import * as fulfilmentQueue from '../src/lib/seller/fulfilment-queue.js';
import * as dispatchAddress from '../src/lib/seller/dispatch-address.js';
import * as testEndpoints from '../src/lib/supabase/test-endpoints.js';
import * as returnPolicyPreview from '../src/lib/commerce/return-policy-preview.js';
import * as stockReview from '../src/lib/commerce/stock-review.js';
import fs from 'node:fs';
import ts from 'typescript';
import * as workflow from '../src/lib/moderation/workflow.js';
import * as workspace from '../src/lib/moderation/session-workspace.js';
import * as animalReminders from '../src/lib/buyer/animal-reminders.js';
import * as animalProfiles from '../src/lib/buyer/animal-profiles.js';
import * as verifiedReviews from '../src/lib/buyer/verified-reviews.js';
import * as favourites from '../src/lib/buyer/favourites.js';
import * as returnIntake from '../src/lib/buyer/return-intake.js';
import * as orderSummaryExport from '../src/lib/buyer/order-summary-export.js';
import * as repeatBasket from '../src/lib/buyer/order-repeat-basket.js';
import * as quoteClient from '../src/lib/commerce/quote-client.js';
import * as stockHealth from '../src/lib/seller/stock-health.js';
import * as bulkStock from '../src/lib/seller/bulk-stock.js';
import * as orderRepeat from '../src/lib/buyer/order-repeat.js';
import * as parcelSupport from '../src/lib/support/parcel-context.js';
import * as buyerParcels from '../src/lib/buyer/order-parcels.js';
import * as appointmentFinance from '../src/lib/services/appointment-finance.js';
import * as buyerCopy from '../src/lib/marketplace/workspace-copy.js';
import * as providerAppointmentActions from '../mobile/src/provider-appointment-actions.js';
import * as providerSetupCorrectionNative from '../mobile/src/provider-setup-corrections.js';
import * as directoryClaimNative from '../mobile/src/directory-claim.js';
export function mountNativeComponent(filename,exportName,props,extraModules={},nativeOverrides={}){
 const slots=[];let cursor=0,tree,effects=[];
 const same=(a,b)=>a&&b&&a.length===b.length&&a.every((value,i)=>Object.is(value,b[i]));
 const react={
  Fragment:'Fragment',createElement:(type,attributes,...children)=>({type,props:{...attributes,children},children}),
  useState:initial=>{const i=cursor++;if(!slots[i])slots[i]={value:typeof initial==='function'?initial():initial};return[slots[i].value,value=>{slots[i].value=typeof value==='function'?value(slots[i].value):value;}];},
  useRef:initial=>{const i=cursor++;return slots[i]??(slots[i]={current:initial});},
  useMemo:(make,deps)=>{const i=cursor++;if(!slots[i]||!same(slots[i].deps,deps))slots[i]={value:make(),deps};return slots[i].value;},
  useCallback:(fn,deps)=>react.useMemo(()=>fn,deps),
  useEffect:(setup,deps)=>{const i=cursor++;if(!slots[i]||!same(slots[i].deps,deps)){const previous=slots[i];slots[i]={setup,deps,cleanup:previous?.cleanup};effects.push(slots[i]);}},
 };
 const native=Object.fromEntries(['View','Text','TextInput','Pressable','ActivityIndicator'].map(name=>[name,name]));
 native.StyleSheet={create:styles=>styles};native.Keyboard={dismiss:()=>{}};
 const openedLinks=[];native.Linking={openURL:async url=>{openedLinks.push(url);}};
 const lifecycle=new Set();native.AppState={addEventListener:(_event,callback)=>{lifecycle.add(callback);return{remove:()=>lifecycle.delete(callback)};}};
 Object.assign(native,nativeOverrides);
 const modules={'../../src/lib/seller/fulfilment-queue.js':fulfilmentQueue,'./NativeCatalogueImport':{NativeCatalogueImport:'NativeCatalogueImport'},'./NativeProviderSetupCorrection':{NativeProviderSetupCorrection:'NativeProviderSetupCorrection'},'./provider-setup-corrections.js':providerSetupCorrectionNative,'./NativeDirectoryInterest':{NativeDirectoryInterest:'NativeDirectoryInterest'},'./NativeDirectoryCorrection':{NativeDirectoryCorrection:'NativeDirectoryCorrection'},'./directory-claim.js':directoryClaimNative,'./NativeDirectoryClaim':{NativeDirectoryClaim:'NativeDirectoryClaim'},react:{__esModule:true,default:react,...react},'react-native':native,'../../src/lib/moderation/workflow.js':workflow,'../../src/lib/moderation/session-workspace.js':workspace,'../../src/lib/marketplace/workspace-copy.js':buyerCopy,'../../src/lib/services/appointment-finance.js':appointmentFinance,'../../src/lib/commerce/stock-review.js':stockReview,'../../src/lib/commerce/return-policy-preview.js':returnPolicyPreview,'../../src/lib/buyer/order-parcels.js':buyerParcels,'../../src/lib/support/parcel-context.js':parcelSupport,'../../src/lib/buyer/order-repeat.js':orderRepeat,'../../src/lib/seller/stock-health.js':stockHealth,'./NativeStockHealth':{NativeStockHealth:'NativeStockHealth'},'./NativeBulkStock':{NativeBulkStock:'NativeBulkStock'},'../../src/lib/seller/bulk-stock.js':bulkStock,'../../src/lib/buyer/order-repeat-basket.js':repeatBasket,'../../src/lib/buyer/order-summary-export.js':orderSummaryExport,'../../src/lib/commerce/quote-client.js':quoteClient,'./NativeRepeatBasket':{NativeRepeatBasket:'NativeRepeatBasket'},'./provider-appointment-actions.js':providerAppointmentActions,'./NativeProviderSchedule':{NativeProviderSchedule:'NativeProviderSchedule'},'./NativeInventoryAdjustment':{NativeInventoryAdjustment:'NativeInventoryAdjustment'},'./NativeInitialStock':{NativeInitialStock:'NativeInitialStock'},'./NativeDispatchAddress':{NativeDispatchAddress:'NativeDispatchAddress'},'./NativeCancellationIntake':{NativeCancellationIntake:'NativeCancellationIntake'},'./NativeReturnIntake':{NativeReturnIntake:'NativeReturnIntake'},'../../src/lib/buyer/return-intake.js':returnIntake,'./NativeLegalPreview':{NativeLegalPreview:'NativeLegalPreview'},'./NativeAccountDeletion':{NativeAccountDeletion:'NativeAccountDeletion'},'./NativeCommunity':{NativeCommunity:'NativeCommunity'},'./NativeFavourites':{NativeFavourites:'NativeFavourites'},'./NativeVerifiedReviews':{NativeVerifiedReviews:'NativeVerifiedReviews'},'./NativeAnimalProfiles':{NativeAnimalProfiles:'NativeAnimalProfiles'},'./NativeAnimalReminders':{NativeAnimalReminders:'NativeAnimalReminders'},'../../src/lib/buyer/animal-reminders.js':animalReminders,'../../src/lib/buyer/animal-profiles.js':animalProfiles,'./NativePublicReviews':{NativePublicReviews:'NativePublicReviews'},'../../src/lib/buyer/verified-reviews.js':verifiedReviews,'../../src/lib/buyer/favourites.js':favourites,'./NativeSupport':{NativeSupport:'NativeSupport'},'./NativeSupportHistory':{NativeSupportHistory:'NativeSupportHistory'},'./NativePaymentNotifications':{NativePaymentNotifications:'NativePaymentNotifications'},'./NativeOrderNotifications':{NativeOrderNotifications:'NativeOrderNotifications'},'./NativeReturnHistory':{NativeReturnHistory:'NativeReturnHistory'},'./NativeBuyerOrders':{NativeBuyerOrders:'NativeBuyerOrders'},'./NativeSupportNotifications':{NativeSupportNotifications:'NativeSupportNotifications'},'../../src/lib/seller/dispatch-address.js':dispatchAddress,'../../src/lib/supabase/test-endpoints.js':testEndpoints,'./NativeCheckoutHold':{NativeCheckoutHold:'NativeCheckoutHold'},...extraModules};
 const source=fs.readFileSync(new URL('../mobile/src/'+filename,import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
 const exports={};new Function('require','exports',compiled)(name=>{if(!(name in modules))throw Error('Unexpected component dependency');return modules[name];},exports);
 const all=(value,out=[])=>{if(Array.isArray(value))value.forEach(child=>all(child,out));else if(value&&typeof value==='object'){out.push(value);all(value.children,out);}return out;};
 const text=value=>Array.isArray(value)?value.map(text).join(''):value&&typeof value==='object'?text(value.children):typeof value==='string'?value:'';
 const api={
  openedLinks,
  render:()=>{cursor=0;effects=[];tree=exports[exportName](props);for(const effect of effects){effect.cleanup?.();effect.cleanup=effect.setup();}return tree;},
  nodes:()=>all(tree),text:()=>text(tree),
  input:(label,value)=>{const input=all(tree).find(n=>n.type==='TextInput'&&n.props.accessibilityLabel===label);if(!input)throw Error('Expected labelled input');input.props.onChangeText(value);api.render();},
  button:label=>all(tree).find(n=>n.type==='Pressable'&&text(n.children)===label),
  replayEffects:()=>{for(const effect of slots.filter(s=>s?.setup)){effect.cleanup?.();effect.cleanup=effect.setup();}},
  appState:value=>{for(const listener of lifecycle)listener(value);api.render();},
  unmount:()=>{for(const effect of slots.filter(s=>s?.setup))effect.cleanup?.();},
 };
 api.render();return api;
}
export async function drainNativeTasks(){for(let i=0;i<20;i++)await Promise.resolve();}
