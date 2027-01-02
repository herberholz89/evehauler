import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** Four minutes after the sample's Jita prices. */
const SAMPLE_TIME = '2026-12-29T06:14:30Z';

/** Every test also fails on a script error, or on anything the content security policy blocks. */
const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        // A download that fails on purpose is logged by the browser itself.
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
          problems.push(message.text());
        }
      });
      await page.clock.setFixedTime(SAMPLE_TIME);
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

const status = (page: Page) => page.getByRole('status');
const itemNames = (page: Page) => page.locator('.item-name');
const profitOf = (page: Page) => page.locator('.totals .profit');
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600;

async function plan(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Plan trip' }).click();
  await expect(status(page)).toHaveText('Jita to Dodixie: 10 items, 104M ISK expected profit');
}

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(violations.map(({ id, impact, nodes }) => ({ id, impact, where: nodes.map((node) => node.target) }))).toEqual(
    [],
  );
}

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra).toBe(0);
}

/** Moves with the Tab key alone, and checks that the focus can be seen when it gets there. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  for (let i = 0; i < 80; i++) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      expect(await target.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
      return;
    }
    await page.keyboard.press('Tab');
  }
  throw new Error('Tab never reached it');
}

test('plans a trip, sorts it, opens an item and changes the budget', async ({ page }) => {
  await plan(page);
  await expect(page.getByText('Prices 4 min old')).toBeVisible();
  await expect(itemNames(page).first()).toHaveText('Legion Propulsion - Wake Limiter');
  await expect(profitOf(page)).toHaveText('104M ISK');

  if (isPhone(page)) await page.getByLabel('Sort by').selectOption({ label: 'Item, A to Z' });
  else await page.getByRole('button', { name: 'Item', exact: true }).click();
  await expect(itemNames(page).first()).toHaveText('Breacher Pod Launcher Operation');

  // Worked out by hand in fixtures/README.md.
  await page.getByRole('button', { name: 'Cryostatic Estimator', exact: true }).click();
  const panel = page.locator('.panel');
  await expect(panel).toContainText('12,257,677.50 ISK');
  await expect(panel).toContainText('-59,230,000.00 ISK');
  await expect(panel).toContainText('1 at 3,483,000.00 ISK');
  await expect(panel.locator('.hubs li')).toHaveCount(5);
  await expect(panel).not.toContainText('Loading');
  await expect(panel).not.toContainText("couldn't be loaded");
  await expectNoSidewaysScroll(page);

  await page.getByLabel('Budget, ISK').fill('200M');
  await expect(status(page)).not.toContainText('104M ISK');
  await expect(profitOf(page)).not.toHaveText('104M ISK');
  await expect(itemNames(page).first()).toBeVisible();
});

test('remembers the settings', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Budget, ISK').fill('500M');
  await page.reload();
  await expect(page.getByLabel('Budget, ISK')).toHaveValue('500M');
});

test('everything works with only the keyboard', async ({ page }) => {
  await page.goto('/');
  await tabTo(page, page.getByRole('button', { name: 'Plan trip' }));
  await page.keyboard.press('Enter');
  await expect(status(page)).toContainText('10 items');

  if (isPhone(page)) {
    await tabTo(page, page.getByLabel('Sort by'));
    await page.keyboard.type('Item, A');
  } else {
    await tabTo(page, page.getByRole('button', { name: 'Item', exact: true }));
    await page.keyboard.press('Enter');
  }
  await expect(itemNames(page).first()).toHaveText('Breacher Pod Launcher Operation');

  const item = page.getByRole('button', { name: 'Cryostatic Estimator', exact: true });
  await tabTo(page, item);
  await page.keyboard.press('Enter');
  await expect(item).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.panel')).toContainText('12,257,677.50 ISK');

  await page.reload();
  const budget = page.getByLabel('Budget, ISK');
  await tabTo(page, budget);
  await page.keyboard.type('200M');
  await expect(budget).toHaveValue('200M');
  await page.keyboard.press('Enter');
  await expect(status(page)).toContainText('expected profit');
  await expect(profitOf(page)).not.toHaveText('104M ISK');
});

test('selling right away works from start to finish with only the keyboard', async ({ page }) => {
  await page.goto('/');
  await tabTo(page, page.getByLabel('From'));
  await page.keyboard.type('Amarr');
  await tabTo(page, page.getByLabel('To', { exact: true }));
  await page.keyboard.type('Hek');
  await tabTo(page, page.locator('summary', { hasText: 'Selling and other options' }));
  await page.keyboard.press('Enter');
  const sell = page.getByLabel("How I'll sell");
  await tabTo(page, sell);
  await page.keyboard.type('Sell');
  await expect(sell).toHaveValue('now');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Plan trip' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Sold to buy orders')).toBeVisible();

  const box = page.getByRole('group', { name: 'Cargo hold' }).getByRole('button').first();
  await tabTo(page, box);
  const name = (await box.getAttribute('title'))?.replace(/, [\d.,]+ m³$/, '') ?? '';
  await page.keyboard.press('Enter');
  const item = page.getByRole('table', { name: 'The load' }).getByRole('button', { name, exact: true });
  await expect(item).toBeFocused();
  await expect(item).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.panel')).toContainText('Buy orders used in Hek');

  await tabTo(page, page.getByRole('button', { name: 'Download CSV' }));
  const waiting = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  expect((await waiting).suggestedFilename()).toMatch(/^amarr-to-hek-/);
  await tabTo(page, page.locator('summary', { hasText: 'Columns' }));
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByLabel('Stock there'));
  await page.keyboard.press('Space');
  await expect(page.locator('[data-label="Stock there"]')).toHaveCount(0);
});

test('other and hidden trades open with only the keyboard', async ({ page }) => {
  await plan(page);
  await tabTo(page, page.locator('summary', { hasText: 'Other trades' }));
  await page.keyboard.press('Enter');
  const others = page.getByRole('table', { name: 'Other trades' });
  const item = others.locator('.item-name').first();
  await tabTo(page, item);
  await page.keyboard.press('Enter');
  await expect(item).toHaveAttribute('aria-expanded', 'true');
  await expect(others.locator('.panel')).toBeVisible();
  await tabTo(page, page.getByRole('button', { name: /^Show all/ }));
  await page.keyboard.press('Enter');
  await expect(others.locator('.item-name').nth(20)).toBeFocused();

  const hidden = page.locator('.hidden-trades');
  await tabTo(page, hidden.locator('summary', { hasText: 'rarely sells' }));
  await page.keyboard.press('Enter');
  await expect(hidden.locator('.hidden-items li').first()).toBeVisible();
});

test('a bad value is explained, and keeps the trip from being planned', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Budget, ISK').fill('lots');
  await page.getByRole('button', { name: 'Plan trip' }).click();
  await expect(page.getByLabel('Budget, ISK')).toBeFocused();
  await expect(page.getByLabel('Budget, ISK')).toHaveAccessibleDescription('Enter an amount such as 2B, 500M or 750k');
  await expect(page.locator('.results')).toHaveCount(0);
  await expectAccessible(page);
});

test('the start page, options, plan and an open item have no accessibility problems', async ({ page }) => {
  await page.goto('/');
  await expectAccessible(page);
  await plan(page);
  await expectAccessible(page);
  await page.getByText('Selling and other options').click();
  await itemNames(page).first().click();
  await expect(page.locator('.panel')).not.toContainText('Loading');
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);
});

test('choosing a box in the cargo hold opens its item and moves the focus', async ({ page }) => {
  await plan(page);
  const box = page.getByRole('group', { name: 'Cargo hold' }).getByRole('button', { name: /^Cryostatic Estimator, / });
  const item = page.getByRole('button', { name: 'Cryostatic Estimator', exact: true });
  await expect(item).toHaveAttribute('aria-expanded', 'false');
  await box.click();
  await expect(item).toHaveAttribute('aria-expanded', 'true');
  await expect(item).toBeFocused();
  await expect(item).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.panel')).toContainText('12,257,677.50 ISK');
  await expect(page.locator('.panel')).not.toContainText('Loading');
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);

  await tabTo(page, box);
  await page.keyboard.press('Enter');
  await expect(item).toBeFocused();
  await expect(item).toHaveAttribute('aria-expanded', 'true');
});

test('sells right away', async ({ page }) => {
  const buyFiles: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('-buy.json')) buyFiles.push(request.url());
  });
  await page.goto('/');
  await page.getByLabel('From').selectOption('Amarr');
  await page.getByLabel('To', { exact: true }).selectOption('Hek');
  await page.getByRole('button', { name: 'Plan trip' }).click();
  await expect(page.getByText('Listed for sale')).toBeVisible();
  expect(buyFiles).toEqual([]);

  await page.getByText('Selling and other options').click();
  await page.getByLabel("How I'll sell").selectOption('Sell right away');
  await expect(page.getByText('Sold to buy orders')).toBeVisible();
  expect(buyFiles).toEqual([expect.stringContaining('/hubs/hek/')]);
  await expect(page.getByLabel('I can update orders')).toHaveCount(0);

  await itemNames(page).first().click();
  const panel = page.locator('.panel');
  await expect(panel).toContainText('Buy orders used in Hek');
  await expect(panel).toContainText('None when selling to buy orders');
  await expect(panel).not.toContainText('Loading');
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);
});

test('shows the trades left out, and why', async ({ page }) => {
  await plan(page);
  await page.locator('summary', { hasText: 'Other trades' }).click();
  const others = page.getByRole('table', { name: 'Other trades' });
  await expect(others.locator('.item-name')).toHaveCount(20);
  await expect(others.locator('.reason').first()).toBeVisible();
  await others.locator('.item-name').first().click();
  await expect(others.locator('.panel')).not.toContainText('Loading');

  const hidden = page.locator('.hidden-trades');
  await hidden.locator('summary', { hasText: 'rarely sells' }).click();
  await expect(hidden.locator('.hidden-items li').first()).toContainText(/sold on \d+ of the last 14 days/);
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);

  await page.getByLabel('Budget, ISK').fill('200M');
  await expect(profitOf(page)).not.toHaveText('104M ISK');
  await expect(others).toBeVisible();
  await expect(hidden.locator('.hidden-items')).toBeVisible();

  await page.getByRole('button', { name: /^Show all/ }).click();
  await expect(others.locator('.item-name').nth(20)).toBeFocused();
});

test('every list open at once has no accessibility problems', async ({ page }) => {
  await plan(page);
  const lists = page.locator('summary');
  const count = await lists.count();
  expect(count).toBeGreaterThan(5); // the options, columns, other trades and at least three reasons
  for (let i = 0; i < count; i++) await lists.nth(i).click();
  await expect(page.locator('details:not([open])')).toHaveCount(0);
  await expect(page.locator('.hidden-items')).toHaveCount(count - 3);
  for (const name of ['The load', 'Other trades']) {
    const table = page.getByRole('table', { name });
    await table.locator('.item-name').first().click();
    await expect(table.locator('.panel')).not.toContainText('Loading');
  }
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);
});

test('warnings have no accessibility problems', async ({ page }) => {
  await page.goto('/haul/amarr/hek?sell=now&items=1');
  await expect(page.locator('.warning')).toHaveText([/of what you'll spend/, /of the profit/]);
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);
  await page.getByRole('button', { name: 'Close warning' }).first().click();
  await expect(page.locator('.warning')).toHaveText([/of the profit/]);
  await expect(page.locator('.results h2')).toBeFocused();
});

test('other trades fit a narrow screen, and one zoomed to 200%', async ({ page }) => {
  await plan(page);
  await page.locator('summary', { hasText: 'Other trades' }).click();
  await expect(page.getByRole('table', { name: 'Other trades' })).toBeVisible();
  for (const width of [320, 375, 640]) {
    await page.setViewportSize({ width, height: 800 });
    await expectNoSidewaysScroll(page);
  }
});

test.describe('taking the plan away', () => {
  const status = (page: Page) => page.locator('app-trip-actions [aria-live]');

  test('downloads a CSV that a spreadsheet can open', async ({ page }) => {
    await plan(page);
    const waiting = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV' }).click();
    const download = await waiting;
    expect(download.suggestedFilename()).toBe('jita-to-dodixie-2026-12-29T06-09.csv');
    const lines = (await readFile(await download.path(), 'utf8')).split('\r\n');
    expect(lines[0]).toBe('\uFEFFItem,Quantity,Buy at,Sell at,m³,Stock there,Competition,Profit,Cost');
    expect(lines[1]).toMatch(/^Legion Propulsion - Wake Limiter,\d+,/);
    expect(lines).toHaveLength(12);
    // Worked out by hand in fixtures/README.md.
    expect(lines.find((line) => line.startsWith('Cryostatic Estimator,17,'))).toMatch(/,Low,12257677\.5,59230000$/);
  });

  test('copies the shopping list and the link', async ({ page }) => {
    // The page's own clipboard is replaced, so that nothing reaches the one on this computer.
    await page.addInitScript(() => {
      const copied: string[] = [];
      const writeText = (text: string) => Promise.resolve(void copied.push(text));
      Object.defineProperty(navigator, 'clipboard', { value: { writeText } });
      Object.assign(window, { copied });
    });
    await plan(page);
    const button = page.getByRole('button', { name: 'Copy shopping list' });
    await tabTo(page, button);
    await page.keyboard.press('Enter');
    await expect(status(page)).toHaveText('Shopping list copied');
    await expect(button).toBeFocused();
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(status(page)).toHaveText('Link copied');
    const [list = '', link] = await page.evaluate(() => (window as unknown as { copied: string[] }).copied);
    expect(list.split('\n')).toHaveLength(10);
    expect(list).toContain('Cryostatic Estimator\t17');
    expect(link).toBe(page.url());
    await expectAccessible(page);
  });

  test('shows the text, selected, when the clipboard refuses', async ({ page }) => {
    await page.addInitScript(() => {
      const writeText = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
      Object.defineProperty(navigator, 'clipboard', { value: { writeText } });
    });
    await plan(page);
    await page.getByRole('button', { name: 'Copy link' }).click();
    const box = page.getByLabel('Copy this text');
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(page.url());
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(page.url());
    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
  });

  test('hides a column in both tables, and remembers it', async ({ page }) => {
    await plan(page);
    await page.locator('summary', { hasText: 'Other trades' }).click();
    const cells = page.locator('[data-label="Stock there"]');
    await expect(cells).toHaveCount(30);
    await page.locator('summary', { hasText: 'Columns' }).click();
    await page.getByLabel('Stock there').uncheck();
    await expect(cells).toHaveCount(0);
    await expectAccessible(page);
    await expectNoSidewaysScroll(page);

    await page.reload();
    await expect(itemNames(page).first()).toBeVisible();
    await expect(cells).toHaveCount(0);
  });
});

test('warns when prices are old', async ({ page }) => {
  await page.clock.setFixedTime('2026-12-29T06:35:00Z');
  await plan(page);
  await expect(page.getByText('These prices are over 20 minutes old.')).toBeVisible();
  await expectAccessible(page);
});

test('offers newer prices, and replaces the plan when asked', async ({ page }) => {
  let looks = 0;
  await page.route('**/prices/index.json', async (route) => {
    const response = await route.fetch();
    const index = (await response.json()) as { hubs: { jita: { dataTime: string } } };
    if (++looks > 1) index.hubs.jita.dataTime = '2026-12-29T06:15:33.000Z';
    await route.fulfill({ response, json: index });
  });
  await page.clock.setFixedTime('2026-12-29T06:17:00Z');
  await plan(page);
  const update = page.getByRole('button', { name: 'Update' });
  await expect(page.getByText('Newer prices available')).toBeVisible();
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);

  await tabTo(page, update);
  await page.keyboard.press('Enter');
  await expect(update).toHaveCount(0);
  await expect(page.locator('#results-title')).toBeFocused();
  await expect(status(page)).toContainText('10 items');
  expect(looks).toBe(3); // the plan, the look and the update
});

test('explains when nothing fits', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Budget, ISK').fill('1');
  await page.getByRole('button', { name: 'Plan trip' }).click();
  await expect(page.getByText('No realistic trades fit these settings.', { exact: true })).toBeVisible();
  await expect(page.getByText(/trades cost more than your budget\. The cheapest needs/)).toBeVisible();
  await expectAccessible(page);
});

test('explains when prices are missing, and recovers', async ({ page }) => {
  await page.route('**/prices/**', (route) => route.fulfill({ status: 503 }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Plan trip' }).click();
  await expect(page.getByRole('alert')).toContainText("Prices can't be loaded right now.");
  await expectAccessible(page);

  await page.unrouteAll();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(status(page)).toContainText('10 items');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the other pages have no accessibility problems', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'About', exact: true }).click();
  await expect(page).toHaveTitle(/About/);
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);

  const missing = await page.goto('/no-such-page');
  expect(missing?.status()).toBe(404);
  await expectAccessible(page);
});

test("only Cloudflare's script for visitor statistics may come from elsewhere", async ({ page, problems }) => {
  const HOST = 'https://static.cloudflareinsights.com';
  await page.route(`${HOST}/**`, (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('/');
  const loads = (url: string) =>
    page.evaluate(
      (src) =>
        new Promise<boolean>((resolve) => {
          const script = document.createElement('script');
          script.src = src;
          script.onload = () => resolve(true);
          script.onerror = () => resolve(false);
          document.head.append(script);
        }),
      url,
    );
  // Cloudflare adds the script with a version after its name.
  expect(await loads(`${HOST}/beacon.min.js/v123`)).toBe(true);
  expect(await loads(`${HOST}/beacon.min.js`)).toBe(true);
  expect(problems).toEqual([]);
  expect(await loads(`${HOST}/other.js`)).toBe(false);
  // This one was blocked on purpose.
  expect(problems.splice(0)).toEqual([expect.stringContaining('Content Security Policy')]);
});

test.describe('a link to a trip', () => {
  const TRIP = '/haul/amarr/hek?cargo=60000&budget=2000000000&sell=now&updates=rarely&items=10&return=10';
  const heading = (page: Page) => page.locator('#results-title');

  test('opens without a redirect and plans its trip', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (message) => warnings.push(message.text()));
    const downloads: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/prices/')) downloads.push(request.url());
    });
    const response = await page.goto(TRIP);
    expect(response?.status()).toBe(200);
    expect(response?.request().redirectedFrom()).toBeNull();
    await expect(heading(page)).toHaveText('Amarr to Hek');
    await expect(page.getByText('Sold to buy orders')).toBeVisible();
    await expect(page).toHaveTitle('Amarr to Hek trip planner – EVE Hauler');
    await expect(page.getByRole('link', { name: 'Trip planner' })).toHaveAttribute('aria-current', 'page');
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(TRIP);
    expect(downloads.filter((url) => url.endsWith('/index.json'))).toHaveLength(1);
    expect(warnings).toEqual([]);
    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
  });

  test('is made by planning, and comes back after visiting About', async ({ page }) => {
    await page.goto('/');
    const steps = await page.evaluate(() => history.length);
    await expect(page.getByRole('button', { name: 'Plan trip' })).toBeVisible();
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe('/');
    await page.getByRole('button', { name: 'Plan trip' }).click();
    await expect(heading(page)).toHaveText('Jita to Dodixie');
    await page.getByLabel('To', { exact: true }).focus();
    await page.getByLabel('To', { exact: true }).selectOption('Rens');
    await expect(heading(page)).toHaveText('Jita to Rens');
    await expect(page.getByLabel('To', { exact: true })).toBeFocused();
    await page.getByLabel('Budget, ISK').fill('200M');
    await expect(page).toHaveURL(/\/haul\/jita\/rens\?cargo=60000&budget=200000000&sell=list&/);
    expect(await page.evaluate(() => history.length)).toBe(steps);
    const profit = await profitOf(page).textContent();

    await page.getByRole('link', { name: 'About', exact: true }).click();
    await expect(page).toHaveTitle(/About/);
    await page.goBack();
    await expect(heading(page)).toHaveText('Jita to Rens');
    await expect(page.getByLabel('Budget, ISK')).toHaveValue('200M');
    await expect(profitOf(page)).toHaveText(profit ?? '');

    await page.getByRole('link', { name: 'Trip planner' }).click();
    await expect(page).toHaveURL('/');
    await expect(heading(page)).toHaveCount(0);
  });

  test('leaves the saved settings alone', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Budget, ISK').fill('500M');
    await page.goto(TRIP);
    await expect(page.getByLabel('Budget, ISK')).toHaveValue('2B');
    await page.goto('/');
    await expect(page.getByLabel('Budget, ISK')).toHaveValue('500M');
    await expect(page.getByLabel('From')).toHaveValue('jita');
  });

  test('with a harmful or broken value shows the usual one and says so', async ({ page }) => {
    let dialogs = 0;
    page.on('dialog', (dialog) => {
      dialogs++;
      return dialog.dismiss();
    });
    await page.goto('/haul/jita/dodixie?budget=<img src=x onerror=alert(1)>&return=10%');
    await expect(
      page.getByText("This link had a budget and a minimum profit that can't be used, so the usual ones are shown."),
    ).toBeVisible();
    await expect(page.locator('.totals')).toBeVisible();
    await expect(page.getByText('This plan uses current prices and your own skills')).toBeVisible();
    await expect(page.getByLabel('Budget, ISK')).toHaveValue('2B');
    await expect(page.locator('img')).toHaveCount(0);
    expect(dialogs).toBe(0);
    await expect(page).toHaveURL(/budget=2000000000&.*&return=10$/);
    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
  });

  test('to a hub that does not exist is not found', async ({ page }) => {
    const response = await page.goto('/haul/jita/perimeter');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  });
});

test('an item is left out, put back, and left out again through a link', async ({ page, context }) => {
  await plan(page);
  const names = await itemNames(page).allTextContents();
  const first = names[0]!.trim();
  const table = page.locator('.load');
  const leave = table.getByRole('button', { name: `Leave out ${first}`, exact: true });
  await leave.focus();
  await page.keyboard.press('Enter');

  const message = page.locator('.left-out-message');
  await expect(message).toContainText(`Left out ${first}. Expected profit went from 104M ISK to`);
  await expect(message).toBeInViewport({ ratio: 1 });
  await expect(status(page)).toHaveText(await message.locator('p').innerText());
  await expect(itemNames(page).filter({ hasText: first })).toHaveCount(0);
  const focused = page.locator(':focus');
  await expect(focused).toHaveText('Leave out');
  await expect(focused).toBeInViewport();
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);

  // The link can't be read from the clipboard everywhere, so refuse it and read the box.
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }));
  await page.getByRole('button', { name: 'Copy link' }).click();
  const link = await page.getByLabel('Copy this text').inputValue();
  expect(link).toMatch(/&without=\d+$/);
  expect(page.url()).not.toContain('without');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(profitOf(page)).toHaveText('104M ISK');
  await expect(page.locator('.left-out')).toHaveCount(0);

  const other = await context.newPage();
  await other.clock.setFixedTime(SAMPLE_TIME);
  await other.goto(link);
  await expect(other.locator('.left-out li strong')).toHaveText([first]);
  await expect(itemNames(other).filter({ hasText: first })).toHaveCount(0);
  await other.close();
});
