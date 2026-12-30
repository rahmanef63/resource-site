import { expect, test } from "@playwright/test";

for (const width of [320, 390, 1366]) {
  test(`slice title, badges and tabs fit a ${width}px viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    await page.goto("/slices/theme-presets");
    const title = page.getByRole("heading", { level: 1, name: /Theme Presets/ });
    const header = page.locator("header").filter({ has: title });
    await expect(header.getByText("SvelteKit", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Public", exact: true }))
      .toHaveAttribute("aria-pressed", "true");
    await page.evaluate(() => document.fonts.ready.then(() => true));

    // The shell clips overflowing children, so a document-width check alone
    // misses unreadable text and controls past the edge of the center pane.
    const clipped = await header.evaluate((element) => {
      const pane = element.parentElement!.getBoundingClientRect();
      const left = Math.max(0, pane.left);
      const right = Math.min(window.innerWidth, pane.right);
      return Array.from(element.querySelectorAll<HTMLElement>("h1, h1 span, [data-slot=badge], a, button"))
        .filter((node) => {
          const rect = node.getBoundingClientRect();
          return rect.width > 0 && (rect.left < left - 1 || rect.right > right + 1 ||
            node.scrollWidth > node.clientWidth + 1);
        })
        .map((node) => node.textContent);
    });
    expect(clipped).toEqual([]);
    for (const name of ["Public", "Code", "Details"]) {
      await expect(page.getByRole("button", { name, exact: true }))
        .toBeInViewport({ ratio: 0.99 });
    }
  });
}

test("the retired theme link opens Code once and respects subsequent clicks", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/recipes/theme-preset-switcher?tab=code");
  await expect(page).toHaveURL(/\/slices\/theme-presets\?tab=code$/);
  const code = page.getByRole("button", { name: "Code", exact: true });
  const preview = page.getByRole("button", { name: "Public", exact: true });
  await expect(code).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Install via CLI/).first()).toBeVisible();
  await preview.click();
  await expect(preview).toHaveAttribute("aria-pressed", "true");
  await expect(code).toHaveAttribute("aria-pressed", "false");
  await page.goto("/slices/theme-presets?tab=unknown");
  await expect(preview).toHaveAttribute("aria-pressed", "true");
});

test("phone catalog opens AppShell on the first click", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/slices");
  await page.locator('a[href="/slices/appshell"]').first().click();
  await expect(page).toHaveURL(/\/slices\/appshell$/);
  await expect(page.getByRole("heading", { level: 1, name: /Desktop \+ Mobile OS Shell/i }))
    .toBeVisible();
});

test("phone catalog keeps the docs drawer and desktop sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/slices");
  const menu = page.getByRole("button", { name: "Open docs menu" });
  const sidebar = page.locator('[aria-label="Docs"][data-collapsed]');
  await expect(sidebar).toBeHidden();
  await menu.click();
  const dialog = page.getByRole("dialog", { name: "Docs" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.setViewportSize({ width: 1366, height: 840 });
  await expect(menu).toBeHidden();
  await expect(sidebar).toBeVisible();
});
