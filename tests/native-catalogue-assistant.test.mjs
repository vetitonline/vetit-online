import test from 'node:test';
import assert from 'node:assert/strict';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import * as preview from '../src/lib/ai/catalogue-assistant-preview.js';
const id='10000000-0000-4000-8000-000000000001';
const taxonomy={animals:[{slug:'dogs',label:'Dogs'}],categories:[{slug:'food',label:'Food'}]};
const destination={filters:{query:'food',animal:'dogs',category:'food',maxPriceRupees:500,sort:'newest'},webPath:'/products?q=food',apiUrl:'/api/catalog?q=food'};
test('actual native component requires one-time consent, previews filters, confirms and clears on background',async()=>{
 const session={snapshot:()=>({userId:id}),getSession:async()=>({userId:id,accessToken:'synthetic-token'}),subscribe:()=>()=>{}};
 const calls=[],applied=[];
 const ui=mountNativeComponent('NativeCatalogueAssistant.tsx','NativeCatalogueAssistant',
 {session,taxonomy,apiBaseUrl:'http://localhost:4321',testApiOrigin:'http://localhost:4321',onApply:f=>applied.push(f)},
 {'../../src/lib/ai/catalogue-assistant-preview.js':preview,'../../src/lib/ai/catalogue-assistant-client.js':{requestCatalogueSuggestion:async(input,options)=>{calls.push({input,options});return {state:'suggested',destination};}}});
 try{
  ui.render();ui.input('AI product search','dog food');ui.input('Search language code','ja');
  assert.equal(ui.button('Suggest filters').props.disabled,true);
  ui.nodes().find(n=>n.props?.accessibilityRole==='checkbox').props.onPress();ui.render();
  ui.button('Suggest filters').props.onPress();await drainNativeTasks();ui.render();
  assert.equal(calls.length,1);assert.equal(calls[0].input.language,'ja');assert.equal(calls[0].options.expectedUserId,id);
  assert.match(ui.text(),/Maximum: ₹500/);assert.equal(applied.length,0);
  ui.button('Apply suggested filters').props.onPress();await drainNativeTasks();ui.render();assert.equal(applied.length,1);
  assert.equal(ui.button('Suggest filters').props.disabled,true);assert.equal(ui.button('Apply suggested filters'),undefined);
  ui.input('AI product search','new query');ui.nodes().find(n=>n.props?.accessibilityRole==='checkbox').props.onPress();ui.render();ui.button('Suggest filters').props.onPress();await drainNativeTasks();ui.render();assert.ok(ui.button('Apply suggested filters'));
  ui.appState('background');assert.equal(ui.button('Apply suggested filters'),undefined);
 }finally{ui.unmount();}
});
