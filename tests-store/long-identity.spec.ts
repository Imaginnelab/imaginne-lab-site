import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

// Very long names and e-mails stay inside every box that shows them: they wrap (an e-mail after
// its @ and before its dots), nothing spills over an edge and the page never scrolls sideways.
const LONG_NAME = 'Maria Guilhermina de Albuquerque Farinela Montenegro dos Santos Oliveira';
const LONG_EMAIL = 'guilherme_farinela.compras-importadas+pedidos.especiais@hotmail-empresarial-internacional.example.com';
const LONG_ID = '20000000-0000-4000-8000-0000000000ee';
const LONG_MAINTENANCE_ID = '20000000-0000-4000-8000-0000000000ed';
const ADMIN_ID = '20000000-0000-4000-8000-000000000001';

async function signIn(context: BrowserContext, id: string, aal: 'aal1' | 'aal2' = 'aal1') {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: id, aud: 'authenticated', role: 'authenticated', aal, exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
  const session = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, expires_at: exp, token_type: 'bearer',
    user: { id, email: id === ADMIN_ID ? 'admin@isolated.test' : LONG_EMAIL, aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} } };
  await context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'),
    domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

// Everything inside the box stays within its left and right edges, and the page has no
// sideways scroll. Returns what spills, for a readable failure.
async function spills(page: Page, box: string): Promise<string[]> {
  return page.locator(box).first().evaluate((root) => {
    const edge = root.getBoundingClientRect();
    const out: string[] = [];
    for (const element of [root, ...root.querySelectorAll('*')]) {
      const rect = element.getBoundingClientRect();
      // Hidden on purpose (text for screen readers only) is not on screen.
      // Hidden on purpose (text for screen readers only, a closed bubble) is not on screen; a line
      // cut with "…" on purpose is checked by its own test.
      if (rect.width <= 1 || element.closest('.visually-hidden') || (element.classList.contains('clipped-full') && getComputedStyle(element).opacity === '0')) continue;
      if (element.classList.contains('clipped-full')) continue;
      if (rect.right > edge.right + 0.5 || rect.left < edge.left - 0.5) out.push(`${element.tagName}.${element.className}: ${Math.round(rect.left)}-${Math.round(rect.right)} outside ${Math.round(edge.left)}-${Math.round(edge.right)}`);
      if (element instanceof HTMLElement && !element.classList.contains('clipped-line') && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX !== 'visible') out.push(`${element.tagName}.${element.className}: text cut (${element.scrollWidth} > ${element.clientWidth})`);
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${window.innerWidth})`);
    return out;
  });
}

// One line cut with "…", the whole text still there for screen readers; hovering (or tapping) it
// shows the whole text in a bubble that stays on screen, and it closes again.
async function expectClipped(page: Page, clipped: Locator, full: string, width: number) {
  const line = clipped.locator('.clipped-line');
  await expect(line).toHaveText(full);
  expect(await line.evaluate((element) => [getComputedStyle(element).whiteSpace, getComputedStyle(element).textOverflow])).toEqual(['nowrap', 'ellipsis']);
  const box = (await line.boundingBox())!;
  expect(box.height).toBeLessThan(30);
  await expect(clipped).toHaveAttribute('data-clipped', 'true');
  const bubble = clipped.locator('.clipped-full');
  await expect(bubble).toHaveAttribute('aria-hidden', 'true');
  await expect(bubble).toHaveCSS('opacity', '0');
  // Once the menu has finished opening, a pointer hovers; on a phone, a tap focuses it.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => null))));
  if (width <= 390) await clipped.focus(); else await clipped.hover();
  await expect(bubble).toHaveCSS('opacity', '1');
  // It stays open while hovered or focused.
  await page.waitForTimeout(500);
  await expect(bubble).toHaveCSS('opacity', '1');
  await page.screenshot({ path: `test-results/clipped-open-${width}-${(await clipped.getAttribute('class'))!.split(' ')[1]}.png` });
  await expect(bubble).toHaveText(full);
  const shown = (await bubble.boundingBox())!;
  expect(shown.x).toBeGreaterThanOrEqual(0);
  expect(shown.x + shown.width).toBeLessThanOrEqual(width);
  await clipped.evaluate((element) => (element as HTMLElement).blur());
  await page.mouse.move(1, 1);
  await expect(bubble).toHaveCSS('opacity', '0');
}

test('a short name and e-mail are shown whole, with no bubble', async ({ page, context }) => {
  await signIn(context, '20000000-0000-4000-8000-000000000002');
  await page.goto('/pt/');
  await page.locator('header.nav .auth-trigger').click();
  const menu = page.locator('#account-menu');
  await expect(menu.locator('.account-email .clipped-line')).toHaveText('customer-2@isolated.test');
  await expect(menu.locator('[data-clipped]')).toHaveCount(0);
  await expect(menu.locator('.clipped-full')).toHaveCount(0);
});

for (const width of [1440, 820, 390, 320]) {
  test(`the account menu holds a very long name and e-mail at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(context, LONG_ID);
    await page.goto('/pt/');
    await page.locator('header.nav .auth-trigger').click();
    const menu = page.locator('#account-menu');
    await expect(menu).toBeVisible();
    expect(await spills(page, '#account-menu')).toEqual([]);
    await expectClipped(page, menu.locator('.account-name'), LONG_NAME, width);
    await expectClipped(page, menu.locator('.account-email'), LONG_EMAIL, width);
    // The divider and the items stay inside the menu too.
    const [edge, divider] = [(await menu.boundingBox())!, (await menu.locator('.account-identity').boundingBox())!];
    expect(divider.x + divider.width).toBeLessThanOrEqual(edge.x + edge.width + 0.5);
    await menu.screenshot({ path: `test-results/account-menu-long-${width}.png` });
  });
}

test('the account window during maintenance holds a very long name and e-mail', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(context, LONG_MAINTENANCE_ID);
  await page.goto('/pt/');
  await page.locator('.maintenance-login').click();
  const card = page.locator('.auth-account .auth-identity');
  await expect(card).toBeVisible();
  expect(await spills(page, '.auth-account .auth-identity')).toEqual([]);
  await expectClipped(page, card.locator('.auth-full-name'), LONG_NAME, 390);
  await expectClipped(page, card.locator('.auth-email'), LONG_EMAIL, 390);
  await card.screenshot({ path: 'test-results/account-window-long.png' });
});

test('the admin account card and the contact inbox hold very long names and e-mails', async ({ page, context }) => {
  await signIn(context, ADMIN_ID, 'aal2');
  // The admin's own name and address are short here: the page is given long ones, written the
  // way the components write them (an e-mail with its break points).
  // Only once the page is hydrated: changing server-rendered text earlier would make React redraw it.
  const lengthen = async (selector: string, kind: 'name' | 'email') => { await page.waitForLoadState('networkidle'); return page.locator(selector).first().evaluate((element, [kind, name, email]) => {
    if (kind === 'name') { element.textContent = name; return; }
    element.replaceChildren(...email.split(/(?<=@)|(?=[.+_-])/).flatMap((part, index) => (index ? [document.createElement('wbr'), part] : [part])));
  }, [kind, LONG_NAME, LONG_EMAIL] as const); };
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/pt/admin/');
    await lengthen('.admin-account-name', 'name');
    await lengthen('#admin-email', 'email');
    expect(await spills(page, '.admin-account')).toEqual([]);
    await page.locator('.admin-account').screenshot({ path: `test-results/admin-account-long-${width}.png` });
    await page.goto('/pt/admin/?tab=messages');
    await expect(page.locator('.inbox-from').first()).toBeVisible();
    await lengthen('.inbox-from .inbox-name', 'name');
    await lengthen('.inbox-from a[href^="mailto:"]', 'email');
    expect(await spills(page, '.inbox-from')).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  }
});
