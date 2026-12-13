import { createHmac } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const id = '10000000-0000-4000-8000-000000000001';
const colorId = '30000000-0000-4000-8000-000000000001';

async function chooseShipping(page: Page) {
  await page.getByLabel('Nome do destinatário', { exact: true }).fill('Test Recipient');
  await page.getByLabel('Endereço', { exact: true }).fill('123 Test Street');
  await page.getByLabel('Cidade', { exact: true }).fill('Vancouver');
  await page.getByLabel('Código postal', { exact: true }).fill('V6B 1A1');
  // This test is about the quote: the address is not kept for the account.
  await page.getByLabel('Salvar este endereço para as próximas compras').uncheck();
  await page.getByRole('button', { name: 'Calcular frete', exact: true }).click();
  await page.getByRole('radio', { name: /Expedited Parcel/ }).check();
}

async function signInLocally(context: BrowserContext, userId = '20000000-0000-4000-8000-000000000001') {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: userId, aud: 'authenticated', role: 'authenticated', aal: 'aal2', exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  const session = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id: userId, email: 'admin@isolated.test', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

test('cart checkout reviews current items and completes a simulated Stripe payment', async ({ page, context, request }) => {
  await signInLocally(context);
  await page.goto('/pt/products/' + id + '/');
  await page.getByRole('radio', { name: 'Rosa', exact: true }).check();
  await page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
  await page.getByRole('dialog', { name: /Meu carrinho/ }).getByRole('link', { name: 'Finalizar compra', exact: true }).click();
  await expect(page).toHaveURL(/\/pt\/checkout\/$/);
  await expect(page.locator('.checkout-item-info')).toContainText('Rosa');
  await chooseShipping(page);
  await expect(page.locator('.checkout-total')).toContainText('54,90');
  await expect(page.locator('.checkout-summary')).not.toContainText('Impostos');
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
  await expect(page).toHaveURL(/localhost:4312\/checkout\/cs_test_/);
  const checkoutId = new URL(page.url()).pathname.split('/').at(-1);
  const session = await (await request.get('http://127.0.0.1:4312/v1/checkout/sessions/' + checkoutId)).json();
  expect(session.customer).toMatch(/^cus_isolated/);
  expect(session.customer_details.address).toEqual({ line1: '123 Test Street', line2: '', city: 'Vancouver', state: 'BC', postal_code: 'V6B1A1', country: 'CA' });
  await page.getByRole('button', { name: 'Complete test payment' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagamento confirmado');
  await expect(page.locator('.checkout-total')).toContainText('54,90');
  // A real store: no test or simulation notice anywhere on the result.
  await expect(page.locator('main')).not.toContainText(/teste|simulad/i);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('imaginne-cart-v1')!))).toEqual([]);
  await expect(page.getByRole('button', { name: 'Abrir carrinho', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Ver detalhes do pedido', exact: true }).click();
  await expect(page.locator('.order-progress h2')).toHaveText('Pagamento confirmado');
  await expect(page.locator('.order-items')).toContainText('Vaso escultural');
  await expect(page.locator('.order-address')).toContainText('Test Recipient');
  await expect(page.locator('.order-address')).toContainText('V6B1A1');
  await expect(page.locator('.order-summary')).toContainText('Canada Post · Expedited Parcel');
});

test('buy now requires colour selection and opens review without opening the drawer', async ({ page, context }) => {
  await signInLocally(context);
  await page.goto('/pt/products/' + id + '/');
  await page.getByRole('link', { name: 'Comprar agora', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('/pt/products/' + id + '/$'));
  await page.getByRole('radio', { name: 'Rosa', exact: true }).check();
  await page.getByRole('link', { name: 'Comprar agora', exact: true }).click();
  await expect(page).toHaveURL(/\/pt\/checkout\/$/);
  await expect(page.locator('.checkout-item-info')).toContainText('Vaso escultural');
  await expect(page.getByRole('dialog', { name: /Meu carrinho/ })).toHaveCount(0);
});

test('cancellation keeps the cart and an unpaid return never claims payment succeeded', async ({ page, context }) => {
  await signInLocally(context);
  await page.addInitScript(({ id, colorId }) => {
    if (!localStorage.getItem('imaginne-cart-v1')) localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, colorId, quantity: 1 }]));
  }, { id, colorId });
  await page.goto('/pt/checkout/');
  await chooseShipping(page);
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
  await page.getByRole('link', { name: 'Cancel test payment' }).click();
  await expect(page.locator('.checkout-summary')).toContainText('O pagamento foi cancelado');
  await expect(page.locator('.checkout-item-info')).toContainText('Vaso escultural');
  await chooseShipping(page);
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
  await page.getByRole('button', { name: 'Simulate delayed payment' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aguardando confirmação do pagamento');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('imaginne-cart-v1')!))).toEqual([{ id, colorId, quantity: 1 }]);
});

test('requires sign-in and blocks aggregate stock excess across colour variants', async ({ page, context }) => {
  await page.addInitScript(({ id, colorId }) => localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, colorId, quantity: 1 }])), { id, colorId });
  await page.goto('/pt/checkout/');
  await expect(page.locator('.checkout-summary')).toContainText('Use Entrar');
  await expect(page.getByRole('button', { name: 'Continuar para o pagamento' })).toBeDisabled();
  await signInLocally(context);
  await page.goto('/pt/checkout/');
  await page.locator('.checkout-item input').fill('9');
  await expect(page.locator('.checkout-summary')).toContainText('ultrapassam o estoque');
  await expect(page.getByRole('button', { name: 'Continuar para o pagamento' })).toBeDisabled();
});

test('empty checkout and invalid return links are safe on mobile in each locale', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/checkout/', '/pt/checkout/', '/fr/checkout/']) {
    await page.goto(path);
    await expect(page.locator('.checkout-empty')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.goto('/pt/checkout/result/?session_id=cs_live_forged');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Não foi possível verificar este pagamento');
});

test('checkout fits mobile and the existing dark theme', async ({ page, context }) => {
  await signInLocally(context);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(({ id, colorId }) => {
    localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, colorId, quantity: 2 }]));
    localStorage.setItem('imaginne-theme', 'dark');
  }, { id, colorId });
  await page.goto('/pt/checkout/');
  await expect(page.locator('.checkout-item-info')).toContainText('Vaso escultural');
  await chooseShipping(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/store-checkout-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: 'test-results/store-checkout-desktop.png', fullPage: true });
});

test('shipping service, destination and cart changes require a fresh valid quote', async ({ page, context }) => {
  await signInLocally(context);
  await page.addInitScript(({ id, colorId }) => localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, colorId, quantity: 1 }])), { id, colorId });
  await page.goto('/pt/checkout/');
  const pay = page.getByRole('button', { name: 'Continuar para o pagamento' });
  await expect(pay).toBeDisabled();
  await chooseShipping(page);
  await page.getByRole('radio', { name: /Xpresspost/ }).check();
  await expect(page.locator('.checkout-total')).toContainText('62,85');
  await page.locator('.checkout-item input').fill('2');
  await expect(pay).toBeDisabled();
  await expect(page.getByRole('radio', { name: /Xpresspost/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Calcular frete', exact: true }).click();
  await page.getByRole('radio', { name: /Expedited Parcel/ }).check();
  await expect(page.locator('.checkout-total')).toContainText('104,80');
  await page.getByLabel('Código postal', { exact: true }).fill('K1A0B1');
  await expect(pay).toBeDisabled();
  // A postal code of another province moves the province with it; the city typed by the person stays.
  await expect(page.locator('#shipping-postal-code')).toHaveValue('K1A 0B1');
  const province = page.getByRole('combobox', { name: 'Província ou território', exact: true });
  await expect(province).toHaveValue('ON');
  await expect(page.getByLabel('Cidade', { exact: true })).toHaveValue('Vancouver');
  await expect(page.locator('#shipping-postal-code')).not.toHaveAttribute('aria-invalid', 'true');
  // Choosing another province by hand flags the code beside the field, naming the letters it should start with.
  await province.selectOption('BC');
  await expect(page.locator('#shipping-postal-code')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#shipping-postal-code-error')).toHaveText('Esse código postal não é de Colúmbia Britânica. Lá ele começa com V.');
  // Names in the page language, the two-letter code still the value sent.
  await expect(province.locator('option[value="BC"]')).toHaveText('Colúmbia Britânica (BC)');
  await expect(province).toHaveValue('BC');
  await expect(province).toHaveClass(/site-select/);
  // Where the browser can style the open list, it opens in the site's look.
  if (await province.evaluate(() => CSS.supports('appearance', 'base-select'))) {
    await province.click();
    await expect(province.locator('option[value="NU"]')).toBeVisible();
    expect(await province.locator('option:checked').evaluate((option) => getComputedStyle(option).fontWeight)).toBe('600');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'test-results/province-select-open.png' });
    await province.locator('option[value="NU"]').click();
    await expect(province).toHaveValue('NU');
  }
  await province.selectOption('NU');
  await page.getByLabel('Código postal', { exact: true }).fill('X0A0H0');
  await page.getByRole('button', { name: 'Calcular frete', exact: true }).click();
  await expect(page.locator('#shipping-postal-code')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('.shipping-alert')).toContainText('Nenhum serviço');
  await expect(pay).toBeDisabled();
});


test('the postal code comes first and fills in the province and, when known, the city', async ({ page, context }) => {
  await signInLocally(context);
  await page.addInitScript(({ id, colorId }) => localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, colorId, quantity: 1 }])), { id, colorId });
  await page.goto('/pt/checkout/');
  const form = page.locator('.checkout-shipping form');
  await expect(form.locator('#shipping-line2')).toBeVisible();
  expect(await form.locator('input:not([type="radio"]):not([type="checkbox"]), select').evaluateAll((fields) => fields.map((field) => field.id)))
    .toEqual(['shipping-name', 'shipping-postal-code', 'shipping-province', 'shipping-city', 'shipping-line1', 'shipping-line2']);
  const postal = page.getByLabel('Código postal', { exact: true }), city = page.getByLabel('Cidade', { exact: true });
  const province = page.getByRole('combobox', { name: 'Província ou território', exact: true });
  await expect(postal).toHaveAccessibleDescription(/Comece pelo código postal/);
  await postal.fill('M5V 3L9');
  await expect(province).toHaveValue('ON');
  await expect(city).toHaveValue('Toronto');
  await expect(city).toHaveClass(/is-filled/);
  await expect(city).toHaveAccessibleDescription('Preenchida pelo código postal. Confira e altere se precisar.');
  await page.locator('.checkout-shipping').screenshot({ path: 'test-results/shipping-postal-first.png', animations: 'disabled' });
  // Another code replaces a city it filled in, and a merged borough gives its city.
  await postal.fill('h2x1y4');
  await expect(province).toHaveValue('QC');
  await expect(city).toHaveValue('Montréal');
  // A city the person typed is never replaced.
  await city.fill('Westmount');
  await expect(city).not.toHaveClass(/is-filled/);
  await postal.fill('T2P 1J9');
  await expect(province).toHaveValue('AB');
  await expect(city).toHaveValue('Westmount');
  // A rural code covers many towns: no guess, and the towns of the province are suggested.
  await city.fill('');
  await postal.fill('T0A 1A0');
  await expect(province).toHaveValue('AB');
  await expect(city).toHaveValue('');
  // The towns show in the site's own list (no browser datalist), filtered as the person types.
  await expect(city).toHaveAttribute('role', 'combobox');
  await expect(city).not.toHaveAttribute('list');
  await expect(city).toHaveAttribute('autocomplete', 'off');
  const towns = page.getByRole('listbox', { name: 'Cidades de Alberta' });
  await city.click();
  await expect(towns).toBeVisible();
  await expect(city).toHaveAttribute('aria-expanded', 'true');
  await city.pressSequentially('calg');
  await expect(towns.getByRole('option').first()).toHaveText('Calgary');
  await expect(towns.getByRole('option', { name: 'Toronto' })).toHaveCount(0);
  // Same look as the selects: the panel's border, radius and surface, under the field and as wide.
  const [field, panel] = [await city.boundingBox(), await towns.boundingBox()];
  expect(Math.abs(field!.x - panel!.x)).toBeLessThan(2);
  expect(Math.abs(field!.width - panel!.width)).toBeLessThan(2);
  expect(panel!.y).toBeGreaterThan(field!.y + field!.height);
  expect(await towns.evaluate((list) => getComputedStyle(list).borderRadius)).toBe('12px');
  await page.locator('.checkout-shipping').screenshot({ path: 'test-results/city-combobox.png' });
  // Keyboard: arrows move, Enter picks, the list closes; Escape closes without picking.
  await city.press('ArrowDown');
  await expect(city).toHaveAttribute('aria-activedescendant', /.+/);
  await city.press('Enter');
  await expect(city).toHaveValue('Calgary');
  await expect(towns).toBeHidden();
  await city.fill('ban');
  await expect(towns).toBeVisible();
  await city.press('Escape');
  await expect(towns).toBeHidden();
  await expect(city).toHaveValue('ban');
  // A click on a town picks it; accents do not matter when typing.
  await city.fill('');
  await city.press('Escape');
  await expect(towns).toBeHidden();
  const toggle = page.getByRole('button', { name: 'Mostrar cidades' });
  await toggle.click();
  await expect(towns).toBeVisible();
  await expect(city).toBeFocused();
  await towns.getByRole('option', { name: 'Calgary', exact: true }).click();
  await expect(city).toHaveValue('Calgary');
  await city.fill('');
  // The data is credited, as its licence asks.
  await expect(form.getByRole('link', { name: 'GeoNames' })).toHaveAttribute('href', 'https://www.geonames.org/');
  // A filled-in address is quoted like a typed one.
  await page.getByLabel('Nome do destinatário', { exact: true }).fill('Test Recipient');
  await postal.fill('V6B 1A1');
  await expect(city).toHaveValue('Vancouver');
  await expect(province).toHaveValue('BC');
  await page.getByLabel('Endereço', { exact: true }).fill('123 Test Street');
  // This test is about the quote: the address is not kept for the account.
  await page.getByLabel('Salvar este endereço para as próximas compras').uncheck();
  await page.getByRole('button', { name: 'Calcular frete', exact: true }).click();
  await expect(page.getByRole('radio', { name: /Expedited Parcel/ })).toBeVisible();
});

test('a wrong address is pointed out field by field before any quote', async ({ page, context }) => {
  await signInLocally(context);
  await page.addInitScript(({ id, colorId }) => localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, colorId, quantity: 1 }])), { id, colorId });
  await page.goto('/pt/checkout/');
  const calculate = page.getByRole('button', { name: 'Calcular frete', exact: true });
  // The button is the main action, in the bottom right corner of the form.
  await expect(calculate).toHaveClass(/btn-primary/);
  const form = await page.locator('.checkout-shipping form').boundingBox();
  const button = await calculate.boundingBox();
  expect(Math.abs((form!.x + form!.width) - (button!.x + button!.width))).toBeLessThan(2);
  // Nonsense like the reported one: every field says what is wrong, focus goes to the first.
  await page.getByLabel('Nome do destinatário', { exact: true }).fill('a');
  await page.getByLabel('Endereço', { exact: true }).fill('asdsad');
  await page.getByLabel('Cidade', { exact: true }).fill('a');
  await page.getByLabel('Código postal', { exact: true }).fill('asads');
  await calculate.click();
  await expect(page.locator('#shipping-name-error')).toContainText('nome');
  await expect(page.locator('#shipping-line1-error')).toHaveText('Informe o número e a rua, por exemplo 123 Main Street.');
  await expect(page.locator('#shipping-city-error')).toHaveText('Informe a cidade.');
  await expect(page.locator('#shipping-postal-code-error')).toHaveText('Use o formato A1A 1A1, por exemplo V6B 1A1.');
  await expect(page.getByLabel('Nome do destinatário', { exact: true })).toBeFocused();
  await expect(page.getByRole('radio', { name: /Expedited Parcel/ })).toHaveCount(0);
  await page.locator('.checkout-shipping').screenshot({ path: 'test-results/shipping-errors.png', animations: 'disabled' });
  // Fixing a field clears its message as it becomes valid; the postal code is formatted as typed.
  await page.getByLabel('Nome do destinatário', { exact: true }).fill('Test Recipient');
  await expect(page.locator('#shipping-name-error')).toHaveCount(0);
  await page.getByLabel('Endereço', { exact: true }).fill('123 Test Street');
  await page.getByLabel('Cidade', { exact: true }).fill('Vancouver');
  await page.getByLabel('Código postal', { exact: true }).fill('v6b1a1');
  await expect(page.getByLabel('Código postal', { exact: true })).toHaveValue('V6B 1A1');
  await expect(page.locator('.shipping-field-error')).toHaveCount(0);
  // This test is about the quote: the address is not kept for the account.
  await page.getByLabel('Salvar este endereço para as próximas compras').uncheck();
  await calculate.click();
  await expect(page.getByRole('radio', { name: /Expedited Parcel/ })).toBeVisible();
  // Changing the province re-checks the postal code at once.
  await page.getByRole('combobox', { name: 'Província ou território', exact: true }).selectOption('ON');
  await expect(page.locator('#shipping-postal-code-error')).toContainText('K, L, M, N, P');
});

test('paid checkout removes only bought quantities and colours, once across refresh and tabs', async ({ page, context }) => {
  await signInLocally(context);
  await page.goto('/pt/products/');
  await page.evaluate(({ id, colorId }) => localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, colorId, quantity: 1 }])), { id, colorId });
  await page.goto('/pt/checkout/');
  await chooseShipping(page);
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
  await expect(page).toHaveURL(/localhost:4312\/checkout\/cs_test_/);
  // Changes in another tab while the hosted payment is open must survive its return.
  const otherTab = await context.newPage();
  await otherTab.goto('/pt/products/');
  const laterCart = [{ id, colorId, quantity: 3 }, { id, colorId: '30000000-0000-4000-8000-000000000002', quantity: 1 },
    { id: '10000000-0000-4000-8000-000000000002', quantity: 2 }];
  await otherTab.evaluate((lines) => localStorage.setItem('imaginne-cart-v1', JSON.stringify(lines)), laterCart);
  await page.getByRole('button', { name: 'Complete test payment' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagamento confirmado');
  const remaining = [{ id, colorId, quantity: 2 }, laterCart[1], laterCart[2]];
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('imaginne-cart-v1')!));
  await expect.poll(stored).toEqual(remaining);
  await expect(page.getByRole('button', { name: 'Abrir carrinho (5)', exact: true })).toBeVisible();
  await page.reload(); await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagamento confirmado');
  expect(await stored()).toEqual(remaining);
  await otherTab.goto(page.url());
  await expect(otherTab.getByRole('heading', { level: 1 })).toHaveText('Pagamento confirmado');
  expect(await stored()).toEqual(remaining);
  await otherTab.close();
});

test('delayed payment keeps the cart until a verified refresh confirms it', async ({ page, context, request }) => {
  await signInLocally(context);
  await page.goto('/pt/products/');
  await page.evaluate(({ id, colorId }) => localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, colorId, quantity: 1 }])), { id, colorId });
  await page.goto('/pt/checkout/');
  await chooseShipping(page);
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
  await page.getByRole('button', { name: 'Simulate delayed payment' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aguardando confirmação do pagamento');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('imaginne-cart-v1')!))).toEqual([{ id, colorId, quantity: 1 }]);
  const sessionId = new URL(page.url()).searchParams.get('session_id');
  await expect(page.getByRole('button', { name: 'Abrir carrinho (1)', exact: true })).toBeVisible();
  const completed = await request.get('http://127.0.0.1:4312/checkout/' + sessionId + '/complete', { maxRedirects: 0 });
  expect(completed.status()).toBe(303);
  await page.locator('.checkout-summary button').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagamento confirmado');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('imaginne-cart-v1')!))).toEqual([]);
});

// Stripe's signature scheme (v1 = HMAC-SHA256 of "timestamp.payload") with the isolated secret.
function signedEvent(event: Record<string, unknown>) {
  const payload = JSON.stringify(event), timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', 'whsec_isolated').update(timestamp + '.' + payload).digest('hex');
  return { data: payload, headers: { 'content-type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${signature}` } };
}

test('a paid checkout holds the stock first and the signed webhook fulfils it once, from what Stripe charged', async ({ page, context, request }) => {
  await signInLocally(context);
  await page.goto('/pt/products/' + id + '/');
  await page.getByRole('radio', { name: 'Rosa', exact: true }).check();
  await page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
  await page.goto('/pt/checkout/');
  await chooseShipping(page);
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
  await expect(page).toHaveURL(/localhost:4312\/checkout\/cs_test_/);
  const sessionId = new URL(page.url()).pathname.split('/').at(-1)!;
  const rpc = async () => ((await (await request.get('http://127.0.0.1:4312/__rpc')).json()) as { name: string; body: Record<string, unknown> }[])
    .filter((call) => call.body.p_session === sessionId);
  const [hold] = await rpc();
  expect(hold.name).toBe('reserve_stock');
  expect(hold.body.p_items).toEqual([{ product_id: id, quantity: 1 }]);
  const expiry = Date.parse(String(hold.body.p_expires_at)) - Date.now();
  expect(expiry).toBeGreaterThan(29 * 60_000);
  expect(expiry).toBeLessThan(36 * 60_000);

  await page.getByRole('button', { name: 'Complete test payment' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagamento confirmado');
  const event = { id: 'evt_isolated_paid', object: 'event', livemode: false, type: 'checkout.session.completed', data: { object: { id: sessionId, object: 'checkout.session' } } };
  // The day's e-mail quota is used up (Resend's free plan stops at 100): the order is recorded, the
  // refusal is logged for the admin dashboard, and Stripe is asked to deliver the event again.
  await request.post('http://127.0.0.1:4312/__resend_quota', { data: { used: true } });
  const refused = await request.post('/api/stripe/webhook/', signedEvent(event));
  await request.post('http://127.0.0.1:4312/__resend_quota', { data: { used: false } });
  expect(refused.status()).toBe(500);
  expect(await refused.json()).toMatchObject({ received: false, reason: 'email' });
  const unsent = ((await (await request.get('http://127.0.0.1:4312/__rpc')).json()) as { name: string; body: { p_kind?: string; p_details?: Record<string, unknown> } }[])
    .filter((call) => call.name === 'note_security_event' && call.body.p_kind === 'email_unsent' && call.body.p_details?.order === sessionId);
  expect(unsent.map((call) => call.body.p_details)).toEqual([{ email: 'order_paid', reason: 'limit', order: sessionId }]);
  expect(((await (await request.get('http://127.0.0.1:4312/__emails')).json()) as { key: string }[]).filter((mail) => mail.key === 'order-paid-' + sessionId)).toEqual([]);
  // Once the quota is back, Stripe's next deliveries send it.
  for (let delivery = 0; delivery < 2; delivery++) {
    const answer = await request.post('/api/stripe/webhook/', signedEvent(event));
    expect(answer.status()).toBe(200);
    expect(await answer.json()).toMatchObject({ received: true, status: 'paid', fulfillment: 'fulfilled' });
  }
  const fulfilled = (await rpc()).filter((call) => call.name === 'fulfill_checkout');
  expect(fulfilled).toHaveLength(3); // the database decides: the fixture always answers 'fulfilled'
  const session = await (await request.get('http://127.0.0.1:4312/v1/checkout/sessions/' + sessionId)).json();
  expect(fulfilled[0].body).toMatchObject({ p_user: '20000000-0000-4000-8000-000000000001', p_amount: session.amount_total, p_currency: 'cad',
    p_items: [{ product_id: id, quantity: 1 }] });

  // The buyer got one confirmation e-mail (two deliveries, one e-mail), in Portuguese, with the PDF receipt.
  const mails = ((await (await request.get('http://127.0.0.1:4312/__emails')).json()) as { key: string; to: string[]; subject: string; html: string; attachments?: { filename: string; content: string }[] }[])
    .filter((mail) => mail.key === 'order-paid-' + sessionId);
  expect(mails).toHaveLength(1);
  expect(mails[0].to).toEqual(['admin@isolated.test']);
  expect(mails[0].subject).toBe('Recebemos seu pedido #' + sessionId.slice(-10).toUpperCase());
  expect(mails[0].html).toContain('Obrigado pela sua compra!');
  expect(mails[0].attachments?.[0].filename).toMatch(/^receipt-IMG-.+\.pdf$/);
  expect(Buffer.from(mails[0].attachments![0].content, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
  const marked = await (await request.get('http://127.0.0.1:4312/v1/checkout/sessions/' + sessionId)).json();
  expect(marked.metadata.order_email_paid).toBe('1');

  // A forged signature changes nothing. (Always a different first digit: replacing a 0 by a 0 would forge nothing.)
  const forged = signedEvent(event);
  const tampered = await request.post('/api/stripe/webhook/', { ...forged, headers: { ...forged.headers, 'stripe-signature': forged.headers['stripe-signature'].replace(/v1=(.)/, (_, first: string) => 'v1=' + (first === '0' ? '1' : '0')) } });
  expect(tampered.status()).toBe(400);
  expect((await rpc()).filter((call) => call.name === 'fulfill_checkout')).toHaveLength(3);
});

test('when the last unit is already held, the new checkout is closed and the buyer is told about stock', async ({ page, context, request }) => {
  await signInLocally(context, '20000000-0000-4000-8000-000000000009');
  await page.goto('/pt/products/' + id + '/');
  await page.getByRole('radio', { name: 'Rosa', exact: true }).check();
  await page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
  await page.goto('/pt/checkout/');
  await chooseShipping(page);
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
  await expect(page.locator('.checkout-summary')).toContainText('ultrapassam o estoque');
  await expect(page).toHaveURL(/\/pt\/checkout\/$/);
  const sessions = (await (await request.get('http://127.0.0.1:4312/v1/checkout/sessions?limit=100')).json()).data as { status: string; client_reference_id: string }[];
  const mine = sessions.filter((session) => session.client_reference_id === '20000000-0000-4000-8000-000000000009');
  expect(mine.length).toBeGreaterThan(0);
  expect(mine.every((session) => session.status === 'expired')).toBe(true);
});

test('an address is saved once, shown as a card, quoted on its own and kept per account', async ({ page, context }) => {
  const buyer = '20000000-0000-4000-8000-000000000021';
  await signInLocally(context, buyer);
  await page.addInitScript(({ id, colorId }) => localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, colorId, quantity: 1 }])), { id, colorId });
  await page.goto('/pt/checkout/');
  const pay = page.getByRole('button', { name: 'Continuar para o pagamento' });
  // No address yet: the form, with saving on by default.
  const remember = page.getByLabel('Salvar este endereço para as próximas compras');
  await expect(remember).toBeChecked();
  await page.getByLabel('Nome do destinatário', { exact: true }).fill('Ana Souza');
  await page.getByLabel('Código postal', { exact: true }).fill('V6B 1A1');
  // The city comes from the postal code once the list of places has loaded (a separate file:
  // slow on a busy dev server), as a person would see before going on.
  await expect(page.getByLabel('Cidade', { exact: true })).toHaveValue('Vancouver', { timeout: 20_000 });
  await page.getByLabel('Endereço', { exact: true }).fill('123 Test Street');
  await page.getByRole('button', { name: 'Calcular frete', exact: true }).click();
  // Saved: the inputs give way to a selected card, and the quote is for it.
  const cards = page.locator('.saved-address');
  await expect(cards).toHaveCount(1);
  await expect(page.locator('.checkout-shipping form')).toHaveCount(0);
  await expect(cards.first()).toHaveClass(/is-selected/);
  await expect(cards.first()).toContainText('Ana Souza');
  await expect(cards.first()).toContainText('Vancouver, Colúmbia Britânica · V6B 1A1');
  await expect(page.getByRole('status').filter({ hasText: 'Endereço salvo' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Expedited Parcel/ })).toBeVisible();
  await page.locator('.checkout-shipping').screenshot({ path: 'test-results/saved-address-card.png', animations: 'disabled' });

  // Next visit: nothing to type, the saved address is quoted at once.
  await page.reload();
  await expect(cards).toHaveCount(1);
  await page.getByRole('radio', { name: /Expedited Parcel/ }).check();
  await expect(pay).toBeEnabled();

  // A second address, then the cancel button brings the cards back untouched.
  await page.getByRole('button', { name: 'Adicionar outro endereço' }).click();
  await expect(page.getByRole('heading', { name: 'Novo endereço' })).toBeVisible();
  await expect(pay).toBeDisabled();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(cards).toHaveCount(1);
  await page.getByRole('button', { name: 'Adicionar outro endereço' }).click();
  await page.getByLabel('Nome do destinatário', { exact: true }).fill('Ana Souza');
  await page.getByLabel('Código postal', { exact: true }).fill('M5V 3L9');
  await expect(page.getByLabel('Cidade', { exact: true })).toHaveValue('Toronto');
  await page.getByLabel('Endereço', { exact: true }).fill('1 King Street West');
  await page.getByRole('button', { name: 'Calcular frete', exact: true }).click();
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.saved-address.is-selected')).toContainText('Toronto, Ontário · M5V 3L9');
  await expect(page.getByRole('radio', { name: /Expedited Parcel/ })).toBeVisible();

  // The pencil opens the form filled in; saving changes the card in place.
  await page.getByRole('button', { name: 'Editar o endereço de Ana Souza' }).first().click();
  await expect(page.getByRole('heading', { name: 'Editar endereço' })).toBeVisible();
  await expect(page.getByLabel('Endereço', { exact: true })).toHaveValue('1 King Street West');
  await expect(page.getByLabel('Salvar este endereço para as próximas compras')).toHaveCount(0);
  await page.getByLabel('Complemento (opcional)').fill('Apt 4');
  await page.getByRole('button', { name: 'Salvar e calcular frete' }).click();
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.saved-address.is-selected')).toContainText('1 King Street West, Apt 4');

  // Choosing the other card quotes it; a service then unlocks payment.
  await cards.filter({ hasText: 'Vancouver' }).locator('label').click();
  await expect(cards.filter({ hasText: 'Vancouver' })).toHaveClass(/is-selected/);
  await page.getByRole('radio', { name: /Expedited Parcel/ }).check();
  await expect(pay).toBeEnabled();

  // The bin asks first, then removes; the remaining card stays selected.
  await page.getByRole('button', { name: 'Remover o endereço de Ana Souza' }).last().click();
  await expect(page.getByText('Remover este endereço?')).toBeVisible();
  await page.locator('.saved-address-confirm').getByRole('button', { name: 'Remover' }).click();
  await expect(cards).toHaveCount(1);

  // Another account never sees these addresses.
  await context.clearCookies();
  await signInLocally(context, '20000000-0000-4000-8000-000000000022');
  await page.reload();
  await expect(page.locator('.saved-address')).toHaveCount(0);
  await expect(page.getByLabel('Nome do destinatário', { exact: true })).toBeVisible();
});

test('no screen calls the store a test or a simulation, in any language', async ({ page, context }) => {
  await signInLocally(context);
  await page.addInitScript(({ id, colorId }) => localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, colorId, quantity: 1 }])), { id, colorId });
  for (const path of ['/pt/checkout/', '/checkout/', '/fr/checkout/', '/pt/orders/', '/orders/', '/fr/orders/', '/pt/admin/?tab=orders']) {
    await page.goto(path);
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/\b(teste|test|essai|simulad[oa]s?|simulated|simulée?s?)\b/i);
  }
});
