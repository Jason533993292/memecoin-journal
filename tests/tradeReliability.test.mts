import assert from "node:assert/strict";
import test from "node:test";
import { netQuoteText, netQuoteAmount, grossProceeds, quoteDifference, quoteAmountsToBase, summarizeTradeFills, tradeResult } from "../src/lib/tradeInput.ts";
import { buildWalletPositions, walletNetSol, type WalletEventLike } from "../src/lib/walletPositions.ts";
import { planSignatureWindow, nextSyncCursor } from "../src/lib/walletSyncWindow.ts";

const toSol = (lamports: number) => lamports / 1e9;

function receipt(i: number, before: number, after: number, gross: number, fee: number): WalletEventLike {
  return {
    id: "receipt-" + i, wallet_link_id: "practice", signature: "signature-" + i,
    event_index: 0, block_time: new Date(1700000000000 + 1000 * i).toISOString(),
    mint: "synthetic", direction: after > before ? "buy" : "sell",
    sol_change: toSol(gross - fee), token_change: after - before, fee_sol: toSol(fee),
    status: "needs_review", source: "rpc",
    raw: { balanceBefore: before, balanceAfter: after, slot: i + 1, measuredQuote: true },
  };
}

test("126 receipts, overlapping pages, interrupted sync and a second pass preserve 42 separate round trips", () => {
  const events = Array.from({ length: 42 }, (_, i) => [
    receipt(i*3, 0, 100, -1000000000, 5000),
    receipt(i*3+1, 100, 25, 750000000, 5000),
    receipt(i*3+2, 25, 0, 250015000 + i - 21, 5000),
  ]).flat();
  const newestFirst = events.map(({ signature }) => ({ signature })).reverse();
  const saved: WalletEventLike[] = [];
  let previousCursor: string | null = null;
  for (const limit of [39, 50, 50]) {
    const rows = previousCursor === null ? newestFirst : newestFirst.slice(0, newestFirst.findIndex(row => row.signature === previousCursor));
    const window = planSignatureWindow(rows, { oldestFirst: true });
    const usableCount = Math.min(limit, window.ordered.length);
    previousCursor = nextSyncCursor({ previousCursor, mode: "incremental", window, usableCount });
    for (const row of window.ordered.slice(0, usableCount)) saved.push(events.find(e => e.signature === row.signature)!);
    assert.equal(previousCursor, saved.at(-1)?.signature);
  }
  assert.deepEqual(saved, events);
  const positions = buildWalletPositions([...saved, ...saved.slice(40, 60)].reverse());
  assert.equal(positions.length, 42);
  for (const [i, position] of positions.reverse().entries()) {
    assert.equal(position.status, "closed");
    assert.equal(position.fills.length, 3);
    const net = walletNetSol(position);
    assert.equal(net, toSol(i - 21));
    assert.equal(tradeResult(net), i === 21 ? "BE" : i > 21 ? "Win" : "Loss");
    assert.equal(Math.round(summarizeTradeFills(position.fills).pnlQuote * 1e9), i - 21);
  }
  const journaled = new Set(positions.flatMap(p => p.signatures));
  assert.deepEqual(buildWalletPositions([...saved, ...events], journaled), []);
});

test("replayed fills preserve a partial position, while missing buys stay unverified", () => {
  const buy = receipt(1, 0, 100, -1000000000, 5000);
  const sell = receipt(2, 100, 1, 900000000, 5000);
  const [partial] = buildWalletPositions([sell, buy, {...sell}, {...buy}]);
  assert.equal(partial.status, "partial");
  assert.equal(partial.remainingTokens, 1);
  assert.equal(partial.fills.length, 2);
  assert.equal(buildWalletPositions([sell])[0].status, "exit_only");
  assert.equal(buildWalletPositions([buy, {...sell, wallet_link_id: "other"}]).length, 2);
});

test("recorded costs include the tip once, leaving side payments flagged and rent outside net", () => {
  const buy = receipt(1, 0, 100, -90000000, 221298);
  const sell = receipt(2, 100, 0, 14890629, 157482 + 1000000);
  buy.raw = { ...buy.raw, rentPaid: 754475, rentReturned: 754475,
    unknownOutgoing: [900000, 10000, 20000].map((lamports,i) => ({ destination: "unknown-" + i, lamports })) };
  sell.raw = { ...sell.raw, tipSol: 0.001 };
  const [position] = buildWalletPositions([sell, buy]);
  assert.equal(position.unknownOutgoing.length, 3);
  assert.equal(position.tipsSol, 0.001);
  assert.equal(walletNetSol(position), -0.076488151);
});

test("net profit is consistent for SOL, USD and a non-dollar quote at the saved rate", () => {
  for (const quoteUsdRate of [100, 1, 2.5]) {
    const quotePerSol = 100 / quoteUsdRate;
    const totals = summarizeTradeFills([
      {id: "a", side: "entry", quoteAmount: quotePerSol, feeSol: .01, executedAt: 1},
      {id: "b", side: "exit", quoteAmount: 1.01 * quotePerSol, feeSol: .01, executedAt: 2},
    ], quotePerSol);
    const base = quoteAmountsToBase({bought: totals.boughtQuote, sold: totals.soldQuote,
      pnl: totals.pnlQuote, quoteUsdRate, solPrice: 100});
    assert.equal(Math.round(base.pnlSol * 1e9), -10000000);
    assert.equal(Math.round(base.pnlUsd * 100), -100);
    assert.equal(tradeResult(base.pnlSol), "Loss");
  }
});

test("subtracting close quote amounts keeps the last entered decimal place", () => {
  assert.equal(quoteDifference(1.001, 1), 0.001);
  assert.equal(quoteDifference(0.999, 1), -0.001);
  assert.equal(quoteDifference(0.3, 0.1), 0.2);
  assert.equal(quoteDifference(1.000000001, 1), 1e-9);
  assert.equal(quoteDifference(3.1e-10, 3e-10), 1e-11);
});

test("simple and split trades agree down to a lamport across quote rates", () => {
  for (const rate of [1, 100, 0.05, 2.5]) {
    for (const profit of [-1000000000, -1, 0, 1, 123456789]) {
      const bought = rate;
      const sold = (1000000000 + 5000 + profit) * rate / 1e9;
      const expected = profit * rate / 1e9;
      const net = netQuoteAmount(bought, sold, 0.000005, rate);
      const totals = summarizeTradeFills([
        { id: "in", side: "entry", quoteAmount: bought, feeSol: 0.000002, executedAt: 1 },
        { id: "out-a", side: "exit", quoteAmount: sold / 4, feeSol: 0.000001, executedAt: 2 },
        { id: "out-b", side: "exit", quoteAmount: sold * .75, feeSol: 0.000002, executedAt: 3 },
      ], rate);
      for (const actual of [net, totals.pnlQuote]) {
        assert.equal(Math.round(actual * 1e9 / rate), profit);
        assert.equal(tradeResult(actual), tradeResult(expected));
      }
      assert.equal(Math.round(grossProceeds(bought, expected, 0.000005, rate) * 1e9 / rate), 1000000000 + 5000 + profit);
    }
  }
});

test("gross proceeds can be zero and conversion overflow is rejected", () => {
  assert.equal(netQuoteAmount(1, 0, .01, 1), -1.01);
  assert.equal(grossProceeds(1, -1.01, .01, 1), 0);
  assert.throws(() => quoteAmountsToBase({ bought: 1, sold: 2, pnl: 1, quoteUsdRate: 1, solPrice: Number.MIN_VALUE }), RangeError);
});

test("historical net, zero and receipt amounts survive note-only edits without a second fee deduction", () => {
  assert.equal(netQuoteText("1", "1.25", "0.24", "0.01", 100), "0.24");
  assert.equal(netQuoteText("1", "1.01", "0", "0.01", 100), "0");
  assert.equal(netQuoteText("1", "1.25", "", "0.01", 1), "0.24");
  assert.equal(netQuoteText("1", "1.25", "0.24", "0.01", 1, -0.003), "-0.003");
  assert.equal(netQuoteText("1", "1.25", "", "0.01", Infinity), "");
  const base = quoteAmountsToBase({ bought: 0.05, sold: 0.108205033, pnl: 0.058127608, quoteUsdRate: 57.52, solPrice: 57.52 });
  assert.equal(base.boughtSol, 0.05);
  assert.equal(base.pnlSol, 0.058127608);
});
