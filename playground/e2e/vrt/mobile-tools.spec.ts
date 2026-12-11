import { expect, test } from "@playwright/test";

for (const width of [320, 390, 820]) {
  test(`all Playground tools stay in reach at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/?tab=atelier");
    const tools = page.locator(".main-tabs");
    const buttons = tools.getByRole("button");

    await expect(buttons).toHaveCount(9);
    const positions = await buttons.evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return { left: box.left, right: box.right, height: box.height };
      }),
    );

    for (const { left, right, height } of positions) {
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(width);
      expect(height).toBeGreaterThanOrEqual(44);
    }

    await buttons.last().click();
    await expect(buttons.last()).toHaveClass(/\bactive\b/);
    await buttons.first().focus();
    await page.keyboard.press("Enter");
    await expect(buttons.first()).toHaveClass(/\bactive\b/);
  });
}

test("short landscape keeps the Playground panels bounded", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/?tab=atelier");
  const main = page.locator(".main");
  await expect(main).toBeVisible();

  const height = await main.evaluate((node) => node.getBoundingClientRect().height);
  expect(height).toBeGreaterThanOrEqual(390);
  expect(height).toBeLessThanOrEqual(600);
});
