import test from 'node:test';
import assert from 'node:assert/strict';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id='10000000-0000-4000-8000-000000000001';

for (const platform of ['ios', 'android']) {
 test(`Shop selection menu opens, changes selection and closes on ${platform} component profile`, () => {
  const props = {
   label: 'Pets & livestock', selectedSlug: '',
   options: [{slug: '', label: 'All'}, {slug: 'dogs', label: 'Dogs'}, {slug: 'fish', label: 'Fish'}],
   onSelect: slug => { props.selectedSlug = slug; },
  };
  const ui = mountNativeComponent('ShopSelectionMenu.tsx', 'ShopSelectionMenu', props, {}, {
   Platform: {OS: platform}, StyleSheet: {create: styles => styles},
  });
  const trigger = () => ui.nodes().find(node => node.props.accessibilityLabel === props.label);
  assert.equal(trigger().props.accessibilityState.expanded, false);
  assert.equal(ui.button('Fish'), undefined);
  trigger().props.onPress();
  ui.render();
  assert.equal(trigger().props.accessibilityState.expanded, true);
  assert.equal(ui.button('All').props.accessibilityState.selected, true);
  ui.button('Fish').props.onPress();
  ui.render();
  assert.equal(props.selectedSlug, 'fish');
  assert.equal(trigger().props.accessibilityValue.text, 'Fish');
  assert.equal(trigger().props.accessibilityState.expanded, false);
  trigger().props.onPress();
  ui.render();
  assert.equal(ui.button('Fish').props.accessibilityState.selected, true);
  ui.button('All').props.onPress();
  ui.render();
  assert.equal(props.selectedSlug, '');
  assert.deepEqual(ui.openedLinks, []);
 });
}

test('a published product photo URL renders before its fallback and shows fallback only after an error', () => {
 const uri = 'https://test-images.example.invalid/published-seller-photo.webp';
 const props = {uri, label: 'Seller photo', fallback: 'Seller photo unavailable', testID: 'product-photo-test'};
 const modules = {'expo-image': {Image: 'ExpoImage'}};
 const ui = mountNativeComponent('ProductPhoto.tsx', 'PhotoAttempt', props, modules);
 const image = () => ui.nodes().find(node => node.type === 'ExpoImage');
 assert.deepEqual(image().props.source, {uri});
 assert.doesNotMatch(ui.text(), /Seller photo unavailable/);
 image().props.onLoad();
 ui.render();
 assert.equal(image().props.testID, props.testID);
 image().props.onError();
 ui.render();
 assert.equal(image(), undefined);
 assert.match(ui.text(), /Seller photo unavailable/);
 const nextSource = mountNativeComponent('ProductPhoto.tsx', 'ProductPhoto', props, modules);
 assert.equal(nextSource.nodes()[0].props.key, uri);
});
test('actual native sign-in handlers prevent two taps before state commits',async()=>{
 let calls=0,finish;const auth={requestEmailOtp:()=>{calls++;return new Promise(resolve=>{finish=resolve;});},verifyEmailOtp:async()=>{}};
 const ui=mountNativeComponent('NativeSignIn.tsx','NativeSignIn',{auth,session:{refresh:async()=>{}},language:'en'});ui.input('Email','test@example.invalid');const button=ui.button('Send email code');button.props.onPress();button.props.onPress();assert.equal(calls,1);ui.render();assert.equal(ui.button('Send email code').props.disabled,true);finish();await drainNativeTasks();ui.render();assert.equal(ui.button('Send email code').props.disabled,false);assert.ok(ui.button('Verify code'));ui.unmount();
});
test('detached sign-in UI does not initiate session verification after OTP completion',async()=>{
 let finish,refreshes=0;const auth={requestEmailOtp:async()=>{},verifyEmailOtp:()=>new Promise(resolve=>{finish=resolve;})};const ui=mountNativeComponent('NativeSignIn.tsx','NativeSignIn',{auth,session:{refresh:async()=>{refreshes++;}}});ui.input('Email','test@example.invalid');ui.button('Send email code').props.onPress();await drainNativeTasks();ui.render();ui.input('Verification code','123456');const code=ui.nodes().find(n=>n.type==='TextInput'&&n.props.accessibilityLabel==='Verification code');assert.equal(code.props.secureTextEntry,true);ui.button('Verify code').props.onPress();ui.unmount();finish();await drainNativeTasks();assert.equal(refreshes,0);
});
test('Hindi sign-in errors hide provider diagnostics and keep verification code transient',async()=>{
 const ui=mountNativeComponent('NativeSignIn.tsx','NativeSignIn',{auth:{requestEmailOtp:async()=>{throw Error('private provider diagnostic');}},session:{refresh:async()=>{}},language:'hi'});ui.input('ईमेल','test@example.invalid');ui.button('ईमेल कोड भेजें').props.onPress();await drainNativeTasks();ui.render();assert.match(ui.text(),/साइन इन नहीं हुआ/);assert.ok(!ui.text().includes('diagnostic'));assert.equal(ui.button('ईमेल कोड भेजें').props.disabled,false);ui.unmount();
});
function moderationProps(data,reviewer=true){return{client:{status:async()=>data,command:async()=>{throw Error('No write expected');}},getSession:async()=>({userId:id,accessToken:'synthetic-only'}),sessionUserId:id,requestId:()=>id,kind:'product',subject:id,reviewer};}
test('native effect replay coalesces status reads and never exposes manual approval for automatically approved cases',async()=>{
 let reads=0,finish;const data={case:{caseId:id,version:2,state:'eligible',reasons:[],correction:'',automaticApproval:{status:'approved',publicationEnabled:false,approvedAt:new Date().toISOString(),validUntil:new Date(Date.now()+60000).toISOString()}},events:[]};const props=moderationProps(data);props.client.status=()=>{reads++;return new Promise(resolve=>{finish=resolve;});};const ui=mountNativeComponent('ModerationWorkspace.tsx','ModerationWorkspace',props);ui.replayEffects();await drainNativeTasks();assert.equal(reads,1);finish(data);await drainNativeTasks();ui.render();assert.match(ui.text(),/publication pending/);assert.equal(ui.button('Approve / publish'),undefined);assert.equal(ui.button('Refresh').props.disabled,false);ui.unmount();
});
test('flagged cases expose review actions only in reviewer UI; seller status remains readable',async()=>{
 const data={case:{caseId:id,version:2,state:'screened',reasons:['CONTENT_NOT_PASSED'],correction:'',automaticApproval:{status:'not_approved',publicationEnabled:false}},events:[]};for(const reviewer of [false,true]){const ui=mountNativeComponent('ModerationWorkspace.tsx','ModerationWorkspace',moderationProps(data,reviewer));await drainNativeTasks();ui.render();assert.match(ui.text(),/CONTENT_NOT_PASSED/);assert.equal(Boolean(ui.button('Escalate')),reviewer);assert.equal(Boolean(ui.button('Request corrections')),reviewer);assert.match(ui.text(),/Automatic publication is disabled/);ui.unmount();}
});

test('reviewer can cancel approval and refresh cancels pending confirmation',async()=>{
 const props=moderationProps({case:{caseId:id,version:2,state:'screened',reasons:[],correction:''},events:[]},true);
 let writes=0;
 props.client.command=async()=>{writes++;};
 const ui=mountNativeComponent('ModerationWorkspace.tsx','ModerationWorkspace',props);
 const tap=async label=>{ui.button(label).props.onPress();await drainNativeTasks();ui.render();};
 await drainNativeTasks();ui.render();
 await tap('Approve / publish');
 assert.ok(ui.button('Confirm approval'));
 ui.input('Private reviewer note','Updated');
 ui.input('Private reviewer note','');
 assert.equal(ui.button('Confirm approval'),undefined);
 await tap('Approve / publish');
 await tap('Cancel approval');
 await tap('Approve / publish');
 await tap('Refresh');
 assert.equal(ui.button('Confirm approval'),undefined);
 assert.equal(writes,0);
 await tap('Approve / publish');
 await tap('Confirm approval');
 assert.equal(writes,1);
 ui.unmount();
});

for (const platform of ['ios','android']) {
 test(`native ${platform} email acknowledgment distinguishes delivery from link-only email and clears stale guidance`,async()=>{
  let sends=0,dismissals=0,verifications=0;
  const auth={requestEmailOtp:async()=>{sends++;},verifyEmailOtp:async()=>{verifications++;}};
  const ui=mountNativeComponent('NativeSignIn.tsx','NativeSignIn',{auth,session:{refresh:async()=>{}},language:'en'},{},{Platform:{OS:platform},Keyboard:{dismiss(){dismissals++;}}});
  ui.input('Email','test@example.invalid');ui.button('Send email code').props.onPress();await drainNativeTasks();ui.render();
  assert.match(ui.text(),/Request accepted/);assert.match(ui.text(),/only a confirmation link/);assert.match(ui.text(),/before requesting another email/);
  assert.equal(sends,1);assert.equal(verifications,0);assert.equal(dismissals,1);assert.ok(ui.button('Verify code'));
  ui.input('Email','other@example.invalid');assert.doesNotMatch(ui.text(),/Request accepted|only a confirmation link/);assert.equal(ui.button('Verify code'),undefined);
  ui.unmount();
 });
}
