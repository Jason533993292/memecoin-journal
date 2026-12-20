import { cryptoBook } from "./fixtures/cryptoBook";
import { expect, test, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  button,
  click,
  connect,
  enter,
  fill,
  login,
  memory,
  save,
  switchToInvesting,
} from "./fixtures/investing";
import { emptyInvestingBook } from "../src/lib/investing";

test.skip(
  process.env.NEXT_PUBLIC_DATA_BACKEND !== "supabase",
  "Build with the synthetic Supabase configuration documented in docs/crypto-investing.md.",
);

test("owner can plan, partially exit, close, review and refresh a swing", async ({ page, baseURL }) => {
  const store = await enter(page, baseURL);
  await click(page, "Strategies");
  await click(page, "New strategy");
  await page.getByLabel("Starting template").selectOption("0");
  await save(page);
  await click(page, "Use strategy");
  await fill(page, {
    asset: "eth",
    network: "Ethereum",
    quantity: "2",
    entry: "100",
    target: "115",
    stop: "95",
    rationale: "Synthetic retest",
  });
  await page.getByRole("checkbox").first().check();
  await expect(page.getByText("Planned risk $10.00")).toBeVisible();
  await save(page);
  await click(page, "Swings");
  await click(page, "Log entry");
  await fill(page, { quantity: "2", priceUsd: "100", feeUsd: "2" });
  await save(page);
  await expect(button(page, "Edit plan")).toHaveCount(0);
  await click(page, "Log exit");
  await fill(page, { quantity: "1", priceUsd: "110", feeUsd: "1" });
  await save(page);
  await expect(page.getByText("Partial exit", { exact: true })).toBeVisible();
  await expect(page.getByText("+$8.00", { exact: true })).toBeVisible();
  await click(page, "Log exit");
  await expect(page.locator('input[name="quantity"]')).toHaveValue("1");
  await fill(page, { priceUsd: "115", feeUsd: "1" });
  await save(page);
  await click(page, "Review swing");
  await fill(page, { exitReason: "Hit target", lesson: "Synthetic review" });
  await page.getByLabel("Would you take this trade again?").selectOption("yes");
  await save(page);
  await page.reload();
  await click(page, "Performance");
  await expect(page.locator("dd").filter({ hasText: "+$21.00" })).toBeVisible();
  await expect(page.getByText("2.10R", { exact: true })).toBeVisible();
  await expect(page.getByText("Synthetic review")).toBeVisible();
  expect(store.writes).toBe(6);
  expect(store.book.transactions).toHaveLength(3);
  await click(page, "Inspect plan");
  await expect(page.getByText("Synthetic retest", { exact: false })).toBeVisible();
  await click(page, "Memecoin Journal");
  await expect(button(page, "New Trade")).toBeVisible();
});

for (const role of ["unverified", "other"]) {
  test(
    "workspace stays unavailable to " + role + " users even with a stored preference",
    async ({ page, baseURL }) => {
      const { email, store } = await connect(page, baseURL, memory(), "modern-platform", role);
      await login(page, email);
      await expect(page.getByLabel("Journal workspace")).toHaveCount(0);
      await expect(button(page, "Open crypto investing")).toHaveCount(0);
      await expect(page.locator(".crypto-book")).toHaveCount(0);
      expect(store.reads).toBe(0);
    },
  );
}

for (const theme of ["modern-platform", "premium-journal", "default", "graphite", "ocean", "terminal"]) {
  test("crypto workspace theme " + theme, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const store = memory(cryptoBook());
    await enter(page, baseURL, store, theme);
    const overflow = async () =>
      expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
        .toBeLessThanOrEqual(1);
    await overflow();
    await expect
      .poll(() => page.locator("html").getAttribute("data-theme-preview"))
      .toBe(theme === "default" ? null : theme);
    await expect(page.locator(".cj-top")).toBeVisible();
    const axe = async (selector: string) => {
      const result = await new AxeBuilder({ page }).include(selector).analyze();
      expect(
        result.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map((v) => [v.id, v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary])]),
      ).toEqual([]);
    };
    await axe(".crypto-book");
    await click(page, "Plan swing");
    await axe(".cj-dialog");
    await page.keyboard.press("Escape");
    for (const section of ["Swings", "Strategies", "Transactions", "Recurring", "Theses", "Performance"]) {
      await click(page, section);
      await overflow();
      await axe(".crypto-book");
    }
    await click(page, "Overview");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator(".cj-top")).toHaveCSS("animation-name", "none");
    await page.setViewportSize({ width: 375, height: 740 });
    for (const label of [
      "Overview",
      "Swings",
      "Strategies",
      "Transactions",
      "Recurring",
      "Theses",
      "Performance",
    ]) {
      await click(page, label);
      await overflow();
    }
    await click(page, "Tutorial");
    await checkSpotlight(page.getByRole("dialog"), "basis");
    await axe(".cj-guide");
    await click(page, "Close panel");
  });
}

test("failed loads and writes preserve input and a saved spot holding survives editing and a reload", async ({
  page,
  baseURL,
}) => {
  const store = memory();
  store.failLoad = true;
  const { email } = await connect(page, baseURL, store);
  await login(page, email);
  await switchToInvesting(page);
  await expect(page.locator(".crypto-book").getByRole("alert")).toContainText("Could not load");
  await expect(button(page, "Log spot trade")).toHaveCount(0);
  store.failLoad = false;
  await click(page, "Retry");
  await click(page, "Log spot trade");
  await fill(page, {
    asset: "eth",
    network: "Ethereum",
    date: "2024-02-28",
    quantity: "2",
    priceUsd: "100",
    feeUsd: "2",
    note: "first",
  });
  const qty = page.locator("dialog input[name=quantity]");
  await qty.hover();
  await page.mouse.wheel(0, -140);
  await expect(qty).toHaveValue("2");
  await expect(page.getByRole("dialog")).toContainText("$202.00");
  store.failNext = true;
  await click(page, "Save");
  await expect(page.locator(".crypto-book").getByRole("alert")).toContainText("Save unavailable");
  await expect(qty).toHaveValue("2");
  expect(store.writes).toBe(0);
  await save(page);
  await expect(page.locator(".cj-balance")).toContainText("$202.00");
  await click(page, "Transactions");
  await click(page, "Edit");
  await expect(qty).toHaveValue("2");
  await fill(page, { quantity: "1,5", note: "changed" });
  await save(page);
  await page.reload();
  await expect(page.locator(".cj-balance")).toContainText("$152.00");
  await click(page, "Add price");
  await fill(page, { date: "2024-02-28", priceUsd: "110" });
  await save(page);
  await expect(page.locator(".cj-hero")).toContainText("+$13.00");
  await click(page, "Sell");
  await fill(page, { quantity: "2", feeUsd: "1", priceUsd: "120", date: "2024-02-29" });
  await click(page, "Save");
  await expect(page.locator(".crypto-book").getByRole("alert")).toContainText("exceeds recorded holdings");
  await fill(page, { quantity: "0.75" });
  await expect(page.getByRole("dialog")).toContainText("Estimated realized result +$13.00");
  await save(page);
  await expect(page.locator(".cj-hero")).toContainText("+$13.00");
  await expect(page.locator(".cj-position")).toContainText("outdated");
  await click(page, "Update price");
  await expect(page.locator("dialog input[name=priceUsd]")).toHaveValue("");
  await fill(page, { priceUsd: "130" });
  await save(page);
  await expect(page.locator(".cj-hero")).toContainText("+$21.50");
  await click(page, "Remove price");
  await click(page, "Remove");
  await expect(page.locator(".cj-hero")).toContainText("—");
  await click(page, "Transactions");
  await page.getByLabel("Search transactions").fill("changed");
  await expect(page.locator(".cj-fill")).toHaveCount(1);
  await click(page, "Delete ETH buy");
  await click(page, "Remove");
  await expect(page.locator(".crypto-book").getByRole("alert")).toContainText("exceeds");
  await click(page, "Cancel");
  expect(store.book.transactions).toHaveLength(2);
  await page.getByLabel("Search transactions").clear();
  await click(page, "Delete ETH sell");
  await click(page, "Remove");
  await expect(page.locator(".cj-fill")).toHaveCount(1);
  await click(page, "Overview");
  await expect(page.locator(".cj-balance")).toContainText("$152.00");
});

test("a stale second tab can export its draft, then reload without replacing the first save", async ({
  page,
  context,
  baseURL,
}) => {
  const store = await enter(page, baseURL);
  const two = await context.newPage();
  await connect(two, baseURL, store);
  await two.goto("/");
  await expect(two.getByRole("heading", { name: "Portfolio overview" })).toBeVisible();
  for (const [tab, asset] of [
    [page, "BTC"],
    [two, "ETH"],
  ] as const) {
    await click(tab, "Log spot trade");
    await fill(tab, { asset, network: asset, quantity: "1", priceUsd: "45" });
  }
  await save(page);
  await click(two, "Save");
  await expect(two.locator(".crypto-book").getByRole("alert")).toContainText("another tab");
  await expect(button(two, "Save")).toBeDisabled();
  const file = two.waitForEvent("download");
  await click(two, "Export unsaved version");
  expect((await file).suggestedFilename()).toContain("unsaved");
  two.once("dialog", (d) => d.accept());
  await click(two, "Reload latest");
  await expect(two.getByRole("dialog")).toHaveCount(0);
  await expect(two.locator(".cj-position")).toContainText("BTC");
  await expect(two.locator(".cj-position")).not.toContainText("ETH");
  expect(store.writes).toBe(1);
  await two.close();
});

test("reminders change only after a confirmed purchase, including retry and pause", async ({
  page,
  baseURL,
}) => {
  const store = await enter(page, baseURL);
  await click(page, "Recurring");
  await click(page, "New reminder");
  await fill(page, {
    asset: "btc",
    network: "Bitcoin",
    nextDate: "2024-02-28",
    everyDays: "1",
    budgetUsd: "100",
  });
  await save(page);
  await click(page, "Pause");
  await expect(button(page, "Resume")).toBeVisible();
  await expect(button(page, "Record completed purchase")).toHaveCount(0);
  await click(page, "Edit");
  await fill(page, { budgetUsd: "102" });
  await save(page);
  await expect(button(page, "Resume")).toBeVisible();
  await click(page, "Resume");
  await expect(button(page, "Pause")).toBeVisible();
  await click(page, "Overview");
  await page.locator(".cj-task").filter({ hasText: "Record $102.00" }).click();
  await expect(page.locator("select[name=side] option")).toHaveCount(1);
  await fill(page, { quantity: "1", priceUsd: "100", feeUsd: "2", date: "2024-02-28" });
  store.failNext = true;
  await click(page, "Save");
  await expect(page.locator(".crypto-book").getByRole("alert")).toBeVisible();
  expect(store.book.plans[0].nextDate).toBe("2024-02-28");
  expect(store.book.transactions).toHaveLength(0);
  await save(page);
  expect(store.book.plans[0].nextDate).toBe("2024-02-29");
  expect(store.book.transactions).toHaveLength(1);
  await click(page, "Recurring");
  await click(page, "Delete BTC reminder");
  await click(page, "Remove");
  await expect(page.getByText("No scheduled purchases")).toBeVisible();
  expect(store.book.transactions).toHaveLength(1);
});

test("an investment thesis becomes a separate plan with explicit sizing and editable levels", async ({
  page,
  baseURL,
}) => {
  const store = await enter(page, baseURL);
  await click(page, "Theses");
  await click(page, "New thesis");
  await fill(page, {
    asset: "BTC",
    network: "bitcoin",
    horizon: "6 months",
    reasoning: "Initial thesis",
    risks: "Test volatility",
    invalidation: "Trend broke",
  });
  await save(page);
  await click(page, "Overview");
  await page.locator(".cj-task").filter({ hasText: "Revisit thesis" }).click();
  await fill(page, { reasoning: "Updated reasoning" });
  await save(page);
  await click(page, "Theses");
  await click(page, "Plan swing");
  await expect(page.locator("textarea[name=rationale]")).toHaveValue("Updated reasoning");
  await expect(page.locator("input[name=exitRule]")).toHaveValue("Trend broke");
  await fill(page, { setup: "Pullback", timeframe: "Daily", entry: "100", stop: "95", target: "115" });
  await page.getByText("Size from a risk amount").click();
  await expect(page.getByRole("dialog").locator("header")).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("dialog").locator("footer")).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("dialog")).toHaveJSProperty("scrollTop", 0);
  await fill(page, { budget: "10" });
  await expect(page.locator("input[name=quantity]")).toHaveValue("");
  await click(page, "Use quantity");
  await expect(page.locator("input[name=quantity]")).toHaveValue("2");
  await expect(page.getByText("Planned risk $10.00")).toBeVisible();
  await save(page);
  await expect(page.getByRole("heading", { name: "Swings" })).toBeVisible();
  await click(page, "Edit plan");
  await fill(page, { stop: "105" });
  await click(page, "Save");
  await expect(page.locator(".crypto-book").getByRole("alert")).toContainText("below entry");
  await fill(page, { stop: "90" });
  await save(page);
  expect(store.book.swings?.[0].stop).toBe(90);
  expect(store.book.theses[0].reasoning).toBe("Updated reasoning");
  expect(store.book.transactions).toHaveLength(0);
  await click(page, "Delete BTC plan");
  await click(page, "Remove");
  await expect(page.getByText("Plan the trade before the first fill")).toBeVisible();
  await click(page, "Theses");
  await click(page, "Delete BTC thesis");
  await click(page, "Remove");
  await expect(page.getByText("What would change your mind?")).toBeVisible();
});

const guideTargets = [
  "basis",
  "rules",
  "plan",
  "levels",
  "entry",
  "exit",
  "sale",
  "review",
  "results",
  "reminder",
  "thesis",
  "spot",
  "price",
  "queue",
  "export",
];

async function checkSpotlight(panel: Locator, id: string) {
  await expect
    .poll(
      () =>
        panel.evaluate((dialog, target) => {
          const area = (selector: string) => dialog.querySelector(selector)?.getBoundingClientRect();
          const card = area(".cj-guide-panel");
          const ring = area(".cj-highlight");
          const item = area('[data-cj-guide="' + target + '"]');
          const body = dialog.querySelector(".cj-guide-body");
          if (!ring || !card || !item || !item.width || !body) return "missing";
          if (body.clientHeight < 70) return "no room for instructions";
          for (const part of dialog.querySelectorAll(
            ".cj-guide-panel, .cj-guide-panel header, .cj-guide-panel footer, .cj-guide-panel button",
          )) {
            if (part.scrollWidth > part.clientWidth + 1 || part.scrollHeight > part.clientHeight + 1)
              return "clipped controls";
          }
          for (const rect of [ring, card]) {
            if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1)
              return "outside viewport";
          }
          if (
            card.left < ring.right &&
            card.right > ring.left &&
            card.top < ring.bottom &&
            card.bottom > ring.top
          )
            return "panel covers highlight";
          if (
            ring.left > item.left ||
            ring.top > item.top ||
            ring.right < item.right ||
            ring.bottom < item.bottom
          )
            return "off target";
          if (Math.abs(ring.width - item.width - 12) > 2 || Math.abs(ring.height - item.height - 12) > 2)
            return "incorrect size";
          if (Math.abs(item.top - ring.top - 6) > 1 || Math.abs(item.left - ring.left - 6) > 1)
            return "uneven padding";
          return "aligned";
        }, id),
      { message: "Highlight " + id },
    )
    .toBe("aligned");
}

test("opening the theme menu keeps the header stable and every option reachable on a short screen", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 520, height: 320 });
  await enter(page, baseURL);
  const header = page.locator(".cj-header");
  const height = () => header.evaluate((node) => node.getBoundingClientRect().height);
  const initial = await height();
  await header.locator(".theme-preview-control summary").click();
  expect(await height()).toBe(initial);
  const menu = header.locator(".theme-preview-options");
  await expect(menu).toBeInViewport({ ratio: 1 });
  await menu.locator('[data-theme-option="default"]').click();
  await expect(menu).toBeHidden();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme-preview");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("moving tutorial follows rapid direction changes and preserves the previous view", async ({
  page,
  baseURL,
}) => {
  const store = await enter(page, baseURL, memory(cryptoBook()));
  const initial = JSON.stringify(store.book);
  await click(page, "Transactions");
  const search = page.getByLabel("Search transactions");
  await search.fill("BTC");
  await click(page, "Tutorial");
  const dialog = page.getByRole("dialog", { name: "Crypto tutorial" });
  await expect(dialog.locator(".cj-guide-surface")).toHaveAttribute("inert", "");
  await expect(dialog.locator(".cj-highlight")).not.toHaveCSS("transition-duration", "0s");
  await expect(dialog.locator(".cj-view")).toHaveCSS("animation-name", "none");
  await checkSpotlight(dialog, "basis");
  await dialog.locator(".cj-highlight").click();
  await expect(dialog).toContainText("2 of 15");
  for (const key of ["l", "ArrowRight", "l", "l", "l", "k", "ArrowLeft", "n"]) await page.keyboard.press(key);
  await checkSpotlight(dialog, "entry");
  await page.setViewportSize({ width: 568, height: 320 });
  await checkSpotlight(dialog, "entry");
  await page.keyboard.press("l");
  await page.keyboard.press("l");
  await click(page, "$8");
  await checkSpotlight(dialog, "sale");
  await page.keyboard.press("ArrowRight");
  await checkSpotlight(dialog, "review");
  await expect(dialog.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("ArrowLeft");
  await checkSpotlight(dialog, "sale");
  await expect(button(page, "$8")).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 320, height: 568 });
  await checkSpotlight(dialog, "sale");
  await page.keyboard.press("Tab");
  await expect(dialog.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(search).toHaveValue("BTC");
  await expect(button(page, "Tutorial")).toBeFocused();
  await click(page, "Tutorial");
  await checkSpotlight(dialog, "basis");
  await click(page, "Skip tutorial");
  await expect(dialog).toHaveCount(0);
  await expect(search).toHaveValue("BTC");
  expect(JSON.stringify(store.book)).toBe(initial);
  expect(store.writes).toBe(0);
});

test("tutorial, keyboard, privacy choices and terms are in-app and never write records", async ({
  page,
  baseURL,
}) => {
  const store = await enter(page, baseURL);
  const originally = page.url();
  await page.keyboard.press("?");
  const panel = page.getByRole("dialog");
  await expect(panel).toHaveAccessibleName("Crypto tutorial");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(panel.locator(".cj-highlight")).toHaveCSS("transition-duration", "0s");
  for (const [index, target] of guideTargets.entries()) {
    await expect(panel.locator(".cj-guide-count")).toContainText(`${index + 1} of 15`);
    if (target === "sale") {
      await expect(panel.locator('[data-cj-guide="sale"]')).toContainText("$109.00 proceeds");
      await click(page, "$9");
      await expect(panel).toContainText("Account for both fees");
      await click(page, "$8");
      await expect(panel).toContainText("Correct.");
    }
    if (target === "results") {
      await expect(panel.locator('[data-cj-guide="results"]')).toContainText("+$21.00");
      await expect(panel.locator('[data-cj-guide="results"]')).toContainText("2.10R");
      await click(page, "Back");
      await checkSpotlight(panel, "review");
      await click(page, "Continue");
    }
    await checkSpotlight(panel, target);
    await click(page, target === "export" ? "Finish" : "Continue");
  }
  await expect(page.getByRole("heading", { name: "Portfolio overview" })).toBeVisible();
  await expect(page.getByText("NOVA", { exact: true })).toHaveCount(0);
  await expect(panel).toHaveCount(0);
  await click(page, "Tutorial");
  await click(page, "Continue");
  await click(page, "Open Strategies");
  await expect(page.getByRole("heading", { name: "Strategies" })).toBeVisible();
  await page.keyboard.press("n");
  await expect(panel).toHaveAccessibleName("New strategy");
  await fill(page, { name: "non-final" });
  await page.keyboard.press("n");
  await expect(page.locator("dialog input[name=name]")).toHaveValue("non-finaln");
  page.once("dialog", (d) => d.dismiss());
  await page.keyboard.press("Escape");
  await expect(panel).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".cj-footer").getByRole("button", { name: "Privacy choices" })).toBeVisible();
  await click(page, "Privacy choices");
  await expect(page.getByRole("complementary", { name: "Optional visitor analytics choice" })).toBeVisible();
  await click(page, "No thanks");
  await click(page, "Privacy policy");
  await expect(panel).toHaveAccessibleName("Investing privacy policy");
  await expect(panel).toContainText("Supabase");
  await page.mouse.click(4, 4);
  await expect(panel).toHaveCount(0);
  await click(page, "Terms of service");
  await expect(panel).toHaveAccessibleName("Investing terms of service");
  await expect(panel).toContainText("manual journal");
  await click(page, "Read full Terms of Use");
  await expect(page.frameLocator("iframe").getByRole("heading", { level: 1 })).toBeVisible();
  await click(page, "View Privacy");
  await expect(page.frameLocator("iframe").getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  expect(page.url()).toBe(originally);
  expect(store.writes).toBe(0);
});

test("data control validates files and confirmation, clears only on request, and restores a real export", async ({
  page,
  baseURL,
}) => {
  const original = {
    ...emptyInvestingBook(),
    transactions: [
      {
        id: "buy",
        asset: "BTC",
        network: "bitcoin",
        side: "buy" as const,
        date: "2024-01-03",
        priceUsd: 103000,
        quantity: 0.1,
        feeUsd: 4,
        note: "Synthetic",
      },
    ],
  };
  const store = await enter(page, baseURL, memory(original));
  await click(page, "Data & export");
  const download = page.waitForEvent("download");
  await click(page, "Export investing records");
  const file = await download;
  const path = await file.path();
  expect(file.suggestedFilename()).toContain("crypto-investing-");
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.getByRole("dialog")).toContainText("Choose a v1 or v2");
  const future = { ...original, transactions: [{ ...original.transactions[0], date: "9999-12-01" }] };
  await page.locator("input[type=file]").setInputFiles({
    name: "future.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 2, book: future })),
  });
  await expect(page.getByRole("dialog")).toContainText("dated in the future");
  expect(store.writes).toBe(0);
  await expect(button(page, "Replace investing records")).toHaveCount(0);
  await click(page, "Clear investing data…");
  await fill(page, { confirm: "clear" });
  await click(page, "Clear investing records");
  await expect(page.getByRole("dialog")).toContainText("Type CLEAR to remove");
  expect(store.writes).toBe(0);
  await fill(page, { confirm: "CLEAR" });
  await click(page, "Clear investing records");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(store.book).toEqual(emptyInvestingBook());
  await click(page, "Data & export");
  await page.locator("input[type=file]").setInputFiles(path);
  await expect(page.getByRole("dialog")).toContainText("Replace this workspace");
  await fill(page, { confirm: "REPLACE" });
  await click(page, "Replace investing records");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(store.book).toEqual(original);
  await page.reload();
  await expect(page.locator(".cj-balance")).toContainText("$10,304.00");
  await click(page, "Data & export");
  await page.locator("input[type=file]").setInputFiles({
    name: "original.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, book: original })),
  });
  await expect(page.getByRole("dialog")).toContainText("Replace this workspace");
  await click(page, "Close");
  expect(store.writes).toBe(2);
});

test("a strategy snapshot survives renaming, a fractional swing closes exactly and reviews lock corrections", async ({
  page,
  baseURL,
}) => {
  const store = await enter(page, baseURL);
  await click(page, "Strategies");
  await click(page, "New strategy");
  await page.getByLabel("Starting template").selectOption("1");
  await save(page);
  await click(page, "Use strategy");
  await fill(page, {
    asset: "ETH",
    network: "Ethereum",
    quantity: "1",
    entry: "100",
    target: "115",
    stop: "95",
    rationale: "Thesis",
  });
  await save(page);
  await click(page, "Strategies");
  await click(page, "Edit");
  await fill(page, { name: "Renamed", rules: "A different rule" });
  await save(page);
  await expect(button(page, "Delete Renamed")).toHaveCount(0);
  await click(page, "Swings");
  await click(page, "Edit plan");
  await expect(page.getByRole("checkbox")).toHaveCount(3);
  await expect(page.locator("input[name=setup]")).toHaveValue("Trend pullback");
  await click(page, "Cancel");
  await click(page, "Log entry");
  await fill(page, { quantity: "1", priceUsd: "100" });
  await save(page);
  await click(page, "Add buy");
  await fill(page, { quantity: "0.000000000000000001", priceUsd: "100" });
  await save(page);
  await page.locator("summary").filter({ hasText: "Plan & fills" }).click();
  await click(page, "Change review date");
  await fill(page, { reviewDate: "2030-01-01" });
  await save(page);
  await click(page, "Log exit");
  await expect(page.locator("input[name=quantity]")).toHaveValue("1.000000000000000001");
  await fill(page, { priceUsd: "90" });
  await save(page);
  await click(page, "Overview");
  await page.locator(".cj-task").filter({ hasText: "Review closed swing" }).click();
  await fill(page, { exitReason: "Stopped", lesson: "Test" });
  await page.getByLabel("Would you take this trade again?").selectOption("no");
  await save(page);
  expect(store.book.swings?.[0].review?.wouldRepeat).toBe("no");
  await click(page, "Transactions");
  await expect(button(page, "Edit")).toHaveCount(0);
  await expect(page.getByText("Reviewed · Locked")).toHaveCount(3);
  await click(page, "Swings");
  await click(page, "Edit review");
  await fill(page, { lesson: "New note" });
  await save(page);
  await expect(page.getByText("Lesson · New note")).toBeVisible();
  await click(page, "Remove review");
  await click(page, "Remove");
  await expect(button(page, "Review swing")).toBeVisible();
  await click(page, "Transactions");
  await click(page, "Delete ETH sell");
  await click(page, "Remove");
  await click(page, "Overview");
  await expect(page.locator(".cj-position")).toContainText("1.000000000000000001 held");
});

test("performance groups full closes only and the chart, date order and filters lead to the right plan", async ({
  page,
  baseURL,
}) => {
  const store = await enter(page, baseURL, memory(cryptoBook()));
  await click(page, "Performance");
  const stats = page.locator(".cj-wide");
  await expect(stats).toContainText("5 of 8");
  await expect(stats).toContainText("+$820.00");
  await expect(page.locator(".cj-compare")).toHaveCount(2);
  await expect(page.getByRole("img", { name: /Cumulative closed/ })).toBeVisible();
  await click(page, "Previous swing");
  await expect(button(page, "View ETH swing")).toBeVisible();
  await click(page, "Next swing");
  await expect(button(page, "View BTC swing")).toBeVisible();
  const slider = page.getByRole("slider", { name: "Inspect closed swing" });
  await slider.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", /ETH · \+\$398.00 cumulative/);
  await page.getByLabel("Filter performance by strategy").selectOption("retest");
  await expect(stats).toContainText("3 of 4");
  await expect(stats).toContainText("+$682.00");
  await expect(page.locator(".cj-compare")).toHaveCount(0);
  await click(page, "View ETH swing");
  await expect(page.locator("article").first()).toContainText("ETH · Breakout retest");
  await expect(page.locator("article").first().locator("details[open]")).toBeVisible();
  await click(page, "Open");
  await expect(page.locator(".cj-panel")).toHaveCount(1);
  await expect(page.locator(".cj-panel")).toContainText("SOL");
  await click(page, "Closed");
  await expect(page.locator(".cj-panel")).toHaveCount(8);
  await page.getByRole("searchbox").fill("btc");
  await expect(page.locator(".cj-panel")).toHaveCount(3);
  await click(page, "Transactions");
  await click(page, "Spot");
  await expect(page.locator(".cj-fill")).toHaveCount(3);
  await click(page, "Swing fills");
  await expect(page.locator(".cj-fill")).toHaveCount(17);
  expect(store.writes).toBe(0);
});

test("revoked access clears visible records even if a save was already open", async ({ page, baseURL }) => {
  const store = await enter(page, baseURL, memory(cryptoBook()));
  await click(page, "Log spot trade");
  await fill(page, { asset: "ETH", network: "Ethereum", quantity: "1", priceUsd: "100" });
  store.revoked = true;
  await click(page, "Save");
  await expect(page.locator("main [role=alert]")).toContainText("unavailable for this account");
  await expect(page.locator(".cj-position")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "Data & export")).toHaveCount(0);
  expect(store.writes).toBe(0);
  await click(page, "Sign out");
  await expect(page.locator(".crypto-book")).toHaveCount(0);
  await expect(page.locator('[data-access-choice-hydrated="true"]')).toBeVisible();
});

test("3D illustration responds to a mouse, respects reduced motion and can be ignored to start a plan", async ({
  page,
  baseURL,
}) => {
  const store = await enter(page, baseURL);
  await expect(page.locator(".cj-art")).toHaveAttribute("aria-hidden", "true");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.locator(".cj-art").hover({ position: { x: 12, y: 30 } });
  await expect
    .poll(() => page.locator(".cj-art").evaluate((el) => el.style.getPropertyValue("--tilt")))
    .toContain("deg");
  await button(page, "Tutorial").hover();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator(".cj-art").hover({ position: { x: 12, y: 30 } });
  await expect
    .poll(() => page.locator(".cj-art").evaluate((el) => el.style.getPropertyValue("--tilt")))
    .toBe("");
  await page.getByRole("button", { name: /^Choose a strategy/ }).click();
  await page.getByLabel("Starting template").selectOption("2");
  await save(page);
  await expect(page.getByRole("heading", { name: "Range reversal" })).toBeVisible();
  await click(page, "Delete Range reversal");
  await click(page, "Remove");
  await expect(page.getByRole("heading", { name: "Turn a setup into a repeatable checklist" })).toBeVisible();
  await click(page, "Overview");
  await page.getByRole("button", { name: /^Walk through a swing/ }).click();
  await click(page, "Close panel");
  expect(store.writes).toBe(2);
});

test("anonymous visits cannot read or save investing records", async ({ request, baseURL }) => {
  test.skip(
    !baseURL || !["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname),
    "Local fixture only.",
  );
  for (const method of ["GET", "PUT"]) {
    const response = await request.fetch("/api/investing", {
      method,
      ...(method === "PUT" ? { data: { schema: 2, book: emptyInvestingBook(), version: null } } : {}),
    });
    expect(response.status()).toBe(404);
    expect(response.headers()["cache-control"]).toContain("no-store");
    await expect(response.json()).resolves.toEqual({ error: "Not found." });
  }
});

test("switching from filtered trades remembers the chosen workspace without losing the filter", async ({
  page,
  baseURL,
}) => {
  const { email, store } = await connect(page, baseURL);
  await login(page, email);
  await click(page, "Trades");
  const wins = page.getByRole("button", { name: /^Win \(/ });
  await wins.click();
  await expect(page).toHaveURL(/#trades\?result=Win$/);
  await switchToInvesting(page);
  await expect(page.locator(".crypto-book")).toBeVisible();
  await page.reload();
  await expect(button(page, "Memecoin Journal")).toBeVisible();
  await click(page, "Memecoin Journal");
  await expect(page).toHaveURL(/#trades\?result=Win$/);
  await expect(wins).toHaveClass(/font-semibold/);
  expect(store.writes).toBe(0);
});

test("returning to Memecoin Journal never replays the original sign-in action", async ({ page, baseURL }) => {
  const { email, store } = await connect(page, baseURL);
  await page.goto("/");
  const welcome = page.locator('[data-access-choice-hydrated="true"]');
  await welcome.getByRole("button", { name: "No thanks" }).click();
  await welcome.getByRole("button", { name: "Close", exact: true }).click();
  await click(page, "New Trade");
  await page.getByRole("dialog").getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("synthetic-value");
  await click(page, "Sign In to Journal");
  await expect(page.getByLabel("Solana Contract Address")).toBeVisible();
  await click(page, "Close trade entry");
  await expect(page.getByLabel("Solana Contract Address")).toHaveCount(0);
  await click(page, "Wallets");
  await expect(button(page, "New Wallet")).toBeVisible();
  await switchToInvesting(page);
  await click(page, "Memecoin Journal");
  await expect(button(page, "New Wallet")).toBeVisible();
  await expect(page.getByLabel("Solana Contract Address")).toHaveCount(0);
  expect(store.writes).toBe(0);
});
