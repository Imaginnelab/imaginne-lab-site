import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext } from '@playwright/test';

// A picture frame (fixture): made from the buyer's photo, open to custom colours (the studio's
// filaments), with a colour of two tones and photos linked to each colour.
const frame = '10000000-0000-4000-8000-000000000006';
const red = '60000000-0000-4000-8000-000000000001', green = '60000000-0000-4000-8000-000000000002', yellow = '60000000-0000-4000-8000-000000000003';
const buyer = '20000000-0000-4000-8000-000000000004';
const framePath = '/pt/products/' + frame + '/';

async function signInLocally(context: BrowserContext, userId: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: userId, aud: 'authenticated', role: 'authenticated', aal: 'aal2', exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  const session = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id: userId, email: 'buyer@isolated.test', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

test('a colour of two tones shows a split swatch, and choosing a colour shows only its photos', async ({ page }) => {
  await page.goto(framePath);
  const gallery = page.locator('.product-gallery');
  const thumbnails = gallery.locator('.product-thumbnail');
  await expect(thumbnails).toHaveCount(3);
  const split = page.locator('label', { hasText: 'Azul e branco' }).locator('.product-detail-swatch');
  await expect(split).toHaveAttribute('style', /conic-gradient\(.*#0000FF.*#FFFFFF/i);
  await page.getByRole('radio', { name: 'Azul e branco', exact: true }).check();
  await expect(thumbnails).toHaveCount(1);
  await expect(gallery.locator('p.products-status')).toHaveText('Foto 1 / 1');
  await expect(gallery.locator('.product-detail-photo img')).toHaveAttribute('src', /frame-blue\.jpg/);
  await page.getByRole('radio', { name: 'Preto', exact: true }).check();
  await expect(thumbnails).toHaveCount(1);
  await expect(gallery.locator('.product-detail-photo img')).toHaveAttribute('src', /frame-black\.jpg/);
  // Custom colours have no photos of their own: every photo shows again.
  await page.getByRole('radio', { name: 'Cores personalizadas', exact: true }).check();
  await expect(thumbnails).toHaveCount(3);
  await expect(page.locator('.product-photo-note')).toContainText('Feito a partir da sua foto');
  await page.getByRole('button', { name: 'Verde (PETG)', exact: true }).click();
  await page.getByRole('button', { name: 'Vermelho (PLA)', exact: true }).click();
  await page.locator('.product-detail-grid').screenshot({ path: 'test-results/store-product-options.png', animations: 'disabled' });
});

test('custom colours are picked among the active filaments (up to four), with an optional note, as their own cart line', async ({ page }) => {
  await page.goto(framePath);
  const add = page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true });
  await page.getByRole('radio', { name: 'Cores personalizadas', exact: true }).check();
  const picker = page.locator('.product-filaments');
  // Only active filaments, grouped by material (PETG, MATTE, PLA); nothing to type a colour into.
  await expect(picker.getByRole('button')).toHaveText(['Verde', 'Amarelo', 'Vermelho', 'Verde']);
  await expect(page.locator('.product-material-head')).toHaveText(['PETG rígido, de ótima qualidade', 'MATTE cores foscas',
    'PLA cores comuns, menos resistente, mais opções de cor']);
  await expect(page.locator('.product-custom-colours input[type="text"]')).toHaveCount(0);
  await add.click();
  await expect(page.locator('.product-colour-options .product-field-error')).toContainText('Escolha pelo menos uma cor de filamento');
  await picker.getByRole('button', { name: 'Verde (PLA)', exact: true }).click();
  await picker.getByRole('button', { name: 'Vermelho (PLA)', exact: true }).click();
  await expect(picker.getByRole('button', { name: 'Verde (PLA)', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(picker.getByRole('button', { name: 'Verde (PETG)', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.product-filaments-count')).toHaveText('2 de 4 escolhidas');
  await expect(page.locator('.product-colour-chosen')).toHaveText('Verde (PLA), Vermelho (PLA)');
  // Showing one material keeps what was picked in the others.
  const filter = page.getByRole('group', { name: 'Mostrar filamentos de' });
  await filter.getByRole('button', { name: 'PETG', exact: true }).click();
  await expect(filter.getByRole('button', { name: 'PETG', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(picker.getByRole('button')).toHaveText(['Verde']);
  await expect(page.locator('.product-material-head')).toHaveText(['PETG rígido, de ótima qualidade']);
  await expect(page.locator('.product-colour-chosen')).toHaveText('Verde (PLA), Vermelho (PLA)');
  await filter.getByRole('button', { name: 'Todos', exact: true }).click();
  await expect(picker.getByRole('button')).toHaveCount(4);
  // The note opens on demand, like the coupon at checkout.
  await expect(page.getByLabel('Observação (opcional)')).toHaveCount(0);
  await page.getByRole('button', { name: 'Adicionar observação', exact: true }).click();
  await expect(page.getByLabel('Observação (opcional)')).toBeFocused();
  await page.getByLabel('Observação (opcional)').fill('Moldura verde, detalhes em vermelho');
  await add.click();
  const line = page.locator('.cart-item');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText('Cores personalizadas');
  await expect(line.locator('.cart-custom-filament')).toHaveText(['Verde (PLA)', 'Vermelho (PLA)']);
  await expect(line).toContainText('Observação: Moldura verde, detalhes em vermelho');
  await expect(line).toContainText('Sua foto é enviada na finalização da compra.');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('imaginne-cart-v1')!)))
    .toEqual([{ id: frame, quantity: 1, filaments: [green, red], note: 'Moldura verde, detalhes em vermelho' }]);
});

test('at most four filaments; a hidden or unknown filament is never accepted', async ({ page }) => {
  await page.addInitScript(({ frame }) => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      // A filament hidden by the studio meanwhile (Roxo) and one that never existed.
      localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id: frame, quantity: 1, filaments: ['60000000-0000-4000-8000-000000000004'] },
        { id: frame, quantity: 1, filaments: ['60000000-0000-4000-8000-000000000099'] }]));
    }
  }, { frame });
  await page.goto('/pt/checkout/');
  await expect(page.locator('.checkout-item')).toHaveCount(2);
  for (const item of await page.locator('.checkout-item').all()) await expect(item).toContainText('Selecione uma cor na página do produto');
  await page.goto(framePath);
  await page.getByRole('radio', { name: 'Cores personalizadas', exact: true }).check();
  const picker = page.locator('.product-filaments');
  for (const name of ['Vermelho (PLA)', 'Verde (PLA)', 'Amarelo (MATTE)', 'Verde (PETG)']) await picker.getByRole('button', { name, exact: true }).click();
  await expect(page.locator('.product-filaments-count')).toHaveText('4 de 4 escolhidas');
  await expect(picker.getByRole('button', { name: 'Verde (PETG)', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await picker.getByRole('button', { name: 'Verde (PLA)', exact: true }).click();
  await expect(picker.getByRole('button', { name: 'Verde (PLA)', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

test('checkout asks for the buyer photo, sends it privately and the order keeps it', async ({ page, context, request }) => {
  await signInLocally(context, buyer);
  await page.addInitScript(({ frame, yellow, green }) => {
    if (!localStorage.getItem('imaginne-cart-v1')) localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id: frame, quantity: 1, filaments: [yellow, green], note: 'Fundo amarelo' }]));
  }, { frame, yellow, green });
  await page.goto('/pt/checkout/');
  const field = page.getByRole('group', { name: 'Suas fotos' });
  await expect(field).toBeVisible();
  await expect(page.locator('.checkout-summary [role="alert"]')).toContainText('Envie a sua foto');
  const pay = page.getByRole('button', { name: 'Continuar para o pagamento' });
  await expect(pay).toBeDisabled();
  await field.locator('summary').click();
  await expect(field.locator('.order-photos-guide')).toContainText('JPG');
  // Anything that is not a photo is refused in the browser, before any upload.
  await field.locator('.order-photos-input').setInputFiles({ name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') });
  await expect(field.locator('.order-photos-error')).toContainText('notes.jpg');
  const photo = await readFile('public/assets/img/hero-vase.jpg');
  await field.locator('.order-photos-input').setInputFiles({ name: 'familia.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(field.locator('.order-photos-count')).toHaveText('1 de 4 fotos enviadas');
  await expect(field.locator('.order-photos-list img')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/store-checkout-photos.png', fullPage: true, animations: 'disabled' });
  const stored = await (await request.get('http://127.0.0.1:4312/__order_photos')).json();
  expect(stored).toHaveLength(1);
  expect(stored[0].path).toMatch(new RegExp('^' + buyer + '/[0-9a-f-]{36}\\.jpg$'));
  // The photo stays with the cart line after a reload, shown through a signed link.
  await page.reload();
  await expect(page.getByRole('group', { name: 'Suas fotos' }).locator('.order-photos-list img')).toHaveAttribute('src', /\/object\/sign\/order-photos\/.*token=/);
  await page.getByLabel('Nome do destinatário', { exact: true }).fill('Test Recipient');
  await page.getByLabel('Endereço', { exact: true }).fill('123 Test Street');
  await page.getByLabel('Cidade', { exact: true }).fill('Vancouver');
  await page.getByLabel('Código postal', { exact: true }).fill('V6B 1A1');
  await page.getByLabel('Salvar este endereço para as próximas compras').uncheck();
  await page.getByRole('button', { name: 'Calcular frete', exact: true }).click();
  await page.getByRole('radio', { name: /Expedited Parcel/ }).check();
  await pay.click();
  await expect(page).toHaveURL(/localhost:4312\/checkout\/cs_test_/);
  const checkoutId = new URL(page.url()).pathname.split('/').at(-1);
  const items = await (await request.get('http://127.0.0.1:4312/v1/checkout/sessions/' + checkoutId + '/line_items')).json();
  expect(items.data[0].description).toContain('Cores personalizadas: Amarelo (MATTE), Verde (PLA) (Observação: Fundo amarelo)');
  expect(items.data[0].price.product.metadata).toMatchObject({ product_id: frame, color_id: '', custom_filaments: yellow + ',' + green,
    custom_colors: 'Amarelo (MATTE) #F4C430, Verde (PLA) #2A9D3F', custom_note: 'Fundo amarelo', customer_photos: stored[0].path });
  await page.getByRole('button', { name: 'Complete test payment' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagamento confirmado');
  await page.getByRole('link', { name: 'Ver detalhes do pedido', exact: true }).click();
  const sent = page.locator('.order-photos-sent');
  await expect(sent).toContainText('Fotos enviadas');
  await page.locator('.order-items').screenshot({ path: 'test-results/store-order-photos.png', animations: 'disabled' });
  await expect(sent.getByRole('link', { name: 'Abrir a foto 1 em outra aba' })).toHaveAttribute('href', new RegExp('order-photos/' + stored[0].path + '\\?token='));
});

test('a photo of someone else, or one never uploaded, cannot be used to pay', async ({ page, context }) => {
  await signInLocally(context, buyer);
  const foreign = '20000000-0000-4000-8000-000000000001/50000000-0000-4000-8000-000000000001.jpg';
  const unknown = buyer + '/50000000-0000-4000-8000-000000000002.jpg';
  for (const path of [foreign, unknown]) {
    await page.addInitScript(({ frame, path, red }) => {
      localStorage.setItem('imaginne-cart-v1', JSON.stringify([{ id: frame, quantity: 1, filaments: [red], photos: [path] }]));
    }, { frame, path, red });
    await page.goto('/pt/checkout/');
    await page.getByLabel('Nome do destinatário', { exact: true }).fill('Test Recipient');
    await page.getByLabel('Endereço', { exact: true }).fill('123 Test Street');
    await page.getByLabel('Cidade', { exact: true }).fill('Vancouver');
    await page.getByLabel('Código postal', { exact: true }).fill('V6B 1A1');
    await page.getByLabel('Salvar este endereço para as próximas compras').uncheck();
    await page.getByRole('button', { name: 'Calcular frete', exact: true }).click();
    await page.getByRole('radio', { name: /Expedited Parcel/ }).check();
    await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
    await expect(page.locator('.checkout-summary [role="alert"]').last()).toBeVisible();
    await expect(page).toHaveURL(/\/pt\/checkout\/$/);
  }
});
