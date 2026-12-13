import { expect, test, type BrowserContext, type APIRequestContext } from '@playwright/test';

const adminId = '20000000-0000-4000-8000-000000000001';
const customerId = '20000000-0000-4000-8000-000000000002';
const otherId = '20000000-0000-4000-8000-000000000003';

async function signInLocally(context: BrowserContext, id = customerId) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const email = id === adminId ? 'admin@isolated.test' : 'customer-' + id.slice(-1) + '@isolated.test';
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: id, aud: 'authenticated', role: 'authenticated', aal: 'aal2', exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  const session = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id, email, aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

async function createOrder(request: APIRequestContext, owner = customerId, pending = false, options: { createdAt?: string; status?: string } = {}) {
  const name = 'Peça exclusiva ' + crypto.randomUUID().slice(0, 8);
  const response = await request.post('http://127.0.0.1:4312/v1/checkout/sessions', { headers: { 'Idempotency-Key': crypto.randomUUID(),
    ...(options.createdAt ? { 'X-Fixture-Created': String(Date.parse(options.createdAt) / 1000) } : {}) }, form: {
    mode: 'payment', client_reference_id: owner, customer_email: owner === adminId ? 'admin@isolated.test' : 'customer-' + owner.slice(-1) + '@isolated.test',
    'metadata[source]': 'imaginne-lab-test', 'metadata[order_preview]': name, 'metadata[order_quantity]': '2',
    ...(options.status ? { 'metadata[order_status]': options.status } : {}),
    'metadata[order_image]': 'http://127.0.0.1:4312/storage/v1/object/public/product-images/vase.jpg',
    'line_items[0][quantity]': '2', 'line_items[0][price_data][unit_amount]': '4990', 'line_items[0][price_data][product_data][name]': name,
    'line_items[0][price_data][product_data][metadata][product_id]': '10000000-0000-4000-8000-000000000001',
    'line_items[0][price_data][product_data][metadata][product_image]': 'http://127.0.0.1:4312/storage/v1/object/public/product-images/vase.jpg',
    'shipping_options[0][shipping_rate_data][fixed_amount][amount]': '500',
    success_url: 'http://localhost:4311/pt/checkout/result/?session_id={CHECKOUT_SESSION_ID}', cancel_url: 'http://localhost:4311/pt/checkout/?canceled=1',
  } });
  expect(response.ok()).toBe(true);
  const session = await response.json();
  await request.get('http://127.0.0.1:4312/checkout/' + session.id + '/' + (pending ? 'pending' : 'complete'), { maxRedirects: 0 });
  return { id: session.id as string, name };
}

test('customer opens order history from the account menu and sees original purchase details', async ({ page, context, request }) => {
  const order = await createOrder(request);
  await signInLocally(context);
  await page.goto('/pt/products/');
  await page.locator('header.nav [data-auth-open]').click();
  await page.getByRole('menuitem', { name: 'Minhas compras', exact: true }).click();
  await expect(page).toHaveURL(/\/pt\/orders\/$/);
  const card = page.locator('.order-card').filter({ hasText: order.name });
  await expect(card).toContainText('Pagamento confirmado');
  await card.getByRole('link', { name: 'Ver detalhes do pedido' }).click();
  await expect(page).toHaveURL(new RegExp('/orders/' + order.id + '/$'));
  await expect(page.locator('.order-items')).toContainText(order.name);
  await expect(page.locator('.order-items')).toContainText('Quantidade: 2');
  await expect(page.locator('.order-address')).toContainText('123 Test Street');
  await expect(page.locator('.order-total')).toContainText('104,80');
  await expect(page.locator('.order-summary')).not.toContainText('Impostos');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Baixar recibo (PDF)', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^receipt-IMG-.*\.pdf$/);
  // The store-coloured button confirms the download with a drawn check, then goes back to rest.
  const receipt = page.locator('.order-receipt');
  await expect(receipt).toHaveClass(/is-done/);
  await expect(receipt).toContainText('Recibo baixado');
  await expect(page.getByRole('status').filter({ hasText: 'Recibo baixado' })).toHaveCount(1);
  expect(await receipt.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(255, 203, 41)');
  await page.waitForTimeout(500);
  await page.locator('.order-summary').screenshot({ path: 'test-results/receipt-downloaded.png' });
  await expect(receipt).toHaveClass(/is-idle/, { timeout: 5_000 });
  await download.saveAs('test-results/receipts/browser.pdf');
  const pdf = await context.request.get('/api/orders/' + order.id + '/receipt/?locale=pt');
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['cache-control']).toBe('private, no-store');
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('another customer cannot list or open a private order, or access the admin page', async ({ page, context, request }) => {
  const order = await createOrder(request);
  await signInLocally(context, otherId);
  await page.goto('/pt/orders/');
  await expect(page.locator('body')).not.toContainText(order.name);
  const response = await page.goto('/pt/orders/' + order.id + '/');
  expect(response?.status()).toBe(404);
  expect((await context.request.get('/api/orders/' + order.id + '/receipt/')).status()).toBe(404);
  await expect(page.locator('body')).not.toContainText('123 Test Street');
  await page.goto('/pt/admin/orders/' + order.id + '/');
  await expect(page).toHaveURL(/\/pt\/$/);
  await expect(page.locator('body')).not.toContainText(order.name);
});

test('administrator advances an order and the customer sees shipment tracking and delivery estimate', async ({ page, context, request, browser }) => {
  const order = await createOrder(request);
  await signInLocally(context, adminId);
  await page.goto('/pt/admin/orders/' + order.id + '/');
  const save = page.getByRole('button', { name: 'Salvar atualização', exact: true });
  const tracking = page.getByLabel('Código de rastreio da Canada Post (opcional)');
  // Nothing changed yet: nothing to save. The reload is an icon with a name.
  await expect(page.getByRole('radio', { name: /Pagamento confirmado/ })).toBeChecked();
  await expect(save).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Recarregar pedido', exact: true })).toBeVisible();
  await expect(page.locator('.order-title .order-date')).toContainText('Pedido realizado em');
  // The tracking number opens only from "Shipped" on, and says so.
  await expect(tracking).toBeDisabled();
  await expect(page.locator('#order-tracking-help')).toHaveText('Liberado a partir da etapa “Enviado”.');

  await page.getByRole('radio', { name: /Em produção/ }).check();
  await expect(page.locator('.order-editor-state')).toHaveText('Ao salvar, o pedido passa de “Pagamento confirmado” para “Em produção”.');
  await expect(page.locator('.order-editor-message')).toHaveText('Alterações não salvas');
  await save.click();
  await expect(page.locator('.order-progress h2')).toHaveText('Em produção');
  // A completed stage cannot be chosen again.
  await expect(page.getByRole('radio', { name: /Pagamento confirmado/ })).toBeDisabled();
  await expect(page.getByRole('radio', { name: /Em produção/ })).toBeChecked();

  // Jumping to "Shipped" marks the stage in between and goes straight to the tracking number.
  await page.getByRole('radio', { name: /Enviado/ }).check();
  await expect(page.locator('.order-stage.is-next')).toHaveCount(2);
  await expect(tracking).toBeEnabled();
  await expect(tracking).toBeFocused();
  await expect(page.locator('#order-tracking-help')).toContainText('Canada Post');
  await tracking.fill('1234 5678 9012');
  await page.getByLabel('Previsão de entrega (opcional)').fill('2026-12-10');
  await save.click();
  await expect(page.locator('.order-progress h2')).toHaveText('Enviado');
  await expect(tracking).toHaveValue('123456789012');
  const customer = await browser.newContext({ baseURL: 'http://localhost:4311' });
  await signInLocally(customer);
  const customerPage = await customer.newPage();
  await customerPage.goto('/pt/orders/' + order.id + '/');
  await expect(customerPage.locator('.order-progress h2')).toHaveText('Enviado');
  await expect(customerPage.locator('.order-progress')).toContainText('123456789012');
  await expect(customerPage.getByRole('link', { name: 'Rastrear na Canada Post' })).toHaveAttribute('href', /canadapost-postescanada\.ca\/track-reperage/);
  await expect(customerPage.locator('.order-progress')).toContainText('Previsão de entrega:');
  await customer.close();
});

test('canceling is set apart, warns before saving and can be undone until then', async ({ page, context, request }) => {
  const order = await createOrder(request);
  await signInLocally(context, adminId);
  await page.goto('/pt/admin/orders/' + order.id + '/');
  await page.getByRole('radio', { name: 'Cancelar pedido' }).check();
  await expect(page.locator('.order-editor-state')).toContainText('não estorna o pagamento');
  await expect(page.getByLabel('Previsão de entrega (opcional)')).toBeDisabled();
  await page.getByRole('button', { name: 'Manter pedido', exact: true }).click();
  await expect(page.getByRole('radio', { name: /Pagamento confirmado/ })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Salvar atualização', exact: true })).toBeDisabled();

  await page.getByRole('radio', { name: 'Cancelar pedido' }).check();
  await page.getByRole('button', { name: 'Confirmar cancelamento', exact: true }).click();
  await expect(page.locator('.order-progress h2')).toHaveText('Cancelado');
  await expect(page.locator('.order-editor-state')).toHaveText('Pedido cancelado: as etapas não mudam mais.');
  for (const name of [/Em produção/, /Enviado/, /Entregue/]) await expect(page.getByRole('radio', { name })).toBeDisabled();
  await expect(page.getByRole('radio', { name: 'Cancelar pedido' })).toHaveCount(0);
});

test('the order editor fits a phone and the dark theme', async ({ page, context, request }) => {
  const order = await createOrder(request);
  await signInLocally(context, adminId);
  await page.addInitScript(() => localStorage.setItem('imaginne-theme', 'dark'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/pt/admin/orders/' + order.id + '/');
  await page.getByRole('radio', { name: /Enviado/ }).check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('.order-editor').screenshot({ path: 'test-results/order-editor-mobile-dark.png', animations: 'disabled' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() => localStorage.setItem('imaginne-theme', 'light'));
  await page.goto('/pt/admin/orders/' + order.id + '/');
  await page.getByRole('radio', { name: /Preparando envio/ }).check();
  await page.locator('.order-editor').screenshot({ path: 'test-results/order-editor-desktop.png', animations: 'disabled' });
});

test('pending payment never appears confirmed and cannot be advanced by the admin editor', async ({ page, context, request }) => {
  const order = await createOrder(request, customerId, true);
  await signInLocally(context, adminId);
  await page.goto('/pt/admin/orders/' + order.id + '/');
  await expect(page.locator('.order-progress h2')).toHaveText('Aguardando pagamento');
  await expect(page.getByRole('link', { name: 'Baixar recibo (PDF)' })).toHaveCount(0);
  expect((await context.request.get('/api/orders/' + order.id + '/receipt/')).status()).toBe(404);
  await expect(page.getByRole('button', { name: 'Salvar atualização' })).toHaveCount(0);
});

test('visitors are asked to sign in without seeing customer data', async ({ page, request, context }) => {
  const order = await createOrder(request);
  expect((await context.request.get('/api/orders/' + order.id + '/receipt/')).status()).toBe(401);
  await page.goto('/pt/orders/');
  await expect(page.locator('.order-empty')).toContainText('Entre na sua conta');
  await page.goto('/pt/orders/' + order.id + '/');
  await expect(page.locator('.order-empty')).toContainText('Entre na sua conta');
  await expect(page.locator('body')).not.toContainText(order.name);
});

test('order history and timeline fit mobile, dark theme, and all three languages', async ({ page, context, request }) => {
  const order = await createOrder(request);
  await signInLocally(context);
  await page.addInitScript(() => localStorage.setItem('imaginne-theme', 'dark'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/pt/orders/' + order.id + '/');
  await expect(page.locator('.order-items')).toContainText(order.name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Orders are reached from the account menu, not a header button.
  await expect(page.locator('header.nav').getByRole('link', { name: 'Meus pedidos', exact: true })).toHaveCount(0);
  await page.locator('header.nav [data-auth-open]').click();
  await expect(page.getByRole('menuitem', { name: 'Minhas compras', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.screenshot({ path: 'test-results/order-details-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/pt/orders/');
  await expect(page.locator('.order-card').filter({ hasText: order.name })).toBeVisible();
  await page.screenshot({ path: 'test-results/orders-desktop.png', fullPage: true });
  // The day the order was placed sits beside the order number, at the top of the page.
  await page.goto('/pt/orders/' + order.id + '/');
  const title = page.locator('.order-title');
  await expect(title.locator('.order-date')).toContainText('Pedido realizado em');
  const [heading, date] = await Promise.all([title.locator('h1').boundingBox(), title.locator('.order-date').boundingBox()]);
  expect(date!.x).toBeGreaterThan(heading!.x + heading!.width);
  expect(Math.abs((date!.y + date!.height / 2) - (heading!.y + heading!.height / 2))).toBeLessThan(heading!.height);
  await expect(page.locator('.order-details > .order-date, main > .order-date')).toHaveCount(0);
  await page.goto('/orders/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your orders');
  await page.goto('/fr/orders/' + order.id + '/');
  await expect(page.locator('.order-progress h2')).toHaveText('Paiement confirmé');
});

test('admin combines status and inclusive creation dates in the filter panel, then clears the filters', async ({ page, context, request }) => {
  const start = await createOrder(request, customerId, false, { createdAt: '2026-01-15T03:00:00Z', status: 'shipped' });
  const end = await createOrder(request, customerId, false, { createdAt: '2026-01-16T02:59:59Z', status: 'shipped' });
  const nextDay = await createOrder(request, customerId, false, { createdAt: '2026-01-16T03:00:00Z', status: 'shipped' });
  const previousDay = await createOrder(request, customerId, false, { createdAt: '2026-01-15T02:59:59Z', status: 'shipped' });
  const differentStatus = await createOrder(request, customerId, false, { createdAt: '2026-01-15T12:00:00Z' });
  await signInLocally(context, adminId);
  // The old address of the list opens the Orders tab, which shows how many orders there are.
  await page.goto('/pt/admin/orders/');
  await expect(page).toHaveURL(/\/pt\/admin\/\?tab=orders$/);
  await expect(page.locator('#tab-orders .admin-tab-count')).toHaveText(/^\d+\+?$/);
  expect(Number((await page.locator('#tab-orders .admin-tab-count').innerText()).replace(/\D/g, ''))).toBeGreaterThanOrEqual(5);
  // The filters live behind an icon; nothing is filtered yet, so the icon is hollow.
  const trigger = page.getByRole('button', { name: 'Filtros', exact: true });
  await expect(trigger).not.toHaveClass(/is-active/);
  await expect(page.getByLabel('Status', { exact: true })).toHaveCount(0);
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: 'Filtrar pedidos' });
  await expect(drawer).toBeVisible();
  await drawer.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  // The panel comes in from the right edge, like the cart.
  const box = (await drawer.boundingBox())!;
  // (Flush with the right edge; the page's scrollbar gutter, if any, is the only gap.)
  expect(page.viewportSize()!.width - (box.x + box.width)).toBeLessThanOrEqual(16);
  expect(box.x).toBeGreaterThan(page.viewportSize()!.width / 2);
  await expect(drawer.getByLabel('Status', { exact: true })).toBeFocused();
  await drawer.getByLabel('Status', { exact: true }).selectOption('shipped');
  await drawer.getByLabel('Criados a partir de').fill('2026-01-15');
  await drawer.getByLabel('Criados até').fill('2026-01-15');
  await page.screenshot({ path: 'test-results/admin-order-filter-drawer.png' });
  await drawer.getByRole('button', { name: 'Aplicar filtros', exact: true }).click();
  // The filters stay in the Orders tab of the dashboard.
  await expect(page).toHaveURL(/\/pt\/admin\/\?tab=orders&status=shipped/);
  await expect(page.locator('#tab-orders')).toHaveAttribute('aria-selected', 'true');
  await expect(drawer).toBeHidden();
  // Filtering: the icon is filled and says how many filters are on; they are listed beside it.
  const active = page.getByRole('button', { name: 'Filtros (3 ativos)', exact: true });
  await expect(active).toHaveClass(/is-active/);
  await expect(page.locator('.order-filter-chips')).toContainText('Enviado');
  const rows = page.locator('.orders-table tbody tr');
  await expect(rows.filter({ hasText: start.name })).toBeVisible();
  await expect(rows.filter({ hasText: end.name })).toBeVisible();
  for (const order of [nextDay, previousDay, differentStatus]) await expect(page.locator('.orders-table')).not.toContainText(order.name);
  // A table with a header row and every fact in its own column.
  await expect(page.locator('.orders-table thead th')).toHaveText(['Pedido', 'Data', 'Itens', 'Status', 'Entrega prevista', 'Total', 'Ações']);
  await expect(rows.filter({ hasText: start.name }).locator('td[data-label="Status"]')).toHaveText('Enviado');
  await page.screenshot({ path: 'test-results/admin-orders-table.png', fullPage: true });
  // Escape closes the panel and gives the focus back to the icon.
  await active.click();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(active).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/admin-order-filters-mobile.png', fullPage: true });
  await page.getByRole('link', { name: 'Limpar filtros', exact: true }).click();
  await expect(page).toHaveURL(/\/pt\/admin\/\?tab=orders$/);
  await expect(page.locator('#tab-orders')).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('all');
  await expect(page.getByLabel('Criados a partir de')).toHaveValue('');
});

test('admin orders turn from a table into cards when the screen is too narrow', async ({ page, context, request }) => {
  const order = await createOrder(request, customerId, false, { createdAt: '2026-03-03T12:00:00Z', status: 'in_production' });
  await signInLocally(context, adminId);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/pt/admin/orders/?from=2026-03-03&to=2026-03-03');
  const row = page.locator('.orders-table tbody tr').filter({ hasText: order.name });
  await expect(page.locator('.orders-table thead')).toBeVisible();
  expect(await row.evaluate((element) => getComputedStyle(element).display)).toBe('table-row');
  for (const width of [1000, 900, 700, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width)).toBe(true);
  }
  // On a phone: a card per order, each value under its column's name.
  expect(await row.evaluate((element) => getComputedStyle(element).display)).toBe('grid');
  // The column names leave the screen (they stay for screen readers).
  expect((await page.locator('.orders-table thead').boundingBox())!.width).toBeLessThanOrEqual(1);
  expect(await row.locator('td[data-label="Status"]').evaluate((cell) => getComputedStyle(cell, '::before').content)).toBe('"Status"');
  await page.screenshot({ path: 'test-results/admin-orders-cards.png', fullPage: true });
});

test('admin pagination shows twenty a page, goes forward and back keeping the filters, and a new status starts over', async ({ page, context, request }) => {
  for (let index = 0; index < 22; index++) await createOrder(request, customerId, false, { createdAt: '2026-02-02T12:00:00Z', status: 'delivered' });
  const confirmed = await createOrder(request, customerId, false, { createdAt: '2026-02-02T12:00:00Z' });
  await signInLocally(context, adminId);
  await page.goto('/pt/admin/orders/?status=delivered&from=2026-02-02&to=2026-02-02');
  const rows = page.locator('.orders-table tbody tr');
  const pager = page.getByRole('navigation', { name: 'Paginação' });
  await expect(rows).toHaveCount(20);
  await expect(pager).toContainText('Página 1');
  await expect(pager.locator('.pager-step.is-previous')).toHaveAttribute('aria-disabled', 'true');
  const first = await rows.first().locator('th').innerText();
  await pager.getByRole('link', { name: 'Próxima' }).click();
  await expect(page).toHaveURL(/\?tab=orders&status=delivered&from=2026-02-02&to=2026-02-02&after=.+#admin-tabs$/);
  await expect(rows).toHaveCount(2);
  await expect(pager).toContainText('Página 2');
  await expect(pager.locator('.pager-step.is-next')).toHaveAttribute('aria-disabled', 'true');
  // Back to the first page, filters kept, with the same orders on it.
  await pager.getByRole('link', { name: 'Anterior' }).click();
  await expect(page).not.toHaveURL(/after=/);
  await expect(page).toHaveURL(/status=delivered&from=2026-02-02&to=2026-02-02/);
  await expect(rows).toHaveCount(20);
  await expect(rows.first().locator('th')).toHaveText(first);
  await pager.getByRole('link', { name: 'Próxima' }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: /^Filtros/ }).click();
  await page.getByLabel('Status', { exact: true }).selectOption('confirmed');
  await page.getByRole('button', { name: 'Aplicar filtros', exact: true }).click();
  await expect(page).not.toHaveURL(/after=/);
  await expect(rows).toHaveCount(1);
  await expect(page.locator('.orders-table')).toContainText(confirmed.name);
  // A single page has no page bar.
  await expect(pager).toHaveCount(0);
});

test('invalid and empty admin filters show helpful feedback', async ({ page, context }) => {
  await signInLocally(context, adminId);
  await page.goto('/pt/admin/orders/?from=2026-02-05&to=2026-02-01');
  await expect(page.locator('.order-empty')).toContainText('A data inicial deve ser anterior ou igual');
  await page.goto('/pt/admin/orders/?from=2040-01-01');
  await expect(page.getByRole('heading', { name: 'Nenhum pedido encontrado' })).toBeVisible();
  await page.goto('/fr/admin/orders/');
  await page.getByRole('button', { name: 'Filtres', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Appliquer les filtres', exact: true })).toBeVisible();
  await expect(page.getByLabel('Créées à partir du')).toBeVisible();
});

test('admin pages carry only the logo and account menu; order pages the full header; both turn into a pill on scroll', async ({ page, context }) => {
  await signInLocally(context, adminId);
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const path of ['/pt/admin/', '/pt/admin/orders/', '/pt/orders/']) {
    const admin = path.startsWith('/pt/admin/');
    await page.goto(path);
    await expect(page.locator('header.nav')).toHaveCount(1);
    await expect(page.locator('header.nav .nav-links')).toHaveCount(admin ? 0 : 1);
    await expect(page.locator('header.nav').getByRole('button', { name: /Abrir carrinho/ })).toHaveCount(admin ? 0 : 1);
    await expect(page.locator('main main')).toHaveCount(0);
    if (admin) {
      await expect(page.locator('footer')).toHaveCount(0);
      await page.locator('header.nav .auth-trigger').click();
      await expect(page.locator('#account-menu [role="menuitem"]')).toHaveText(['Voltar para a loja', 'Sair']);
      await page.keyboard.press('Escape');
    }
    await page.screenshot({ path: 'test-results/header' + path.replaceAll('/', '-') + 'top.png' });
    await page.mouse.wheel(0, 600);
    await expect(page.locator('header.nav')).toHaveClass(/is-scrolled/);
    await page.screenshot({ path: 'test-results/header' + path.replaceAll('/', '-') + 'scrolled.png' });
  }
});
