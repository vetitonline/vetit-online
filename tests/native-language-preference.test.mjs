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
  ui.button('Japanese (ja)').props.onPress();ui.render();assert.match(ui.text(),/English is used until/);
  ui.button('Save language preference').props.onPress();await drainNativeTasks();assert.deepEqual(selected,['ja']);
  ui.input('Preferred language code','zh-Hant-TW');ui.button('Save language preference').props.onPress();await drainNativeTasks();assert.deepEqual(selected,['ja','zh-hant-tw']);
  ui.input('Preferred language code','<invalid>');assert.equal(ui.button('Save language preference').props.disabled,true);
  ui.button('Close language settings').props.onPress();assert.equal(closed,1);
 }finally{ui.unmount();}
});
