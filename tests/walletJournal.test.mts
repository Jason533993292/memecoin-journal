import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as positions from "../src/lib/walletPositions.ts";
import * as inputs from "../src/lib/tradeInput.ts";
import { errorFeedback } from "../src/lib/errorFeedback.ts";

const source = readFileSync(new URL("../src/lib/walletJournal.ts", import.meta.url), "utf8");
const mod = {} as typeof import("../src/lib/walletJournal.ts");
const dependencies: Record<string, unknown> = { "./walletPositions": positions, "./tradeInput": inputs };
new Function(
  "require",
  "exports",
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
)((path: string) => dependencies[path], mod);
const { walletTrade, autoLogCandidates } = mod;
const event = (
  n: number,
  before: number,
  after: number,
  sol: number,
  fee = 0.000005,
): positions.WalletEventLike => ({
  id: "id-" + n,
  wallet_link_id: "alpha",
  event_index: 0,
  signature: "sig-" + n,
  block_time: new Date(1766000000000 + 1000 * n).toISOString(),
  mint: "So11111111111111111111111111111111111111112",
  direction: before < after ? "buy" : "sell",
  sol_change: sol - fee,
  token_change: after - before,
  fee_sol: fee,
  status: "needs_review",
  source: "rpc",
  raw: {
    measuredQuote: true,
    slot: n,
    balanceBefore: before,
    balanceAfter: after,
    token: { name: "Sample", symbol: "TEST" },
  },
});
const ready = (events: positions.WalletEventLike[], saved: string[] = []) =>
  autoLogCandidates(events, "alpha", new Set(saved));

test("fully closed fills retain exact fees and tips, and do not invent the user's rationale or a market cap", () => {
  const buy = event(1, 0, 100, -1, 0.001005);
  buy.raw!.tipSol = 0.001;
  const partial = event(2, 100, 60, 0.41);
  const exit = event(3, 60, 0, 0.649142608);
  const [position] = ready([exit, partial, buy]);
  const automatic = walletTrade(position, 100);
  assert.equal(automatic.pnlSol, 0.058127608);
  assert.equal(automatic.soldSol, 1.059142608);
  assert.equal(automatic.boughtSol, 1);
  assert.equal(automatic.feesSol?.toFixed(9), "0.001015000");
  assert.equal(automatic.fills?.length, 3);
  assert.deepEqual(automatic.walletSourceSignatures, ["sig-1", "sig-2", "sig-3"]);
  assert.equal(automatic.entryMarketCapUsd, undefined);
  assert.equal(automatic.confidenceAtEntry, undefined);
  assert.match(automatic.notes!, /Auto-logged/);
  assert.equal(automatic.setupType, "Unclassified");
  const reviewed = walletTrade(position, 100, {
    reason: "breakout",
    setup: "A",
    confidence: "80",
    entryCap: "3456",
    exitCap: "",
  });
  assert.equal(reviewed.pnlSol, automatic.pnlSol);
  assert.equal(reviewed.entryMarketCapUsd, 3456);
  assert.equal(reviewed.confidenceAtEntry, 80);
  assert.match(reviewed.notes!, /Reason for entry: breakout/);
  assert.throws(() => walletTrade(position, 0), /SOL price/);
});

test("replays and a second wallet cannot duplicate a trade, separate round trips remain separate", () => {
  const trip = [event(1, 0, 100, -1), event(2, 100, 0, 0.91)];
  const next = [event(3, 0, 90, -0.5), event(4, 90, 0, 0.6)];
  const foreign = next.map((e) => ({ ...e, wallet_link_id: "beta", signature: e.signature + "b" }));
  assert.equal(ready([...trip, ...trip, ...next, ...foreign]).length, 2);
  assert.equal(ready([...trip, ...next], ["sig-1", "sig-2"]).length, 1);
  assert.equal(ready(trip, ["sig-2"]).length, 0);
  assert.equal(ready(foreign).length, 0);
  assert.equal(walletTrade(ready(trip)[0], 100).pnlSol, -0.09001);
});

test("auto-log fails closed for ambiguous, interrupted and dismissed positions", () => {
  const start = event(1, 0, 100, -1),
    end = event(3, 100, 0, 1.1);
  const partial = event(2, 100, 20, 0.9);
  const cases: positions.WalletEventLike[][] = [
    [start],
    [end],
    [start, partial],
    [start, { ...end, raw: { ...end.raw, balanceBefore: undefined } }],
    [start, { ...end, raw: { ...end.raw, measuredQuote: false } }],
    [
      start,
      { ...end, raw: { ...end.raw, unknownOutgoing: [{ destination: "unrecognized", lamports: 33 }] } },
    ],
    [{ ...start, status: "ignored" }, end],
    [start, { ...end, status: "imported" }],
    [start, { ...partial, direction: "transfer" }, event(3, 20, 0, 0.2)],
    [start, { ...partial, direction: "unknown" }, event(3, 20, 0, 0.2)],
    [event(1, 1, 100, -1), end],
    [start, event(3, 150, 0, 1.5)],
    [start, { ...end, block_time: "not a time" }],
    [start, { ...end, token_change: Number.NaN }],
  ];
  for (const [index, receipts] of cases.entries()) assert.equal(ready(receipts).length, 0, "case " + index);
});

test("user-facing errors keep actionable messages and omit internal details", () => {
  for (const failure of [
    "FirebaseError: users/private/trades",
    "PGRST003: connection pool",
    "Failed to fetch",
    "auth/invalid-credential",
    "https://api.example.invalid?key=test",
    "Unauthorized",
  ]) {
    const copy = errorFeedback("Request failed", failure);
    assert.ok(copy.description);
    assert.ok(!copy.description.includes(failure));
  }
  assert.equal(
    errorFeedback("Wallet not found", "Check your public address.").description,
    "Check your public address.",
  );
});
