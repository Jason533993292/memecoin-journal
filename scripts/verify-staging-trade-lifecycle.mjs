import { randomBytes } from "node:crypto";
import { checkWalletJourney } from "./staging-wallet-journey.mjs";
import { chromium } from "@playwright/test";

const baseUrl = (process.env.STAGING_BASE_URL || "").trim().replace(/\/$/, "");
const firebaseApiKey = process.env.STAGING_FIREBASE_API_KEY?.trim();

if (!baseUrl || !firebaseApiKey) {
  throw new Error("Set STAGING_BASE_URL and STAGING_FIREBASE_API_KEY.");
}
if (!/staging/i.test(baseUrl) && process.env.ALLOW_NON_STAGING_TARGET !== "true") {
  throw new Error("Refusing to run the destructive trade journey outside a staging URL.");
}

const runId = `${Date.now()}-${randomBytes(4).toString("hex")}`;
const email = `memecoin-journal-journey-${runId}@example.com`;
const password = `Staging-${randomBytes(18).toString("base64url")}!7`;
const initialNote = `staging-create-${runId}`;
const editedNote = `staging-edit-${runId}`;
let user;
let browser;

async function firebaseRequest(path, body) {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/${path}?key=${encodeURIComponent(firebaseApiKey)}`, {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`Firebase ${path} failed: ${data?.error?.message || response.status}`);
  return data;
}

async function createDisposableUser() {
  const created = await firebaseRequest("accounts:signUp", { email, password, returnSecureToken: true });
  const roleResponse = await fetch(`${baseUrl}/api/auth/supabase-role`, {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${created.idToken}` },
  });
  if (!roleResponse.ok) throw new Error(`Supabase role bridge returned HTTP ${roleResponse.status}.`);
  return { uid: created.localId, token: created.idToken, refreshToken: created.refreshToken };
}

async function refreshIdToken(refreshToken) {
  const response = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(firebaseApiKey)}`, {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`Firebase token refresh failed: ${data?.error?.message || response.status}`);
  return data.id_token;
}

async function deleteAccount() {
  if (!user) return;
  const token = await refreshIdToken(user.refreshToken);
  const response = await fetch(`${baseUrl}/api/account/delete`, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Disposable account cleanup returned HTTP ${response.status}.`);
}

async function dismissTour(page) {
  const skip = page.getByRole("button", { name: "Skip tutorial" });
  if (await skip.waitFor({ state: "visible", timeout: 15_000 }).then(() => true).catch(() => false)) {
    await skip.click();
    await skip.waitFor({ state: "detached", timeout: 10_000 });
  }
}

async function openTradeJournal(page) {
  await page.getByRole("button", { name: /New Trade/ }).waitFor({ timeout: 45_000 });
  await dismissTour(page);
  await page.getByRole("button", { name: "Trades", exact: true }).click();
}

async function waitForTradeCount(page, count, description) {
  try {
    await page.getByText(`All (${count})`, { exact: true }).waitFor({ timeout: 30_000 });
  } catch (error) {
    const visibleText = (await page.locator("body").innerText()).replace(/\s+/g, " ").trim().slice(0, 1600);
    throw new Error(`${description} Visible page: ${visibleText}`, { cause: error });
  }
}

async function requireNotes(editDialog, expected, description) {
  const actual = await editDialog.getByLabel("Trade Notes & Rationale").inputValue();
  if (actual !== expected) throw new Error(`${description} Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}.`);
}

try {
  user = await createDisposableUser();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.route("**/api/sol-price", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ price: 150 }),
  }));

  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const accessChoice = page.locator('[data-access-choice-hydrated="true"]');
  // Fresh browser contexts always start at the welcome dialog, even on a cold start.
  await accessChoice.waitFor({ state: "visible", timeout: 45_000 });
  await accessChoice.getByRole("button", { name: "Close", exact: true }).click();
  await accessChoice.waitFor({ state: "detached", timeout: 10_000 });
  await page.locator('[data-tour="nav-wallets"]:visible').click();
  await page.getByRole("dialog", { name: "Wallets" }).getByRole("button", { name: "Guest mode" }).click();
  await page.getByRole("button", { name: "Skip tutorial" }).click();
  await page.getByRole("button", { name: "Sign in to sync a wallet" }).click();
  await page.getByRole("dialog", { name: "Sign-in required" }).getByRole("button", { name: "Sign in", exact: true }).click();
  try {
    await page.getByRole("heading", { name: "Memecoin Trade Journal", exact: true }).waitFor({ timeout: 30_000 });
    await page.locator(".public-auth-modal form").waitFor({ timeout: 30_000 });
  } catch (error) {
    const visibleText = (await page.locator("body").innerText()).replace(/\s+/g, " ").trim().slice(0, 1400);
    throw new Error(`The public-first sign-in panel did not open. Visible page: ${visibleText}`, { cause: error });
  }
  const authPanel = page.locator(".public-auth-modal");
  await authPanel.getByPlaceholder("trader@solana.com").fill(email);
  await authPanel.locator('input[type="password"]').fill(password);
  await authPanel.locator('form button[type="submit"]').click();
  try {
    await page.locator(".public-session-banner").waitFor({ state: "detached", timeout: 45_000 });
    await authPanel.waitFor({ state: "detached", timeout: 45_000 });
    await page.getByRole("button", { name: /New Trade/ }).waitFor({ timeout: 45_000 });
  } catch (error) {
    const visibleText = (await page.locator("body").innerText()).replace(/\s+/g, " ").trim().slice(0, 1200);
    throw new Error(`Email sign-in did not reach the journal. Visible page: ${visibleText}`, { cause: error });
  }
  await page.getByLabel("Public Solana address to link").waitFor({ state: "visible", timeout: 30_000 });
  if (await page.getByRole("button", { name: "Skip tutorial" }).isVisible()) {
    throw new Error("The welcome tour covered the requested wallet feature after sign-in.");
  }
  console.log("PASS email sign-in returned the guest to linked wallet activity.");
  await page.getByRole("button", { name: /New Trade/ }).click();
  const createDialog = page.getByRole("dialog", { name: "Log New Trade" });
  await createDialog.getByLabel("Solana Contract Address").fill("11111111111111111111111111111111");
  await createDialog.getByRole("button", { name: "Win", exact: true }).click();
  await createDialog.getByLabel("Bought (SOL)").fill("1");
  await createDialog.getByLabel("Sold (SOL)").fill("1.25");
  await createDialog.getByLabel("Net P&L (SOL)").fill("0.25");
  await createDialog.getByLabel("Trade Notes & Rationale").fill(initialNote);
  await createDialog.getByRole("button", { name: "Save trade" }).click();
  const saveFailure = page.getByText("Could not save trade", { exact: true });
  await Promise.race([
    createDialog.waitFor({ state: "detached", timeout: 30_000 }),
    saveFailure.waitFor({ state: "visible", timeout: 30_000 }).then(async () => {
      const toast = saveFailure.locator("xpath=..");
      throw new Error(`Trade save failed: ${(await toast.innerText()).replace(/\s+/g, " ").trim()}`);
    }),
  ]);
  console.log("PASS created a trade through the staging interface.");

  await openTradeJournal(page);
  await waitForTradeCount(page, 1, "The newly created trade was not visible before refresh.");
  await page.reload({ waitUntil: "domcontentloaded" });
  await openTradeJournal(page);
  await waitForTradeCount(page, 1, "The newly created trade was not visible after refresh.");
  console.log("PASS the created trade survived a full page refresh.");

  await page.getByRole("button", { name: "Edit trade" }).click();
  const editDialog = page.getByRole("dialog", { name: /Edit Trade:/ });
  await requireNotes(editDialog, initialNote, "The saved notes did not survive refresh.");
  await editDialog.getByLabel("Trade Notes & Rationale").fill(editedNote);
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await editDialog.waitFor({ state: "detached", timeout: 30_000 });
  await waitForTradeCount(page, 1, "The edited trade disappeared before refresh.");
  await page.reload({ waitUntil: "domcontentloaded" });
  await openTradeJournal(page);
  await waitForTradeCount(page, 1, "The edited trade was not visible after refresh.");
  await page.getByRole("button", { name: "Edit trade" }).click();
  const persistedEditDialog = page.getByRole("dialog", { name: /Edit Trade:/ });
  await requireNotes(persistedEditDialog, editedNote, "The edited notes did not survive refresh.");
  await persistedEditDialog.getByRole("button", { name: "Cancel" }).click();
  console.log("PASS edited the trade and verified the change after refresh.");

  await page.getByRole("button", { name: "Delete trade" }).click();
  const deleteDialog = page.getByRole("dialog", { name: "Delete this trade?" });
  await deleteDialog.getByRole("button", { name: "Delete Trade" }).click();
  await deleteDialog.waitFor({ state: "detached", timeout: 30_000 });
  await waitForTradeCount(page, 0, "The trade count did not update after deletion.");
  await page.reload({ waitUntil: "domcontentloaded" });
  await openTradeJournal(page);
  await waitForTradeCount(page, 0, "The deleted trade returned after refresh.");
  console.log("PASS deleted the trade with confirmation and verified removal after refresh.");
  await checkWalletJourney(page, user, baseUrl);
  await page.locator('[data-tour="nav-daily-journal"]:visible').click();
  await page.getByRole("button",{name:"Free writing",exact:true}).first().click();
  const reflection = "Testing an interrupted reflection save "+runId;
  await page.context().setOffline(true);
  await page.getByRole("textbox",{name:"Journal reflection"}).fill(reflection);
  await page.getByText(/Offline — draft kept here/).waitFor();
  await page.context().setOffline(false);
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator('[data-tour="nav-daily-journal"]:visible').click();
  await page.getByLabel("More journal actions").click();
  await page.getByRole("button",{name:"Recover unfinished draft"}).click();
  if (!(await page.getByRole("textbox",{name:"Journal reflection"}).innerText()).includes(reflection)) throw new Error("Offline reflection did not survive refresh.");
} finally {
  await browser?.close();
  await deleteAccount();
  if (user) console.log("PASS deleted the disposable staging account and all associated data.");
}
