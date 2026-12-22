import { eligibleMember } from "../src/lib/usageEligibility.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { access, owner } from "./fixtures/investingOwner.mts";

const source = readFileSync(new URL("../src/app/api/auth/supabase-role/route.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const token = { uid: "id", email: owner, email_verified: true };
const profile = {
  uid: "id",
  email: owner,
  emailVerified: true,
  disabled: false,
  customClaims: { other: "preserve" },
};
async function run(identity: unknown, account: unknown) {
  const calls: unknown[] = [];
  const admin = {
    getUser: async () => account,
    setCustomUserClaims: async (uid: string, claims: unknown) => calls.push({ uid, claims }),
  };
  const dependencies: Record<string, unknown> = {
    "next/server": {
      after: () => undefined,
      NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
    },
    "@/lib/firebase-admin": {
      verifyFirebaseUser: async () => identity,
      getFirebaseAdmin: () => ({ auth: admin }),
      FirebaseAdminConfigurationError: class extends Error {},
    },
    "@/lib/investingAccess": access,
    "@/lib/usageEligibility": { eligibleMember },
    "@/lib/supabase-admin": {},
  };
  const handlers = {} as { POST: (request: Request) => Promise<Response> };
  new Function("require", "exports", compiled)((name: string) => {
    assert.ok(name in dependencies);
    return dependencies[name];
  }, handlers);
  return { response: await handlers.POST(new Request("https://fixture.invalid", { method: "POST" })), calls };
}

test("login exposes only the boolean preview capability to the verified owner", async () => {
  const { response, calls } = await run(token, profile);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Investing-Preview"), "enabled");
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  assert.deepEqual(await response.json(), { updated: true });
  assert.deepEqual(calls, [{ uid: "id", claims: { other: "preserve", role: "authenticated" } }]);
});

test("non-owners keep normal login without the preview capability and anonymous requests fail", async () => {
  for (const [identity, account] of [
    [{ ...token, email_verified: false }, profile],
    [token, { ...profile, emailVerified: false }],
    [
      { ...token, email: "other@example.invalid" },
      { ...profile, email: "other@example.invalid" },
    ],
    [token, { ...profile, email: "other@example.invalid" }],
    [token, { ...profile, uid: "other" }],
    [token, { ...profile, disabled: true }],
  ]) {
    const { response } = await run(identity, account);
    assert.equal(response.status, 200);
    assert.equal(response.headers.has("X-Investing-Preview"), false);
  }
  const { response, calls } = await run(null, profile);
  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});
