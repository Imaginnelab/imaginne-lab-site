import { expect, test, type BrowserContext } from '@playwright/test';

// A synthetic cookie accepted only by the isolated backend. No real account or backend is used.
async function signInLocally(context: BrowserContext) {
  const id = '20000000-0000-4000-8000-000000000001';
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: id, aud: 'authenticated', role: 'authenticated', aal: 'aal2', exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  const session = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id, email: 'admin@isolated.test', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'),
    domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

test('admin photo opens the product and the new form groups translated specifications and measurements', async ({ page, context }) => {
  await signInLocally(context);
  await page.goto('/pt/admin/');
  await page.locator('.product-thumb-link').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vaso escultural');
  await page.goto('/pt/admin/');
  await page.locator('#product-new').click();
  const dialog = page.locator('#product-dialog');
  await expect(dialog.locator('#product-category_pt')).toBeVisible();
  for (const field of ['material', 'finish', 'care']) await expect(dialog.locator('#product-basic #product-' + field + '_pt')).toBeVisible();
  await expect(dialog.locator('#product-basic .product-language-buttons')).toHaveCount(1);
  await expect(dialog.locator('#product-basic .product-colors-field')).toHaveCount(3);
  await expect(dialog.locator('[id^="product-sizes_"], [id^="product-personalization_"], .product-extra-options')).toHaveCount(0);
  await expect(dialog.locator('#product-technical .product-colors-field')).toHaveCount(0);
  await expect(dialog.locator('.product-form-section')).toHaveCount(3);
  await expect(dialog.locator('#product-basic')).toContainText('Dados básicos');
  await expect(dialog.locator('#product-technical #product-price')).toHaveCount(1);
  await expect(dialog.locator('#product-media-section #product-photo')).toHaveCount(1);
  const portuguese = dialog.locator('fieldset[data-lang="pt"]');
  await dialog.locator('#product-colors_pt').fill('Verde oliva');
  await portuguese.locator('.product-color-entry').getByRole('button', { name: 'Adicionar', exact: true }).click();
  await expect(dialog.locator('.product-color-grid')).toContainText('Verde oliva');
  await dialog.locator('#product-colors_pt').fill('Azul');
  await portuguese.locator('.product-color-entry').getByRole('button', { name: 'Adicionar', exact: true }).click();
  await expect(dialog.locator('.product-color-grid li')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Remover cor Azul', exact: true }).click();
  await expect(dialog.locator('.product-color-grid li')).toHaveCount(1);
  await dialog.locator('.product-color-grid').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/store-admin-colors.png', animations: 'disabled' });
  await dialog.getByRole('button', { name: 'English', exact: true }).click();
  await expect(dialog.locator('#product-category_en')).toBeVisible();
  await expect(dialog.locator('#product-category_pt')).toBeHidden();
  await expect(dialog.locator('fieldset[data-lang="en"] .product-color-grid li')).toHaveCount(0);
  await dialog.locator('#product-colors_en').fill('Olive green');
  await dialog.locator('fieldset[data-lang="en"] .product-color-entry').getByRole('button', { name: 'Adicionar', exact: true }).click();
  for (const language of ['Français', 'Português', 'English']) {
    await dialog.getByRole('button', { name: language, exact: true }).click();
    const current = dialog.locator('fieldset:not([hidden])');
    await expect(current.locator('.product-colors-field')).toBeVisible();
    await expect(current.locator('.product-color-grid li')).toHaveCount(language === 'Français' ? 0 : 1);
    if (language !== 'Français') await expect(current.locator('.product-color-grid')).toContainText(language === 'English' ? 'Olive green' : 'Verde oliva');
    await expect(dialog.locator('#product-technical #product-price')).toHaveCount(1);
    await expect(dialog.locator('#product-media-section #product-photo')).toHaveCount(1);
  }
  await dialog.evaluate((element) => { element.scrollTop = 0; });
  await page.screenshot({ path: 'test-results/store-admin-new-product.png', animations: 'disabled' });
  await dialog.locator('#product-stock_quantity').scrollIntoViewIfNeeded();
  for (const field of ['width_cm', 'height_cm', 'depth_cm', 'weight_g', 'stock_quantity']) await expect(dialog.locator('#product-' + field)).toBeVisible();
  await page.screenshot({ path: 'test-results/store-admin-measurements.png', animations: 'disabled' });
  await dialog.locator('#product-media-section').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/store-admin-media.png', animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.evaluate((element) => { element.scrollTop = 0; });
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/store-admin-new-product-mobile.png', animations: 'disabled' });
});

test('editing validates stock before writing and sends the new fields through the authorized action', async ({ page, context, request }) => {
  await signInLocally(context);
  await page.goto('/pt/admin/');
  await page.getByRole('button', { name: 'Opções de Vaso personalizado', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Editar Vaso personalizado', exact: true }).click();
  const dialog = page.locator('#product-dialog');
  await dialog.locator('#product-stock_quantity').fill('-1');
  await dialog.locator('#product-save').click();
  await expect(dialog.locator('#product-stock_quantity')).toHaveAttribute('aria-invalid', 'true');
  await dialog.locator('#product-stock_quantity').fill('12');
  await dialog.locator('#product-width_cm').fill('15.5');
  await dialog.locator('#product-category_pt').fill('Organização');
  await dialog.locator('#product-material_pt').fill('PLA reciclado');
  await dialog.locator('#product-name-pt').fill('Vaso de teste atualizado');
  await dialog.locator('#product-colors_pt').fill('Verde oliva');
  await dialog.locator('fieldset[data-lang="pt"] .product-color-entry input[type="color"]').fill('#556b2f');
  await dialog.locator('fieldset[data-lang="pt"] .product-color-entry').getByRole('button', { name: 'Adicionar', exact: true }).click();
  for (const language of ['English', 'Français', 'Português']) {
    await dialog.getByRole('button', { name: language, exact: true }).click();
    const current = dialog.locator('fieldset:not([hidden])');
    await expect(current.locator('.product-color-grid li')).toHaveCount(language === 'Português' ? 3 : 2);
    await expect(current.locator('.product-color-grid')).toContainText(language === 'English' ? 'Pink' : language === 'Français' ? 'Rose' : 'Rosa');
    await expect(dialog.locator('#product-width_cm')).toHaveValue('15.5');
    await expect(dialog.locator('#product-stock_quantity')).toHaveValue('12');
    await expect(dialog.locator('#product-photos .photo-item')).toHaveCount(1);
  }
  await dialog.locator('#product-save').click();
  await expect(dialog).toHaveCount(0);
  const writes = await (await request.get('http://127.0.0.1:4312/__writes')).json();
  const colors = [{ name: 'Rosa', hex: '#FFC0CB', locale: 'pt' }, { name: 'branco', hex: '#FFFFFF', locale: 'pt' }, { name: 'Verde oliva', hex: '#556B2F', locale: 'pt' },
    { name: 'Pink', hex: '#FFC0CB', locale: 'en' }, { name: 'White', hex: '#FFFFFF', locale: 'en' },
    { name: 'Rose', hex: '#FFC0CB', locale: 'fr' }, { name: 'Blanc', hex: '#FFFFFF', locale: 'fr' }].map((color) => ({ ...color, extra_hexes: [] }));
  expect(writes).toContainEqual(expect.objectContaining({ name_pt: 'Vaso de teste atualizado', category_pt: 'Organização', material_pt: 'PLA reciclado', stock_quantity: 12, width_cm: 15.5,
    colors, product_id: '10000000-0000-4000-8000-000000000002' }));
  const localizedKeys = Object.keys(writes[writes.length - 1]).filter((key) => /_(pt|en|fr|es)$/.test(key));
  expect(localizedKeys.every((key) => /^(name|description|category|material|finish|care)_(pt|en|fr)$/.test(key))).toBe(true);
  // The retired Spanish columns are never written by the admin.
  expect(localizedKeys.some((key) => key.endsWith('_es'))).toBe(false);
});

test('a colour can combine tones, photos link to colours and the buying options are saved', async ({ page, context, request }) => {
  await signInLocally(context);
  await page.goto('/pt/admin/');
  await page.getByRole('button', { name: 'Opções de Vaso personalizado', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Editar Vaso personalizado', exact: true }).click();
  const dialog = page.locator('#product-dialog');
  const entry = dialog.locator('fieldset[data-lang="pt"] .product-color-entry');
  await entry.locator('#product-colors_pt').fill('Azul e branco');
  await entry.getByLabel('Tom 1', { exact: true }).fill('#0000ff');
  await entry.getByRole('button', { name: 'Adicionar tom', exact: true }).click();
  await entry.getByLabel('Tom 2', { exact: true }).fill('#ffffff');
  await entry.getByRole('button', { name: 'Adicionar', exact: true }).click();
  const added = dialog.locator('fieldset[data-lang="pt"] .product-color-grid li', { hasText: 'Azul e branco' });
  await expect(added.locator('.product-color-swatch')).toHaveAttribute('style', /conic-gradient\(.*rgb\(0, 0, 255\).*rgb\(255, 255, 255\)/);
  // A saved colour lends its tones to the next one: the placeholder tone is replaced, repeats are skipped.
  const tones = entry.locator('.product-color-tones input[type="color"]');
  await dialog.getByRole('button', { name: 'Usar os tons de Azul e branco na nova cor', exact: true }).click();
  await dialog.getByRole('button', { name: 'Usar os tons de Rosa na nova cor', exact: true }).click();
  await dialog.getByRole('button', { name: 'Usar os tons de Azul e branco na nova cor', exact: true }).click();
  await expect(tones).toHaveCount(3);
  await dialog.locator('fieldset[data-lang="pt"] .product-colors-field').screenshot({ path: 'test-results/admin-colors-reuse.png', animations: 'disabled' });
  expect(await tones.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))).toEqual(['#0000ff', '#ffffff', '#ffc0cb']);
  await entry.locator('#product-colors_pt').fill('Azul, branco e rosa');
  await entry.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await expect(dialog.locator('fieldset[data-lang="pt"] .product-color-grid li', { hasText: 'Azul, branco e rosa' })).toHaveCount(1);
  await expect(tones).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Remover cor Azul, branco e rosa', exact: true }).click();
  // Each photo offers the product's colours once (the same tones in every language).
  // (This product has no 3D model: the isolated storage cannot serve the ranges a model check reads.)
  const cover = dialog.locator('#product-photos .photo-item').first();
  await expect(cover.getByRole('group', { name: 'Cores mostradas na foto 1' }).getByRole('button')).toHaveText(['Rosa', 'branco', 'Azul e branco']);
  const link = cover.getByRole('button', { name: 'Azul e branco', exact: true });
  await link.click();
  await expect(link).toHaveAttribute('aria-pressed', 'true');
  // The photo's buttons stay in one row beside it; its colours go in the row under them.
  const [thumb, actions, colours] = await Promise.all(['.photo-thumb', '.photo-actions', '.photo-colors'].map(async (selector) => (await cover.locator(selector).boundingBox())!));
  const buttons = await Promise.all((await cover.locator('.photo-actions .photo-btn').all()).map(async (button) => (await button.boundingBox())!));
  expect(new Set(buttons.map((box) => Math.round(box.y))).size).toBe(1);
  expect(actions.x).toBeGreaterThan(thumb.x + thumb.width);
  expect(actions.y).toBeLessThan(thumb.y + thumb.height);
  expect(colours.y).toBeGreaterThanOrEqual(thumb.y + thumb.height);
  await cover.screenshot({ path: 'test-results/admin-photo-item.png', animations: 'disabled' });
  await dialog.getByLabel('Feito a partir da foto do cliente').check();
  await dialog.getByLabel('Aceita cores personalizadas').check();
  await dialog.screenshot({ path: 'test-results/store-admin-product-options.png', animations: 'disabled' });
  await dialog.locator('#product-save').click();
  await expect(dialog).toHaveCount(0);
  const writes = await (await request.get('http://127.0.0.1:4312/__writes')).json();
  expect(writes).toContainEqual(expect.objectContaining({ product_id: '10000000-0000-4000-8000-000000000002', customer_photo: true, custom_colors: true,
    photo_colors: { 'vase.jpg': ['#0000FF+#FFFFFF'] },
    colors: expect.arrayContaining([{ name: 'Azul e branco', hex: '#0000FF', extra_hexes: ['#FFFFFF'], locale: 'pt' }]) }));
});

test('photo navigation shows loading while the new page is loading and back controls are top arrows', async ({ page }) => {
  const id = '10000000-0000-4000-8000-000000000001';
  await page.goto('/pt/products/');
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route(new RegExp('/pt/products/' + id + '/'), async (route) => { await gate; await route.continue(); });
  const photo = page.locator('.products-photo-link').first();
  const navigating = photo.click();
  const progress = page.locator('.navigation-progress[data-phase="loading"]');
  await expect(progress).toBeVisible();
  expect((await progress.boundingBox())!.height).toBeLessThanOrEqual(3);
  await expect(photo.locator('.navigation-progress')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/store-navigation-loading.png' });
  release();
  await navigating;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vaso escultural');
  const back = page.locator('.page-back');
  await expect(back).toHaveCount(1);
  await expect(back).toHaveText('');
  await expect(back).toHaveAttribute('aria-label', 'Voltar aos produtos');
  const top = await back.boundingBox();
  const gallery = await page.locator('.product-gallery').boundingBox();
  expect(top!.y).toBeLessThan(gallery!.y);
  await back.click();
  await expect(page).toHaveURL(/\/pt\/products\/$/);
  await expect(page.locator('.page-back')).toHaveText('');
});

test('details still display existing products when the new database columns are absent', async ({ page }) => {
  await page.goto('/pt/products/10000000-0000-4000-8000-000000000005/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vaso anterior à migração');
  await expect(page.locator('.product-description')).toContainText('Impressa camada por camada');
  await expect(page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true })).toBeEnabled();
  await expect(page.locator('.product-detail-photo img').first()).toBeVisible();
});

test('home photos navigate to details and the technical sheet is translated', async ({ page }) => {
  await page.goto('/pt/');
  await page.locator('.products-card').filter({ hasText: 'Vaso personalizado' }).locator('.products-photo-link').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vaso personalizado');
  await expect(page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true })).toBeDisabled();
  await expect(page.locator('.product-purchase')).toContainText('Esgotado');
  await page.goto('/products/10000000-0000-4000-8000-000000000001/');
  await expect(page.locator('.product-studio, .product-category')).toHaveCount(0);
  await expect(page.locator('.product-care')).toContainText('Clean with a damp cloth.');
  await expect(page.locator('.product-information')).toContainText('12.5 cm');
  await expect(page.locator('.product-information')).toContainText('180 g');
  await expect(page.locator('.product-purchase')).toContainText('8 units available');
  await expect(page.locator('.product-detail-colors')).toContainText('Pink');
  await expect(page.locator('.product-detail-colors')).not.toContainText('branco');
  await expect(page.getByRole('heading', { name: 'Product information', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Additional information', exact: true })).toHaveCount(0);
  await expect(page.locator('.product-information dt').filter({ hasText: /^(Sizes|Personalization)$/ })).toHaveCount(0);
});

test('product details surface translated colours and complete technical facts on desktop and mobile', async ({ page }) => {
  const id = '10000000-0000-4000-8000-000000000001';
  for (const [prefix, colours] of [['/pt', ['Rosa', 'branco']], ['', ['Pink', 'White']], ['/fr', ['Rose', 'Blanc']]] as const) {
    await page.goto(prefix + '/products/' + id + '/');
    await expect(page.locator('.product-detail-colors li')).toHaveText([...colours]);
    await expect(page.locator('.product-detail-swatch')).toHaveCount(2);
    await expect(page.locator('.product-information')).toContainText('PLA');
    await expect(page.locator('.product-information')).toContainText('180 g');
    await expect(page.locator('.product-detail-content .product-information')).toHaveCount(1);
    await expect(page.locator('.product-care p')).toBeVisible();
    await expect(page.locator('.product-gallery')).toContainText('3D');
  }
  await page.goto('/pt/products/' + id + '/');
  await expect(page.locator('.product-detail-price, .product-information-link')).toHaveCount(0);
  await expect(page.locator('.product-purchase-price')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Open Next.js Dev Tools', exact: true })).toHaveCount(0);
  await expect(page.locator('.product-overview .product-colour-options')).toHaveCount(1);
  await expect(page.locator('.product-gallery-help, .product-key-facts, .product-colour-hint')).toHaveCount(0);
  const description = await page.locator('.product-description').boundingBox();
  const grid = await page.locator('.product-detail-grid').boundingBox();
  expect(description!.y).toBeGreaterThan(grid!.y);
  await page.screenshot({ path: 'test-results/store-details-specifications-desktop.png', fullPage: true, animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/store-details-specifications-mobile.png', fullPage: true, animations: 'disabled' });
});

test('theme and prepaint scripts do not report React script errors across layouts and languages', async ({ page, context }) => {
  const issues: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error' && /Encountered a script tag/.test(message.text())) issues.push(message.text()); });
  page.on('pageerror', (error) => issues.push(error.message));
  await page.addInitScript(() => { localStorage.setItem('imaginne-theme', 'dark'); localStorage.setItem('imaginne-intro-seen', '1'); });
  await signInLocally(context);
  await page.goto('/pt/admin/');
  await page.locator('.product-thumb-link').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vaso escultural');
  // A dark choice saved earlier is ignored while the site is light only.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('.lang-toggle').click();
  await page.locator('#lang-menu').getByRole('link', { name: 'English', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sculptural vase');
  await page.locator('.product-thumbnail').nth(1).click();
  await expect(page.locator('.product-thumbnail').nth(1)).toHaveAttribute('aria-pressed', 'true');
  expect(issues).toEqual([]);
});

test('product gallery supports dragging, arrows and keyboard without taking over 3D controls', async ({ page }) => {
  await page.goto('/pt/products/10000000-0000-4000-8000-000000000001/');
  const photo = page.locator('.product-detail-photo');
  // The 3D comes first; the swipe is tried on the photos.
  await page.getByRole('button', { name: 'Foto 1: Vaso escultural', exact: true }).click();
  const box = (await photo.boundingBox())!;
  await page.mouse.move(box.x + box.width * .8, box.y + box.height * .5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .2, box.y + box.height * .5, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Foto 2: Vaso escultural', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Imagem anterior', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Foto 1: Vaso escultural', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await photo.focus(); await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Foto 2: Vaso escultural', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Ver em 3D', exact: true })).toHaveCount(1);
});

test('clicking the product photo opens it centred and a click outside closes it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/pt/products/10000000-0000-4000-8000-000000000001/');
  await page.getByRole('button', { name: 'Foto 1: Vaso escultural', exact: true }).click();
  await page.locator('.product-detail-photo > img').first().evaluate((element: HTMLImageElement) => element.decode());
  await page.locator('.product-detail-photo').click();
  const zoom = page.getByRole('dialog', { name: 'Foto 1: Vaso escultural' });
  await expect(zoom).toBeVisible();
  await page.waitForTimeout(500);
  const box = (await zoom.locator('img').boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThan(4);
  expect(Math.abs(box.y + box.height / 2 - 400)).toBeLessThan(4);
  await page.screenshot({ path: 'test-results/store-product-zoom.png' });
  await zoom.locator('img').click();
  await expect(zoom).toBeVisible();
  await page.mouse.click(30, 30);
  await expect(zoom).toHaveCount(0);
  await page.locator('.product-detail-photo').focus();
  await page.keyboard.press('Enter');
  await expect(zoom).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(zoom).toHaveCount(0);
});


test('admin selects a featured photo and can reorder it without losing any gallery photos', async ({ page, context }) => {
  await signInLocally(context);
  await page.goto('/pt/admin/');
  await page.getByRole('button', { name: 'Opções de Vaso escultural', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Editar Vaso escultural', exact: true }).click();
  const dialog = page.locator('#product-dialog');
  const photos = dialog.locator('#product-photos .photo-item');
  await expect(photos).toHaveCount(2);
  const initial = await photos.locator('img').evaluateAll((images: HTMLImageElement[]) => images.map((image) => image.src));
  await dialog.getByRole('button', { name: 'Usar a foto 2 como destaque', exact: true }).click();
  await expect(photos.first()).toContainText('Foto de destaque');
  await expect(photos.first().locator('img')).toHaveAttribute('src', initial[1]);
  await expect(photos.nth(1).locator('img')).toHaveAttribute('src', initial[0]);
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.locator('#product-media-section').scrollIntoViewIfNeeded();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/featured-photo-mobile.png', animations: 'disabled' });
});

test('cards show only the introductory sentence without cutting into the next sentence', async ({ page }) => {
  await page.goto('/products/');
  const description = page.locator('.products-card').first().locator('.products-description');
  await expect(description).toHaveText('A sculptural piece for your space.');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(description).toHaveCSS('-webkit-line-clamp', 'none');
});

test('the admin lists products in a table with the main photo, twenty a page, and the sections share one tab bar', async ({ page, context }) => {
  await signInLocally(context);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/pt/admin/');
  // One bar of six tabs, all on this page, each with how many items it holds.
  const bar = page.locator('.admin-tabs').first();
  await expect(bar.getByRole('tab')).toHaveText([/^Produtos\d+$/, /^Cupons\d+$/, /^Filamentos\d+$/, /^Pedidos\d+\+?$/, /^Mensagens\d+$/, /^Segurança\d+$/]);
  await expect(bar.locator('a')).toHaveCount(0);
  await expect(page.locator('.admin-heading-links')).toHaveCount(0);
  // The arrow keys go round all six; Home and End reach the ends.
  await page.locator('#tab-products').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#tab-security')).toBeFocused();
  await expect(page.locator('#tab-security')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#security .security-table').first()).toBeVisible();
  await page.keyboard.press('Home');
  await expect(page.locator('#tab-products')).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/\/pt\/admin\/$/);
  // One row with even spacing, no divider.
  const tabs = bar.locator('.admin-tab');
  const [coupons, orders] = [(await tabs.nth(1).boundingBox())!, (await tabs.nth(2).boundingBox())!];
  const [products] = [(await tabs.nth(0).boundingBox())!];
  expect(Math.round(orders.x - (coupons.x + coupons.width))).toBe(Math.round(coupons.x - (products.x + products.width)));
  // Only administrators get here: no "access permission" card, a badge on the account instead.
  await expect(page.getByText('Permissão de acesso')).toHaveCount(0);
  await expect(page.locator('.admin-account .admin-role-badge')).toHaveText('Administrador');
  await expect(page.locator('.admin-avatar')).toHaveText(/^[A-Z]{1,2}$/);
  await page.locator('.admin-grid').screenshot({ path: 'test-results/admin-dashboard-cards.png' });
  const table = page.locator('.products-table');
  await expect(table.locator('thead th')).toHaveText(['Foto', 'Produto', 'Preço', 'Fotos', 'Visualizações', 'Ordem', 'Status', 'Ações']);
  const rows = page.locator('#products-list > tr.product-row');
  await expect(rows).toHaveCount(20);
  // Every row keeps its main photo.
  const photo = rows.first().locator('img.product-thumb');
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  const pager = page.locator('#products').getByRole('navigation', { name: 'Paginação' });
  await expect(pager.locator('.pager-where')).toContainText('Página 1 de 2');
  await expect(pager.locator('.pager-where')).toContainText('1–20 de 23');
  await pager.getByRole('button', { name: 'Próxima' }).click();
  await expect(rows).toHaveCount(3);
  await expect(pager.locator('.pager-where')).toContainText('21–23 de 23');
  await expect(rows.last()).toContainText('Peça arquivada 21');
  await expect(rows.last()).toHaveClass(/is-inactive/);
  await page.screenshot({ path: 'test-results/admin-products-page-2.png', fullPage: true });
  await pager.getByRole('button', { name: 'Anterior' }).click();
  await expect(rows).toHaveCount(20);
  await expect(rows.first()).toContainText('Vaso escultural');
  // A row's options live behind its "⋯" button, in a list that floats beside it.
  await expect(rows.first().getByRole('button', { name: 'Editar Vaso escultural' })).toHaveCount(0);
  const dots = page.getByRole('button', { name: 'Opções de Vaso escultural', exact: true });
  await dots.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  // Hovering the dots fills them softly; no border appears.
  await dots.hover();
  expect(await dots.evaluate((element) => getComputedStyle(element).borderTopStyle)).toBe('none');
  await dots.click();
  const menu = page.getByRole('menu', { name: 'Opções de Vaso escultural' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveText(['Editar', 'Duplicar', 'Desativar', 'Excluir']);
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  const [anchor, floating] = [(await dots.boundingBox())!, (await menu.boundingBox())!];
  expect(Math.abs(floating.x + floating.width - (anchor.x + anchor.width))).toBeLessThanOrEqual(1);
  expect(floating.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: /^Duplicar/ })).toBeFocused();
  await page.screenshot({ path: 'test-results/admin-row-menu.png' });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(dots).toBeFocused();
  // The same button closes it again.
  await dots.click();
  await expect(menu).toBeVisible();
  await dots.click();
  await expect(menu).toBeHidden();
  // Near the bottom of the screen it opens upwards; it never leaves the screen.
  const last = page.getByRole('button', { name: /^Opções de / }).last();
  await last.scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollBy(0, -(innerHeight - (document.querySelector('#products-list > tr:last-child')!.getBoundingClientRect().bottom) - 4)));
  await last.click();
  const lastMenu = page.getByRole('menu').filter({ visible: true });
  const box = (await lastMenu.boundingBox())!, view = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual((await last.boundingBox())!.y + 1);
  await page.mouse.click(5, 5);
  await expect(lastMenu).toHaveCount(0);
  // On a phone each product is a card, photo beside the name, and nothing overflows.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await rows.first().evaluate((element) => getComputedStyle(element).display)).toBe('grid');
  await expect(rows.first().locator('img.product-thumb')).toBeVisible();
  // The options open from the card's corner and stay inside the screen.
  await dots.click();
  const phone = (await menu.boundingBox())!;
  expect(phone.x).toBeGreaterThanOrEqual(0);
  expect(phone.x + phone.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await page.screenshot({ path: 'test-results/admin-products-cards.png', fullPage: true });
});

test('the admin registers filaments by material, the only colours buyers can pick for custom colours', async ({ page, context, request }) => {
  await signInLocally(context);
  await page.goto('/pt/admin/?tab=filaments');
  const panel = page.locator('#filaments');
  await expect(panel.getByRole('heading', { name: 'Filamentos' })).toBeVisible();
  const rows = panel.locator('#filaments-list > tr');
  // Grouped by material; the same green exists in PETG and in PLA.
  await expect(rows).toHaveCount(5);
  await expect(rows.locator('.filament-material-tag')).toHaveText(['MATTE', 'PETG', 'PLA', 'PLA', 'PLA']);
  await expect(rows.nth(4)).toContainText('Roxo');
  await expect(rows.nth(4)).toHaveClass(/is-inactive/);
  await page.locator('#filament-new').click();
  const dialog = page.locator('#filament-dialog');
  await expect(page.locator('#filament-name_pt')).toBeFocused();
  await expect(dialog.getByRole('radio', { name: /^PLA/ })).toBeChecked();
  // Nothing is sent while a field is wrong.
  await page.locator('#filament-hex').fill('azul');
  await page.locator('#filament-save').click();
  await expect(dialog.locator('.form-error')).toHaveText('Confira os campos destacados.');
  await expect(page.locator('#filament-name_pt')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#filament-hex')).toHaveAttribute('aria-invalid', 'true');
  await page.locator('#filament-name_pt').fill('Verde');
  await page.locator('#filament-name_en').fill('Green');
  await page.locator('#filament-hex').fill('#2a9d3f');
  await page.locator('#filament-order').fill('4');
  // A name is unique within one material only.
  await page.locator('#filament-save').click();
  await expect(dialog.locator('.form-error')).toHaveText('Já existe um filamento com este nome em português neste material.');
  await dialog.getByRole('radio', { name: 'MATTE Cores foscas' }).check();
  await page.screenshot({ path: 'test-results/admin-filament-dialog.png', animations: 'disabled' });
  await page.locator('#filament-save').click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.locator('.products-notice')).toHaveText('Filamento adicionado.');
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(1)).toContainText('Verde');
  await expect(rows.nth(1)).toContainText('MATTE');
  const writes = await (await request.get('http://127.0.0.1:4312/__writes')).json();
  expect(writes.at(-1)).toMatchObject({ table: 'filaments', method: 'POST', name_pt: 'Verde', name_en: 'Green', name_fr: '', hex: '#2A9D3F', material: 'MATTE', sort_order: 4, is_active: true });
  // One material at a time.
  const filter = panel.getByRole('group', { name: 'Filtrar por material' });
  await filter.getByRole('button', { name: 'MATTE', exact: true }).click();
  await expect(filter.getByRole('button', { name: 'MATTE', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(2);
  await expect(rows.locator('.product-name')).toHaveText(['Amarelo', 'Verde']);
  await filter.getByRole('button', { name: 'PETG', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('.product-name')).toHaveText(['Verde']);
  // Buyers now see it on a product with custom colours, under its material.
  const buyer = await context.newPage();
  await buyer.goto('/pt/products/10000000-0000-4000-8000-000000000006/');
  await buyer.getByRole('radio', { name: 'Cores personalizadas', exact: true }).check();
  await expect(buyer.locator('.product-filaments').getByRole('button')).toHaveText(['Verde', 'Amarelo', 'Verde', 'Vermelho', 'Verde']);
  await expect(buyer.getByRole('button', { name: 'Verde (MATTE)', exact: true })).toBeVisible();
  await buyer.close();
  // Removed again (from the filtered list), so other tests see the list they expect.
  await filter.getByRole('button', { name: 'MATTE', exact: true }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: 'Opções de Verde', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Excluir/ }).click();
  await page.locator('#filament-delete').getByRole('button', { name: 'Excluir', exact: true }).click();
  await expect(panel.locator('.products-notice')).toHaveText('Filamento excluído.');
  await expect(rows).toHaveCount(1);
  await filter.getByRole('button', { name: 'Todos', exact: true }).click();
  await expect(rows).toHaveCount(5);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/admin-filaments-mobile.png', fullPage: true, animations: 'disabled' });
});

test('the product form explains the photo format and how to list a piece, folded in an accordion', async ({ page, context }) => {
  await signInLocally(context);
  await page.goto('/pt/admin/');
  await page.locator('#product-new').click();
  const dialog = page.locator('#product-dialog');
  const guide = dialog.locator('#product-media-section details.photo-guide');
  // Closed by default, with the format already on the head and beside the upload button.
  await expect(guide).not.toHaveAttribute('open');
  await expect(guide.locator('summary')).toContainText('Como fotografar e cadastrar para o melhor resultado');
  await expect(guide.locator('summary')).toContainText('4:5 · 1120 × 1400 px');
  await expect(dialog.locator('#product-photo-hint')).toContainText('Vertical 4:5, ideal 1120 × 1400 px.');
  await guide.locator('summary').click();
  await expect(guide).toHaveAttribute('open');
  for (const title of ['Formato das fotos', 'Como fotografar', 'Sequência sugerida (até 6 fotos)', 'Textos', 'Medidas, peso e frete', 'Modelo 3D (opcional)'])
    await expect(guide.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(guide).toContainText('A primeira frase da descrição aparece no card do catálogo');
  await expect(guide.locator('ol li')).toHaveCount(6);
  await expect(guide.locator('ol li').first()).toHaveText(/^Capa: a peça inteira/);
  await guide.locator('summary').scrollIntoViewIfNeeded();
  await guide.screenshot({ path: 'test-results/product-photo-guide.png' });
  await guide.locator('ol').screenshot({ path: 'test-results/product-photo-guide-order.png' });
  await guide.locator('summary').press('Enter');
  await expect(guide).not.toHaveAttribute('open');
});
