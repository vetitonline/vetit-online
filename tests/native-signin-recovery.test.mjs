import test from 'node:test';
import assert from 'node:assert/strict';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const mail='buyer@example.invalid',token='123456';
for(const os of ['ios','android'])test(os+' accepted OTP recovers session without sending or verifying another code',async()=>{
 const calls=[];let mode='unavailable',identity=null;
 const session={snapshot:()=>identity,refresh:async()=>{calls.push('refresh');if(mode==='unavailable')throw Error('synthetic outage');identity={userId:'buyer',reviewerHint:false};return{userId:'buyer',accessToken:'synthetic'};},clear:()=>{calls.push('clear');identity=null;}};
 const auth={requestEmailOtp:async value=>{assert.equal(value,mail);calls.push('send');},verifyEmailOtp:async(value,code)=>{assert.equal(value,mail);assert.equal(code,token);calls.push('verify');},signOut:async()=>calls.push('signout')};
 const ui=mountNativeComponent('NativeSignIn.tsx','NativeSignIn',{auth,session,language:'en'},{},{Platform:{OS:os}});
 const settle=async()=>{await drainNativeTasks();ui.render();};
 const press=async label=>{const b=ui.button(label);assert.ok(b,label);b.props.onPress();b.props.onPress();await settle();};
 try{
  ui.input('Email',mail);await press('Send email code');ui.input('Verification code',token);
  await press('Verify code');assert.deepEqual(calls,['send','verify','refresh']);assert.match(ui.text(),/code was accepted/);
  assert.equal(ui.button('Send email code'),undefined);assert.equal(ui.button('Verify code'),undefined);
  assert.doesNotMatch(JSON.stringify(ui.nodes()),/buyer@example.invalid|123456|synthetic outage/);
  mode='available';await press('Retry session check');assert.deepEqual(calls,['send','verify','refresh','refresh']);assert.match(ui.text(),/Sign-in verified on this device/);
 }finally{ui.unmount();}
});
test('explicit local sign-out recovery stays locked if clearing fails and only reopens email form after confirmation',async()=>{
 const calls=[];let fail=true;
 const session={snapshot:()=>null,refresh:async()=>{throw Error('unavailable');},clear:()=>calls.push('clear')};
 const auth={requestEmailOtp:async()=>calls.push('send'),verifyEmailOtp:async()=>calls.push('verify'),signOut:async()=>{calls.push('signout');if(fail)throw Error('unavailable');}};
 const ui=mountNativeComponent('NativeSignIn.tsx','NativeSignIn',{auth,session,language:'hi'},{},{Platform:{OS:'android'}});
 const press=async label=>{const b=ui.button(label);assert.ok(b,label);b.props.onPress();await drainNativeTasks();ui.render();};
 try{
  ui.input('ईमेल',mail);await press('ईमेल कोड भेजें');ui.input('सत्यापन कोड',token);await press('कोड सत्यापित करें');
  await press('स्थानीय साइन इन हटाएँ और फिर शुरू करें');assert.match(ui.text(),/निजी पहुँच अवरुद्ध है/);assert.equal(ui.button('ईमेल कोड भेजें'),undefined);
  fail=false;await press('स्थानीय साइन इन हटाएँ और फिर शुरू करें');assert.ok(ui.button('ईमेल कोड भेजें'));assert.equal(ui.nodes().find(n=>n.props?.accessibilityLabel==='ईमेल').props.value,'');
  assert.deepEqual(calls,['send','verify','clear','signout','clear','signout']);
 }finally{ui.unmount();}
});
