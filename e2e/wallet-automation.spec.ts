import { test, expect, type Page } from "@playwright/test";
import { click, connect, login } from "./fixtures/investing";
import type { WalletEventLike } from "../src/lib/walletPositions";

const uuid = (n: number) => "10000000-0000-4000-8000-" + n.toString().padStart(12, "0");
const alpha = uuid(1);
const beta = uuid(2);
const receipt = (id: number, side: "buy" | "sell", link = alpha): WalletEventLike => {
  const buy = side === "buy";
  return {
    id: uuid(20 + id),
    wallet_link_id: link,
    status: "needs_review",
    signature: "signature-" + id,
    block_time: new Date(1766000000000 + id * 60000).toISOString(),
    event_index: 0,
    direction: side,
    mint: "TestMint11111111111111111111111111111111111",
    token_change: buy ? 100 : -100,
    sol_change: buy ? -1.001005 : 1.059132608,
    fee_sol: buy ? 0.001005 : 0.000005,
    source: "rpc",
    wallet_links: { label: link === alpha ? "Primary" : "Other" },
    raw: {
      measuredQuote: true,
      slot: id,
      balanceBefore: buy ? 0 : 100,
      balanceAfter: buy ? 100 : 0,
      tipSol: buy ? 0.001 : 0,
      token: { name: "Practice Orbit", symbol: "ORBIT" },
    },
  };
};

async function signedIn(page: Page, baseURL: string | undefined) {
  const { email } = await connect(page, baseURL, undefined, "modern-platform", "other");
  const links = [
    { id: alpha, label: "Primary", address: "So11111111111111111111111111111111111111112" },
    { id: beta, label: "Other", address: "11111111111111111111111111111111" },
  ];
  const state = {
    syncs: [] as string[],
    saves: [] as Record<string, unknown>[],
    incomplete: false,
    failedSave: false,
    events: [receipt(1, "buy"), receipt(2, "sell"), receipt(3, "buy", beta), receipt(4, "sell", beta)],
  };
  await page.route(/\.supabase\.co\/rest\/v1\/trades(?:\?|$)/, (route) =>
    route.fulfill({ json: state.saves }),
  );
  await page.route("**/api/wallet-links", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 404,
          json: {
            error: "We couldn’t find this wallet or any activity on Solana. Check the public address.",
          },
        })
      : route.fulfill({ json: { links, events: state.events } }),
  );
  await page.route("**/api/wallet-sync", async (route) => {
    expect(route.request().headers().authorization).toBe("Bearer fixture");
    state.syncs.push(route.request().postDataJSON().linkId);
    await route.fulfill({
      json: {
        events: state.events,
        result: {
          checkedTransactions: 2,
          swapTransactions: 2,
          incomplete: state.incomplete,
          hasMore: false,
          incremental: true,
        },
      },
    });
  });
  await page.route("**/api/wallet-events", async (route) => {
    expect(route.request().method()).toBe("POST");
    const { row, ids } = route.request().postDataJSON();
    expect(row.user_id).toBe("investing-fixture-other");
    expect(ids).toEqual(row.extra.walletEventIds);
    if (state.failedSave)
      return route.fulfill({
        status: 503,
        json: { error: "We couldn’t confirm the save. Check Trades before retrying." },
      });
    state.saves.push(row);
    // Deliberately replay already-saved receipts. The client must not make a second POST.
    await route.fulfill({ json: { id: row.id } });
  });
  await login(page, email);
  await page.locator('[data-tour="nav-wallets"]:visible').click();
  const toggle = page.getByRole("checkbox", { name: "Auto-log closed trades for Primary" });
  await expect(toggle).toBeEnabled();
  const sync = page.getByRole("button", { name: "Sync wallet", exact: true }).first();
  return { state, toggle, sync };
}

test("review by default, auto-log by wallet, exact net, repeat sync and refresh", async ({
  page,
  baseURL,
}) => {
  const { state, toggle, sync } = await signedIn(page, baseURL);
  await expect(toggle).not.toBeChecked();
  await sync.click();
  await expect(sync).toBeEnabled();
  expect(state.saves).toHaveLength(0);
  await toggle.check();
  await expect.poll(() => state.saves.length).toBe(1);
  expect(state.saves[0]).toMatchObject({
    wallet: "Primary",
    bought_sol: 1,
    sold_sol: 1.059137608,
    pnl_sol: 0.058127608,
    setup_type: "Unclassified",
    extra: { walletSourceSignatures: ["signature-1", "signature-2"] },
  });
  expect(Number(state.saves[0].fees_sol)).toBeCloseTo(0.00101, 9);
  await expect(page.getByText("Trade auto-logged", { exact: true })).toBeVisible();
  await sync.click();
  await expect.poll(() => state.syncs.length).toBe(3);
  await expect(sync).toBeEnabled();
  await page.locator('[data-tour="nav-journal"]:visible').click();
  await expect(page.getByText("Practice Orbit", { exact: true }).first()).toBeVisible();
  await page.reload();
  await page.locator('[data-tour="nav-wallets"]:visible').click();
  await expect(toggle).toBeChecked();
  await expect.poll(() => state.syncs.length).toBeGreaterThan(3);
  await expect(sync).toBeEnabled();
  await toggle.uncheck();
  expect(new Set(state.syncs)).toEqual(new Set([alpha]));
  expect(state.saves).toHaveLength(1);
});

test("incomplete sync, uncertain payment, rejected save and successful retry", async ({ page, baseURL }) => {
  const { state, toggle, sync } = await signedIn(page, baseURL);
  state.incomplete = true;
  await toggle.check();
  await expect(page.getByText(/Some receipts are missing/)).toBeVisible();
  expect(state.saves).toHaveLength(0);
  state.incomplete = false;
  state.events[1].raw!.unknownOutgoing = [{ lamports: 1500, destination: "unclassified" }];
  await sync.click();
  await expect(page.getByText(/Check the unrecognized SOL payments/)).toBeVisible();
  expect(state.saves).toHaveLength(0);
  state.events[1].raw!.unknownOutgoing = [];
  state.failedSave = true;
  await sync.click();
  await expect(page.getByRole("alert").filter({ hasText: "Check Trades before retrying" })).toBeVisible();
  expect(state.saves).toHaveLength(0);
  state.failedSave = false;
  await sync.click();
  await expect.poll(() => state.saves.length).toBe(1);
});

test("wallet not found uses a legible, dismissible bottom-right alert", async ({ page, baseURL }) => {
  await signedIn(page, baseURL);
  await page.getByLabel("Public Solana address to link").fill("11111111111111111111111111111111");
  await click(page, "Link wallet");
  const alert = page.getByRole("alert").filter({ hasText: "Wallet not found" });
  await expect(alert).toContainText("Check the public address");
  const box = await alert.boundingBox();
  const view = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(view.width - box!.x - box!.width).toBeLessThan(30);
  expect(view.height - box!.y - box!.height).toBeLessThan(30);
  await alert.getByRole("button", { name: "Dismiss notification" }).click();
  await expect(alert).toHaveCount(0);
});

test("turning off auto-log during a sync prevents a pending write", async ({ page, baseURL }) => {
  const { toggle, sync, state } = await signedIn(page, baseURL);
  let resume!: () => void;
  const wait = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/api/wallet-sync", async (r) => {
    await wait;
    await r.fallback();
  });
  await toggle.check();
  await expect(sync).toBeDisabled();
  await toggle.uncheck();
  resume();
  await expect(sync).toBeEnabled();
  expect(state.syncs).toEqual([alpha]);
  expect(state.saves).toHaveLength(0);
});

test("a malformed token stays in review while a separate completed trade saves", async ({
  page,
  baseURL,
}) => {
  const { state, toggle, sync } = await signedIn(page, baseURL);
  const invalid = [receipt(5, "buy"), receipt(6, "sell")];
  for (const event of invalid) {
    event.raw!.token!.name = "x".repeat(130);
    event.mint = "SecondMint111111111111111111111111111111112";
  }
  state.events.push(...invalid);
  await toggle.check();
  await expect.poll(() => state.saves.length).toBe(1);
  await expect(sync).toBeEnabled();
  expect(state.saves[0].extra).toMatchObject({ walletSourceSignatures: ["signature-1", "signature-2"] });
  await sync.click();
  await expect.poll(() => state.syncs.length).toBe(2);
  await expect(sync).toBeEnabled();
  expect(state.saves).toHaveLength(1);
});

test("incomplete inbox response can't look like an empty wallet, and reload recovers", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL);
  await page.route("**/api/wallet-links", (route) => route.fulfill({ json: { links: [] } }), { times: 1 });
  await page.evaluate(() => window.dispatchEvent(new Event("wallet-events-updated")));
  const inbox = page.locator('[data-tour="wallet-review"]');
  await expect(inbox).toContainText("Inbox unavailable");
  await expect(inbox).not.toContainText("0 pending");
  await click(page, "Reload wallets");
  await expect(inbox).toContainText("2 pending");
});

test("auto-log waits for a visible journal and still works after leaving Wallets", async ({
  page,
  baseURL,
}) => {
  const { state, toggle } = await signedIn(page, baseURL);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await toggle.check();
  await page.locator('[data-tour="nav-dashboard"]:visible').click();
  await expect(page.getByRole("heading", { name: "Trading overview" })).toBeVisible();
  // Let the first scheduled check run while hidden.
  await page.waitForTimeout(500);
  expect(state.syncs).toEqual([]);
  expect(state.saves).toEqual([]);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => state.saves.length).toBe(1);
  expect(state.syncs).toEqual([alpha]);
  await page.locator('[data-tour="nav-journal"]:visible').click();
  await expect(page.getByText("Practice Orbit", { exact: true }).first()).toBeVisible();
});

test("a failed journal read pauses remembered auto-log until Retry sync succeeds", async ({
  page,
  baseURL,
}) => {
  const { state, toggle, sync } = await signedIn(page, baseURL);
  const receipts = state.events;
  state.events = [];
  await toggle.check();
  await expect.poll(() => state.syncs.length).toBe(1);
  await expect(sync).toBeEnabled();
  let outage = true;
  await page.route(/\.supabase\.co\/rest\/v1\/trades(?:\?|$)/, (route) =>
    outage
      ? route.fulfill({ status: 504, json: { code: "PGRST003", message: "Pool timeout" } })
      : route.fallback(),
  );
  state.events = receipts;
  await page.reload();
  const warning = page.getByRole("alert").filter({ hasText: "Journal sync is unavailable" });
  await expect(warning).toBeVisible({ timeout: 20_000 });
  await expect(warning).not.toContainText("PGRST003");
  await page.locator('[data-tour="nav-wallets"]:visible').click();
  await expect(toggle).toBeChecked();
  await expect(page.getByText(/Auto-log is paused/)).toBeVisible();
  expect(state.syncs).toEqual([alpha]);
  expect(state.saves).toEqual([]);
  outage = false;
  await warning.getByRole("button", { name: "Retry sync" }).click();
  await expect(warning).toHaveCount(0);
  await expect.poll(() => state.saves.length).toBe(1);
  expect(state.syncs).toEqual([alpha, alpha]);
  expect(state.saves[0].pnl_sol).toBe(0.058127608);
});

test("review on a narrow screen keeps feedback in the dialog and preserves a rejected trade", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 360, height: 660 });
  const { state, sync } = await signedIn(page, baseURL);
  await sync.click();
  const notice = page.getByRole("status").filter({ hasText: "Wallet synced" });
  await expect(notice).toBeVisible();
  await page.getByRole("button", { name: "Review as trade", exact: true }).first().click();
  const review = page.getByRole("dialog", { name: "Add your trade context" });
  await expect(review).toBeVisible();
  await expect(notice).toHaveCount(0, { timeout: 800 });
  await expect(review).toContainText("Practice Orbit");
  const save = review.getByRole("button", { name: "Save to Trades" });
  const reason = review.getByPlaceholder("What did you see before entering?");
  const setup = review.getByPlaceholder("e.g. Breakout / ATH Push");
  await save.click();
  await expect(reason).toBeFocused();
  await expect(reason).toHaveAttribute("aria-invalid", "true");
  await reason.fill("Tested the previous high");
  await save.click();
  await expect(setup).toBeFocused();
  await setup.fill("Breakout");
  state.failedSave = true;
  await save.click();
  await expect(review.getByRole("alert")).toBeInViewport();
  await expect(review.getByRole("alert")).toContainText("Check Trades before retrying");
  await expect(reason).toHaveValue("Tested the previous high");
  await expect(setup).toHaveValue("Breakout");
  expect(state.saves).toHaveLength(0);
  state.failedSave = false;
  await save.click();
  await expect(review).toHaveCount(0);
  expect(state.saves).toHaveLength(1);
  expect(state.saves[0]).toMatchObject({ pnl_sol: 0.058127608, setup_type: "Breakout" });
});
