import test from "node:test";
import assert from "node:assert/strict";
import { eligibleMember } from "../src/lib/usageEligibility.ts";

test("usage excludes admin, unverified, known test identities and explicit exclusions", () => {
  const email = "somebody@domain.org";
  assert.equal(eligibleMember("member", email, true, false, ""), true);
  assert.equal(eligibleMember("member", email, false, false, ""), false);
  assert.equal(eligibleMember("member", email, true, true, ""), false);
  assert.equal(eligibleMember("member", email, true, false, "other, member"), false);
  assert.equal(eligibleMember("trial-42", email, true, false, ""), false);
  for (const address of ["a@example.com", "a+test42@domain.org", "qa-run@domain.org"])
    assert.equal(eligibleMember("member", address, true, false, ""), false);
});

import { readFileSync } from "node:fs";
import ts from "typescript";
import { access, owner } from "./fixtures/investingOwner.mts";

test("only the verified current owner can read usage", async () => {
  const source = readFileSync(new URL("../src/app/api/admin/usage/route.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  let calls = 0;
  async function check(email: string, disabled = false, verified = true) {
    const deps: Record<string, unknown> = {
      "@/lib/investingAccess": access,
      "@/lib/firebase-admin": {
        verifyFirebaseUser: async () => email && ({ uid: "u", email, email_verified: verified }),
        getFirebaseAdmin: () => ({ auth: { getUser: async () => ({ uid: "u", email, emailVerified: true, disabled }) } }),
      },
      "@/lib/supabase-admin": { getSupabaseAdminClient: () => ({ rpc: async () => ({ data: { members: ++calls } }) }) },
    };
    const handlers = {} as { GET: () => Promise<Response> };
    new Function("require", "exports", code)((key: string) => deps[key], handlers);
    return handlers.GET();
  }
  assert.equal((await check("")).status, 401);
  assert.equal((await check("other@domain.org")).status, 403);
  assert.equal((await check(owner, true)).status, 403);
  assert.equal((await check(owner, false, false)).status, 403);
  assert.equal(calls, 0);
  const response = await check(owner);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  assert.equal(calls, 2);
  assert.deepEqual(await response.json(), { members: 1, visitors: { members: 2 } });
});

test("signed-out counting requires consent, deduplicates reloads and stops on withdrawal", () => {
  const source = readFileSync(new URL("../src/components/useGuestVisit.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  };
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const win = Object.assign(new EventTarget(), {
    setTimeout: (callback: () => void) => callback(), setInterval: () => 1,
    clearTimeout: () => undefined, clearInterval: () => undefined,
  });
  const requests: Record<string, string>[] = [];
  let stop = () => {};
  const hook = {} as typeof import("../src/components/useGuestVisit.ts");
  const react = { useEffect: (run: () => () => void) => { stop = run(); } };
  const report = async (_url: string, options: { headers: Record<string, string> }) => requests.push(options.headers);
  new Function("require","exports","window","document","navigator","localStorage","fetch",code)(
    () => react, hook, win, page, {}, storage, report);
  hook.useGuestVisit(false);
  assert.equal(requests.length, 0);
  hook.setVisitConsent(true);
  stop();
  hook.useGuestVisit(false);
  assert.equal(requests.length, 1);
  stop();
  hook.useGuestVisit(true);
  assert.equal(requests[0]["X-Visit-Id"], requests[1]["X-Visit-Id"]);
  assert.equal(requests[1]["X-Visit-Mode"], "guest");
  hook.setVisitConsent(false);
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(requests.length, 2);
  assert.equal(store.size, 0);
  stop();
});
