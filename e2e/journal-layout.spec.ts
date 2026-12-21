import { expect, test, type Page } from "@playwright/test";
import { click, connect, login } from "./fixtures/investing";

const sections = {
  dashboard: "Trading overview",
  journal: "Trade Journal",
  "daily-journal": "Daily Journal",
  wallets: "Wallets",
  statistics: "Trading Analytics",
  research: "Coin Research & Thesis",
  "ai-coach": "AI Trader Coach",
  support: "Help keep the journal running",
};

async function checkLayout(page: Page) {
  const issues = await page.evaluate(() => {
    const problems: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) problems.push("Page overflows");
    const items = Array.from(
      document.querySelectorAll<HTMLElement>(
        ".mj-navigation button, .mj-heading button, .mj-heading h1, .feedback-category, .wallet-sync-panel button",
      ),
    ).filter((item) => item.getClientRects().length && !item.closest("[inert]"));
    for (const [index, item] of items.entries()) {
      const area = item.getBoundingClientRect();
      const name = item.getAttribute("aria-label") || item.textContent?.trim();
      if (
        area.left < -1 ||
        area.right > window.innerWidth + 1 ||
        item.scrollWidth > item.clientWidth + 2 ||
        item.scrollHeight > item.clientHeight + 2
      ) {
        problems.push("Clipped " + name);
      }
      for (const other of items.slice(index + 1)) {
        if (other.parentElement !== item.parentElement) continue;
        const b = other.getBoundingClientRect();
        if (
          Math.min(area.right, b.right) - Math.max(area.left, b.left) > 2 &&
          Math.min(area.bottom, b.bottom) - Math.max(area.top, b.top) > 2
        ) {
          problems.push(name + " overlaps " + other.textContent?.trim());
        }
      }
    }
    return problems;
  });
  expect(issues).toEqual([]);
}

// Each size runs with a real theme, a synthetic identity and no external network.
for (const [theme, width] of [
  ["modern-platform", 1440],
  ["default", 1280],
  ["graphite", 1024],
  ["premium-journal", 768],
  ["ocean", 390],
  ["terminal", 320],
] as const) {
  test(`Memecoin workspace · ${theme} at ${width}px`, async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: width > 800 ? 800 : 700 });
    const { email } = await connect(page, baseURL, undefined, theme, "other");
    await login(page, email);
    await expect
      .poll(() => page.locator("html").getAttribute("data-theme-preview"))
      .toBe(theme === "default" ? null : theme);
    await expect(page.getByLabel("Journal workspace")).toHaveCount(0);
    const nav = page.getByRole("navigation", { name: "Journal sections" });
    for (const [tab, title] of Object.entries(sections)) {
      const control = nav.locator(`[data-tour="nav-${tab}"]`);
      await control.click();
      await expect(control).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("heading", { name: title, exact: true }).first()).toBeVisible();
      await expect(page.locator("main")).toHaveAttribute("data-section", tab);
      await checkLayout(page);
    }
    await click(page, "Guide");
    await expect(page.getByRole("button", { name: "Start guided tour" })).toBeVisible();
    await page.getByText("How wallet auto-log works", { exact: true }).click();
    await expect(page.getByText(/This includes eligible past trades/)).toBeVisible();
    await checkLayout(page);
    if (width === 320) {
      await click(page, "Send feedback");
      await expect(page.getByLabel("Close feedback form")).toBeVisible();
      await checkLayout(page);
    }
    if (width === 1440) {
      await click(page, "Compact navigation");
      await expect(nav.getByRole("button", { name: "Show navigation labels" })).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await nav.locator('[data-tour="nav-journal"]').click();
      await expect(page.getByRole("heading", { name: "Trade Journal", exact: true })).toBeInViewport();
      await click(page, "Show navigation labels");
    }
  });
}
