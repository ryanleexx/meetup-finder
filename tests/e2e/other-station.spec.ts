import { expect, test } from '@playwright/test';
import { meetStation, pickStart, pressFind, stationBox } from './helpers';

test('other station: any station can be picked by hand, and a chip brings the top 3 back', async ({ page }) => {
  await page.goto('./');
  await expect(stationBox(page, 0)).toBeEnabled();
  await pickStart(page, 0, 'Outram Park');
  await pickStart(page, 1, 'Raffles Place');
  await pressFind(page);
  await expect(meetStation(page)).toHaveText('Tanjong Pagar');
  const other = page.getByTestId('other-station');
  await expect(other).toHaveValue('tanjong-pagar');

  await other.selectOption({ label: 'Bugis' });
  await expect(meetStation(page)).toHaveText('Bugis');
  await expect(page.getByTestId('food-heading')).toHaveText('Near Bugis');
  // No chip is selected, and each friend has a trip to Bugis.
  await expect(page.locator('#choices [aria-selected="true"]')).toHaveCount(0);
  await expect(page.getByTestId('trips').locator('li')).toHaveCount(2);

  await page.getByTestId('choice-0').click();
  await expect(meetStation(page)).toHaveText('Tanjong Pagar');
  await expect(other).toHaveValue('tanjong-pagar');
});
