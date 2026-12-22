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
  assert.equal(calls, 1);
});
