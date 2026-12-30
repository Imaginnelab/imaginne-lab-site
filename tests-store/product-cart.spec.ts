import { expect, test } from '@playwright/test';

const id = '10000000-0000-4000-8000-000000000001';
const quote = '10000000-0000-4000-8000-000000000002';
const missing = '10000000-0000-4000-8000-000000000099';
const productPath = '/pt/products/' + id + '/';
const colorId = '30000000-0000-4000-8000-000000000001';

test('catalogue defers 3D downloads; product details open on a photo, load the 3D only when picked, and show all public fields', async ({ page }) => {
  const models: string[] = [];
  page.on('request', (request) => { if (request.url().includes('/product-models/')) models.push(request.url()); });
  await page.goto('/pt/products/');
  await expect(page.locator('.products-name a').first()).toBeVisible();
  expect(models).toEqual([]);
  await page.locator('.products-name a').first().click();
  await expect(page).toHaveURL(new RegExp('/pt/products/' + id + '/$'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vaso escultural');
  await expect(page.locator('.product-description')).toContainText('Impressa camada por camada');
  await expect(page.locator('.product-purchase-price')).toContainText('49,90');
  await expect(page.getByRole('link', { name: 'Comprar agora', exact: true })).toHaveAttribute('href', '/pt/checkout/');
  await expect(page.locator('.product-thumbnail img').nth(1)).toBeVisible();
  // The 3D is first in the list, but the page opens on the first photo and downloads nothing.
  const modelThumb = page.locator('.product-thumbnail').first();
  await expect(modelThumb).toHaveClass(/product-thumbnail-model/);
  await expect(modelThumb).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Foto 1: Vaso escultural', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.product-detail-photo .products-model-prompt')).toBeHidden();
  await page.waitForTimeout(1500);
  expect(models.length).toBe(0);
  // Picking the 3D loads it at once, on its own: no photo shows under it, and no extra button.
  await modelThumb.click();
  await expect(page.locator('.product-detail-photo .products-photo-image:visible, .product-detail-photo img:visible')).toHaveCount(0);
  await expect(page.locator('.product-detail-photo .products-model-open')).toBeHidden();
  await expect(page.locator('.product-detail-photo model-viewer[data-ready]')).toHaveCount(1, { timeout: 30_000 });
  expect(models.length).toBe(1);
  // Looking at a photo and coming back keeps the loaded model instead of downloading it again.
  await page.getByRole('button', { name: 'Foto 2: Vaso escultural', exact: true }).hover();
  await expect(page.getByRole('button', { name: 'Foto 2: Vaso escultural', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Ver em 3D', exact: true }).click();
  await expect(page.locator('.product-detail-photo model-viewer[data-ready]')).toBeVisible();
  expect(models.length).toBe(1);
});

test('catalogue cards show only photos: the 3D lives on the product page, and a card never downloads it', async ({ page }) => {
  const models: string[] = [];
  page.on('request', (request) => { if (request.url().includes('/product-models/')) models.push(request.url()); });
  await page.goto('/pt/products/');
  const media = page.locator('.products-card', { hasText: 'Vaso escultural' }).first().locator('.products-photo');
  await expect(media.locator('img').first()).toBeVisible();
  // A badge says the product has a 3D; the card's gallery steps through photos only.
  await expect(media.locator('.products-model-badge')).toHaveText('3D');
  await expect(media.locator('.products-gallery-count')).toContainText('Foto 1 /');
  await page.getByRole('button', { name: 'Foto anterior: Vaso escultural', exact: true }).first().click();
  await expect(media.locator('.products-gallery-count')).not.toContainText('Foto 1 /');
  await expect(media.locator('model-viewer, .products-model-prompt')).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(models).toEqual([]);
});

test('cart adds, changes quantities, persists after reload and restores focus after Escape', async ({ page }) => {
  await page.goto(productPath);
  await page.locator('.product-purchase').getByRole('button', { name: 'Aumentar quantidade' }).click();
  await page.getByRole('radio', { name: 'Rosa', exact: true }).check();
  const add = page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true });
  await add.click();
  const cart = page.getByRole('dialog', { name: /Meu carrinho/ });
  await expect(cart).toBeVisible();
  await expect(cart.locator('.cart-item-name')).toHaveText('Vaso escultural');
  await expect(cart.locator('.cart-subtotal strong')).toContainText('99,80');
  await cart.getByRole('button', { name: 'Aumentar quantidade' }).click();
  await expect(cart.locator('.cart-subtotal strong')).toContainText('149,70');
  await page.keyboard.press('Escape');
  await expect(cart).not.toBeVisible();
  await expect(add).toBeFocused();
  await page.reload();
  await page.getByRole('button', { name: 'Abrir carrinho (3)', exact: true }).click();
  await expect(page.locator('.cart-subtotal strong')).toContainText('149,70');
  await page.getByRole('button', { name: 'Remover: Vaso escultural · Rosa', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Seu carrinho está vazio' })).toBeVisible();
});

test('switching language preserves the product route and local cart but refreshes its translation', async ({ page }) => {
  await page.goto(productPath);
  await page.getByRole('radio', { name: 'Rosa', exact: true }).check();
  await page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
  await expect(page.locator('.cart-item-name')).toHaveText('Vaso escultural');
  await page.keyboard.press('Escape');
  await page.locator('.lang-toggle').click();
  await page.locator('#lang-menu').getByRole('link', { name: 'Français', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('/fr/products/' + id + '/$'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vase sculptural');
  await page.getByRole('button', { name: 'Ouvrir le panier (1)', exact: true }).click();
  await expect(page.locator('.cart-item-name')).toHaveText('Vase sculptural');
  await page.keyboard.press('Escape');
  await page.goto('/products/' + id + '/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sculptural vase');
  await page.getByRole('button', { name: 'Open cart (1)', exact: true }).click();
  await expect(page.locator('.cart-item-name')).toHaveText('Sculptural vase');
  await expect(page.locator('.cart-item-color')).toContainText('Pink');
});

test('on-request and unavailable items are explicit and do not inflate the subtotal', async ({ page }) => {
  await page.addInitScript(({ id, quote, missing }) => localStorage.setItem('imaginne-cart-v1', JSON.stringify([
    { id, quantity: 2 }, { id: quote, quantity: 1 }, { id: missing, quantity: 1 },
  ])), { id, quote, missing });
  await page.goto(productPath);
  await page.getByRole('button', { name: 'Abrir carrinho (4)', exact: true }).click();
  await expect(page.locator('.cart-items')).toContainText('Preço sob consulta');
  await expect(page.locator('.cart-items')).toContainText('Este produto não está mais disponível.');
  await expect(page.locator('.cart-subtotal strong')).toContainText('99,80');
  await expect(page.locator('.cart-summary')).toContainText('precisam de orçamento');
  await page.getByRole('button', { name: 'Remover', exact: true }).click();
  await expect(page.locator('.cart-unavailable')).toHaveCount(0);
});

test('empty cart follows the drawer reference and fits a narrow mobile screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(productPath);
  await expect(page.locator('.product-detail-photo').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/store-product-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Abrir carrinho', exact: true }).click();
  const cart = page.getByRole('dialog', { name: /Meu carrinho/ });
  await expect(cart.getByRole('heading', { name: 'Seu carrinho está vazio' })).toBeVisible();
  await page.screenshot({ path: 'test-results/store-cart-empty-mobile.png' });
  // Native modal focus remains inside the drawer when tabbing.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  expect(await cart.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await cart.getByRole('link', { name: 'Começar a comprar' }).click();
  await expect(page).toHaveURL(/\/pt\/products\/$/);
});

test('desktop details and populated cart match the established theme and layout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(productPath);
  await page.locator('.product-detail-photo > img').first().evaluate((element: HTMLImageElement) => element.decode());
  await page.screenshot({ path: 'test-results/store-product-desktop.png', fullPage: true });
  await page.getByRole('radio', { name: 'Rosa', exact: true }).check();
  await page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
  await expect(page.locator('.cart-item-name')).toHaveText('Vaso escultural');
  await page.screenshot({ path: 'test-results/store-cart-desktop.png' });
});

test('invalid or missing products return 404 and backend errors offer a localized retry', async ({ page, request }) => {
  expect((await request.get('/pt/products/invalid/')).status()).toBe(404);
  expect((await request.get('/pt/products/' + missing + '/')).status()).toBe(404);
  await page.goto('/pt/products/10000000-0000-4000-8000-000000000003/');
  await expect(page.getByRole('heading', { name: 'Não foi possível carregar este produto.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tentar de novo', exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Simulated unavailable backend');
});

test('forged browser prices are discarded and cart failure has a recovery action', async ({ page }) => {
  await page.addInitScript(({ id }) => {
    if (!localStorage.getItem('imaginne-cart-v1')) localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id, quantity: 1, price: 1 }]));
  }, { id });
  await page.goto(productPath);
  await page.getByRole('button', { name: 'Abrir carrinho', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Seu carrinho está vazio' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id: '10000000-0000-4000-8000-000000000003', quantity: 1 }]));
  });
  // A new document hydrates the external store from storage.
  await page.goto(productPath);
  await page.getByRole('button', { name: 'Abrir carrinho (1)', exact: true }).click();
  await expect(page.locator('.cart-feedback')).toContainText('Não foi possível atualizar os produtos.', { timeout: 15_000 });
  await expect(page.locator('.cart-feedback').getByRole('button', { name: 'Tentar de novo', exact: true })).toBeVisible();
});

test('cart stays usable when storage is full', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'imaginne-cart-v1') throw new DOMException('Full', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.goto(productPath);
  await page.getByRole('radio', { name: 'Rosa', exact: true }).check();
  await page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
  await expect(page.locator('.cart-item-name')).toHaveText('Vaso escultural');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
  await expect(page.locator('.cart-item input')).toHaveValue('2');
  await expect(page.locator('.cart-subtotal strong')).toContainText('99,80');
});

test('cart synchronizes across tabs and fits a 320px screen', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(productPath);
  const other = await context.newPage();
  await other.goto(productPath);
  await page.getByRole('radio', { name: 'Rosa', exact: true }).check();
  await page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
  await expect(other.getByRole('button', { name: 'Abrir carrinho (1)', exact: true })).toBeVisible();
  await expect(page.locator('.cart-item-name')).toHaveText('Vaso escultural');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/store-cart-mobile-320.png' });
  await page.keyboard.press('Escape');
  await page.screenshot({ path: 'test-results/store-product-mobile-320.png', fullPage: true });
  await other.close();
});

test('selected colours create separate cart lines with product, colour and quantity after reload', async ({ page }) => {
  await page.goto(productPath);
  const add = page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true });
  await expect(page.locator('.product-field-error')).toHaveCount(0);
  await add.click();
  await expect(page.locator('.product-colour-options .product-field-error')).toContainText('Selecione uma cor');
  await page.locator('.product-purchase input[type="number"]').fill('0');
  await add.click();
  await expect(page.locator('.product-purchase > .product-field-error')).toContainText('quantidade');
  await page.locator('.product-purchase input[type="number"]').fill('1');
  await page.getByRole('radio', { name: 'Rosa', exact: true }).check();
  await expect(add).toBeEnabled();
  await page.locator('.product-purchase').getByRole('button', { name: 'Aumentar quantidade' }).click();
  await add.click();
  await expect(page.locator('.cart-item-color')).toContainText('Rosa');
  await page.keyboard.press('Escape');
  await page.getByRole('radio', { name: 'branco', exact: true }).check();
  await add.click();
  await expect(page.locator('.cart-item')).toHaveCount(2);
  const pink = page.locator('.cart-item').filter({ hasText: 'Cor: Rosa' });
  const white = page.locator('.cart-item').filter({ hasText: 'Cor: branco' });
  await expect(pink.locator('.cart-item-name')).toHaveText('Vaso escultural');
  await expect(pink.locator('input')).toHaveValue('2');
  await expect(white.locator('input')).toHaveValue('2');
  await pink.getByRole('button', { name: 'Aumentar quantidade' }).click();
  await expect(pink.locator('input')).toHaveValue('3');
  await expect(white.locator('input')).toHaveValue('2');
  await page.reload();
  await page.getByRole('button', { name: 'Abrir carrinho (5)', exact: true }).click();
  await expect(page.locator('.cart-item')).toHaveCount(2);
  await expect(pink.locator('input')).toHaveValue('3');
  await white.getByRole('button', { name: /Remover:/ }).click();
  await expect(page.locator('.cart-item')).toHaveCount(1);
  await expect(pink.locator('input')).toHaveValue('3');
  await page.screenshot({ path: 'test-results/store-cart-selected-colour.png', animations: 'disabled' });
});

test('while the cart loads, its items show as shimmering shapes, then the real ones take their place', async ({ page }) => {
  await page.addInitScript(([product, color]) => localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id: product, colorId: color, quantity: 2 }])), [id, colorId] as const);
  await page.goto('/pt/');
  await page.waitForLoadState('networkidle');
  // The cart's product read (a server action) is held back until the shapes have been checked.
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/*', async (route) => {
    if (route.request().method() === 'POST' && route.request().headers()['next-action']) await held;
    await route.continue();
  });
  await page.getByRole('button', { name: /Abrir carrinho/ }).click();
  const cart = page.getByRole('dialog', { name: /Meu carrinho/ });
  const shapes = cart.locator('.cart-item-skeleton');
  await expect(shapes).toHaveCount(1);
  await expect(cart.locator('.cart-body')).toHaveAttribute('aria-busy', 'true');
  // The words are for screen readers only; the shapes are hidden from them.
  await expect(cart.getByRole('status').filter({ hasText: 'Atualizando seu carrinho…' })).toHaveCount(1);
  expect(await cart.locator('.cart-loading-label').evaluate((label) => label.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
  await expect(cart.locator('.cart-loading ul')).toHaveAttribute('aria-hidden', 'true');
  expect(await shapes.first().locator('.cart-skeleton-photo').evaluate((shape) => getComputedStyle(shape).animationName)).toBe('cart-shimmer');
  await expect(cart.locator('.cart-subtotal .cart-skeleton-total')).toBeVisible();
  // The shape is the real card's size, so nothing jumps.
  const shapeHeight = (await shapes.first().boundingBox())!.height;
  await cart.screenshot({ path: 'test-results/cart-loading.png' });
  release();
  await expect(cart.locator('.cart-item-name')).toHaveText('Vaso escultural');
  await expect(shapes).toHaveCount(0);
  const itemHeight = (await cart.locator('.cart-item').first().boundingBox())!.height;
  expect(Math.abs(itemHeight - shapeHeight)).toBeLessThan(4);
  await page.unroute('**/*');
});

test('a Draco-compressed model opens with the decoder served by the site, never from a CDN', async ({ page }) => {
  const blocked: string[] = [];
  const decoders: string[] = [];
  page.on('console', (message) => { if (/Content Security Policy|Refused/i.test(message.text())) blocked.push(message.text()); });
  page.on('request', (request) => { if (/draco_|basis_|gstatic/i.test(new URL(request.url()).pathname + new URL(request.url()).host)) decoders.push(new URL(request.url()).host + new URL(request.url()).pathname); });
  await page.goto('/en/products/10000000-0000-4000-8000-000000000007/');
  await page.locator('.product-thumbnail-model').click();
  await expect(page.locator('.product-detail-photo model-viewer[data-ready]')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator('.product-detail-photo')).not.toContainText('Could not load 3D');
  expect(decoders.some((url) => url.endsWith('/assets/draco/draco_wasm_wrapper.js'))).toBe(true);
  expect(decoders.every((url) => url.startsWith('localhost:4311/'))).toBe(true);
  expect(blocked).toEqual([]);
});
