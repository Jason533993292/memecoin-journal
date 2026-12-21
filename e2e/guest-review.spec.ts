import { test, expect, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const press = (page: Page, name: string) => button(page, name).click();

async function visit(page: Page) {
  await page.route("**/api/sol-price", route => route.fulfill({ json: { price: 100, change24h: 0 } }));
  await page.goto("/");
  await page.locator('[data-access-choice-hydrated="true"]').waitFor();
  if (await button(page, "No thanks").isVisible()) await press(page, "No thanks");
}

async function guest(page: Page) {
  await press(page, "Guest mode");
  await press(page, "Skip tutorial");
  await expect(page.getByText("Temporary guest session")).toBeVisible();
}

test("guest plan survives close, open fills stay drafts, separate fees flip result", async ({ page }) => {
  await visit(page);
  await guest(page);
  await press(page, "New Trade");
  await page.getByLabel("Solana Contract Address").fill("QADEMO");
  await page.getByText("Pre-trade plan · Optional").click();
  await page.getByRole("textbox", { name: "Thesis", exact: true }).fill("Check this thesis");
  await press(page, "Lock plan before exit");
  await page.getByText("Partial entries & exits", { exact: true }).click();
  await press(page, "Entry");
  await press(page, "Exit");
  for (const [label, value] of [["Fill 1 amount", "1"], ["Fill 2 amount", "1.01"], ["Fill 1 fee", "0.01"], ["Fill 2 fee", "0.01"]]) {
    await page.getByLabel(label).fill(value);
  }
  const remaining = page.getByLabel("Remaining position (%)", { exact: true });
  const net = page.getByLabel("Net P&L (SOL)", { exact: true });
  await expect(net).toHaveValue("-0.01");
  await remaining.fill("50");
  await press(page, "Save trade");
  await expect(page.getByText("Check the position")).toBeVisible();
  await press(page, "Close trade entry");
  await press(page, "New Trade");
  await page.getByText("Pre-trade plan · Locked").click();
  await expect(page.getByRole("textbox", { name: "Thesis", exact: true })).toHaveValue("Check this thesis");
  await expect(page.getByRole("textbox", { name: "Thesis", exact: true })).not.toBeEditable();
  await expect(remaining).toHaveValue("50");
  await remaining.clear();
  await press(page, "Save trade");
  await expect(page.getByRole("dialog", { name: "Log New Trade" })).toBeVisible();
  await remaining.fill("0");
  await press(page, "Save trade");
  await expect(page.getByText("Trade saved in this tab")).toBeVisible();
  await page.getByRole("button", { name: /QADEMO.*Missing:/ }).click();
  await expect(page.getByText(/Thesis · Check this thesis/)).toBeVisible();
  await page.getByTitle("Close drawer").click();
  await press(page, "Trades");
  await expect(button(page, "Loss (1)")).toBeVisible();
  await expect(page.getByRole("heading", { name: "QADEMO" })).toBeVisible();
  await press(page, "New Trade");
  await expect(page.getByLabel("Solana Contract Address")).toHaveValue("");
  await expect(page.getByText("Pre-trade plan · Optional")).toBeVisible();
});

test("guest choices return to the requested section and never need account storage", async ({ page }) => {
  await visit(page);
  await press(page, "Close");
  await press(page, "Daily Journal");
  await guest(page);
  await press(page, "Guided entry");
  const reflection = page.getByLabel("Journal reflection");
  await reflection.fill("My temporary note");
  await press(page, "Wallets");
  await press(page, "Set Capital");
  await page.locator('[data-tour="paper-capital"] input').fill("12");
  await press(page, "Save");
  await expect(page.getByText("Loading your private wallet data…")).toHaveCount(0);
  await press(page, "Coin Research & Thesis");
  await page.getByPlaceholder("e.g. BONK", { exact: true }).fill("QA example");
  await page.getByPlaceholder("Paste Solana token address").fill("A".repeat(32));
  await press(page, "Save research");
  await expect(page.getByText("Research saved in this tab")).toBeVisible();
  await press(page, "AI Coach");
  await expect(button(page, "Sign in to use AI Coach")).toBeVisible();
  await expect(page.getByLabel("Provider API key")).toHaveCount(0);
  await press(page, "Wallets");
  await expect(page.getByText("12.00 SOL", { exact: true }).first()).toBeVisible();
  await press(page, "Coin Research & Thesis");
  await expect(page.getByText("QA example", { exact: true }).first()).toBeVisible();
  await press(page, "Daily Journal");
  await expect(reflection).toHaveValue("My temporary note");
  page.once("dialog", d => d.dismiss());
  await press(page, "Delete guest data");
  await expect(reflection).toHaveValue("My temporary note");
  page.once("dialog", d => d.accept());
  await press(page, "Delete guest data");
  await expect(page.getByText("Temporary guest session")).toHaveCount(0);
  await press(page, "Daily Journal");
  await guest(page);
  await expect(reflection).toHaveValue("");
});

test("a blocked Google popup leaves the guest trade available for editing", async ({ page }) => {
  await page.addInitScript(() => { window.open = () => null; });
  await visit(page);
  await guest(page);
  await press(page, "New Trade");
  await page.getByLabel("Solana Contract Address").fill("QADEMO");
  await page.getByLabel("Bought (SOL)").fill("1");
  await page.getByLabel("Sold (SOL)").fill("1.2");
  await press(page, "Save trade");
  await expect(page.getByText("Trade saved in this tab")).toBeVisible();
  await press(page, "Create account and keep my trades");
  await press(page, "Continue with Google");
  await expect(page.getByRole("alert").filter({ hasText: "Allow pop-ups" })).toBeVisible();
  await press(page, "Close sign-in");
  await press(page, "Trades");
  await press(page, "Edit trade");
  await expect(page.getByLabel("Sold (SOL)")).toHaveValue("1.2");
});

test("auth focus stays in the dialog and Escape closes one layer at a time", async ({ page }) => {
  await visit(page);
  await press(page, "Sign up");
  const form = page.getByRole("dialog", { name: "Memecoin Trade Journal" });
  await expect(form).toBeVisible();
  await button(page, "Close sign-in").press("Shift+Tab");
  await expect(form.locator(":focus")).toHaveCount(1);
  await form.getByRole("button", { name: "Privacy notice" }).click();
  await expect(page.getByRole("dialog", { name: "Privacy Notice" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Privacy Notice" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
});

test("guest recap, palette, demo preview and review cards are interactive", async ({ page }) => {
  await visit(page);
  await guest(page);
  await press(page, "Recap");
  await press(page, "Close daily recap");
  await page.getByRole("button", { name: /^Open Command Palette/ }).click();
  const search = page.getByPlaceholder(/Type a command/);
  await expect(search).toBeVisible();
  await search.press("Escape");
  await press(page, "Preview demo data");
  await expect(button(page, "Hide demo data")).toBeVisible();
  await page.getByRole("complementary", { name: "Recent activity" }).getByRole("button", { name: /SOL/ }).first().click();
  await page.getByTitle("Close drawer").click();
  await press(page, "Hide demo data");
  await expect(button(page, "Preview demo data")).toBeVisible();
});

test("wallet tutorial uses a sample and returns to the requested wallet screen", async ({ page }) => {
  await visit(page);
  await press(page, "Close");
  await press(page, "Wallets");
  await press(page, "Guest mode");
  await page.getByLabel("Start with").selectOption("reviewing");
  await press(page, "Continue tutorial");
  await press(page, "Activate Wallets");
  await press(page, "Continue L");
  await expect(page.getByRole("heading", { name: "Review a sample position" })).toBeVisible();
  await expect(page.getByText("Sample position · Fictional")).toBeVisible();
  await press(page, "Continue L");
  await press(page, "Continue L");
  await expect(button(page, "Set Capital")).toBeVisible();
});

test("zero proceeds require confirmation and the manual calculator keeps numeric units", async ({ page }) => {
  await visit(page);
  await guest(page);
  await press(page, "New Trade");
  await page.getByLabel("Solana Contract Address").fill("Test");
  await page.getByLabel("Bought (SOL)").fill("1");
  await page.getByLabel("Sold (SOL)").fill("0.8");
  await expect(page.getByLabel("Net P&L (SOL)")).toHaveValue("-0.2");
  await page.getByLabel("Trade quote currency").selectOption("USD");
  await expect(page.getByLabel("Bought (USD)")).toHaveValue("1");
  await expect(page.getByLabel("Sold (USD)")).toHaveValue("0.8");
  await page.getByText("Partial entries & exits", { exact: true }).click();
  await press(page, "Entry");
  await press(page, "Exit");
  await page.getByLabel("Fill 1 amount").fill("100");
  await page.getByLabel("Fill 2 fee").fill("0.01");
  await page.getByLabel("Remaining position (%)").fill("0");
  await expect(page.getByLabel("Net P&L (USD)")).toHaveValue("-101");
  await press(page, "Save trade");
  await expect(page.getByText(/Confirm the zero-proceeds exit or enter/)).toBeVisible();
  await page.getByRole("checkbox", { name: /I confirm the zero-proceeds exit/ }).check();
  await press(page, "Save trade");
  await expect(page.getByText("Trade saved in this tab")).toBeVisible();
});

test("small wins and losses keep their sign in the journal even when displayed rounded", async ({ page }) => {
  await visit(page);
  await guest(page);
  for (const [name, sold, expected] of [["TINYWIN", "1.001", "Win"], ["TINYLOSS", "0.999", "Loss"]]) {
    await press(page, "New Trade");
    await page.getByLabel("Solana Contract Address").fill(name);
    await page.getByLabel("Bought (SOL)").fill("1");
    const received = page.getByLabel("Sold (SOL)");
    await received.fill(sold);
    await received.hover();
    await page.mouse.wheel(0, 100);
    await expect(received).toHaveValue(sold);
    await expect(page.getByLabel("Net P&L (SOL)")).toHaveValue(expected === "Win" ? "0.001" : "-0.001");
    await expect(button(page, expected)).toHaveAttribute("aria-pressed", "true");
    await press(page, "Save trade");
    await expect(page.getByRole("dialog", { name: "Log New Trade" })).toHaveCount(0);
    await press(page, "Trades");
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await expect(button(page, expected + " (1)")).toBeVisible();
  }
});

test("revising a multi-exit fill invalidates closure and recalculates both currencies", async ({ page }) => {
  await visit(page);
  await guest(page);
  await press(page, "New Trade");
  await page.getByLabel("Solana Contract Address").fill("SPLIT");
  await page.getByText("Partial entries & exits", { exact: true }).click();
  for (const side of ["Entry", "Entry", "Exit", "Exit"]) await press(page, side);
  for (const [index, amount] of ["30", "70", "60", "41"].entries()) {
    await page.getByLabel(`Fill ${index + 1} amount`).fill(amount);
    await page.getByLabel(`Fill ${index + 1} fee`).fill("0.005");
  }
  await expect(page.getByLabel("Net P&L (SOL)")).toHaveValue("0.98");
  await page.getByLabel("Trade quote currency").selectOption("USD");
  await expect(page.getByLabel("Net P&L (USD)")).toHaveValue("-1");
  const remaining = page.getByLabel("Remaining position (%)");
  await remaining.fill("0");
  await page.getByLabel("Fill 4 amount").fill("42");
  await expect(remaining).toHaveValue("");
  await expect(page.getByLabel("Net P&L (USD)")).toHaveValue("0");
  await press(page, "Save trade");
  await expect(page.getByText("Check the position")).toBeVisible();
  await remaining.fill("0");
  await press(page, "Save trade");
  await expect(page.getByText("Trade saved in this tab")).toBeVisible();
});

test("Escape inside the embedded terms returns to the intact sign-up form", async ({ page }) => {
  await visit(page);
  await press(page, "Sign up");
  const email = page.getByLabel("Email address", { exact: true });
  await email.fill("demo@example.com");
  await page.getByRole("dialog").getByRole("button", { name: "Terms", exact: true }).click();
  const terms = page.getByRole("dialog", { name: "Terms of Use" });
  await expect(terms).toBeVisible();
  await terms.frameLocator("iframe").locator("main").click();
  await page.keyboard.press("Escape");
  await expect(terms).toHaveCount(0);
  await expect(email).toHaveValue("demo@example.com");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Escape works as soon as the legal text is readable, even before iframe load", async ({ page }) => {
  let finish!: () => void;
  const delayed = new Promise<void>((resolve) => { finish = resolve; });
  await page.route("**/terms?embedded=1", route => route.fulfill({
    contentType: "text/html",
    body: '<main tabindex="0">Terms</main><img alt="" src="/slow-terms-image">',
  }));
  await page.route("**/slow-terms-image", async route => {
    await delayed;
    await route.abort().catch(() => undefined);
  });
  try {
    await visit(page);
    await press(page, "Sign up");
    await page.getByRole("dialog").getByRole("button", { name: "Terms", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Terms of Use" });
    const text = dialog.frameLocator("iframe").locator("main");
    await text.click({ noWaitAfter: true });
    expect(await text.evaluate(el => el.ownerDocument.readyState)).not.toBe("complete");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel("Email address", { exact: true })).toBeVisible();
  } finally {
    finish();
  }
});

test("simple trades deduct fees once and preserve an explicit net amount", async ({ page }) => {
  await visit(page);
  await guest(page);
  await press(page, "New Trade");
  await page.getByLabel("Solana Contract Address").fill("FEES");
  await page.getByLabel("Bought (SOL)").fill("1");
  await page.getByLabel("Sold (SOL)").fill("1.01");
  await page.getByText("Expert / Advanced Fields", { exact: true }).click();
  const fees = page.getByLabel("Priority fees (SOL)");
  await fees.fill("0.02");
  await expect(page.getByLabel("Net P&L (SOL)")).toHaveValue("-0.01");
  await expect(button(page, "Loss")).toHaveAttribute("aria-pressed", "true");
  await fees.fill("0.01");
  await expect(page.getByLabel("Net P&L (SOL)")).toHaveValue("0");
  await page.getByLabel("Trade quote currency").selectOption("USD");
  await expect(page.getByLabel("Bought (USD)")).toHaveValue("1");
  await expect(page.getByLabel("Sold (USD)")).toHaveValue("1.01");
  const net = page.getByLabel("Net P&L (USD)");
  await expect(net).toHaveValue("-0.99");
  await net.fill("0.51");
  await fees.fill("0.03");
  await expect(net).toHaveValue("0.51");
  await expect(button(page, "Win")).toHaveAttribute("aria-pressed", "true");
  await press(page, "Save trade");
  await expect(page.getByText("Trade saved in this tab")).toBeVisible();
});

test("currency follows the dashboard calendar and analytics after a refresh", async ({ page }) => {
  await visit(page);
  await press(page, "Close");
  const calendarUsd = page.locator('[data-tour="monthly-calendar"]').getByRole("button", { name: "USD ($)", exact: true });
  await calendarUsd.click();
  await expect(calendarUsd).toHaveAttribute("aria-pressed", "true");
  await press(page, "Analytics");
  const units = page.getByRole("group", { name: "Statistics currency" });
  await expect(units.getByRole("button", { name: "USD ($)" })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await page.locator('[data-access-choice-hydrated="true"]').waitFor();
  await press(page, "Close");
  await expect(calendarUsd).toHaveAttribute("aria-pressed", "true");
  await press(page, "Analytics");
  await units.getByRole("button", { name: "SOL", exact: true }).click();
  await page.locator('[data-tour="nav-dashboard"]:visible').click();
  await expect(calendarUsd).toHaveAttribute("aria-pressed", "false");
});

test("guest edits replace one temporary trade without changing demos or writing to an account", async ({ page }) => {
  const accountRequests: string[] = [];
  await page.route(/supabase\.co\/rest\/v1\/|firestore\.googleapis\.com\/|\/api\/account\//, route => {
    accountRequests.push(new URL(route.request().url()).hostname);
    return route.abort();
  });
  await visit(page);
  await guest(page);
  await press(page, "New Trade");
  await page.getByLabel("Solana Contract Address").fill("GUESTEDIT");
  await page.getByLabel("Bought (SOL)").fill("1");
  await page.getByLabel("Sold (SOL)").fill("1.01");
  await page.getByText("Expert / Advanced Fields", { exact: true }).click();
  await page.getByLabel("Priority fees (SOL)").fill("0.02");
  await press(page, "Save trade");
  await page.getByRole("button", { name: /GUESTEDIT.*Missing:/ }).click();
  await expect(button(page, "Delete Trade")).toHaveCount(0);
  await press(page, "Edit Trade");
  const net = page.getByLabel("Net P&L (SOL)");
  await expect(net).toHaveValue("-0.01");
  await page.getByLabel("Priority fees (SOL)").fill("0.005");
  await expect(net).toHaveValue("0.005");
  await press(page, "Save changes");
  await expect(page.getByText("Trade updated in this tab")).toBeVisible();

  await press(page, "Trades");
  await expect(button(page, "Edit trade")).toHaveCount(1);
  await press(page, "Edit trade");
  await expect(net).toHaveValue("0.005");
  await page.getByLabel("Sold (SOL)").fill("2");
  await press(page, "Cancel");
  await page.getByTitle("Table View").click();
  await press(page, "Edit trade");
  await expect(net).toHaveValue("0.005");
  await page.getByLabel("Sold (SOL)").fill("1");
  await press(page, "Save changes");
  await expect(button(page, "Loss (1)")).toBeVisible();
  await expect(button(page, "Edit trade")).toHaveCount(1);
  await page.locator('[data-tour="nav-dashboard"]:visible').click();
  await press(page, "Preview demo data");
  await press(page, "Trades");
  await expect(page.getByRole("heading", { name: "GUESTEDIT" })).toHaveCount(0);
  await expect(button(page, "Edit trade")).toHaveCount(0);
  await press(page, "Show my guest trades");
  await press(page, "Edit trade");
  await expect(net).toHaveValue("-0.005");
  await press(page, "Cancel");
  expect(accountRequests).toEqual([]);
});
