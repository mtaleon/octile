const { test, expect } = require('@playwright/test');

test.describe('Beginner village', () => {
  test('village board is easy slot 50, not #1', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    const cells = await page.evaluate(() => VILLAGE_CELLS);
    expect(cells).toEqual([19, 7, 15, 61, 62, 63]);
  });

  test('village has no economy: win path returns before rewards', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    const before = await page.evaluate(() => {
      localStorage.setItem('octile_diamonds', '10');
      localStorage.removeItem('octile_level_easy');
      startVillage(5);
      return getDiamonds();
    });
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => ({
      diamonds: getDiamonds(),
      easyProgress: localStorage.getItem('octile_level_easy'),
    }));
    expect(after.diamonds).toBe(before);
    expect(after.easyProgress).toBeNull();
  });
});
