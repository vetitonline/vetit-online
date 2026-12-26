import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {appointmentFinanceEnabled,isAppointmentFinanceAdmin,projectAppointmentFinance,appointmentFinanceLines,appointmentFinanceCursor,normalizeAppointmentFinanceQueue} from '../src/lib/services/appointment-finance.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id='10000000-0000-4000-8000-000000000001',second='10000000-0000-4000-8000-000000000002';
const b={id,lifecycle_revision:2,currency_code:'INR',price_minor:25000};
const row={bookingId:id,revision:2,currency:'INR',paymentState:'captured',amountMinor:25000,reviewRequired:true,refund:{action:'refund',status:'review_required',requestedMinor:12500,retainedMinor:12500}};
const project=finance=>projectAppointmentFinance({finance},b);
test('only exact booking-linked records and bounded reconciled amounts are displayed',()=>{
 assert.deepEqual(project([{...row,provider_payment_reference:'secret'}]),row);
 for(const value of [undefined,[],[row,row],[{...row,bookingId:second}],[{...row,currency:'USD'}],[{...row,revision:1}],[{...row,amountMinor:50000}],[{...row,refund:{...row.refund,requestedMinor:50000}}],[{...row,reviewRequired:false}]])assert.equal(project(value).paymentState,'unavailable');
 assert.equal(projectAppointmentFinance({payments:[{booking_id:id,status:'captured',amount_minor:25000}]},b).amountMinor,null);
});
test('ambiguous or absent records never display a fabricated payment or confirm bank funds',()=>{
 const ambiguous=project([{...row,paymentState:'review_required',amountMinor:null,refund:{action:'review',status:'review_required',requestedMinor:null,retainedMinor:null}}]);
 assert.equal(ambiguous.paymentState,'review_required');
 assert.match(appointmentFinanceLines(ambiguous).join(' '),/reconciliation/);
 assert.doesNotMatch(appointmentFinanceLines(ambiguous).join(' '),/₹|Proposed refund/);
 assert.match(appointmentFinanceLines(project([row])).join(' '),/Proposed refund/);
 assert.match(appointmentFinanceLines(project([row])).join(' '),/does not confirm a bank payment or refund/);
 assert.match(appointmentFinanceLines(project([row]),'hi').join(' '),/प्रस्तावित रिफंड/);
});
test('Test-only queue, trusted claim, strict cursor and paged record scope',()=>{
 assert.equal(appointmentFinanceEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 assert.equal(appointmentFinanceEnabled('https://example.com','true'),false);
 assert.equal(appointmentFinanceEnabled(TEST_SUPABASE_ORIGIN,'false'),false);
 assert.equal(isAppointmentFinanceAdmin({state:'authenticated',user:{user_metadata:{vetit_admin:true}}}),false);
 assert.equal(isAppointmentFinanceAdmin({state:'authenticated',user:{app_metadata:{vetit_admin:true}}}),true);
 const newest={...row,requestedAt:'2026-12-25T10:00:00.123456+00:00',secret:'no'},older={...row,bookingId:second,requestedAt:'2026-12-25T10:00:00.123455+00:00'};
 assert.deepEqual(appointmentFinanceCursor(new URLSearchParams()),{p_before_at:null,p_before_id:null});
 const cursor=appointmentFinanceCursor(new URLSearchParams({beforeAt:newest.requestedAt,beforeId:id}));
 assert.equal(normalizeAppointmentFinanceQueue({state:'available',rows:[older],more:false},cursor).rows.length,1);
 const page=normalizeAppointmentFinanceQueue({state:'available',rows:[newest,older],more:false});
 assert.equal(page.rows[0].secret,undefined);
 for(const rows of [[older,newest],[newest,newest],[{...row,requestedAt:'invalid'}]])assert.throws(()=>normalizeAppointmentFinanceQueue({state:'available',rows,more:false}));
 assert.throws(()=>normalizeAppointmentFinanceQueue({state:'restricted',rows:[],more:false}));
 assert.throws(()=>normalizeAppointmentFinanceQueue({state:'available',rows:[newest],more:true}));
 assert.throws(()=>normalizeAppointmentFinanceQueue({state:'available',rows:[newest],more:false},cursor));
 assert.throws(()=>appointmentFinanceCursor(new URLSearchParams({beforeId:id})));
});
test('web and native customers consume the same finance projection; staff route is read-only',()=>{
 const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
 const web=read('src/pages/appointments.astro'),native=read('mobile/src/NativeCustomerAppointments.tsx'),staff=read('src/pages/admin/appointment-finance.astro');
 assert.match(web,/projectAppointmentFinance\(data,b\)/);assert.doesNotMatch(web,/data\.payments\.filter/);
 assert.match(native,/appointmentFinanceLines\(b\.finance,language\)/);
 assert.match(staff,/isAppointmentFinanceAdmin\(auth\)/);assert.match(staff,/Astro\.request\.method!=='GET'/);
 assert.match(staff,/Cache-Control','private, no-store'/);assert.doesNotMatch(staff,/<form|refund_approve|razorpay/i);
});
