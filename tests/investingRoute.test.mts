import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";
import { access, owner } from "./fixtures/investingOwner.mts";
import * as investing from "../src/lib/investing.ts";

const source = readFileSync(new URL("../src/app/api/investing/route.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const fixedTime = "2026-12-03T12:00:00.000Z";
const transaction = {
  id: "buy",
  asset: "BTC",
  network: "bitcoin",
  side: "buy",
  quantity: 2,
  priceUsd: 100,
  feeUsd: 2,
  date: "2026-12-03",
  note: "Synthetic",
};
function harness(transport?: typeof fetch) {
  let user: unknown = { uid: "owner", email: owner, email_verified: true };
  let account = { uid: "owner", email: owner, emailVerified: true, disabled: false };
  let conflictDuringWrite = false;
  const tokens: Promise<string>[] = [];
  let row: {
    user_id: string;
    setting_key: string;
    data: Record<string, unknown>;
    updated_at: string;
  } | null = null;
  let calls = 0;
  const db = {
    from(table: string) {
      calls++;
      assert.equal(table, "user_settings");
      let mode = "read";
      let next: typeof row = null;
      const filters: Record<string, string> = {};
      const query = {
        select: () => query,
        eq: (key: string, value: string) => {
          filters[key] = value;
          return query;
        },
        insert: (value: NonNullable<typeof row>) => {
          mode = "insert";
          next = value;
          return query;
        },
        update: (value: NonNullable<typeof row>) => {
          mode = "update";
          next = value;
          return query;
        },
        maybeSingle: async () => ({
          data:
            row && row.user_id === filters.user_id && row.setting_key === filters.setting_key
              ? structuredClone(row)
              : null,
          error: null,
        }),
        then: (resolve: (r: unknown) => unknown) => {
          if (conflictDuringWrite)
            return Promise.resolve(
              resolve({ data: [], error: mode === "insert" ? { code: "23505" } : null }),
            );
          if (mode === "insert" && row)
            return Promise.resolve(resolve({ data: null, error: { code: "23505" } }));
          if (
            mode === "update" &&
            (!row ||
              row.user_id !== filters.user_id ||
              row.setting_key !== filters.setting_key ||
              row.updated_at !== filters.updated_at)
          )
            return Promise.resolve(resolve({ data: [], error: null }));
          row = structuredClone(next);
          return Promise.resolve(resolve({ data: [{ updated_at: row!.updated_at }], error: null }));
        },
      };
      return query;
    },
  };
  const dependencies: Record<string, unknown> = {
    "next/server": {
      NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
    },
    "@/lib/firebase-admin": {
      verifyFirebaseUser: async (r: Request) => (r.headers.has("authorization") ? user : null),
      getFirebaseAdmin: () => ({ auth: { getUser: async () => account } }),
      readBoundedJson: async (r: Request) => ({ data: await r.json() }),
    },
    "@supabase/supabase-js": {
      createClient: (
        url: string,
        key: string,
        options: { accessToken: () => Promise<string>; auth: { persistSession: boolean } },
      ) => {
        tokens.push(options.accessToken());
        assert.equal(options.auth.persistSession, false);
        assert.equal(url, "https://fixture.invalid");
        assert.equal(key, "fixture-public-key");
        if (transport) {
          return createClient(url, key, { ...options, global: { fetch: transport } });
        }
        return db;
      },
    },
    "@/lib/investing": investing,
    "@/lib/investingAccess": access,
  };
  const routeModule = {
    exports: {} as { GET: (r: Request) => Promise<Response>; PUT: (r: Request) => Promise<Response> },
  };
  class Clock extends Date {
    constructor(value: string | number = fixedTime) {
      super(value);
    }
    static now() {
      return Date.parse(fixedTime);
    }
  }
  new Function("require", "exports", "Date", "Buffer", "process", compiled)(
    (name: string) => {
      assert.ok(name in dependencies);
      return dependencies[name];
    },
    routeModule.exports,
    Clock,
    Buffer,
    {
      env: {
        NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public-key",
      },
    },
  );
  const put = (book: unknown, version: unknown, schema = 2) =>
    routeModule.exports.PUT(
      new Request("https://test/api/investing", {
        method: "PUT",
        headers: { Authorization: "Bearer fixture" },
        body: JSON.stringify({ book, version, schema }),
      }),
    );
  return {
    api: routeModule.exports,
    put,
    tokens,
    setAccount: (v: Partial<typeof account>) => {
      account = { ...account, ...v };
    },
    race: () => {
      conflictDuringWrite = true;
    },
    setUser: (v: unknown) => {
      user = v;
    },
    setRow: (v: NonNullable<typeof row>) => {
      row = v;
    },
    getRow: () => row,
    getCalls: () => calls,
  };
}
test("save, reload and edit preserve amounts and unrelated preferences", async () => {
  const h = harness();
  h.setRow({
    user_id: "owner",
    setting_key: "preferences",
    data: { rules: { keep: true } },
    updated_at: "2026-12-02T00:00:00.000Z",
  });
  const book = { ...investing.emptyInvestingBook(), transactions: [transaction] };
  const saved = await h.put(book, "2026-12-02T00:00:00.000Z");
  assert.equal(saved.status, 200);
  const reloaded = await (
    await h.api.GET(new Request("https://test", { headers: { Authorization: "Bearer fixture" } }))
  ).json();
  assert.deepEqual(reloaded.book, book);
  const edited = { ...book, transactions: [{ ...transaction, quantity: 3, note: "Edited" }] };
  const result = await h.put(edited, reloaded.version);
  assert.equal(result.status, 200);
  assert.deepEqual(h.getRow()?.data.rules, { keep: true });
  assert.deepEqual(
    (
      await (
        await h.api.GET(new Request("https://test", { headers: { Authorization: "Bearer fixture" } }))
      ).json()
    ).book,
    edited,
  );
});
test("every successful edit changes version, including saves in the same millisecond", async () => {
  const h = harness();
  const book = { ...investing.emptyInvestingBook(), transactions: [transaction] };
  const first = await (await h.put(book, null)).json();
  const second = await h.put({ ...book, transactions: [{ ...transaction, quantity: 3 }] }, first.version);
  assert.equal(second.status, 200);
  assert.notEqual((await second.json()).version, first.version);
  assert.equal((await h.put(book, first.version)).status, 409);
});
test("anonymous, other accounts and unverified owner cannot read or save", async () => {
  for (const user of [
    null,
    { uid: "other", email: "other@example.com", email_verified: true },
    { uid: "owner", email: owner, email_verified: false },
  ]) {
    const h = harness();
    h.setUser(user);
    assert.equal(
      (await h.api.GET(new Request("https://test", { headers: { Authorization: "Bearer fixture" } }))).status,
      404,
    );
    assert.equal((await h.put(investing.emptyInvestingBook(), null)).status, 404);
    assert.equal(h.getCalls(), 0);
  }
});
test("future executions and manual prices cannot become holdings through a backup or API", async () => {
  const h = harness();
  const future = "9999-04-04";
  for (const book of [
    { ...investing.emptyInvestingBook(), transactions: [{ ...transaction, date: future }] },
    {
      ...investing.emptyInvestingBook(),
      marks: [{ id: "m", network: "bitcoin", asset: "BTC", priceUsd: 55, date: future }],
    },
  ]) {
    assert.doesNotThrow(() => investing.parseInvestingBook(book));
    const response = await h.put(book, null);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /future/);
  }
  assert.equal(h.getCalls(), 0);
});

test("invalid sale cannot write; stale saves do not overwrite records", async () => {
  const h = harness();
  assert.equal(
    (
      await h.put(
        { ...investing.emptyInvestingBook(), transactions: [{ ...transaction, side: "sell" }] },
        null,
      )
    ).status,
    400,
  );
  const first = await h.put(investing.emptyInvestingBook(), null);
  assert.equal(first.status, 200);
  assert.equal((await h.put(investing.emptyInvestingBook(), null)).status, 409);
});

test("the current Firebase profile must still match the token and be eligible", async () => {
  for (const change of [
    { disabled: true },
    { emailVerified: false },
    { email: "changed@example.invalid" },
    { uid: "different" },
  ]) {
    const h = harness();
    h.setAccount(change);
    const r = await h.api.GET(new Request("https://test", { headers: { authorization: "Bearer fixture" } }));
    assert.equal(r.status, 404);
    assert.equal(r.headers.get("cache-control"), "private, no-store");
    assert.equal((await h.put(investing.emptyInvestingBook(), null)).status, 404);
    assert.equal(h.getCalls(), 0);
  }
  assert.equal((await harness().api.GET(new Request("https://test"))).status, 404);
});

test("each request uses only its verified Firebase token and cannot return another account’s row", async () => {
  const h = harness();
  h.setRow({
    user_id: "another",
    setting_key: "preferences",
    updated_at: fixedTime,
    data: { cryptoInvestingPreview: { transactions: [transaction], plans: [], theses: [] } },
  });
  for (const token of ["first", "second"]) {
    const r = await h.api.GET(new Request("https://test", { headers: { authorization: "Bearer " + token } }));
    assert.equal(r.headers.get("cache-control"), "private, no-store");
    assert.deepEqual((await r.json()).book, investing.emptyInvestingBook());
  }
  assert.deepEqual(await Promise.all(h.tokens), ["first", "second"]);
});

test("a concurrent insert or edit fails safely even after a successful version check", async () => {
  for (const existing of [false, true]) {
    const h = harness();
    const version = existing
      ? (await (await h.put(investing.emptyInvestingBook(), null)).json()).version
      : null;
    const before = structuredClone(h.getRow());
    h.race();
    const r = await h.put({ ...investing.emptyInvestingBook(), transactions: [transaction] }, version);
    assert.equal(r.status, 409);
    assert.deepEqual(h.getRow(), before);
  }
});

test("a stale client cannot erase new sections and a full preview rejects writes without data loss", async () => {
  const h = harness();
  const book = {
    ...investing.emptyInvestingBook(),
    strategies: [{ id: "one", name: "Test", rules: ["Check"], timeframe: "1D", exitRule: "Close" }],
  };
  const { version } = await (await h.put(book, null)).json();
  assert.equal((await h.put(investing.emptyInvestingBook(), version, 1)).status, 409);
  const transactions = Array.from({ length: 10 }, (_, i) => ({
    ...transaction,
    id: "fill" + i,
    note: "💡".repeat(990),
  }));
  assert.equal(
    (
      await h.put(
        {
          ...book,
          transactions: [...transactions, ...transactions.map((t) => ({ ...t, id: "other" + t.id }))],
        },
        version,
      )
    ).status,
    400,
  );
  assert.deepEqual(h.getRow()?.data.cryptoInvestingPreview, book);
  assert.equal(h.getRow()?.updated_at, version);
});

test("the Supabase client sends an identity-scoped update with the complete original timestamp", async () => {
  // Exercise the SDK's real header construction, URL encoding and result parsing.
  // Stop at the transport, with no network or access to any Supabase project.
  const calls: Request[] = [];
  const original = "2026-12-01T22:11:44.004321+00:00";
  const updated = "2026-12-03T12:00:00.000+00:00";
  const h = harness(async (input, init) => {
    const request = new Request(input, init);
    calls.push(request);
    if (request.method === "GET") {
      return Response.json([{ data: { goals: { keep: true } }, updated_at: original }]);
    }
    return Response.json([{ updated_at: updated }]);
  });
  const book = { ...investing.emptyInvestingBook(), transactions: [transaction] };
  const response = await h.put(book, original);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).version, updated);
  assert.deepEqual(
    calls.map((request) => request.method),
    ["GET", "PATCH"],
  );
  for (const request of calls) {
    const url = new URL(request.url);
    assert.equal(url.origin + url.pathname, "https://fixture.invalid/rest/v1/user_settings");
    assert.equal(request.headers.get("authorization"), "Bearer fixture");
    assert.equal(request.headers.get("apikey"), "fixture-public-key");
    assert.equal(url.searchParams.get("user_id"), "eq.owner");
    assert.equal(url.searchParams.get("setting_key"), "eq.preferences");
  }
  assert.equal(new URL(calls[1].url).searchParams.get("updated_at"), "eq." + original);
  assert.match(calls[1].headers.get("prefer") ?? "", /return=representation/);
  const patch = await calls[1].json();
  assert.equal(patch.user_id, "owner");
  assert.deepEqual(patch.data, { goals: { keep: true }, cryptoInvestingPreview: book });
});
