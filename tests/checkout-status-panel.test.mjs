import test from 'node:test';import assert from 'node:assert/strict';
import * as panel from '../src/lib/commerce/checkout-status-panel.js';
import {mountCheckoutStatusPanel} from '../src/lib/commerce/checkout-status-browser.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),holdAttempt=id(2),origin='http://127.0.0.1:3010',context={enabled:true,holdAttempt,expectedUserId:owner,contextRevision:'attempt-1',baseUrl:origin,testApiOrigin:origin};
const receipt=state=>({apiVersion:1,holdAttempt,state});
function identity(){let uid=owner;const listeners=new Set();return {snapshot:()=>uid?{userId:uid}:null,getSession:async()=>({userId:uid,accessToken:'a.b.c'}),subscribe:cb=>{listeners.add(cb);return()=>listeners.delete(cb);},change:next=>{uid=next;for(const cb of listeners)cb(uid?{userId:uid}:null);}};}
function events(){const m=new Map();return {addEventListener(n,cb){if(!m.has(n))m.set(n,new Set());m.get(n).add(cb);},removeEventListener(n,cb){m.get(n)?.delete(cb);},emit(n,e={}){for(const cb of m.get(n)??[])cb(e);}};}
class Element {constructor(tag){this.tag=tag;this.children=[];this.hidden=false;this.disabled=false;this.events=events();this.text='';}set textContent(s){this.text=String(s);this.children=[];}get textContent(){return this.text+this.children.map(c=>c.textContent).join(' ');}set innerHTML(_){throw Error('Unsafe HTML');}append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;this.text='';}setAttribute(){}addEventListener(...args){this.events.addEventListener(...args);}click(){this.events.emit('click');}}
function browser(read,session=identity()){const root=new Element('section'),document={...events(),hidden:false,createElement:tag=>new Element(tag)},window=events();const host=mountCheckoutStatusPanel({root,document,window,getIdentity:session.getSession,subscribeIdentity:session.subscribe,createPanel:o=>panel.createCheckoutStatusPanel({...o,read})});return {root,document,window,host,session,button:()=>root.children.find(c=>c.tag==='button')};}
const modules=read=>({'../../src/lib/commerce/checkout-status-panel.js':{...panel,createCheckoutStatusPanel:o=>panel.createCheckoutStatusPanel({...o,read})}});
test('five customer states are conservative; none suggests payment retries; Hindi and fallback',()=>{
 for(const state of ['not_recorded','confirmation_pending','recovery_required','order_recorded','recovery_resolved','unavailable']){
  const model=panel.checkoutStatusPanelModel({phase:state});assert.match(model.caution,/Do not start another payment/);assert.equal(model.checkLabel,'Check status');assert.equal(model.canCheck,true);
 }
 assert.match(panel.checkoutStatusPanelModel({phase:'not_recorded'}).status,/does not confirm/);
 assert.match(panel.checkoutStatusPanelModel({phase:'recovery_resolved'}).status,/bank processing/);
 assert.match(panel.checkoutStatusPanelModel({phase:'recovery_required'},'hi').status,/दोबारा भुगतान न करें/);
 assert.equal(panel.checkoutStatusPanelModel({phase:'loading'}).canCheck,false);
 assert.equal(panel.checkoutStatusContextKey({...context,baseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}),null);
});
test('browser only reads explicitly; duplicate press suppressed; stale context and late result cleared',async()=>{
 let calls=0,resolve;const ui=browser(async()=>{calls++;return new Promise(r=>{resolve=r;});});
 try{assert.equal(ui.root.hidden,true);ui.host.setContext(context);assert.equal(calls,0);const b=ui.button();b.click();b.click();assert.equal(calls,1);assert.equal(ui.button().disabled,true);ui.host.setContext({...context,contextRevision:'attempt-2'});b.click();resolve(receipt('order_recorded'));await drainNativeTasks();assert.doesNotMatch(ui.root.textContent,/An order has been recorded/);assert.equal(calls,1);ui.button().click();resolve(receipt('recovery_required'));await drainNativeTasks();assert.match(ui.root.textContent,/payment outcome needs review/);assert.equal(ui.root.children.filter(x=>x.tag==='button').length,1);ui.session.change(id(8));assert.equal(ui.root.hidden,true);}
 finally{ui.host.dispose();}
});
test('browser hiding page removes data and invalidates detached controls',async()=>{
 let calls=0;const ui=browser(async()=>{calls++;return receipt('recovery_resolved');});
 try{ui.host.setContext(context);ui.button().click();await drainNativeTasks();assert.match(ui.root.textContent,/Recovery is recorded/);const b=ui.button();ui.document.hidden=true;ui.document.emit('visibilitychange');b.click();assert.equal(ui.root.hidden,true);assert.equal(calls,1);}
 finally{ui.host.dispose();}
});
test('native shared panel handles status without payment or duplicate calls and removes on account change',async()=>{
 let calls=0;const s=identity(),ui=mountNativeComponent('NativeCheckoutStatusPanel.tsx','NativeCheckoutStatusPanel',{context,session:s},modules(async()=>{calls++;return receipt('confirmation_pending');}));
 try{assert.equal(calls,0);const b=ui.button('Check status');b.props.onPress();b.props.onPress();await drainNativeTasks();ui.render();assert.equal(calls,1);assert.match(ui.text(),/confirmation is pending/);assert.equal(ui.button('Pay'),undefined);s.change(id(8));ui.render();assert.equal(ui.button('Check status'),undefined);}
 finally{ui.unmount();}
});
test('native background and changed context invalidate late responses, explicit recheck only',async()=>{
 let calls=0,resolve;const props={context,session:identity()},ui=mountNativeComponent('NativeCheckoutStatusPanel.tsx','NativeCheckoutStatusPanel',props,modules(async()=>{calls++;return new Promise(r=>resolve=r);}));
 try{ui.button('Check status').props.onPress();ui.appState('background');resolve(receipt('order_recorded'));await drainNativeTasks();ui.render();assert.doesNotMatch(ui.text(),/An order has been recorded/);ui.appState('active');assert.equal(calls,1);ui.button('Check status').props.onPress();const old=ui.button('Check status');props.context={...context,contextRevision:'attempt-2'};ui.render();old.props.onPress();resolve(receipt('order_recorded'));await drainNativeTasks();ui.render();assert.equal(calls,2);assert.doesNotMatch(ui.text(),/An order has been recorded/);}
 finally{ui.unmount();}
});
test('unconfirmed or malformed response stays unavailable; no automatic retry',async()=>{
 let calls=0;const ui=browser(async()=>{calls++;return {...receipt('order_recorded'),providerId:'untrusted'};});
 try{ui.host.setContext(context);ui.button().click();await drainNativeTasks();assert.match(ui.root.textContent,/could not be confirmed/);assert.equal(calls,1);}
 finally{ui.host.dispose();}
});
