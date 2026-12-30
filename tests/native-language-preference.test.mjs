import test from 'node:test';
import assert from 'node:assert/strict';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import * as preference from '../src/lib/i18n/language-preference.js';
import * as globalLocale from '../src/lib/i18n/global-locales.js';
import {INDIAN_LANGUAGE_CODES} from '../src/lib/i18n/locales.js';

const mount=props=>mountNativeComponent('NativeLanguagePreference.tsx','NativeLanguagePreference',props,
 {'../../src/lib/i18n/language-preference.js':preference,'../../src/lib/i18n/global-locales.js':globalLocale});
test('actual India picker rejects international and unreviewed advanced tags but saves available variants',async()=>{
 const selected=[];let closed=0;
 const ui=mount({state:{...preference.languagePreference('en'),persistence:'saved'},onChoose:async value=>{selected.push(value);return true;},onClose:()=>closed++});
 try{
  ui.input('Find language','Japanese');assert.match(ui.text(),/No matching languages/);assert.equal(ui.button('Japanese'),undefined);
  assert.equal(ui.nodes().some(n=>n.type==='TextInput'&&n.props.accessibilityLabel==='Preferred language code'),false);
  ui.button('Advanced language tag').props.onPress();ui.render();
  for(const tag of ['zh-Hant-TW','ta-IN','hi-Latn','<invalid>']){
   ui.input('Preferred language code',tag);const save=ui.button('Save language preference');assert.equal(save.props.disabled,true);save.props.onPress();
  }
  await drainNativeTasks();assert.deepEqual(selected,[]);
  ui.input('Preferred language code','hi-IN');ui.button('Save language preference').props.onPress();await drainNativeTasks();assert.deepEqual(selected,['hi-in']);
  ui.button('Close language settings').props.onPress();assert.equal(closed,1);
 }finally{ui.unmount();}
});

test('actual India picker exposes exactly English and the 22 scheduled languages, marking unfinished options',async()=>{
 const selected=[];
 const ui=mount({state:{...preference.languagePreference('en'),persistence:'saved'},onChoose:async value=>{selected.push(value);return true;},onClose:()=>{}});
 try{
  assert.ok(ui.button('English'));assert.ok(ui.button('Hindi'));
  for(let i=0;i<3&&ui.button('Show more languages');i++){ui.button('Show more languages').props.onPress();ui.render();}
  const choices=ui.nodes().filter(n=>n.type==='Pressable'&&typeof n.props.accessibilityLabel==='string');
  assert.equal(choices.length,23);
  const expected=preference.languageOptions.filter(o=>INDIAN_LANGUAGE_CODES.includes(o.code));
  assert.deepEqual(new Set(choices.map(n=>n.props.accessibilityLabel)),new Set(expected.map(o=>o.label)));
  for(const choice of choices)assert.equal(choice.props.disabled,!['English','Hindi'].includes(choice.props.accessibilityLabel));
  ui.input('Find language','தமிழ்');const tamil=ui.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityLabel==='Tamil');
  assert.ok(tamil);assert.equal(tamil.props.disabled,true);assert.match(ui.text(),/Tamil \(translation pending\)/);
  tamil.props.onPress();ui.render();assert.match(ui.text(),/Selected: English/);
  ui.input('Find language','Hindi');ui.button('Hindi').props.onPress();ui.render();
  ui.button('Save language preference').props.onPress();await drainNativeTasks();assert.deepEqual(selected,['hi']);
 }finally{ui.unmount();}
});
test('legacy unavailable preference shows English and late restoration does not overwrite an edit',()=>{
 const props={state:{...preference.languagePreference('ja'),persistence:'saved'},onChoose:async()=>true,onClose:()=>{}};
 const ui=mount(props);
 try{
  assert.match(ui.text(),/Selected: English/);assert.match(ui.text(),/Saved language is not available in India yet/);
  assert.equal(props.state.requestedLanguage,'ja');
  props.state={...preference.languagePreference('hi'),persistence:'saved'};ui.render();ui.render();assert.match(ui.text(),/Selected: Hindi/);
  ui.button('English').props.onPress();ui.render();
  props.state={...preference.languagePreference('hi'),persistence:'saved'};ui.render();ui.render();assert.match(ui.text(),/Selected: English/);
 }finally{ui.unmount();}
});
