import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { FoodFile, FoodKind, PicksFile } from '../../src/lib/types';
import { meetStation, pickStart, pressFind, stationBox } from './helpers';

// The places the page should show, read straight from the data file.
const FOOD = JSON.parse(readFileSync(new URL('../../public/data/food.json', import.meta.url), 'utf8')) as FoodFile;
const PICKS = JSON.parse(readFileSync(new URL('../../public/data/picks.json', import.meta.url), 'utf8')) as PicksFile;

/** The hand-picked places of one tab near a station, in the order of the file. */
function picksOf(stationId: string, cat: string) {
  return (PICKS.stations[stationId] ?? [])
    .map(([i, walk]) => ({ ...PICKS.places[i], walk }))
    .filter((p) => p.cat === cat);
}
const KINDS: Record<FoodKind, string> = {
  'hawker centre': 'Hawker centre',
  'food court': 'Food court',
  kopitiam: 'Kopitiam',
  restaurant: 'Restaurant',
  cafe: 'Cafe',
  'fast food': 'Fast food',
};

async function findFor(page: Page, starts: string[]): Promise<void> {
  await page.goto('./');
  await expect(stationBox(page, 0)).toBeEnabled();
  for (let i = 0; i < starts.length; i++) {
    if (i >= 2) await page.getByTestId('add-friend').click();
    await pickStart(page, i, starts[i]);
  }
  await pressFind(page);
  await expect(page.getByTestId('result')).toBeVisible();
}

/**
 * The Food tab shows the hand-picked places for `stationId`, in order, or,
 * where there are none, exactly the places food.json has.
 */
async function expectFoodFor(page: Page, stationId: string, stationName: string): Promise<void> {
  const food = page.getByTestId('food');
  await expect(food).toBeVisible();
  await expect(page.getByTestId('food-heading')).toHaveText(`Near ${stationName}`);
  await expect(page.getByTestId('food-tab-food')).toHaveAttribute('aria-selected', 'true');
  const items = food.getByTestId('food-item');
  const picks = picksOf(stationId, 'food');
  if (picks.length > 0) {
    await expect(items.getByTestId('food-name')).toHaveText(picks.map((p) => p.name));
    await expect(items.getByTestId('food-walk')).toHaveText(picks.map((p) => `${p.walk} min walk`));
    await expect(items.getByTestId('food-try')).toHaveText(picks.map((p) => `Try ${p.try}`));
    await expect(items.getByTestId('food-cost')).toHaveText(picks.map((p) => [p.price, p.cost && `${p.cost} pp`].filter(Boolean).join(' · ')));
  } else {
    const places = FOOD.stations[stationId];
    expect(places.length, `${stationId} has places in food.json`).toBeGreaterThan(0);
    await expect(page.getByTestId('food-fallback')).toBeVisible();
    await expect(items.getByTestId('food-name')).toHaveText(places.map((p) => p.name));
    await expect(items.getByTestId('food-kind')).toHaveText(places.map((p) => KINDS[p.kind]));
    await expect(items.getByTestId('food-walk')).toHaveText(places.map((p) => `about ${p.walkMinutes} min walk`));
  }
  await expect(page.getByTestId('food-empty')).toHaveCount(0);
}

/** Where the panels are, all measured at the same moment, so a scroll or a late font cannot skew the comparison. */
function boxes(page: Page) {
  return page.evaluate(() => {
    const box = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    const items = [...document.querySelectorAll('[data-testid="food-item"]')]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0); // places behind "Show more" are hidden
    return {
      food: box('[data-testid="food"]'),
      result: box('[data-testid="result"]'),
      finder: box('[data-testid="finder"]'),
      zoom: box('.leaflet-control-zoom'),
      tops: items.map((r) => Math.round(r.top)),
      lefts: items.map((r) => Math.round(r.left)),
    };
  });
}

test('food: hidden until the first result, then the places near the top station', async ({ page }) => {
  await page.goto('./');
  await expect(stationBox(page, 0)).toBeEnabled();
  await expect(page.getByTestId('food')).toBeHidden();

  await pickStart(page, 0, 'Fernvale');
  await pickStart(page, 1, 'Clementi');
  await page.getByTestId('add-friend').click();
  await pickStart(page, 2, 'Bedok');
  await pressFind(page);
  await expect(meetStation(page)).toHaveText('Farrer Park');
  await expectFoodFor(page, 'farrer-park', 'Farrer Park');

  // Each place shows a name, a walk, the dish to try and a Google Maps link.
  const items = page.getByTestId('food-item');
  const n = await items.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const item = items.nth(i);
    await expect(item.getByTestId('food-name')).not.toBeEmpty();
    await expect(item.getByTestId('food-walk')).toHaveText(/^\d+ min walk$/);
    await expect(item.getByTestId('food-try')).toHaveText(/^Try .+/);
    await expect(item.getByTestId('food-maps')).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\//);
  }

  // Changing a friend's station clears the result, and the food with it.
  await pickStart(page, 2, 'Tampines');
  await expect(page.getByTestId('food')).toBeHidden();
});

test('food: switching between the top 3 updates the list', async ({ page }) => {
  await findFor(page, ['Fernvale', 'Clementi', 'Bedok']);
  await expectFoodFor(page, 'farrer-park', 'Farrer Park');
  const first = await page.getByTestId('food-name').allTextContents();

  await page.getByTestId('choice-1').click();
  await expect(meetStation(page)).toHaveText('Lorong Chuan');
  await expectFoodFor(page, 'lorong-chuan', 'Lorong Chuan');
  expect(await page.getByTestId('food-name').allTextContents()).not.toEqual(first);

  // Arrow keys move along the switcher, and the list follows.
  await page.getByTestId('choice-1').press('ArrowRight');
  await expect(meetStation(page)).toHaveText('Boon Keng');
  await expectFoodFor(page, 'boon-keng', 'Boon Keng');

  // Switching the rule picks a new top station, and the list follows.
  await page.getByTestId('rule-sum').click();
  await expect(meetStation(page)).toHaveText('Serangoon');
  await expectFoodFor(page, 'serangoon', 'Serangoon');
});

test('food: a tab with no places says so', async ({ page }) => {
  expect(picksOf('caldecott', 'bars')).toEqual([]);
  await findFor(page, ['Woodlands', 'Novena']);
  await expect(meetStation(page)).toHaveText('Caldecott');
  await page.getByTestId('food-tab-bars').click();
  await expect(page.getByTestId('food-empty')).toHaveText('No bar picks near this station yet.');
  await expect(page.getByTestId('food-empty')).toBeVisible();
  await expect(page.getByTestId('food-item')).toHaveCount(0);

  // A new Find with places brings the list back, and the empty message goes.
  await pickStart(page, 0, 'Fernvale');
  await pickStart(page, 1, 'Clementi');
  await page.getByTestId('add-friend').click();
  await pickStart(page, 2, 'Bedok');
  await pressFind(page);
  // The chosen tab stays: Farrer Park has a bar pick.
  await expect(page.getByTestId('food-tab-bars')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('food-name')).toHaveText(picksOf('farrer-park', 'bars').map((p) => p.name));
  await expect(page.getByTestId('food-empty')).toHaveCount(0);
  await page.getByTestId('food-tab-food').click();
  await expectFoodFor(page, 'farrer-park', 'Farrer Park');
});

test('food: picks.json loads once for every station switch', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('picks.json')) urls.push(r.url());
  });
  await findFor(page, ['Fernvale', 'Clementi', 'Bedok']);
  await expectFoodFor(page, 'farrer-park', 'Farrer Park');
  await page.getByTestId('choice-1').click();
  await expectFoodFor(page, 'lorong-chuan', 'Lorong Chuan');
  await page.getByTestId('choice-2').click();
  await expectFoodFor(page, 'boon-keng', 'Boon Keng');
  expect(urls).toHaveLength(1);
});

test('food: on desktop the panel sits below the map without covering the other panels', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await findFor(page, ['Fernvale', 'Clementi', 'Bedok']);
  await expectFoodFor(page, 'farrer-park', 'Farrer Park');
  const { food, result, finder, zoom, tops } = await boxes(page);
  // At the bottom of the window, one row of columns.
  expect(food.bottom).toBeLessThanOrEqual(800);
  expect(food.top).toBeGreaterThan(800 / 2);
  expect(new Set(tops).size).toBe(1);
  // Clear of the results panel, the friends panel and the zoom buttons.
  expect(result.bottom).toBeLessThanOrEqual(food.top);
  expect(finder.right).toBeLessThanOrEqual(food.left);
  expect(zoom.bottom).toBeLessThanOrEqual(food.top);
});

test('food: on a phone the places are a list after the results', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await findFor(page, ['Fernvale', 'Clementi', 'Bedok']);
  await expectFoodFor(page, 'farrer-park', 'Farrer Park');
  const { food, result, finder, lefts } = await boxes(page);
  expect(food.top).toBeGreaterThanOrEqual(result.bottom);
  expect(finder.top).toBeGreaterThanOrEqual(food.bottom);
  // One place per row.
  expect(new Set(lefts).size).toBe(1);
});

test('food: tabs and the cuisine filter', async ({ page }) => {
  await findFor(page, ['Outram Park', 'Raffles Place']);
  await expect(meetStation(page)).toHaveText('Tanjong Pagar');
  await expectFoodFor(page, 'tanjong-pagar', 'Tanjong Pagar');

  // The filter keeps only one cuisine, and "All cuisines" brings the rest back.
  const japanese = picksOf('tanjong-pagar', 'food').filter((p) => p.cuisine === 'Japanese');
  expect(japanese.length).toBeGreaterThan(0);
  await page.getByTestId('food-cuisine').selectOption('Japanese');
  await expect(page.getByTestId('food-name')).toHaveText(japanese.map((p) => p.name));
  await page.getByTestId('food-cuisine').selectOption('');
  await expectFoodFor(page, 'tanjong-pagar', 'Tanjong Pagar');

  // Each tab shows its own places, and hides the cuisine filter.
  for (const cat of ['dessert', 'drinks', 'bars']) {
    await page.getByTestId(`food-tab-${cat}`).click();
    await expect(page.getByTestId(`food-tab-${cat}`)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('food-name')).toHaveText(picksOf('tanjong-pagar', cat).map((p) => p.name));
    await expect(page.getByTestId('food-cuisine')).toBeHidden();
  }
});
