import { expect, test, type Page } from "@playwright/test";
import { emptyInvestingBook, parseInvestingBook, type InvestingBook } from "../../src/lib/investing";

export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
export const click = (page: Page, name: string) => button(page, name).click();
export function memory(initial = emptyInvestingBook()) {
  return {
    book: initial,
    version: null as string | null,
    reads: 0,
    writes: 0,
    failNext: false,
    failLoad: false,
    revoked: false,
  };
}

export async function connect(
  page: Page,
  baseURL: string | undefined,
  store = memory(),
  theme = "modern-platform",
  role = "owner",
) {
  test.skip(
    !baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname),
    "Private UI fixtures only run locally.",
  );
  const origin = new URL(baseURL!).origin;
  const localId = "investing-fixture-" + role;
  // A synthetic identity and a mocked server capability. No owner credentials or production requests.
  const email = role + "@example.invalid";
  const user = {
    localId,
    email,
    emailVerified: role !== "unverified",
    providerUserInfo: [{ providerId: "password", email, rawId: email }],
  };
  await page.addInitScript(
    ({ theme, localId, role }) => {
      localStorage.setItem("memecoin-journal:theme-preview", theme);
      localStorage.setItem("memecoin_journal_" + localId + "_welcome_complete", "true");
      if (role !== "owner") localStorage.setItem("memecoin_journal_" + localId + "_workspace", "investing");
    },
    { theme, localId, role },
  );
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = (json: object, status = 200) => route.fulfill({ json, status });
    if (url.hostname === "identitytoolkit.googleapis.com") {
      if (url.pathname.endsWith(":signInWithPassword"))
        return reply({
          localId,
          email,
          idToken: "fixture",
          refreshToken: "fixture",
          expiresIn: "3600",
          registered: true,
        });
      if (url.pathname.endsWith(":lookup")) return reply({ users: [user] });
      return reply({});
    }
    if (url.hostname === "securetoken.googleapis.com")
      return reply({ access_token: "fixture", refresh_token: "fixture", expires_in: "3600" });
    if (url.hostname.endsWith(".supabase.co")) return reply([]);
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/auth/supabase-role") {
      return route.fulfill({
        json: { updated: true },
        headers: role === "other" ? {} : { "X-Investing-Preview": "enabled" },
      });
    }
    if (url.pathname === "/api/investing") {
      expect(request.headers().authorization).toBe("Bearer fixture");
      if (role !== "owner" || store.revoked) return reply({ error: "Not found." }, 404);
      if (request.method() === "GET") {
        store.reads++;
        if (store.failLoad) return reply({ error: "Could not load records." }, 503);
        return reply({ book: store.book, version: store.version, usedBytes: 300 });
      }
      const input = request.postDataJSON() as { version: string | null; book: InvestingBook; schema: number };
      expect(input.schema).toBe(2);
      if (store.failNext) {
        store.failNext = false;
        return reply({ error: "Save unavailable." }, 503);
      }
      if (input.version !== store.version) return reply({ error: "Changed in another tab." }, 409);
      store.book = parseInvestingBook(input.book);
      store.version = "v" + ++store.writes;
      return reply({ version: store.version, usedBytes: JSON.stringify(store.book).length });
    }
    if (url.pathname.startsWith("/api/")) return reply({ links: [], events: [], price: 100 });
    return request.method() === "GET" ? route.continue() : route.abort();
  });
  return { email, store };
}
export async function login(page: Page, email: string) {
  await page.goto("/");
  const welcome = page.locator('[data-access-choice-hydrated="true"]');
  await welcome.waitFor();
  if (await button(page, "No thanks").isVisible()) await click(page, "No thanks");
  await welcome.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("synthetic-value");
  await click(page, "Sign In to Journal");
  await expect(page.locator(".sidebar-user-section").getByText(email, { exact: true })).toBeAttached();
  await expect(page.locator(".app-header")).toBeVisible();
}
export async function switchToInvesting(page: Page) {
  const shortcut = button(page, "Open crypto investing");
  const select = page.getByLabel("Journal workspace");
  await expect(shortcut.or(select).filter({ visible: true }).first()).toBeVisible();
  if (await shortcut.isVisible()) await shortcut.click();
  else await select.selectOption("investing");
}
export async function enter(
  page: Page,
  baseURL: string | undefined,
  store = memory(),
  theme = "modern-platform",
) {
  const { email } = await connect(page, baseURL, store, theme);
  await login(page, email);
  await switchToInvesting(page);
  await expect(page.getByRole("heading", { name: "Portfolio overview" })).toBeVisible();
  return store;
}
export async function fill(page: Page, values: Record<string, string>) {
  for (const [name, value] of Object.entries(values))
    await page.locator('dialog [name="' + name + '"]').fill(value);
}
export async function save(page: Page) {
  await click(page, "Save");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
