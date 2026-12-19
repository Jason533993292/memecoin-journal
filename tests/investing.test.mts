import assert from "node:assert/strict";
import test from "node:test";
import { access, owner } from "./fixtures/investingOwner.mts";
const { canUseInvesting } = access;
import {
  calculatePositions,
  parseInvestingBook,
  emptyInvestingBook,
  type InvestmentTransaction,
} from "../src/lib/investing.ts";
const buy: InvestmentTransaction = {
  id: "a",
  asset: "BTC",
  network: "bitcoin",
  side: "buy",
  quantity: 2,
  priceUsd: 100,
  feeUsd: 2,
  date: "2026-12-01",
  note: "",
};
test("only the verified preview owner is eligible", () => {
  assert.equal(canUseInvesting(owner, true), true);
  assert.equal(canUseInvesting(owner, false), false);
  assert.equal(canUseInvesting(owner.toUpperCase(), true), true);
  assert.equal(canUseInvesting(owner + " ", true), false);
  assert.equal(canUseInvesting(owner.replace("@", "+test@"), true), false);
  for (const verified of ["true", undefined, 1, null]) assert.equal(canUseInvesting(owner, verified), false);
  assert.equal(canUseInvesting("someone@example.com", true), false);
});
test("buys retain cost; partial and complete sales realize only released cost and fees", () => {
  assert.deepEqual(calculatePositions([buy])[0], {
    asset: "BTC",
    network: "bitcoin",
    quantity: 2,
    costUsd: 202,
    realizedUsd: 0,
  });
  const sell = {
    ...buy,
    id: "b",
    side: "sell" as const,
    quantity: 1,
    priceUsd: 150,
    feeUsd: 1,
    date: "2026-12-02",
  };
  const p = calculatePositions([buy, sell])[0];
  assert.equal(p.quantity, 1);
  assert.equal(p.costUsd, 101);
  assert.equal(p.realizedUsd, 48);
  const closed = calculatePositions([buy, sell, { ...sell, id: "c" }])[0];
  assert.equal(closed.quantity, 0);
  assert.equal(closed.costUsd, 0);
  assert.equal(closed.realizedUsd, 96);
});
test("average cost, distinct networks and re-entry are handled without fabricating holdings", () => {
  const p = calculatePositions([buy, { ...buy, id: "b", quantity: 2, priceUsd: 200, feeUsd: 0 }])[0];
  assert.equal(p.costUsd, 602);
  assert.equal(p.quantity, 4);
  assert.equal(calculatePositions([buy, { ...buy, id: "b", network: "other" }]).length, 2);
  assert.throws(() => calculatePositions([{ ...buy, side: "sell" }]), /exceeds/);
  const reentered = calculatePositions([
    buy,
    { ...buy, id: "b", side: "sell", priceUsd: 120 },
    { ...buy, id: "c", date: "2026-12-02" },
  ])[0];
  assert.equal(reentered.costUsd, 202);
});
test("invalid input and duplicate identifiers are rejected", () => {
  for (const tx of [
    { ...buy, quantity: NaN },
    { ...buy, priceUsd: -1 },
    { ...buy, feeUsd: -2 },
    { ...buy, date: "bad" },
  ])
    assert.throws(() => parseInvestingBook({ ...emptyInvestingBook(), transactions: [tx] }));
  assert.throws(() => parseInvestingBook({ ...emptyInvestingBook(), transactions: [buy, buy] }), /duplicate/);
  assert.deepEqual(parseInvestingBook(emptyInvestingBook()), emptyInvestingBook());
});
test("reminders and theses survive validation; invalid cadence and dates fail", () => {
  const plan = {
    id: "p",
    asset: "BTC",
    network: "bitcoin",
    budgetUsd: 50,
    everyDays: 7,
    nextDate: "2026-12-03",
    active: true,
  };
  const thesis = {
    id: "t",
    asset: "BTC",
    network: "bitcoin",
    reasoning: "Long term",
    risks: "Volatility",
    invalidation: "Thesis breaks",
    horizon: "2 years",
    reviewDate: "2027-01-03",
  };
  const book = { transactions: [], plans: [plan], theses: [thesis] };
  assert.deepEqual(parseInvestingBook(book), book);
  assert.throws(() => parseInvestingBook({ ...book, plans: [{ ...plan, everyDays: 0 }] }));
  assert.throws(() => parseInvestingBook({ ...book, theses: [{ ...thesis, reviewDate: "2026-02-31" }] }));
});
