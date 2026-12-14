import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("dismissing analytics leaves consent unchanged and keeps privacy choices available", async ({ page }) => {
  const analytics: string[] = [];
  await page.route("https://www.googletagmanager.com/**", route => {
    analytics.push(route.request().url());
    return route.abort();
  });
  const savedChoice = () => page.evaluate(() => localStorage.getItem("memecoin_journal_analytics_consent_v1"));
  const welcome = page.locator('[data-access-choice-hydrated="true"]');
  const prompt = page.getByRole("complementary", { name: "Optional visitor analytics choice" });
  const footerChoice = page.locator("footer").getByRole("button", { name: "Privacy choices", exact: true });

  await page.goto("/");
  await prompt.getByRole("button", { name: "Dismiss analytics prompt" }).click();
  await expect(prompt).toHaveCount(0);
  await expect(welcome.getByRole("button", { name: "Privacy choices" })).toBeFocused();
  expect(await savedChoice()).toBeNull();
  await page.reload();
  await expect(welcome.getByRole("button", { name: "Privacy choices" })).toBeVisible();
  await expect(prompt).toHaveCount(0);
  await welcome.getByRole("button", { name: "Sign up", exact: true }).click();
  await expect(page.getByRole("button", { name: "Create Free Account" })).toBeVisible();
  await page.getByRole("button", { name: "Close sign-in" }).click();
  await footerChoice.click();
  await expect(prompt).toBeFocused();
  await prompt.getByRole("button", { name: "No thanks" }).click();
  await expect(footerChoice).toBeVisible();
  expect(await savedChoice()).toBe("deny");
  expect(analytics).toEqual([]);
});

test("hiding the floating shortcut moves it to the footer and preserves the prior decision", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "No thanks" }).click();
  await page.locator('[data-access-choice-hydrated="true"]').getByRole("button", { name: "Close", exact: true }).click();
  const hide = page.getByRole("button", { name: "Hide privacy shortcut" });
  await hide.click();
  await expect(hide).toHaveCount(0);
  const footerChoice = page.locator("footer").getByRole("button", { name: "Privacy choices", exact: true });
  await footerChoice.press("Enter");
  await page.getByRole("button", { name: "Dismiss analytics prompt" }).press("Enter");
  await expect(footerChoice).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem("memecoin_journal_analytics_consent_v1"))).toBe("deny");
});

test("welcome previews keep the actions in place and the privacy panel closes independently", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const welcome = page.locator('[data-access-choice-hydrated="true"]');
  await expect(welcome).toBeVisible();
  const consent = welcome.getByRole("complementary", { name: "Optional visitor analytics choice" });
  await expect(consent).toBeVisible();
  const guest = welcome.getByRole("button", { name: "Guest mode" });
  const signUp = welcome.getByRole("button", { name: "Sign up", exact: true });
  const preview = welcome.getByRole("group", { name: "Workspace previews" });
  await expect(preview.locator("img")).toHaveCount(3);
  await expect.poll(() => welcome.locator("img").evaluateAll(images =>
    images.every(image => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0)
  )).toBe(true);
  const position = await guest.boundingBox();
  await guest.hover();
  await expect(welcome.getByText(/Wallet sync and AI require sign-in/)).toBeVisible();
  await expect(guest).toBeEnabled();
  await signUp.press("Shift+Tab");
  await expect(welcome.locator(":focus")).toHaveCount(1);

  for (const [name, title] of [
    ["Analytics", "Realized P&L · Demo"],
    ["Journal", "Why I took the trade"],
    ["AI Coach", "What changed on your best trades?"],
    ["Overview", ""],
  ]) {
    const button = preview.getByRole("button", { name, exact: true });
    await button.press("Enter");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    if (title) await expect(preview.getByText(title)).toBeVisible();
    expect(await guest.boundingBox()).toEqual(position);
  }

  await consent.getByRole("button", { name: "Privacy notice" }).click();
  const privacy = page.getByRole("dialog", { name: "Privacy Notice" });
  await expect(privacy).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(privacy).toHaveCount(0);
  await expect(consent).toBeVisible();
  await expect(welcome).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(welcome).toHaveCount(0);
  await expect(page.getByText("Explore before signing in")).toBeVisible();
  await expect(page.getByRole("button", { name: "No thanks" })).toHaveCount(1);
});

test("on a short screen the consent controls follow the entry and sign-in actions without covering them", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem("memecoin-journal:theme-preview", "default"));
  const analytics: string[] = [];
  await page.route("https://www.googletagmanager.com/**", route => {
    analytics.push(route.request().url());
    return route.abort();
  });
  await page.goto("/");
  const welcome = page.locator('[data-access-choice-hydrated="true"]');
  const dialog = page.getByRole("dialog");
  const consent = dialog.getByRole("complementary", { name: "Optional visitor analytics choice" });
  await expect(consent).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme-preview");
  await consent.getByRole("button", { name: "No thanks" }).scrollIntoViewIfNeeded();
  const contrast = await new AxeBuilder({ page }).include('[role="dialog"] aside').withRules(["color-contrast"]).analyze();
  expect(contrast.violations).toEqual([]);
  const signIn = welcome.getByRole("button", { name: "Sign in", exact: true });
  await expect(signIn).toBeInViewport();
  expect(await signIn.evaluate(element => element.getBoundingClientRect().bottom))
    .toBeLessThan(await consent.evaluate(element => element.getBoundingClientRect().top));
  await signIn.click();
  await expect(dialog.getByRole("button", { name: "Sign In to Journal" })).toBeVisible();
  await expect(consent).toBeVisible();
  expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await consent.getByRole("button", { name: "No thanks" }).click();
  await expect(dialog.getByRole("button", { name: /Privacy choices/ })).toHaveCount(1);
  await page.reload();
  await expect(welcome.getByRole("button", { name: /Privacy choices/ })).toBeVisible();
  await expect(consent).toHaveCount(0);
  expect(analytics).toEqual([]);
});
