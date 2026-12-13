import { expect, test } from '@playwright/test';

// The sign-in window: brand line and title share one centre; the box itself never shows a focus ring.
test('the sign-in window is centred and has no outline of its own', async ({ page }) => {
  for (const [path, title] of [['/', 'Sign in'], ['/pt/', 'Entrar'], ['/fr/', 'Se connecter']] as const) {
    await page.goto(path);
    // The maintenance screen centres its text and the window inherits from it: reproduce that here.
    await page.evaluate(() => { document.body.style.textAlign = 'center'; });
    await page.locator('header.nav .auth-trigger').click();
    const dialog = page.locator('#auth-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(title);
    // Centres of the drawn text (not of the boxes), so letter spacing and margins are both counted.
    const centres = await dialog.evaluate((box) => {
      const middle = (element: Element) => { const range = document.createRange(); range.selectNodeContents(element);
        const glyphs = [...range.getClientRects()]; const left = Math.min(...glyphs.map((r) => r.left)), right = Math.max(...glyphs.map((r) => r.right));
        return (left + right) / 2; };
      const frame = box.getBoundingClientRect();
      return { brand: middle(box.querySelector('.eyebrow')!), title: middle(box.querySelector('h2')!), box: frame.left + frame.width / 2 };
    });
    expect(Math.abs(centres.brand - centres.title)).toBeLessThan(2.5);
    expect(Math.abs(centres.title - centres.box)).toBeLessThan(2.5);
    // Labels and hints start where their field starts, in sign-in and sign-up alike.
    for (const mode of ['login', 'signup'] as const) {
      if (mode === 'signup') await dialog.locator('.auth-switch button').click();
      const offsets = await dialog.evaluate((box) => [...box.querySelectorAll('.auth-form label')].filter((label) => (label as HTMLElement).offsetParent).map((label) => {
        const input = label.querySelector('input')!, range = document.createRange();
        range.selectNodeContents(label.firstChild!);
        return Math.abs(range.getClientRects()[0].left - input.getBoundingClientRect().left);
      }));
      expect(offsets.length).toBeGreaterThan(1);
      for (const offset of offsets) expect(offset).toBeLessThan(1.5);
      if (mode === 'signup' && path === '/') await dialog.screenshot({ path: 'test-results/auth-dialog-signup.png' });
      if (mode === 'signup') await dialog.locator('.auth-switch button').click();
    }
    // A click on empty space inside the window focuses the window: still no outline around it.
    await dialog.click({ position: { x: 20, y: 60 } });
    await dialog.evaluate((box) => (box as HTMLDialogElement).focus());
    expect(await dialog.evaluate((box) => getComputedStyle(box).outlineStyle)).toBe('none');
    if (path === '/') await dialog.screenshot({ path: 'test-results/auth-dialog.png' });
    await page.keyboard.press('Escape');
  }
});
