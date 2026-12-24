import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {mountNativeComponent} from './native-component-harness.mjs';
const source=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const options=[{slug:'',label:'All'},...['dogs','cats','fish','cattle','rabbits'].map(slug=>({slug,label:slug}))];
test('actual native species selector exposes stable option and selected IDs across every launch family',()=>{
 const changes=[],props={label:'Pets & livestock',testID:'shop-animal',options,selectedSlug:'',onSelect:slug=>{changes.push(slug);props.selectedSlug=slug;}};
 const ui=mountNativeComponent('ShopSelectionMenu.tsx','ShopSelectionMenu',props);
 const node=id=>ui.nodes().find(n=>n.props?.testID===id);
 for(const slug of ['dogs','cats','fish','cattle','rabbits','']){
  node('shop-animal-selected-'+(props.selectedSlug||'all')).props.onPress();ui.render();const key=slug||'all';
  assert.ok(node('shop-animal-option-'+key),key);node('shop-animal-option-'+key).props.onPress();ui.render();
  assert.ok(node('shop-animal-selected-'+key),key);assert.equal(node('shop-animal-selected-'+key).props.accessibilityState.expanded,false);
 }
 assert.deepEqual(changes,['dogs','cats','fish','cattle','rabbits','']);ui.unmount();
});
test('device smoke covers real taxonomy slugs and native tabs without creating an order or login',()=>{
 const flow=source('mobile/.maestro/species-tabs-smoke.yml'),app=source('mobile/App.tsx'),seed=source('supabase/test-project/development/marketplace-launch-taxonomy.sql');
 for(const slug of ['dogs','cats','fish','cattle','rabbits']){
  assert.ok(seed.includes("('"+slug+"'"));
  assert.ok(flow.includes('shop-animal-option-'+slug));assert.ok(flow.includes('shop-animal-selected-'+slug));
 }
 for(const tab of ['home','shop','services','cart','account'])assert.ok(flow.includes('tab-'+tab));
 assert.match(app,/<ShopSelectionMenu testID="shop-animal"/);assert.match(flow,/shop-animal-option-all/);assert.doesNotMatch(flow,/Send email code|Confirm stock hold|Confirm booking|Pay now|inputText:/);
});
