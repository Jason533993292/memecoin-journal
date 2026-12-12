import assert from "node:assert/strict";
import test from "node:test";

import { calculatedAmount, manualTokenIdentity, fillClosureError, buildTradeAmounts, calculateTradePnl, isValidSolAmount, parseQuickTradePaste, quoteAmountsToBase, defaultQuoteUsdRate, summarizeTradeFills, getTradeCreateValidationError } from "../src/lib/tradeInput.ts";

const DIGIT_HEAVY_ADDRESS = "So11111111111111111111111111111111111111112";

test("quick paste never treats digits in a Solana address as a trade amount", () => {
  const result = parseQuickTradePaste(`${DIGIT_HEAVY_ADDRESS} 0.5 0.25`);

  assert.equal(result.contractAddress, DIGIT_HEAVY_ADDRESS);
  assert.equal(result.bought, "0.5");
  assert.equal(result.sold, "0.25");
});

test("quick paste prioritizes labelled amounts", () => {
  const result = parseQuickTradePaste(`buy: 0.75 ${DIGIT_HEAVY_ADDRESS} sold=1.2`);

  assert.equal(result.bought, "0.75");
  assert.equal(result.sold, "1.2");
});

test("quick paste leaves amounts empty when only a contract address is supplied", () => {
  const result = parseQuickTradePaste(DIGIT_HEAVY_ADDRESS);

  assert.equal(result.contractAddress, DIGIT_HEAVY_ADDRESS);
  assert.equal(result.bought, undefined);
  assert.equal(result.sold, undefined);
});

test("explicit zero sale proceeds are preserved for a fee-adjusted loss", () => {
  const result = buildTradeAmounts({
    boughtSol: "0.1",
    soldSol: "0",
    pnlSol: "-0.11",
    boughtUsd: "10",
    soldUsd: "0",
    pnlUsd: "-11",
    solPrice: 100,
  });

  assert.deepEqual(result, {
    boughtSol: 0.1,
    soldSol: 0,
    pnlSol: -0.11,
    boughtUsd: 10,
    soldUsd: 0,
    pnlUsd: -11,
  });
});

test("derived sale proceeds never become negative", () => {
  const result = buildTradeAmounts({
    boughtSol: "0.1",
    soldSol: "",
    pnlSol: "-0.11",
    boughtUsd: "10",
    soldUsd: "",
    pnlUsd: "-11",
    solPrice: 100,
  });

  assert.equal(result.soldSol, 0);
  assert.equal(result.soldUsd, 0);
});

test("quick-paste bought and sold values calculate a complete P&L", () => {
  const pasted = parseQuickTradePaste(`${DIGIT_HEAVY_ADDRESS} bought 0.5 sold 0.75`);
  const pnl = calculateTradePnl(Number(pasted.bought), Number(pasted.sold), 150);

  assert.deepEqual(pnl, { pnlSol: "0.250", pnlUsd: "37.50", result: "Win" });
});

test("SOL amounts preserve lamport precision and reject unsupported precision or range", () => {
  assert.equal(isValidSolAmount(0.000000001), true);
  assert.equal(isValidSolAmount(1.000000001), true);
  assert.equal(isValidSolAmount(1.0000000001), false);
  assert.equal(isValidSolAmount(100_000_001), false);
  assert.equal(isValidSolAmount(0, false), false);
});

test("ETH quote amounts normalize to SOL and USD using the recorded historical conversion rate", () => {
  const result = quoteAmountsToBase({ bought: 1, sold: 1.2, pnl: 0.2, quoteUsdRate: 2500, solPrice: 150 });
  assert.equal(result.boughtUsd, 2500);
  assert.equal(result.soldUsd, 3000);
  assert.equal(result.pnlUsd, 500);
  assert.equal(result.boughtSol, 2500 / 150);
  assert.equal(result.pnlSol, 500 / 150);
});

test("stablecoin quote defaults to parity while unpriced fiat/crypto requires a manual rate", () => {
  assert.equal(defaultQuoteUsdRate("USDC", 150), 1);
  assert.equal(defaultQuoteUsdRate("ETH", 150), 0);
  assert.equal(defaultQuoteUsdRate("EUR", 150), 0);
});

test("invalid quote conversion rates are rejected instead of producing misleading stats", () => {
  assert.throws(() => quoteAmountsToBase({ bought: 1, sold: 1.1, pnl: 0.1, quoteUsdRate: 0, solPrice: 150 }), /conversion rate/i);
});

test("partial fills derive entry, exit, pnl and total SOL fees without losing fill detail", () => {
  const fills = [
    { id: "e1", side: "entry" as const, quoteAmount: 1, feeSol: 0.001, executedAt: 1 },
    { id: "e2", side: "entry" as const, quoteAmount: 0.5, feeSol: 0.002, executedAt: 2 },
    { id: "x1", side: "exit" as const, quoteAmount: 2.1, feeSol: 0.003, executedAt: 3 },
  ];
  assert.deepEqual(summarizeTradeFills(fills), {
    boughtQuote: 1.5,
    soldQuote: 2.1,
    pnlQuote: 0.594,
    feesSol: 0.006,
  });
});

test("trade validation rejects malformed or excessive partial fills", () => {
  const base = { ca: "", name: "Token", symbol: "TOK", wallet: "Main", result: "Win", setupType: "Breakout", boughtSol: 1, pnlSol: 0.2, pnlUsd: 20, mistakes: [], notes: "", createdAt: 1 };
  assert.match(getTradeCreateValidationError({ ...base, fills: [{ id: "x", side: "bad", quoteAmount: 1, feeSol: 0, executedAt: 1 }] }) || "", /entry or exit/i);
  assert.match(getTradeCreateValidationError({ ...base, fills: Array.from({ length: 101 }, (_, index) => ({ id: String(index), side: "entry", quoteAmount: 1, feeSol: 0, executedAt: 1 })) }) || "", /up to 100/i);
});

const sampleFills = [
  { id: "in", side: "entry" as const, quoteAmount: 1, feeSol: 0.01, executedAt: 1 },
  { id: "out", side: "exit" as const, quoteAmount: 1.01, feeSol: 0.01, executedAt: 2 },
];

test("closing manual fills requires explicit zero remaining and both sides", () => {
  for (const value of ["", " ", "50", ".", "0.1"]) assert.ok(fillClosureError(sampleFills, value, false));
  assert.equal(fillClosureError(sampleFills, "0.00", false), null);
  for (const fill of sampleFills) assert.ok(fillClosureError([fill], "0", true));
  const zeroExit = [sampleFills[0], { ...sampleFills[1], quoteAmount: 0 }];
  assert.ok(fillClosureError(zeroExit, "0", false));
  assert.equal(fillClosureError(zeroExit, "0", true), null);
});

test("gross fills subtract additional SOL fees once in the chosen quote currency", () => {
  assert.deepEqual(summarizeTradeFills(sampleFills), { boughtQuote: 1, soldQuote: 1.01, pnlQuote: -0.01, feesSol: 0.02 });
  const usd = sampleFills.map(f => ({ ...f, quoteAmount: f.quoteAmount * 100 }));
  assert.equal(summarizeTradeFills(usd, 100).pnlQuote, -1);
  assert.equal(summarizeTradeFills(usd, 50).pnlQuote, 0);
  assert.equal(calculatedAmount(0.8 - 1), -0.2);
  assert.equal(calculatedAmount(-0.076488151), -0.076488151);
});

test("guest token names remain distinct from mint addresses and ticker overrides", () => {
  assert.deepEqual(manualTokenIdentity("Alpha", "", ""), { ca: "", name: "Alpha", symbol: "ALPHA" });
  assert.deepEqual(manualTokenIdentity(DIGIT_HEAVY_ADDRESS, "Beta Coin", "$beta"), {
    ca: DIGIT_HEAVY_ADDRESS, name: "Beta Coin", symbol: "BETA",
  });
});
