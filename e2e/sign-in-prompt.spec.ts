import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function explore(page: Page) {
  await page.route("**/api/sol-price", route => route.fulfill({ json: { price: 100 } }));
  await page.goto("/");
  const welcome = page.locator('[data-access-choice-hydrated="true"]');
  await welcome.getByRole("button", { name: "No thanks" }).click();
  await welcome.getByRole("button", { name: "Close", exact: true }).click();
}

test("the restricted feature nudges once, dismisses in place, and honors reduced motion", async ({ page }) => {
  await explore(page);
  const coach = button(page, "AI Trader Coach");
  const prompt = page.getByRole("dialog", { name: "Sign-in required" });
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    // Sample on the first frame so even a short animation is observable on CI.
    await coach.evaluate(node => {
      node.addEventListener("click", () => requestAnimationFrame(() => {
        node.dataset.nudges = String(node.getAnimations().filter(a => a.id === "sign-in-nudge").length);
      }), { once: true });
    });
    await coach.click();
    await expect(prompt).toContainText("AI Trader Coach");
    await expect(coach).toHaveAttribute("data-nudges", reducedMotion === "reduce" ? "0" : "1");
    await expect(prompt.getByRole("button")).toHaveCount(2);
    await expect(page.getByRole("group", { name: "Workspace previews" })).toHaveCount(0);
    if (reducedMotion === "reduce") await page.keyboard.press("Escape");
    else await button(page, "Never mind").click();
    await expect(prompt).toHaveCount(0);
    await expect(coach).toBeFocused();
    await expect(page.getByText("Explore before signing in")).toBeVisible();
  }
});

test("wallet sync requests sign-in while guest balances remain available", async ({ page }) => {
  await explore(page);
  await button(page, "Wallets").click();
  await button(page, "Guest mode").click();
  await button(page, "Skip tutorial").click();
  await button(page, "Set Capital").click();
  await page.locator('[data-tour="paper-capital"] input').fill("12");
  await button(page, "Save").click();
  const sync = button(page, "Sign in to sync a wallet");
  await sync.click();
  const prompt = page.getByRole("dialog", { name: "Sign-in required" });
  await expect(prompt).toContainText("link a wallet");
  await expect(page.getByLabel("Public Solana address to link")).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).include("dialog[open]").analyze();
  expect(axe.violations.filter(v => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  await page.mouse.click(4, 4);
  await expect(prompt).toHaveCount(0);
  await sync.click();
  await prompt.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(button(page, "Sign In to Journal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sync).toBeVisible();
  await expect(page.getByText("12.00 SOL", { exact: true }).first()).toBeVisible();
});

test("a guest can decline sign-in or close the form without losing a feedback draft", async ({ page }) => {
  await explore(page);
  await button(page, "Daily Journal").click();
  await button(page, "Guest mode").click();
  await button(page, "Skip tutorial").click();
  await page.locator('[data-tour="feedback"]:visible').click();
  const draft = page.locator(".feedback-modal textarea");
  const text = "This is an unsent test suggestion.";
  await draft.fill(text);
  await button(page, "Sign in to send").click();
  const prompt = page.getByRole("dialog", { name: "Sign-in required" });
  await expect(prompt).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(draft).toHaveValue(text);
  await button(page, "Sign in to send").click();
  await prompt.getByRole("button", { name: "Sign in", exact: true }).click();
  await button(page, "Close sign-in").click();
  await expect(draft).toHaveValue(text);
  await button(page, "Cancel").click();
});

test("the guest import decision precedes the requested wallet form, which opens only once", async ({ page, baseURL }) => {
  test.skip(!baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname), "Local fixture only");
  const origin = new URL(baseURL!).origin;
  const email = "guest-ui@example.invalid";
  const localId = "test-guest-ui";
  const user = { localId, email, emailVerified: true, providerUserInfo: [{ providerId: "password", email, rawId: email }] };
  // Keep the entire fixture local. No credentials, account changes or wallet requests leave the browser.
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = (json: object) => route.fulfill({ json });
    if (url.hostname === "identitytoolkit.googleapis.com") {
      if (url.pathname.endsWith(":signInWithPassword")) {
        return reply({ localId, email, idToken: "test-only", refreshToken: "test-only", expiresIn: "3600", registered: true });
      }
      if (url.pathname.endsWith(":lookup")) return reply({ users: [user] });
      return reply({});
    }
    if (url.hostname === "securetoken.googleapis.com") {
      return reply({ access_token: "test-only", refresh_token: "test-only", expires_in: "3600" });
    }
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/sol-price") return reply({ price: 100, change24h: 0 });
    if (url.pathname.startsWith("/api/")) return reply({ links: [], events: [] });
    return request.method() === "GET" ? route.continue() : route.abort();
  });
  await page.goto("/");
  await page.locator('[data-access-choice-hydrated="true"]').getByRole("button", { name: "No thanks" }).click();
  await button(page, "Guest mode").click();
  await button(page, "Skip tutorial").click();
  await button(page, "New Trade").click();
  await page.getByLabel("Solana Contract Address").fill("QADEMO");
  await page.getByLabel("Bought (SOL)").fill("1");
  await page.getByLabel("Sold (SOL)").fill("1.2");
  await button(page, "Save trade").click();
  await expect(page.getByText("Trade saved in this tab")).toBeVisible();
  await button(page, "Wallets").click();
  await button(page, "Sign in to add a wallet").click();
  await page.getByRole("dialog", { name: "Sign-in required" }).getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("fixture-only");
  await button(page, "Sign In to Journal").click();
  const wallet = page.getByPlaceholder("Wallet Name (e.g. BullX Sniper)");
  await expect(page.getByText("Keep your guest entries?")).toBeVisible();
  await expect(wallet).toHaveCount(0);
  await button(page, "Discard temporary entries").click();
  await expect(wallet).toBeFocused();
  await button(page, "Trades").click();
  await button(page, "Wallets").click();
  await expect(button(page, "New Wallet")).toBeVisible();
  await expect(wallet).toHaveCount(0);
});
