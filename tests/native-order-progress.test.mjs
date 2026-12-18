import test from 'node:test';
import assert from 'node:assert/strict';
import {createOrderWorkspace} from '../src/lib/buyer/order-workspace.js';
import {mountNativeComponent} from './native-component-harness.mjs';

test('stalled order reads expire and cannot replace the successful retry',async t=>{
 const states=[];
 let late,signal;
 t.mock.timers.enable({apis:['setTimeout']});
 const workspace=createOrderWorkspace({render:s=>states.push(s),read:options=>{
  if(late)return Promise.resolve({orders:[{id:'new'}],nextCursor:null});
  signal=options.signal;
  return new Promise(resolve=>{late=resolve;});
 }});
 const pending=workspace.load();
 t.mock.timers.tick(10000);
 await pending;
 assert.ok(signal.aborted);
 assert.equal(states.at(-1).phase,'error');
 await workspace.load();
 late({orders:[{id:'old'}],nextCursor:null});
 await Promise.resolve();
 assert.equal(states.at(-1).orders[0].id,'new');
 workspace.dispose();
});

test('order details show charges, calculated item total and a way back after failure',()=>{
 let render;
 const queries=[];
 const api={createNativeBuyerOrders:options=>{
  render=options.render;
  return {load:q=>queries.push(q),dispose(){}};
 }};
 const ui=mountNativeComponent('NativeBuyerOrders.tsx','NativeBuyerOrders',
  {session:{},apiBaseUrl:'http://localhost',testApiOrigin:'http://localhost'},
  {'./buyer-orders.js':api});
 const state={mode:'detail',phase:'ready',orders:[],detail:{
  order:{id:'abc',created_at:'2026-01-01T00:00:00Z',order_status:'pending',currency_code:'INR',
   subtotal_minor:2400,delivery_minor:500,tax_minor:100,total_minor:3000},
  items:[{id:'one',title_snapshot:'Feed',quantity:2,unit_price_minor:1200,currency_code:'INR'}],
  fulfilments:[]}};
 render(state);ui.render();
 assert.match(ui.text(),/Delivery.*5\.00/);
 assert.match(ui.text(),/Tax.*1\.00/);
 assert.match(ui.text(),/2.*×.*12\.00.*=.*24\.00/);
 ui.button('Refresh').props.onPress();
 assert.deepEqual(queries.at(-1),{orderId:'abc'});
 render({...state,phase:'error',detail:null});ui.render();
 assert.ok(ui.button('Retry'));
 ui.button('All orders').props.onPress();
 assert.equal(queries.at(-1),undefined);
 ui.unmount();
});
