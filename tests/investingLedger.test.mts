import assert from "node:assert/strict";
import test from "node:test";
import {
  assetKey,
  buildLedger,
  emptyInvestingBook,
  fillAmount,
  nextDue,
  parseInvestingBook,
  parseQuantity,
  performance,
  previewSale,
  riskMetrics,
  sizeFromRisk,
  total,
  valuation,
  type InvestmentTransaction,
  type InvestingBook,
  type Mark,
  type Swing,
} from "../src/lib/investing.ts";

const first: InvestmentTransaction = {
  id: "buy",
  asset: "ETH",
  network: "Ethereum",
  side: "buy",
  quantity: 2,
  priceUsd: 100,
  feeUsd: 2,
  date: "2024-02-28",
  note: "",
  swingId: "s1",
};
const sell: InvestmentTransaction = {
  ...first,
  id: "sell",
  side: "sell",
  quantity: 1,
  priceUsd: 110,
  feeUsd: 1,
  date: "2024-02-29",
};
const last: InvestmentTransaction = { ...sell, id: "last", priceUsd: 115, date: "2024-03-01" };
const plan: Swing = {
  id: "s1",
  asset: first.asset,
  network: "ethereum",
  entry: 100,
  stop: 95,
  target: 115,
  quantity: 2,
  setup: "Retest",
  timeframe: "4H",
  exitRule: "Close below breakout",
  rationale: "Retest after close",
  reviewDate: "2024-03-01",
  checks: [{ rule: "Confirm", done: true }],
};
const review = {
  wouldRepeat: "yes" as const,
  exitReason: "Target",
  lesson: "Log the stop",
  reviewedOn: "2024-03-02",
};
const book: InvestingBook = { ...emptyInvestingBook(), transactions: [first, sell, last], swings: [plan] };
const mark: Mark = { asset: "ETH", network: "ethereum", id: "price", priceUsd: 125, date: "2024-02-29" };

test("plans have no financial effect and invalid levels are rejected", () => {
  assert.deepEqual(buildLedger([]), []);
  assert.deepEqual(riskMetrics(plan), { cost: 200, risk: 10, reward: 30, multiple: 3 });
  assert.equal(performance([plan], []).meanR, null);
  for (const change of [
    { stop: 100 },
    { stop: 0 },
    { entry: 0 },
    { quantity: -1 },
    { target: 99 },
    { target: Infinity },
    { quantity: NaN },
  ]) {
    const next = { ...plan, ...change };
    assert.equal(riskMetrics(next), null);
    assert.throws(() => parseInvestingBook({ ...book, swings: [next] }), /stop below/);
  }
  assert.equal(sizeFromRisk(100, 95, 10), 2);
  assert.equal(sizeFromRisk(0.3, 0.2, 0.1), 1);
  assert.equal(sizeFromRisk(4, 1, 1), 0.333333333333333);
  for (const values of [
    [100, 100, 10],
    [100, 101, 10],
    [0, -1, 2],
    [5, 4, 0],
    [1, 0.99, Infinity],
  ]) {
    assert.equal(sizeFromRisk(...values), null);
  }
});

test("weighted entry, partial realized profit and full close reproduce the tutorial with both fees", () => {
  assert.equal(fillAmount(first), 202);
  assert.equal(fillAmount(sell), 109);
  const [open] = buildLedger([first]);
  assert.equal(open.costUsd, 202);
  assert.equal(open.realizedUsd, 0);
  assert.equal(open.average, 101);
  const [partial] = buildLedger([sell, first]);
  assert.equal(partial.realizedUsd, 8);
  assert.equal(partial.costUsd, 101);
  assert.equal(partial.quantity, 1);
  assert.equal(performance([plan], [partial]).count, 0);
  const [closed] = buildLedger([last, first, sell]);
  assert.equal(closed.average, null);
  assert.equal(closed.invested, 202);
  assert.equal(closed.costUsd, 0);
  assert.equal(closed.fees, 4);
  assert.equal(closed.entryPrice, 100);
  assert.equal(closed.exitPrice, 112.5);
  assert.equal(closed.realizedUsd, 21);
  assert.deepEqual(performance([plan], [closed]), { net: 21, wins: 1, count: 1, meanR: 2.1 });
});

test("new buys after a partial sale average only the remaining units", () => {
  const add = { ...first, id: "add", quantity: 1, priceUsd: 200, feeUsd: 1, date: "2024-02-29" };
  const [p] = buildLedger([first, sell, add]);
  assert.equal(p.average, 151);
  assert.equal(p.costUsd, 302);
  assert.equal(p.realizedUsd, 8);
  assert.equal(p.fees, 4);
  const [close] = buildLedger([first, sell, add, { ...last, quantity: 2, priceUsd: 170 }]);
  assert.equal(close.realizedUsd, 45);
});

test("a sale uses only the available lot at that point in the recorded execution order", () => {
  assert.deepEqual(previewSale([first, sell, last], sell), { held: "2", result: 8 });
  assert.deepEqual(previewSale([first, sell, last], last), { held: "1", result: 13 });
  assert.equal(previewSale([first], { ...sell, date: "2024-02-27" }), null);
  assert.equal(previewSale([first, sell], { ...first, side: "sell", date: "2024-03-12" }), null);
  assert.equal(previewSale([first, sell], { ...last, quantity: 1.00001 }), null);
  const sameDay = { ...sell, date: first.date };
  assert.throws(() => buildLedger([sameDay, first]), /exceeds/);
  assert.equal(buildLedger([first, sameDay])[0].realizedUsd, 8);
});

test("independent spot, network and swing balances cannot cover a sale from a different plan", () => {
  const spot = { ...first, swingId: undefined, id: "spot", quantity: 10 };
  const second = { ...first, swingId: "s2", id: "entry2", quantity: 3 };
  const other = { ...spot, id: "arb", network: "arbitrum", quantity: 9 };
  const p = buildLedger([spot, first, second, other, sell, last]);
  assert.deepEqual(
    p.map((x) => x.quantity),
    [10, 0, 3, 9],
  );
  assert.equal(total(p.map((x) => x.realizedUsd)), 21);
  assert.throws(() => buildLedger([spot, other, first, { ...sell, quantity: 3 }]), /exceeds/);
  assert.throws(
    () => buildLedger([...book.transactions, { ...first, id: "again", date: last.date }]),
    /already closed/,
  );
  assert.throws(
    () => parseInvestingBook({ ...book, transactions: [{ ...first, network: "other" }] }),
    /same asset/,
  );
  assert.notEqual(assetKey({ network: "A:B", asset: "C" }), assetKey({ network: "A", asset: "B:C" }));
});

test("fractional units, dust and an exact final sale survive JSON without a rounded open balance", () => {
  const a = { ...first, quantity: 0.1, priceUsd: 0.3, feeUsd: 0.001 };
  const b = { ...first, id: "two", quantity: 0.2, priceUsd: 0.1, feeUsd: 0.001 };
  const [p] = buildLedger([a, b, { ...sell, quantity: 0.3, priceUsd: 0.5, feeUsd: 0.001 }]);
  assert.equal(p.quantity, 0);
  assert.equal(p.realizedUsd, 0.097);
  const legacy = { ...first, quantity: 1 };
  const dust = { ...first, id: "dust", quantity: parseQuantity("1e-18"), feeUsd: 0 };
  const open = buildLedger([legacy, dust])[0];
  assert.equal(open.quantityText, "1.000000000000000001");
  const exit = { ...sell, quantity: parseQuantity(open.quantityText), priceUsd: 100, feeUsd: 1 };
  const restored = parseInvestingBook(
    JSON.parse(JSON.stringify({ ...book, transactions: [legacy, dust, exit] })),
  );
  assert.equal(restored.transactions.at(-1)?.quantity, "1.000000000000000001");
  const [closed] = buildLedger(restored.transactions);
  assert.equal(closed.quantity, 0);
  assert.equal(closed.costUsd, 0);
  assert.equal(closed.realizedUsd, -3);
  assert.equal(parseQuantity("0,25"), 0.25);
  for (const bad of ["0", "-1", "1.2.3", "1,234.1", "1e-19", "1e16", "NaN", "0xff", "2 000"]) {
    assert.throws(() => parseQuantity(bad));
  }
});

test("open valuations require a matching dated mark and never change realized profit", () => {
  const [p] = buildLedger([first, sell]);
  assert.equal(valuation(p, []), null);
  for (const change of [
    { date: first.date },
    { network: "other" },
    { asset: "BTC" },
    { date: "9999-12-01" },
  ]) {
    assert.equal(valuation(p, [{ ...mark, ...change }]), null);
  }
  assert.deepEqual(valuation(p, [mark]), { price: 125, value: 125, unrealized: 24, date: mark.date });
  assert.equal(p.realizedUsd, 8);
  assert.equal(valuation(buildLedger(book.transactions)[0], [{ ...mark, date: last.date }]), null);
  assert.throws(
    () => parseInvestingBook({ ...book, marks: [mark, { ...mark, id: "other", network: " ETHEREUM " }] }),
    /one dated/,
  );
});

test("a review requires a completed swing and nested fields are stripped from backups", () => {
  const withReview = { ...plan, review };
  for (const transactions of [[], [first], [first, sell]]) {
    assert.throws(() => parseInvestingBook({ ...book, transactions, swings: [withReview] }), /review/);
  }
  const clean = parseInvestingBook({
    ...book,
    swings: [
      {
        ...withReview,
        other: 7,
        review: { ...review, unknown: 1 },
        checks: [{ ...plan.checks[0], unexpected: 2 }],
      },
    ],
  });
  assert.deepEqual(clean.swings, [withReview]);
  assert.throws(
    () => parseInvestingBook({ ...book, swings: [{ ...plan, strategyId: "missing" }] }),
    /strategy/,
  );
  assert.throws(() =>
    parseInvestingBook({ ...book, swings: [{ ...plan, checks: [{ rule: "bad", done: "yes" }] }] }),
  );
  const setup = { id: "one", name: "Test", timeframe: "Daily", rules: ["Checklist"], exitRule: "Stop" };
  assert.throws(
    () => parseInvestingBook({ ...book, strategies: [setup, { ...setup, id: "two", name: " test " }] }),
    /distinct/,
  );
  assert.throws(() => parseInvestingBook({ ...book, transactions: [{ ...first, quantity: "-1" }] }));
});

test("large deterministic set of partial exits conserves USD cash flows to the cent", () => {
  // Independent integer-cent reference across repeated scale-ins and exits.
  for (let i = 1; i <= 200; i++) {
    const buys = [i + 10, 3, 17];
    const sells = [3, 1, i + 6, 20];
    const fills: InvestmentTransaction[] = [];
    let cents = 0;
    for (const [side, amounts] of [
      ["buy", buys],
      ["sell", sells],
    ] as const) {
      for (const q of amounts) {
        const unit = 700 + ((i * 29 + fills.length * 73) % 247);
        const fee = (i + fills.length) % 23;
        cents += (side === "sell" ? 1 : -1) * q * unit - fee;
        fills.push({
          ...first,
          id: String(fills.length),
          side,
          quantity: q,
          priceUsd: unit / 100,
          feeUsd: fee / 100,
        });
      }
    }
    const result = buildLedger(fills)[0];
    assert.equal(result.quantity, 0);
    assert.equal(result.costUsd, 0);
    assert.equal(result.realizedUsd, cents / 100);
  }
});

test("UTC intervals and leap years do not shift by local time or DST", () => {
  const p = {
    id: "r",
    asset: "BTC",
    network: "bitcoin",
    budgetUsd: 200,
    nextDate: "2024-02-28",
    everyDays: 1,
    active: true,
  };
  assert.equal(nextDue(p), "2024-02-29");
  assert.equal(nextDue({ ...p, nextDate: "2024-12-31" }), "2025-01-01");
  assert.equal(nextDue({ ...p, nextDate: "2024-03-30", everyDays: 7 }), "2024-04-06");
  assert.throws(() => parseInvestingBook({ ...book, plans: [{ ...p, nextDate: "9999-12-31" }] }));
});
