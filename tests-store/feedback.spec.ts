import { expect, test, type BrowserContext } from '@playwright/test';

// The requests from the store review of 2026-12: order buttons stay on the site, the contact
// section has a message form (email and Instagram only, no address), the enlarged photo can be
// browsed, and the site speaks Portuguese, English and French. Synthetic backend only.

const id = '10000000-0000-4000-8000-000000000001';
const adminId = '20000000-0000-4000-8000-000000000001';

async function signInLocally(context: BrowserContext, userId = adminId) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: userId, aud: 'authenticated', role: 'authenticated', aal: 'aal2', exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  const session = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id: userId, email: 'admin@isolated.test', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

test('no order button sends people to Instagram; the hero opens the catalogue, customization opens the form', async ({ page }) => {
  for (const prefix of ['', '/pt', '/fr']) {
    await page.goto(prefix + '/');
    const hero = page.locator('.hero-actions .btn-primary');
    await expect(hero).toHaveAttribute('href', prefix + '/products/');
    await expect(hero).not.toHaveAttribute('target', '_blank');
    await expect(page.locator('.spotlight .btn-primary')).toHaveAttribute('href', new RegExp('#contact$'));
    await expect(page.locator('#mobile-panel .btn-primary')).toHaveAttribute('href', prefix + '/products/');
    // Instagram remains only as a contact channel, never as the order button.
    const instagram = page.locator('a[href*="instagram.com"]');
    for (const link of await instagram.all()) await expect(link).not.toHaveClass(/btn-primary/);
  }
  await page.goto('/');
  await page.locator('.hero-actions .btn-primary').click();
  await expect(page).toHaveURL(/\/products\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Small pieces/);
});

test('the contact section shows email and Instagram, no address, and sends a validated message', async ({ page, request }) => {
  await page.goto('/pt/');
  const contact = page.locator('#contact');
  await contact.scrollIntoViewIfNeeded();
  await expect(contact.locator('a[href^="mailto:"]')).toHaveCount(1);
  await expect(contact.locator('a[href*="instagram.com"]')).toHaveCount(1);
  // Only the visible text: no street address.
  const text = await contact.evaluate((section) => { const copy = section.cloneNode(true) as HTMLElement; copy.querySelectorAll('select').forEach((list) => list.remove()); return copy.textContent ?? ''; });
  expect(text).not.toMatch(/Avenue|Street|Rua|Surrey|V3S/);
  for (const label of ['Nome completo', 'Telefone', 'E-mail', 'Comentários']) await expect(contact.getByLabel(label, { exact: false }).first()).toBeVisible();

  // Empty submit: every required field is flagged and focus goes to the first one.
  await contact.getByRole('button', { name: 'Enviar mensagem', exact: true }).click();
  await expect(contact.locator('#contact-name')).toHaveAttribute('aria-invalid', 'true');
  await expect(contact.locator('#contact-email')).toHaveAttribute('aria-invalid', 'true');
  await expect(contact.locator('#contact-message')).toHaveAttribute('aria-invalid', 'true');
  await expect(contact.locator('#contact-phone')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(contact.locator('#contact-name')).toBeFocused();

  const before = (await (await request.get('http://127.0.0.1:4312/__contact')).json()).length;
  await contact.locator('#contact-name').fill('Cliente Teste');
  await contact.locator('#contact-phone').fill('+1 604 555 0101');
  await contact.locator('#contact-email').fill('cliente@isolated.test');
  await contact.locator('#contact-message').fill('Quero um porta-retrato com luz.\nTamanho 15 cm.');
  await page.screenshot({ path: 'test-results/contact-form-filled.png', animations: 'disabled' });
  await contact.getByRole('button', { name: 'Enviar mensagem', exact: true }).click();
  await expect(contact.locator('.contact-status')).toContainText('Obrigado');
  await expect(contact.locator('#contact-name')).toHaveValue('');
  const stored = await (await request.get('http://127.0.0.1:4312/__contact')).json();
  expect(stored.length).toBe(before + 1);
  expect(stored[0]).toMatchObject({ name: 'Cliente Teste', email: 'cliente@isolated.test', phone: '+1 604 555 0101', locale: 'pt', message: 'Quero um porta-retrato com luz.\nTamanho 15 cm.' });
  expect(stored[0].sender_hash).toMatch(/^[0-9a-f]{64}$/);
});

test('the phone takes the chosen country format and is sent in international form', async ({ page, request }) => {
  await page.goto('/pt/');
  const contact = page.locator('#contact');
  await contact.scrollIntoViewIfNeeded();
  const country = contact.locator('.country-picker-button');
  const flag = country.locator('.country-flag');
  const phone = contact.locator('#contact-phone');
  // Canada first, with an example of its format; every country is listed by its Portuguese name.
  await expect(country).toHaveAttribute('data-country', 'CA');
  await expect(country).toHaveAccessibleName('País do telefone: Canadá (+1)');
  await expect(country.locator('span')).toHaveText('+1');
  await expect(flag).toHaveAttribute('src', '/flags/CA.svg');
  await expect.poll(() => flag.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(phone).toHaveAttribute('placeholder', /^\(\d{3}\) \d{3}-\d{4}$/);
  // Digits past the longest Canadian number are dropped, so the format stays.
  await phone.fill('123123123123123');
  await expect(phone).toHaveValue('1 (231) 231-2312');
  await phone.fill('');
  // The list opens with a search field focused, the usual countries first, a flag on each.
  await country.click();
  const search = contact.getByRole('combobox', { name: 'Buscar país ou código' });
  const list = contact.getByRole('listbox', { name: 'País do telefone' });
  await expect(search).toBeFocused();
  await expect(country).toHaveAttribute('aria-expanded', 'true');
  await expect(list.locator('.country-picker-group').first()).toHaveText('Mais usados');
  await expect(list.getByRole('option').first()).toContainText('Canadá');
  await expect(list.getByRole('option', { selected: true }).first()).toContainText('Canadá');
  expect(await list.getByRole('option').count()).toBeGreaterThan(240);
  await page.locator('.country-picker').screenshot({ path: 'test-results/country-picker-open.png', animations: 'disabled' }).catch(() => undefined);
  await contact.screenshot({ path: 'test-results/country-picker-contact.png', animations: 'disabled' });
  // The search finds by name without accents, by code and by calling code; Escape closes.
  await search.fill('canada');
  await expect(list.getByRole('option')).toHaveCount(1);
  await search.fill('+351');
  await expect(list.getByRole('option').first()).toContainText('Portugal');
  await search.fill('zzzz');
  await expect(list).toContainText('Nenhum país encontrado');
  await search.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(country).toBeFocused();
  // A click outside closes it too.
  await country.click();
  await contact.locator('#contact-name').click();
  await expect(contact.getByRole('listbox')).toHaveCount(0);

  // Keyboard: open with the arrow, type, Enter picks the first match.
  await country.focus();
  await country.press('ArrowDown');
  await search.fill('bra');
  await expect(list.getByRole('option').first()).toContainText('Brasil');
  await search.press('Enter');
  await expect(country).toHaveAttribute('data-country', 'BR');
  await expect(country.locator('span')).toHaveText('+55');
  await expect(flag).toHaveAttribute('src', '/flags/BR.svg');
  await phone.fill('11912345678');
  await expect(phone).toHaveValue('(11) 91234-5678');
  // Letters never get in.
  await phone.fill('11abc');
  await expect(phone).toHaveValue('(11)');

  // A number too short for the country is flagged before sending.
  await contact.locator('#contact-name').fill('Cliente Telefone');
  await contact.locator('#contact-email').fill('telefone@isolated.test');
  await contact.locator('#contact-message').fill('Teste do telefone.');
  await phone.fill('1191234');
  await contact.getByRole('button', { name: 'Enviar mensagem', exact: true }).click();
  await expect(phone).toHaveAttribute('aria-invalid', 'true');
  await expect(phone).toBeFocused();
  await expect(contact.locator('#contact-phone-error')).toHaveText('Informe um telefone válido para o país escolhido, ou deixe em branco.');

  // A number pasted with its calling code moves the list to that country.
  await phone.fill('+33 6 12 34 56 78');
  await expect(country).toHaveAttribute('data-country', 'FR');
  await expect(flag).toHaveAttribute('src', '/flags/FR.svg');
  await expect(phone).toHaveValue('06 12 34 56 78');
  await expect(phone).not.toHaveAttribute('aria-invalid', 'true');
  await contact.getByRole('button', { name: 'Enviar mensagem', exact: true }).click();
  await expect(contact.locator('.contact-status')).toContainText('Obrigado');
  await expect(country).toHaveAttribute('data-country', 'CA');
  const stored = await (await request.get('http://127.0.0.1:4312/__contact')).json();
  expect(stored[0]).toMatchObject({ name: 'Cliente Telefone', phone: '+33 6 12 34 56 78' });
});

test('the contact form fits phones in each language, in light and dark themes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [prefix, button] of [['', 'Send message'], ['/pt', 'Enviar mensagem'], ['/fr', 'Envoyer le message']]) {
    await page.goto(prefix + '/#contact');
    await expect(page.getByRole('button', { name: button, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.addInitScript(() => localStorage.setItem('imaginne-theme', 'dark'));
  await page.goto('/fr/');
  await page.locator('#contact').scrollIntoViewIfNeeded();
  await page.locator('#contact').screenshot({ path: 'test-results/contact-mobile-dark-fr.png', animations: 'disabled' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await page.locator('#contact').scrollIntoViewIfNeeded();
  await page.locator('#contact').screenshot({ path: 'test-results/contact-desktop-en.png', animations: 'disabled' });
});

test('a bot filling the hidden field gets a success message but nothing is stored', async ({ page, request }) => {
  await page.goto('/');
  const before = (await (await request.get('http://127.0.0.1:4312/__contact')).json()).length;
  const contact = page.locator('#contact');
  await contact.locator('#contact-name').fill('Bot');
  await contact.locator('#contact-email').fill('bot@isolated.test');
  await contact.locator('#contact-message').fill('Buy now');
  await contact.locator('#contact-website').evaluate((input: HTMLInputElement) => { input.value = 'http://spam.example'; });
  await contact.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(contact.locator('.contact-status')).toContainText('Thank you');
  expect((await (await request.get('http://127.0.0.1:4312/__contact')).json()).length).toBe(before);
});

test('the enlarged photo moves to the next and previous photos without closing', async ({ page }) => {
  await page.goto('/products/' + id + '/');
  const main = page.locator('.product-detail-photo');
  await page.getByRole('button', { name: 'Photo 1: Sculptural vase', exact: true }).click();
  await expect(main.locator('img').first()).toBeVisible();
  await page.waitForFunction(() => [...document.querySelectorAll('.product-detail-photo img')].some((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0));
  await main.click();
  const zoom = page.locator('dialog.product-zoom');
  await expect(zoom).toBeVisible();
  await expect(zoom.locator('.product-zoom-counter')).toHaveText('1 / 2');
  const first = await zoom.locator('img').getAttribute('src');
  await zoom.getByRole('button', { name: 'Next image', exact: true }).click();
  await expect(zoom).toBeVisible();
  await expect(zoom.locator('.product-zoom-counter')).toHaveText('2 / 2');
  expect(await zoom.locator('img').getAttribute('src')).not.toBe(first);
  await page.keyboard.press('ArrowLeft');
  await expect(zoom.locator('.product-zoom-counter')).toHaveText('1 / 2');
  await page.keyboard.press('ArrowRight');
  await expect(zoom.locator('.product-zoom-counter')).toHaveText('2 / 2');
  // The gallery behind follows, so closing lands on the photo last seen.
  await expect(page.locator('.product-gallery-controls span')).toHaveText('2 / 2');
  await page.screenshot({ path: 'test-results/zoom-navigation.png', animations: 'disabled' });
  await zoom.getByRole('button', { name: 'Close photo', exact: true }).click();
  await expect(zoom).toHaveCount(0);

  // Swipe on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/products/' + id + '/');
  await page.getByRole('button', { name: 'Photo 1: Sculptural vase', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.product-detail-photo img')].some((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0));
  await page.locator('.product-detail-photo').click();
  const image = zoom.locator('img');
  const box = (await image.boundingBox())!;
  await image.dispatchEvent('pointerdown', { isPrimary: true, pointerId: 7, clientX: box.x + box.width * 0.8, clientY: box.y + box.height / 2, button: 0 });
  await image.dispatchEvent('pointerup', { isPrimary: true, pointerId: 7, clientX: box.x + box.width * 0.2, clientY: box.y + box.height / 2, button: 0 });
  await expect(zoom.locator('.product-zoom-counter')).toHaveText('2 / 2');
  await page.screenshot({ path: 'test-results/zoom-navigation-mobile.png', animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(zoom).toHaveCount(0);
});

test('Spanish is gone: the language menu offers Português, English and Français, and /es/ redirects', async ({ page, request }) => {
  await page.goto('/pt/');
  await page.locator('.lang-toggle').click();
  await expect(page.locator('#lang-menu a')).toHaveText(['Português (Brasil)', 'English', 'Français']);
  await page.locator('#lang-menu').getByRole('link', { name: 'Français', exact: true }).click();
  await expect(page).toHaveURL(/\/fr\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.locator('.hero h1')).toContainText('Votre idée');
  const old = await request.get('/es/products/', { maxRedirects: 0 });
  expect(old.status()).toBe(308);
  expect(new URL(old.headers().location, 'http://x').pathname).toBe('/products/');
  await page.goto('/fr/products/' + id + '/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vase sculptural');
  await expect(page.locator('.product-detail-colors li')).toHaveText(['Rose', 'Blanc']);
  await expect(page.locator('body')).not.toContainText('Blanco');
});

test('administrators read contact messages, mark them handled and delete them; visitors cannot', async ({ page, context, request }) => {
  await page.goto('/fr/');
  const contact = page.locator('#contact');
  await contact.locator('#contact-name').fill('Message Admin');
  await contact.locator('#contact-email').fill('admin-inbox@isolated.test');
  await contact.locator('#contact-message').fill('Bonjour, un cadre lumineux ?');
  await contact.getByRole('button', { name: 'Envoyer le message', exact: true }).click();
  await expect(contact.locator('.contact-status')).toContainText('Merci');

  for (const path of ['/pt/admin/messages/', '/pt/admin/?tab=messages']) {
    const visitor = await request.get(path, { maxRedirects: 0 });
    expect(visitor.status(), path).toBe(307);
    expect(await visitor.text()).not.toContain('Message Admin');
  }

  await signInLocally(context);
  await page.goto('/pt/admin/');
  // Messages is a tab of the dashboard, with how many messages there are and how many are new.
  const tab = page.locator('#tab-messages');
  await expect(tab).toHaveAccessibleName(/^Mensagens, \d+ no total · \d+ nova/);
  await expect(tab.locator('.admin-tab-count')).toHaveClass(/is-attention/);
  await expect(tab.locator('.admin-tab-count')).toHaveText(/^\d+$/);
  // Opening it shows the tab at once with a loading state, then the list, without leaving the page.
  await page.locator('#products').evaluate((element) => { element.dataset.kept = 'yes'; });
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const admin = (url: URL) => url.pathname.startsWith('/pt/admin');
  await page.route(admin, async (route) => {
    if (route.request().method() === 'POST' && route.request().headers()['next-action']) await held;
    await route.continue();
  });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#messages .admin-panel-loading')).toBeVisible();
  await expect(page.locator('#messages')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#products')).toBeHidden();
  await expect(page).toHaveURL(/\/pt\/admin\/\?tab=messages$/);
  release();
  await expect(page.locator('#messages .admin-panel-loading')).toHaveCount(0);
  await page.unroute(admin);
  // Back and forth is instant: Products was never drawn again and Messages stays loaded.
  await page.locator('#tab-products').click();
  await expect(page.locator('#products')).toHaveAttribute('data-kept', 'yes');
  await expect(page).toHaveURL(/\/pt\/admin\/$/);
  await tab.click();
  await expect(page.locator('#messages .admin-panel-loading')).toHaveCount(0);
  await expect(page.locator('#messages .inbox-table')).toBeVisible();
  await expect(page.locator('.inbox-table thead th')).toHaveText(['Recebida', 'Remetente', 'Mensagem', 'Idioma', 'Status', 'Ações']);
  const row = page.locator('.inbox-table tbody tr').filter({ hasText: 'Message Admin' });
  await expect(row).toContainText('Bonjour, un cadre lumineux ?');
  await expect(row).toContainText('Français');
  await expect(row.locator('a[href="mailto:admin-inbox@isolated.test"]')).toBeVisible();
  await row.getByRole('button', { name: 'Opções de Message Admin', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Marcar como respondida', exact: true }).click();
  await expect(row.locator('.inbox-badge')).toHaveText('Respondida');
  await page.screenshot({ path: 'test-results/admin-inbox.png', fullPage: true, animations: 'disabled' });
  await row.getByRole('button', { name: 'Opções de Message Admin', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Excluir', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir', exact: true }).click();
  await expect(page.locator('.inbox-table tbody tr').filter({ hasText: 'Message Admin' })).toHaveCount(0);
});

test('the inbox shows twenty messages a page with the page count, and turns into cards on a phone', async ({ page, context }) => {
  await signInLocally(context);
  // The address of the old page opens the Messages tab of the dashboard.
  await page.goto('/pt/admin/messages/');
  await expect(page).toHaveURL(/\/pt\/admin\/\?tab=messages$/);
  await expect(page.locator('#tab-messages')).toHaveAttribute('aria-selected', 'true');
  const rows = page.locator('.inbox-table tbody tr');
  const pager = page.getByRole('navigation', { name: 'Paginação' });
  await expect(rows).toHaveCount(20);
  await expect(pager.locator('.pager-where strong')).toHaveText(/^Página 1 de \d+$/);
  const total = Number((await pager.locator('.pager-where span').innerText()).match(/de (\d+)$/)![1]);
  expect(total).toBeGreaterThan(20);
  await pager.getByRole('link', { name: 'Próxima' }).click();
  await expect(page).toHaveURL(/\?tab=messages&page=2#admin-tabs$/);
  await expect(page.locator('#tab-messages')).toHaveAttribute('aria-selected', 'true');
  // (Other tests may send messages meanwhile, so only the shape of the numbers is fixed.)
  await expect(pager.locator('.pager-where span')).toHaveText(/^21–\d+ de \d+$/);
  expect(await rows.count()).toBeGreaterThan(0);
  expect(await rows.count()).toBeLessThanOrEqual(20);
  // The oldest message is on the last page.
  await expect(page.locator('.inbox-table')).toContainText('Arquivo 24');
  await pager.getByRole('link', { name: 'Anterior' }).click();
  await expect(page).toHaveURL(/\/pt\/admin\/\?tab=messages#admin-tabs$/);
  await expect(rows).toHaveCount(20);
  // A page that does not exist goes to the last one; nonsense goes to the first.
  await page.goto('/pt/admin/messages/?page=99');
  await expect(page).toHaveURL(/\?tab=messages&page=2$/);
  await page.goto('/pt/admin/?tab=messages&page=abc');
  await expect(pager.locator('.pager-where strong')).toHaveText(/^Página 1 de/);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await rows.first().evaluate((element) => getComputedStyle(element).display)).toBe('grid');
  await page.screenshot({ path: 'test-results/admin-inbox-cards.png', fullPage: true });
});

test('the content security policy blocks nothing the pages need, for visitors and the admin', async ({ page, context }) => {
  const violations: string[] = [];
  page.on('console', (message) => { if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text()); });
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (event) => console.error('Refused to load (CSP) ' + event.violatedDirective + ' ' + event.blockedURI)));
  for (const path of ['/', '/fr/', '/products/', '/products/' + id + '/', '/pt/checkout/']) {
    const response = await page.goto(path);
    expect(response?.headers()['content-security-policy'], path).toMatch(/script-src 'self' 'nonce-/);
    await page.waitForLoadState('networkidle');
  }
  await page.goto('/products/' + id + '/');
  await page.getByRole('button', { name: 'Photo 1: Sculptural vase', exact: true }).click();
  await page.locator('.product-detail-photo img').first().click();
  await expect(page.locator('.product-zoom')).toBeVisible();
  await signInLocally(context);
  for (const path of ['/pt/admin/', '/pt/admin/?tab=messages', '/pt/admin/?tab=orders', '/pt/admin/?tab=security', '/pt/orders/']) { await page.goto(path); await page.waitForLoadState('networkidle'); }
  expect(violations).toEqual([]);
  // An injected inline script without the nonce does not run.
  await page.goto('/');
  const ran = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.__injected = true';
    document.body.append(script);
    return (window as unknown as { __injected?: boolean }).__injected === true;
  });
  expect(ran).toBe(false);
});

test('a server action called from another site is refused and stores nothing (CSRF)', async ({ page, request }) => {
  // Capture a genuine contact submission, then replay it as if another website had sent it.
  let captured: { url: string; headers: Record<string, string>; body: string } | null = null;
  page.on('request', (sent) => {
    if (sent.method() === 'POST' && sent.headers()['next-action']) captured = { url: sent.url(), headers: sent.headers(), body: sent.postData() ?? '' };
  });
  await page.goto('/');
  const contact = page.locator('#contact');
  await contact.locator('#contact-name').fill('Origin Check');
  await contact.locator('#contact-email').fill('origin@isolated.test');
  await contact.locator('#contact-message').fill('Genuine message from the site itself.');
  await contact.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(contact.locator('.contact-status')).toContainText('Thank');
  expect(captured).not.toBeNull();
  const genuine = captured!;
  const count = async () => (await (await request.get('http://127.0.0.1:4312/__contact')).json()).length;
  const before = await count();
  for (const origin of ['https://evil.example', 'null']) {
    const forged = await request.post(genuine.url, { headers: {
      'next-action': genuine.headers['next-action'], 'content-type': genuine.headers['content-type'], accept: 'text/x-component',
      origin, 'next-router-state-tree': genuine.headers['next-router-state-tree'] ?? '' }, data: genuine.body.replace('Genuine message', 'Forged ' + origin), maxRedirects: 0 });
    expect(forged.status(), origin).toBeGreaterThanOrEqual(400);
  }
  expect(await count()).toBe(before);
});

test('no form can put a password or message into the address bar, even before the page is interactive', async ({ page, context }) => {
  const methods = async () => page.$$eval('form', (forms) => forms.map((form) => form.method));
  await page.goto('/');
  expect((await methods()).length).toBeGreaterThan(1);
  expect(await methods()).toEqual((await methods()).map(() => 'post'));
  await signInLocally(context);
  await page.goto('/pt/admin/');
  await page.locator('#product-new').click();
  await expect(page.locator('form.product-form')).toBeVisible();
  expect(await methods()).toEqual((await methods()).map(() => 'post'));
});

test('every scrollbar is the site green: the page, inner areas, the city list and the open select lists', async ({ page }) => {
  await page.goto('/pt/');
  const read = () => page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const found: Record<string, string> = {};
    const walk = (list: CSSRuleList) => { for (const rule of Array.from(list)) {
      if (rule instanceof CSSStyleRule) found[rule.selectorText] = (found[rule.selectorText] ?? '') + rule.style.cssText;
      else if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
    } };
    for (const sheet of Array.from(document.styleSheets)) { try { walk(sheet.cssRules); } catch { /* other origin */ } }
    return { bar: root.getPropertyValue('--scrollbar').trim(), forest: root.getPropertyValue('--forest').trim(), found };
  });
  const light = await read();
  expect(light.bar).not.toBe('');
  expect(await page.evaluate(() => { const probe = document.createElement('i'); probe.style.color = 'var(--scrollbar)'; document.body.append(probe); const color = getComputedStyle(probe).color; probe.remove(); return color; })).toBe('rgb(52, 61, 48)');
  expect(light.found['::-webkit-scrollbar-thumb']).toContain('var(--scrollbar)');
  expect(light.found['::-webkit-scrollbar-thumb:hover']).toContain('var(--scrollbar-hover)');
  expect(light.found['::-webkit-scrollbar-thumb:active']).toContain('var(--scrollbar-active)');
  // Inner areas keep the same thumb: no other colour overrides it.
  expect(light.found['body ::-webkit-scrollbar-thumb'] ?? light.found['body *::-webkit-scrollbar-thumb']).not.toMatch(/background/);
  expect(light.found['.site-select::picker(select)']).toContain('scrollbar-color: var(--scrollbar) transparent');
  // No scrollbar anywhere is still amber.
  const scrollRules = Object.entries(light.found).filter(([selector, text]) => /scrollbar/.test(selector) || /scrollbar-color/.test(text));
  expect(scrollRules.length).toBeGreaterThan(5);
  for (const [selector, text] of scrollRules) expect(text, selector).not.toMatch(/amber/);
  // The dark theme uses a lighter sage of the same green, which stays visible on its dark background.
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  expect(await page.evaluate(() => { const probe = document.createElement('i'); probe.style.color = 'var(--scrollbar)'; document.body.append(probe); const color = getComputedStyle(probe).color; probe.remove(); return color; })).toBe('rgb(127, 139, 112)');
});

test('the product page photo is 4:5 edge to edge, with small square previews and no scrollbar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/products/' + id + '/');
  const main = page.locator('.product-detail-photo');
  await page.waitForFunction(() => [...document.querySelectorAll('.product-detail-photo img')].some((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0));
  const box = (await main.boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(0.8, 1);
  // The photo fills the frame: no bands of background beside a tall picture.
  expect(await main.locator('> img').first().evaluate((image) => getComputedStyle(image).objectFit)).toBe('cover');
  // Six photos and the 3D model, the most a product has: every preview square, all in view, no scrolling.
  const column = page.locator('.product-thumbnails');
  await column.evaluate((list) => { const first = list.querySelector('.product-thumbnail')!; for (let index = 0; index < 4; index++) list.append(first.cloneNode(true)); });
  await expect(page.locator('.product-thumbnail')).toHaveCount(7);
  for (const thumb of await page.locator('.product-thumbnail').all()) {
    const size = (await thumb.boundingBox())!;
    expect(size.width).toBeLessThanOrEqual(56.5);
    expect(Math.abs(size.width - size.height)).toBeLessThan(0.5);
  }
  expect(await column.evaluate((list) => getComputedStyle(list).overflowY)).toBe('visible');
  // The selected ring is drawn inside the preview (border), never outside where it could be clipped.
  expect(await page.locator('.product-thumbnail[aria-pressed="true"]').first().evaluate((thumb) => [getComputedStyle(thumb).boxShadow, getComputedStyle(thumb).borderTopWidth])).toEqual(['none', '2px']);
  expect(await column.evaluate((list) => list.scrollHeight <= list.clientHeight + 1)).toBe(true);
  // Each picture (here a tall one) sits inside its square with the same light frame on all four sides.
  const frames = () => page.$$eval('.product-thumbnail', (thumbs) => thumbs.flatMap((thumb) => {
    const image = thumb.querySelector('img');
    if (!image) return [];
    const [outer, inner] = [thumb.getBoundingClientRect(), image.getBoundingClientRect()];
    return [[inner.top - outer.top, outer.right - inner.right, outer.bottom - inner.bottom, inner.left - outer.left].map((side) => Math.round(side * 10) / 10)];
  }));
  await page.waitForFunction(() => [...document.querySelectorAll('.product-thumbnail img')].every((image) => (image as HTMLImageElement).complete));
  for (const sides of await frames()) {
    expect(Math.min(...sides)).toBeGreaterThanOrEqual(2.9);
    expect(Math.max(...sides) - Math.min(...sides)).toBeLessThan(0.5);
  }
  const [rail, photo] = [(await column.boundingBox())!, (await main.boundingBox())!];
  expect(rail.y + rail.height).toBeLessThanOrEqual(photo.y + photo.height + 1);
  await page.locator('.product-gallery').screenshot({ path: 'test-results/product-gallery-thumbs.png' });
  // On a phone the previews wrap under the photo instead of scrolling sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await column.evaluate((list) => [getComputedStyle(list).flexWrap, getComputedStyle(list).overflowX])).toEqual(['wrap', 'visible']);
  for (const sides of await frames()) {
    expect(Math.min(...sides)).toBeGreaterThanOrEqual(2.9);
    expect(Math.max(...sides) - Math.min(...sides)).toBeLessThan(0.5);
  }
  await column.screenshot({ path: 'test-results/product-gallery-thumbs-phone.png' });
});
