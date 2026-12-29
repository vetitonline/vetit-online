import test from 'node:test';
import assert from 'node:assert/strict';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
import * as preference from '../src/lib/i18n/language-preference.js';
import * as globalLocale from '../src/lib/i18n/global-locales.js';
test('actual native language controls accept international preference and explain English fallback',async()=>{
 const selected=[];let closed=0;
 const ui=mountNativeComponent('NativeLanguagePreference.tsx','NativeLanguagePreference',
 {state:{...preference.languagePreference('en'),persistence:'saved'},onChoose:async value=>{selected.push(value);return true;},onClose:()=>closed++},
 {'../../src/lib/i18n/language-preference.js':preference,'../../src/lib/i18n/global-locales.js':globalLocale});
 try{
  ui.input('Find language','Japanese');
  ui.button('Japanese').props.onPress();ui.render();assert.match(ui.text(),/English is used until/);
  ui.button('Save language preference').props.onPress();await drainNativeTasks();assert.deepEqual(selected,['ja']);
  assert.equal(ui.nodes().some(n=>n.type==='TextInput'&&n.props.accessibilityLabel==='Preferred language code'),false);
  ui.button('Advanced language tag').props.onPress();ui.render();
  ui.input('Preferred language code','zh-Hant-TW');ui.button('Save language preference').props.onPress();await drainNativeTasks();assert.deepEqual(selected,['ja','zh-hant-tw']);
  ui.input('Preferred language code','<invalid>');assert.equal(ui.button('Save language preference').props.disabled,true);
  ui.button('Close language settings').props.onPress();assert.equal(closed,1);
 }finally{ui.unmount();}
});

test('actual picker discovers every language by name and supports Indian-script search',async()=>{
 const selected=[];
 const ui=mountNativeComponent('NativeLanguagePreference.tsx','NativeLanguagePreference',
 {state:{...preference.languagePreference('en'),persistence:'saved'},onChoose:async value=>{selected.push(value);return true;},onClose:()=>{}},
 {'../../src/lib/i18n/language-preference.js':preference,'../../src/lib/i18n/global-locales.js':globalLocale});
 try{
  assert.ok(ui.button('English'));assert.ok(ui.button('Hindi'));
  for(let i=0;i<10&&ui.button('Show more languages');i++){ui.button('Show more languages').props.onPress();ui.render();}
  for(const option of preference.languageOptions)assert.ok(ui.button(option.label),option.label);
  ui.input('Find language','தமிழ்');assert.ok(ui.button('Tamil'));
  ui.button('Tamil').props.onPress();ui.render();
  assert.match(ui.text(),/Selected: Tamil/);
  ui.button('Save language preference').props.onPress();await drainNativeTasks();assert.deepEqual(selected,['ta']);
  ui.input('Find language','No-match-test');assert.match(ui.text(),/No matching languages/);
 }finally{ui.unmount();}
});
test('late storage restoration does not overwrite a language choice in progress',()=>{
 const props={state:{...preference.languagePreference('en'),persistence:'loading'},onChoose:async()=>true,onClose:()=>{}};
 const ui=mountNativeComponent('NativeLanguagePreference.tsx','NativeLanguagePreference',props,
 {'../../src/lib/i18n/language-preference.js':preference,'../../src/lib/i18n/global-locales.js':globalLocale});
 try{
  props.state={...preference.languagePreference('hi'),persistence:'saved'};ui.render();ui.render();assert.match(ui.text(),/Selected: Hindi/);
  ui.input('Find language','Tamil');ui.button('Tamil').props.onPress();ui.render();
  props.state={...preference.languagePreference('en'),persistence:'saved'};ui.render();ui.render();assert.match(ui.text(),/Selected: Tamil/);
 }finally{ui.unmount();}
});
