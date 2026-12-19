import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { assertTestSupabaseUrl, resolveMobileApiBase } from '../src/lib/supabase/test-endpoints.js';

assertTestSupabaseUrl(process.env.PUBLIC_SUPABASE_URL);
const suppliedOrigin = process.env.VETIT_ACCEPTANCE_TEST_ORIGIN ?? 'http://127.0.0.1:4321';
const origin = resolveMobileApiBase(suppliedOrigin, suppliedOrigin);
assert.equal(new URL(origin).protocol, 'http:', 'Use the local or LAN Astro Test server');
const runtime = process.env.VETIT_PLAYWRIGHT_MODULE ?? '';
assert.ok(path.isAbsolute(runtime), 'Set VETIT_PLAYWRIGHT_MODULE to playwright-core/index.mjs');
const { chromium } = await import(pathToFileURL(runtime));

const profiles = [
  ['desktop web', { viewport: { width: 1440, height: 900 } }],
  ['mobile web (Chromium emulation)', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
];

async function visible(locator) {
  await locator.waitFor({ state: 'visible' });
}

for (const [name, profile] of profiles) {
  test(`${name}: variant cart sends separate selections for protected price review`, { timeout: 60000 }, async () => {
    const browser = await chromium.launch({ executablePath: process.env.VETIT_BROWSER_EXECUTABLE, headless: true });
    try {
      const page = await browser.newPage(profile);
      page.setDefaultTimeout(12000);
      const listingId = '11111111-1111-4111-8111-111111111111';
      const small = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', large = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
      // Fixture product UI with the same data attributes as the server-rendered detail.
      await page.route(`${origin}/synthetic-variant`, route => route.fulfill({contentType:'text/html',body:`
        <main data-cart-product data-product-id="${listingId}" data-product-title="Synthetic food">
          <label>Product option <select data-product-variant><option value="">Choose an option</option>
            <option value="${small}" data-option-label="Small" data-option-price="500">Small</option>
            <option value="${large}" data-option-label="Large" data-option-price="900">Large</option>
          </select></label>
          <button data-add-to-cart data-option-required="true" disabled>Add to cart</button>
        </main><script src="/synthetic-cart-script.js"></script>`}));
      const cartScript = await readFile(new URL('../script.js', import.meta.url),'utf8');
      await page.route(`${origin}/synthetic-cart-script.js`,route=>route.fulfill({contentType:'application/javascript',body:cartScript}));
      await page.goto(`${origin}/synthetic-variant`);
      const add = page.getByRole('button',{name:'Add to cart'});
      assert.equal(await add.isDisabled(),true);
      await page.getByLabel('Product option').selectOption(small); await add.click(); await add.click();
      await page.getByLabel('Product option').selectOption(large); await add.click();
      await page.goto(`${origin}/cart`);
      await visible(page.getByRole('heading',{name:'Synthetic food · Small'}));
      await visible(page.getByRole('heading',{name:'Synthetic food · Large'}));
      const selections = [{listingId,variantId:small,quantity:2},{listingId,variantId:large,quantity:1}];
      let requestBody;
      await page.route(`${origin}/api/checkout/quote`,route=>{
        requestBody=route.request().postDataJSON();
        return route.fulfill({json:{apiVersion:1,state:'quote_only',marketCode:'IN',currencyCode:'INR',checkoutEnabled:false,
          deliveryMinor:null,feesMinor:null,totalMinor:null,subtotalMinor:2100,
          lines:selections.map((line,i)=>({...line,title:'Synthetic food',category:'Food',sellerName:'Synthetic seller',
            currencyCode:'INR',variantLabel:i?'Large':'Small',unitAmountMinor:i?1100:500,lineAmountMinor:i?1100:1000}))}});
      });
      await page.getByRole('link',{name:/Review current prices/}).click();
      await page.locator('#quote-refresh').click();
      await page.getByRole('status').filter({ hasText: /Price review complete/ }).waitFor();
      await visible(page.getByRole('heading',{name:'Synthetic food · Large'}));
      assert.deepEqual(requestBody,{lines:selections});
      assert.match(await page.locator('#quote-subtotal').textContent(),/21\.00/);
      assert.match(await page.locator('#quote-status').textContent(),/Checkout remains unavailable/);
    } finally { await browser.close(); }
  });

  test(`${name}: vertical Shop opens species and nested product categories`, { timeout: 60000 }, async () => {
    const browser = await chromium.launch({ executablePath: process.env.VETIT_BROWSER_EXECUTABLE, headless: true });
    try {
      const page = await browser.newPage(profile);
      const response = await page.goto(`${origin}/shop`, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 200);
      const navigation = page.locator('.shop-navigation');
      const dogs = navigation.getByRole('link', { name: 'Dogs', exact: true });
      assert.equal(await dogs.isVisible(), false);
      await navigation.locator('summary').filter({ hasText: /^Pets & livestock$/ }).click();
      await visible(dogs);
      assert.ok((await dogs.boundingBox())?.height >= 48);
      await dogs.click();
      await page.waitForURL('**/shop/dogs');
      await page.goBack({ waitUntil: 'domcontentloaded' });
      await navigation.locator('summary').filter({ hasText: /^Product categories$/ }).click();
      const category = navigation.locator('.shop-category').filter({ has: page.locator('a[href="/products?category=feeding-accessories"]') });
      await category.locator('summary').click();
      await category.locator('a[href="/products?category=feeding-accessories"]').click();
      await page.waitForURL(url => url.pathname === '/products' && url.searchParams.get('category') === 'feeding-accessories');
    } finally { await browser.close(); }
  });

  test(`${name}: Account dashboard routes to existing customer, business and staff entry points`, { timeout: 60000 }, async () => {
    const browser = await chromium.launch({ executablePath: process.env.VETIT_BROWSER_EXECUTABLE, headless: true });
    try {
      const page = await browser.newPage(profile);
      const response = await page.goto(`${origin}/account`, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 200);
      assert.match(response.headers()['cache-control'], /private, no-store/);
      await visible(page.getByRole('heading', { name: 'Your Vetit account' }));
      assert.equal(await page.getByRole('link', { name: 'Account', exact: true }).getAttribute('aria-current'), 'page');
      for (const [group, label, href] of [
        ['Customer', 'Orders', '/orders'], ['Customer', 'Appointments', '/appointments'],
        ['Customer', 'Appointment notifications', '/appointments#appointment-notifications'],
        ['Business', 'Seller dashboard', '/seller'], ['Business', 'Provider schedule', '/appointments#appointment-provider'],
        ['Staff', 'Staff access', '/admin/login'],
      ]) {
        const row = page.getByRole('navigation', { name: group, exact: true }).getByRole('link', { name: label, exact: true });
        await visible(row);
        assert.equal(await row.getAttribute('href'), href);
        assert.ok((await row.boundingBox())?.height >= 48);
      }
      await page.getByRole('link', { name: 'Sign in', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('next') === '/account');
      await visible(page.getByLabel('Email address'));
      await page.getByRole('link', { name: 'Account', exact: true }).click();
      await page.getByRole('link', { name: 'Staff access' }).click();
      await page.waitForURL('**/admin/login');
      await visible(page.getByRole('heading', { name: 'Admin sign in' }));
      await page.getByRole('link', { name: 'Account', exact: true }).click();
      await page.getByRole('link', { name: 'Provider schedule', exact: true }).click();
      await page.waitForURL('**/appointments#appointment-provider');
      await page.waitForFunction(() => document.querySelector('#appointment-signin')?.getAttribute('href')?.includes('%23appointment-provider'));
      await page.locator('#appointment-signin').click();
      await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('next') === '/appointments#appointment-provider');
    } finally { await browser.close(); }
  });

  test(`${name}: catalogue art, search and location filters, account entry and empty-cart checkout`, { timeout: 90000 }, async () => {
    const browser = await chromium.launch({ executablePath: process.env.VETIT_BROWSER_EXECUTABLE, headless: true });
    try {
      const context = await browser.newContext(profile);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const visit = async route => {
        const response = await page.goto(new URL(route, origin).href, { waitUntil: 'domcontentloaded', timeout: 35000 });
        assert.equal(response?.status(), 200, `Expected HTTP 200 for ${route}`);
        assert.equal(new URL(page.url()).origin, origin);
      };

      await visit('/products');
      const animals = page.getByRole('navigation', { name: 'Browse products by pet or livestock' });
      const dogs = animals.locator('a[href="/shop/dogs"]');
      const art = dogs.locator('img');
      await art.scrollIntoViewIfNeeded();
      await art.evaluate(img => img.decode());
      assert.ok(await art.evaluate(img => img.naturalWidth > 0), 'Editorial category image must decode');
      await dogs.click();
      await page.waitForURL('**/shop/dogs');
      await visible(page.getByRole('link', { name: 'Feeding Accessories', exact: true }).first());

      await visit('/products');
      await page.getByRole('searchbox', { name: 'Search products' }).fill('feeding bowl');
      await page.locator('select[name="animal"]').selectOption('dogs');
      await page.locator('select[name="category"]').selectOption('feeding-accessories');
      await page.locator('select[name="sort"]').selectOption('price-asc');
      await page.locator('input[name="min"]').fill('200');
      await page.locator('input[name="max"]').fill('800');
      await page.getByRole('button', { name: 'Apply filters' }).click();
      await page.waitForURL(url => url.searchParams.get('q') === 'feeding bowl');
      const filters = new URL(page.url()).searchParams;
      assert.equal(filters.get('animal'), 'dogs');
      assert.equal(filters.get('category'), 'feeding-accessories');
      assert.equal(filters.get('min'), '200');
      assert.equal(filters.get('max'), '800');
      assert.equal(await page.locator('select[name="sort"]').inputValue(), 'price-asc');

      await visit('/login');
      await visible(page.getByRole('heading', { name: 'Welcome back' }));
      await visit('/seller/onboarding');
      assert.equal(new URL(page.url()).searchParams.get('next'), '/seller/onboarding');
      await visible(page.getByRole('heading', { name: 'Join Vetit for free' }));
      const email = page.getByLabel('Email address');
      await email.fill('invalid-email');
      assert.equal(await email.evaluate(input => input.checkValidity()), false);

      await visit('/cart');
      await visible(page.getByText('Your cart is empty.', { exact: false }));
      await visit('/checkout');
      await page.getByRole('button', { name: /Check current prices/ }).click();
      assert.ok(await page.locator('#quote-payment').isDisabled());
      await visible(page.getByRole('status').filter({ hasText: /cart|basket/i }));

      await page.getByRole('main').getByRole('link', { name: /Your orders/ }).click();
      await page.waitForURL('**/orders');
      await visible(page.getByRole('heading', { name: 'Your orders', exact: true }));
      const ordersSignIn = page.locator('#orders-signin');
      await visible(ordersSignIn);
      await ordersSignIn.click();
      await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('next') === '/orders');

      await visit('/services');
      if (!(await page.evaluate(() => window.isSecureContext))) {
        await page.getByRole('button', { name: 'Use my location' }).click();
        await visible(page.getByText('Device location requires a secure connection. Search by city or postcode instead.'));
      }
      await page.locator('input[name="city"]').fill('Pune');
      await page.locator('input[name="postalCode"]').fill('411001');
      await page.getByRole('button', { name: 'Search services' }).click();
      await page.waitForURL(url => url.searchParams.get('postalCode') === '411001');
      assert.equal(await page.locator('input[name="city"]').inputValue(), 'Pune');
      const appointmentPath = '/appointments?service=10000000-0000-4000-8000-000000000001';
      await visit(appointmentPath);
      await visible(page.getByRole('heading', { name: 'Your appointments' }));
      await page.locator('#appointment-signin').click();
      await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('next') === appointmentPath);

      for (const route of ['/admin', '/admin/review', '/admin/cases', '/admin/categories/10000000-0000-4000-8000-000000000001']) {
        await visit(route);
        assert.equal(new URL(page.url()).pathname, '/admin/login');
        await visible(page.getByRole('heading', { name: 'Admin sign in' }));
        assert.equal(await page.getByRole('heading', { name: 'Marketplace controls' }).count(), 0);
      }
    } finally {
      await browser.close();
    }
  });

  test(`${name}: staff OTP submits without a browser Supabase bundle`, { timeout: 45000 }, async () => {
    const browser = await chromium.launch({ executablePath: process.env.VETIT_BROWSER_EXECUTABLE, headless: true });
    try {
      const context = await browser.newContext(profile);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      await page.goto(new URL('/login?next=%2Fadmin%2Flogin', origin).href, { waitUntil: 'domcontentloaded', timeout:35000 });
      await visible(page.getByText('Use your existing staff account.'));
      const otpEndpoint = new URL('/api/auth/otp', origin);
      await page.route(otpEndpoint.href, route => route.fulfill({ json: { ok: true } }));
      await page.getByLabel('Email address').fill('staff-browser-test@example.invalid');
      const [otp] = await Promise.all([
        page.waitForRequest(request => request.method() === 'POST' && request.url().startsWith(otpEndpoint.href)),
        page.getByRole('button', { name: 'Send email code' }).click(),
      ]);
      assert.equal(otp.postDataJSON().next, '/admin/login');
      assert.equal(new URL(page.url()).searchParams.has('email'), false);
      await visible(page.getByLabel('One-time code'));
      const [resent] = await Promise.all([
        page.waitForRequest(request => request.method() === 'POST' && request.url() === otpEndpoint.href),
        page.getByRole('button', { name:'Resend code' }).click(),
      ]);
      assert.equal(resent.postDataJSON().action, 'send');
      assert.equal(resent.postDataJSON().next, '/admin/login');
      await visible(page.getByText('A fresh code was requested. Use the latest message.'));
    } finally {
      await browser.close();
    }
  });
}
