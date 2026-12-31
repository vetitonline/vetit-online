import assert from 'node:assert/strict';
import test from 'node:test';
import {drainNativeTasks, mountNativeComponent} from './native-component-harness.mjs';

const modules = Object.fromEntries(
 ['NativeSignIn','NativeModeration','ModerationWorkspace','NativeBuyerOrders','NativeAddressBook','NativeAppointments','NativeCustomerAppointments','NativeAppointmentNotifications','NativeSellerCatalogue','NativeSellerOperations','NativeSellerOnboarding','NativeProviderSetup','NativeProviderServices','NativeProviderActivation']
  .map(name => [`./${name}`, {[name]: name}]),
);

function mount(os, initialIdentity = null, nativeEnabled = true) {
 const listeners = new Set();
 const opened = [];
 let identity = initialIdentity;
 let restored = initialIdentity;
 let signOuts = 0;
 const publish = value => { identity = value; for (const listener of listeners) listener(value); };
 const session = {
  snapshot: () => identity, clear: () => publish(null), refresh: async () => publish(restored),
  subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
 };
 const props = {
  screen: null, apiOrigin: 'https://api.example.invalid', webOrigin: 'https://web.example.invalid', language: 'en',
  openWeb: path => opened.push(path), onNavigate: screen => { props.screen = screen; },
  native: nativeEnabled ? {session, auth: {signOut: async () => { signOuts++; restored = null; publish(null); }}} : undefined,
 };
 const ui = mountNativeComponent('NativeAccount.tsx','NativeAccount',props,modules,{Platform:{OS:os}});
 const row = label => ui.nodes().find(node => typeof node.type === 'function' && node.props.label === label);
 const press = label => { row(label).props.onPress(); ui.render(); };
 const find = type => ui.nodes().find(node => node.type === type);
 const settle = async () => { await drainNativeTasks(); ui.render(); };
 return {ui, props, press, find, row, opened, settle, publish, signOuts: () => signOuts};
}

for (const platform of ['ios','android']) {
 test(`Account rows are accessible and authenticated destinations stay in-app on ${platform} component profile`,async()=>{
  const f=mount(platform,{userId:'customer',reviewerHint:false});
  await f.settle();
  const row=f.row('Orders');
  const target=row.type(row.props);
  assert.equal(target.props.accessibilityRole,'button');
  assert.equal(target.props.accessibilityLabel,'Orders');
  assert.equal(target.props.style({pressed:false})[0].minHeight,48);
  assert.equal(f.find('NativeBuyerOrders'),undefined);
  assert.equal(f.row('Listing review'),undefined);
  f.press('Delivery addresses');assert.ok(f.find('NativeAddressBook'));
  f.ui.button('‹ Back to account').props.onPress();f.ui.render();
  f.press('Orders');assert.ok(f.find('NativeBuyerOrders'));
  f.ui.button('‹ Back to account').props.onPress();f.ui.render();
  f.press('Appointments');assert.ok(f.find('NativeCustomerAppointments'));
  f.ui.button('‹ Back to account').props.onPress();f.ui.render();
  f.press('Notifications');assert.ok(f.find('NativeAppointmentNotifications'));
  f.ui.button('‹ Back to account').props.onPress();f.ui.render();
  f.press('Provider schedule');assert.equal(f.find('NativeAppointments').props.audience,'provider');assert.ok(f.find('NativeProviderSetup'));assert.equal(f.find('NativeProviderActivation').props.reviewer,undefined);assert.ok(f.find('NativeProviderServices'));
  assert.deepEqual(f.opened,[]);f.ui.unmount();
 });
}

test('native sign-in is a dedicated screen and verified sign-out returns it to the email form',async()=>{
 const f=mount('ios');await f.settle();f.press('Sign in');assert.ok(f.find('NativeSignIn'));
 f.publish({userId:'customer',reviewerHint:false});f.ui.render();
 assert.equal(f.find('NativeSignIn'),undefined);assert.match(f.ui.text(),/signed in on this device/);
 f.press('Sign out on this device');await f.settle();
 assert.equal(f.signOuts(),1);assert.ok(f.find('NativeSignIn'));assert.deepEqual(f.opened,[]);f.ui.unmount();
});

test('review access follows the verified session and the seller editor is retained within Account',async()=>{
 const f=mount('android',{userId:'reviewer',reviewerHint:true});await f.settle();
 f.press('Listing review');assert.equal(f.find('NativeModeration').props.section,'review');assert.equal(f.find('NativeProviderActivation').props.reviewer,true);
 f.publish({userId:'buyer',reviewerHint:false});f.ui.render();
 assert.equal(f.find('NativeModeration'),undefined);assert.equal(f.find('NativeProviderActivation'),undefined);assert.equal(f.row('Listing review'),undefined);
 f.press('Seller workspace');assert.equal(f.find('NativeSellerCatalogue').props.webOrigin,f.props.webOrigin);assert.ok(f.find('NativeSellerOperations'));assert.ok(f.find('NativeSellerOnboarding'));assert.equal(f.find('NativeSellerCatalogue').props.nativeOnboarding,true);
 f.ui.button('‹ Back to account').props.onPress();f.ui.render();
 assert.equal(f.find('NativeSellerCatalogue').props.key,'buyer');assert.equal(f.find('NativeSellerOperations'),undefined);
 f.publish(null);await f.settle();assert.equal(f.find('NativeSellerCatalogue'),undefined);f.ui.unmount();
});

test('guest web handoffs use existing notifications and separate staff routes only on explicit taps',()=>{
 const f=mount('ios',null,false);
 f.press('Notifications');assert.deepEqual(f.opened,[]);f.press('View appointment notifications online');
 f.ui.button('‹ Back to account').props.onPress();f.ui.render();
 f.press('Sign in');f.press('Continue to sign in online');f.press('Staff sign-in online');
 assert.deepEqual(f.opened,['/appointments#appointment-notifications','/login','/admin/login']);f.ui.unmount();
});

test('Account passes the verified current business to seller review, never a fixture target or reviewer controls',async()=>{
 const f=mount('ios',{userId:'customer',reviewerHint:true});await f.settle();
 f.props.native.client={};f.props.native.requestId=()=> 'synthetic-request';
 f.props.native.sellerSubject={kind:'seller',subject:'old-fixture'};
 f.press('Seller workspace');
 assert.equal(f.find('NativeModeration'),undefined);
 const render=f.find('NativeSellerOnboarding').props.renderReview;
 const current=render({id:'new-business',verificationStatus:'pending'});
 assert.equal(current.type,'ModerationWorkspace');assert.equal(current.props.kind,'seller');assert.equal(current.props.subject,'new-business');
 assert.equal(current.props.sessionUserId,'customer');assert.equal(current.props.reviewer,false);assert.equal(current.props.readOnly,false);
 assert.equal(render({id:'new-business',verificationStatus:'verified'}).props.readOnly,true);
 f.publish(null);f.ui.render();assert.equal(f.find('NativeSellerOnboarding'),undefined);f.ui.unmount();
});

test('Test bundle label is opt-in, safe on both device profiles and never appears in ordinary account UI',()=>{
 for(const platform of ['ios','android']){
  const f=mount(platform,null,false);
  assert.equal(f.ui.nodes().find(n=>n.props?.testID==='account-test-build'),undefined);
  f.props.testBuildRevision='ab'.repeat(20);f.ui.render();
  assert.match(f.ui.text(),/Test bundle: abababababab/);
  f.props.testBuildRevision='unexpected-secret';f.ui.render();
  assert.match(f.ui.text(),/Test bundle source unverified/);
  assert.doesNotMatch(f.ui.text(),/unexpected-secret/);
  f.press('Sign in');assert.equal(f.ui.nodes().find(n=>n.props?.testID==='account-test-build'),undefined);
  f.ui.unmount();
 }
});

test('draft legal review is opt-in, accessible to guests and never a web handoff on either device profile',()=>{
 for(const platform of ['ios','android']){
  const f=mount(platform,null,false);
  const label='Legal and privacy review — draft';
  assert.equal(f.row(label),undefined);
  f.props.screen='legal';f.ui.render();assert.equal(f.find('NativeLegalPreview'),undefined);
  f.props.screen=null;f.props.legalPreview=true;f.ui.render();
  assert.equal(f.row(label).type(f.row(label).props).props.accessibilityRole,'button');f.press(label);
  assert.ok(f.find('NativeLegalPreview'));assert.deepEqual(f.opened,[]);
  f.ui.button('‹ Back to account').props.onPress();f.ui.render();
  assert.ok(f.row(label));f.props.legalPreview=false;f.ui.render();assert.equal(f.row(label),undefined);
  f.ui.unmount();
 }
});

test('delete-account intake is opt-in and uses the verified native session rather than external website on both profiles',async()=>{
 for(const platform of ['ios','android']){
  const f=mount(platform,{userId:'customer',reviewerHint:false});await f.settle();
  assert.equal(f.row('Request account deletion'),undefined);
  f.props.screen='delete-account';f.ui.render();assert.equal(f.find('NativeAccountDeletion'),undefined);
  f.props.screen=null;f.props.deletionIntake=true;f.ui.render();f.press('Request account deletion');
  assert.ok(f.find('NativeAccountDeletion'));assert.deepEqual(f.opened,[]);
  f.publish(null);f.ui.render();assert.equal(f.find('NativeAccountDeletion'),undefined);f.ui.unmount();
 }
});

test('support is default off and routes to verified native Account session when opted in',async()=>{
 for(const platform of ['ios','android']){
  const f=mount(platform,{userId:'customer',reviewerHint:false});await f.settle();
  assert.equal(f.row('Support requests'),undefined);
  f.props.supportIntake=true;f.props.native.requestId=()=> 'synthetic-request';f.ui.render();
  f.press('Support requests');assert.equal(f.find('NativeSupport').props.session,f.props.native.session);assert.deepEqual(f.opened,[]);
  f.ui.unmount();
 }
});

for(const platform of ['ios','android'])test('order notifications are opt-in and use verified native account on '+platform,async()=>{
 const f=mount(platform,{userId:'customer'});await f.settle();
 assert.equal(f.row('Order notifications'),undefined);f.props.screen='order-notifications';f.ui.render();assert.equal(f.find('NativeOrderNotifications'),undefined);
 f.props.screen=null;f.props.orderNotifications=true;f.ui.render();f.press('Order notifications');
 assert.equal(f.find('NativeOrderNotifications').props.key,'customer');assert.deepEqual(f.opened,[]);
 f.publish(null);f.ui.render();assert.equal(f.find('NativeOrderNotifications'),undefined);f.ui.unmount();
});
for(const platform of ['ios','android'])test('payment notifications are opt-in and use verified native account on '+platform,async()=>{
 const f=mount(platform,{userId:'customer'});await f.settle();
 assert.equal(f.row('Payment and refund notifications'),undefined);f.props.screen='payment-notifications';f.ui.render();assert.equal(f.find('NativePaymentNotifications'),undefined);
 f.props.screen=null;f.props.paymentNotifications=true;f.ui.render();f.press('Payment and refund notifications');
 assert.equal(f.find('NativePaymentNotifications').props.key,'customer');assert.deepEqual(f.opened,[]);
 f.publish(null);f.ui.render();assert.equal(f.find('NativePaymentNotifications'),undefined);f.ui.unmount();
});

for(const platform of ['ios','android'])test('favourites are opt-in and stay inside the verified account on '+platform,async()=>{
 const f=mount(platform,{userId:'customer'});await f.settle();
 assert.equal(f.row('Favourites'),undefined);f.props.screen='favourites';f.ui.render();assert.equal(f.find('NativeFavourites'),undefined);
 f.props.screen=null;f.props.favourites=true;f.ui.render();f.press('Favourites');
 assert.equal(f.find('NativeFavourites').props.session,f.props.native.session);assert.deepEqual(f.opened,[]);
 f.publish(null);f.ui.render();assert.equal(f.find('NativeFavourites'),undefined);f.ui.unmount();
});

for(const platform of ['ios','android'])test('animal profiles are opt-in and use only the verified native account on '+platform,async()=>{
 const f=mount(platform,{userId:'customer'});await f.settle();
 assert.equal(f.row('My pets and livestock'),undefined);
 f.props.screen='animals';f.ui.render();assert.equal(f.find('NativeAnimalProfiles'),undefined);
 f.props.screen=null;f.props.animals=true;f.props.native.requestId=()=> 'synthetic-request';f.ui.render();
 f.press('My pets and livestock');assert.equal(f.find('NativeAnimalProfiles').props.session,f.props.native.session);assert.deepEqual(f.opened,[]);
 f.publish(null);f.ui.render();assert.equal(f.find('NativeAnimalProfiles'),undefined);f.ui.unmount();
});

for(const platform of ['ios','android'])test('care reminders require animal profiles and enter the verified native account from an animal',async()=>{
 const f=mount(platform,{userId:'customer'});await f.settle();
 f.props.animalReminders=true;f.props.native.requestId=()=> 'synthetic-request';f.ui.render();
 assert.equal(f.row('Care reminders'),undefined);
 f.props.animals=true;f.ui.render();f.press('My pets and livestock');
 const target='d7200000-0000-4000-8000-000000000001';
 f.find('NativeAnimalProfiles').props.onReminders(target);f.ui.render();
 assert.equal(f.find('NativeAnimalReminders').props.session,f.props.native.session);assert.equal(f.find('NativeAnimalReminders').props.initialProfile,target);assert.deepEqual(f.opened,[]);
 f.publish(null);f.ui.render();assert.equal(f.find('NativeAnimalReminders'),undefined);f.ui.unmount();
});

test('parcel issue handoff opens in-app support only when enabled and drops reference after leaving or switching accounts',async()=>{
 const f=mount('ios',{userId:'customer',reviewerHint:false});
 try{await f.settle();f.props.screen='orders';f.ui.render();assert.equal(f.find('NativeBuyerOrders').props.onParcelSupport,undefined);
 f.props.supportIntake=true;f.props.native.requestId=()=> 'request';f.ui.render();
 const target={orderId:'10000000-0000-4000-8000-000000000001',parcelId:'10000000-0000-4000-8000-000000000002'};
 f.find('NativeBuyerOrders').props.onParcelSupport(target);f.ui.render();assert.equal(f.props.screen,'support');assert.deepEqual(f.find('NativeSupport').props.parcelTarget,target);
 f.props.screen='orders';f.ui.render();f.props.screen='support';f.ui.render();assert.equal(f.find('NativeSupport').props.parcelTarget,undefined);
 f.props.screen='orders';f.ui.render();f.find('NativeBuyerOrders').props.onParcelSupport(target);f.ui.render();f.publish({userId:'another',reviewerHint:false});f.ui.render();assert.equal(f.find('NativeSupport').props.parcelTarget,undefined);
 }finally{f.ui.unmount();}
});

for(const platform of ['ios','android'])test('return history is opt-in, native for signed-in accounts and sign-in gated for guests '+platform,async()=>{
 const f=mount(platform,{userId:'customer',reviewerHint:false});await f.settle();
 assert.equal(f.row('Return requests'),undefined);
 f.props.screen='return-history';f.ui.render();assert.equal(f.find('NativeReturnHistory'),undefined);
 f.props.screen=null;f.props.returnHistory=true;f.ui.render();f.press('Return requests');
 assert.ok(f.find('NativeReturnHistory'));assert.equal(f.find('NativeReturnHistory').props.language,'en');assert.deepEqual(f.opened,[]);
 f.publish(null);await f.settle();assert.equal(f.find('NativeReturnHistory'),undefined);assert.ok(f.row('Sign in'));
 f.press('Sign in');assert.ok(f.find('NativeSignIn'));f.ui.unmount();
});
