import Decimal from "decimal.js-light";

// Keep calculations isolated from chart libraries that use Decimal's global defaults.
const D = Decimal.clone({ precision: 96 });
type Asset = { asset: string; network: string };
export type InvestmentTransaction = Asset & {
  id: string;
  side: "buy" | "sell";
  // Retain full token precision when a numeric JSON field would round the fill.
  quantity: number | string;
  priceUsd: number;
  feeUsd: number;
  date: string;
  note: string;
  swingId?: string;
};
export type PurchasePlan = Asset & {
  id: string;
  budgetUsd: number;
  everyDays: number;
  nextDate: string;
  active: boolean;
};
export type InvestmentThesis = Asset & {
  id: string;
  reasoning: string;
  risks: string;
  invalidation: string;
  horizon: string;
  reviewDate: string;
};
export type Strategy = {
  id: string;
  name: string;
  timeframe: string;
  rules: string[];
  exitRule: string;
};
export type SwingReview = {
  wouldRepeat: "yes" | "no" | "unsure";
  exitReason: string;
  lesson: string;
  reviewedOn: string;
};
export type Swing = Asset & {
  id: string;
  // Snapshot the rules so editing a strategy never rewrites an earlier plan.
  strategyId?: string;
  setup: string;
  timeframe: string;
  checks: { rule: string; done: boolean }[];
  rationale: string;
  exitRule: string;
  entry: number;
  stop: number;
  target: number;
  quantity: number;
  reviewDate: string;
  review?: SwingReview;
};
export type Mark = Asset & { id: string; priceUsd: number; date: string };

// Optional sections preserve existing accounts and v1 exports without a migration.
export type InvestingBook = {
  transactions: InvestmentTransaction[];
  plans: PurchasePlan[];
  theses: InvestmentThesis[];
  strategies?: Strategy[];
  swings?: Swing[];
  marks?: Mark[];
};
export const emptyInvestingBook = (): InvestingBook => ({ transactions: [], plans: [], theses: [] });
export const investingLimit = 45_000;
export const utcDay = () => new Date().toISOString().slice(0, 10);
export const assetKey = (item: Asset) => JSON.stringify([item.network.trim().toLowerCase(), item.asset]);
export function nextDue(plan: PurchasePlan) {
  const d = new Date(plan.nextDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + plan.everyDays);
  return d.toISOString().slice(0, 10);
}
function validQuantity(value: unknown): value is InvestmentTransaction["quantity"] {
  if (typeof value === "number") return positive(value); // v1 stores numeric quantities.
  return (
    typeof value === "string" &&
    /^\d{1,16}(?:\.\d{1,18})?$/.test(value) &&
    new D(value).gt(0) &&
    new D(value).lte(1e15)
  );
}

export function parseQuantity(raw: string): InvestmentTransaction["quantity"] {
  const clean = raw.trim().replace(",", ".");
  if (clean.length > 64 || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d{1,3})?$/i.test(clean)) {
    throw new Error("Enter a positive quantity without thousands separators.");
  }
  const exact = new D(clean);
  if (exact.decimalPlaces() > 18 || exact.lte(0) || exact.gt(1e15)) {
    throw new Error("Use a positive quantity up to 10¹⁵ units with at most 18 decimal places.");
  }
  return exact.eq(exact.toNumber()) ? exact.toNumber() : exact.toFixed();
}

export function fillAmount(t: Pick<InvestmentTransaction, "side" | "quantity" | "priceUsd" | "feeUsd">) {
  return new D(t.quantity)
    .times(t.priceUsd)
    .plus(t.side === "buy" ? t.feeUsd : -t.feeUsd)
    .toNumber();
}

// Size from a user-entered price risk. Round downward so the displayed
// quantity never exceeds the stated budget before fees and execution costs.
export function sizeFromRisk(entry: number, stop: number, budget: number) {
  if (![entry, stop, budget].every(positive) || stop >= entry) return null;
  const quantity = new D(budget)
    .div(new D(entry).minus(stop))
    .toSignificantDigits(15, D.ROUND_DOWN)
    .toDecimalPlaces(18, D.ROUND_DOWN)
    .toNumber();
  return positive(quantity) ? quantity : null;
}

export function riskMetrics(plan: Pick<Swing, "entry" | "target" | "stop" | "quantity">) {
  if (
    ![plan.entry, plan.target, plan.stop, plan.quantity].every(positive) ||
    plan.stop >= plan.entry ||
    plan.target <= plan.entry
  )
    return null;
  const risk = new D(plan.entry).minus(plan.stop).times(plan.quantity);
  const reward = new D(plan.target).minus(plan.entry).times(plan.quantity);
  return {
    cost: new D(plan.entry).times(plan.quantity).toNumber(),
    risk: risk.toNumber(),
    reward: reward.toNumber(),
    multiple: reward.div(risk).toNumber(),
  };
}

const text = (v: unknown, max = 2000): v is string =>
  typeof v === "string" && v.length <= max && !v.includes("\u0000");
const required = (v: unknown, max?: number): v is string => text(v, max) && !!v.trim();
const positive = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 1e-18 && v <= 1e15;
const date = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const asset = (v: unknown): v is string => typeof v === "string" && /^[A-Z0-9][A-Z0-9._:-]{0,79}$/.test(v);
function checkRecords(items: { id: string }[]) {
  if (
    !Array.isArray(items) ||
    items.length > 1000 ||
    items.some((item) => !item || !required(item.id, 100)) ||
    new Set(items.map((item) => item.id)).size !== items.length
  ) {
    throw new Error("Invalid or duplicate records (maximum 1,000 per section).");
  }
}

export function parseInvestingBook(value: unknown): InvestingBook {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid investing records.");
  const { transactions, plans, theses, swings = [], strategies = [], marks = [] } = value as InvestingBook;
  checkRecords(strategies);
  for (const list of [transactions, plans, theses, swings, marks]) {
    checkRecords(list);
    if (list.some((item) => !asset(item.asset) || !required(item.network, 80))) {
      throw new Error("Use an asset code such as BTC and a network name.");
    }
  }
  const strategyIds = new Set(strategies.map((item) => item.id));
  const names = new Set<string>();
  for (const s of strategies) {
    if (
      !required(s.name, 80) ||
      !required(s.timeframe, 80) ||
      !required(s.exitRule) ||
      !Array.isArray(s.rules) ||
      !s.rules.length ||
      s.rules.length > 12 ||
      !s.rules.every((rule) => required(rule, 250))
    ) {
      throw new Error(
        "Give the strategy a name, timeframe, exit rule and 1–12 checklist lines of up to 250 characters.",
      );
    }
    const name = s.name.trim().toLowerCase();
    if (names.has(name)) throw new Error("Give each strategy a distinct name.");
    names.add(name);
  }
  const swingMap = new Map(swings.map((s) => [s.id, s]));
  for (const s of swings) {
    if (s.strategyId !== undefined && !strategyIds.has(s.strategyId)) {
      throw new Error("This strategy is linked to a swing. Keep the strategy for its history.");
    }
    if (
      !required(s.setup, 80) ||
      !required(s.timeframe, 80) ||
      !required(s.rationale) ||
      !required(s.exitRule) ||
      !date(s.reviewDate) ||
      !Array.isArray(s.checks) ||
      s.checks.length > 12 ||
      !s.checks.every((c) => c && required(c.rule, 250) && typeof c.done === "boolean")
    ) {
      throw new Error("Check the setup, timeframe, entry reason, exit rule, checklist and review date.");
    }
    if (!riskMetrics(s))
      throw new Error(
        "For a spot swing, use a positive quantity and put the stop below entry and the target above entry.",
      );
    const r = s.review;
    if (
      r !== undefined &&
      (!r ||
        !["yes", "no", "unsure"].includes(r.wouldRepeat) ||
        !required(r.exitReason) ||
        !required(r.lesson) ||
        !date(r.reviewedOn))
    ) {
      throw new Error("Record the exit reason, lesson and whether you would repeat this swing.");
    }
  }
  for (const t of transactions) {
    if (
      !["buy", "sell"].includes(t.side) ||
      !validQuantity(t.quantity) ||
      !positive(t.priceUsd) ||
      !(t.feeUsd === 0 || positive(t.feeUsd)) ||
      !date(t.date) ||
      !text(t.note)
    ) {
      throw new Error("Check transaction amounts, fees and date.");
    }
    if (t.swingId !== undefined) {
      const parent = swingMap.get(t.swingId);
      if (!parent || assetKey(t) !== assetKey(parent))
        throw new Error("The fill must belong to a swing with the same asset and network.");
    }
  }
  for (const p of plans) {
    if (
      !positive(p.budgetUsd) ||
      !Number.isInteger(p.everyDays) ||
      p.everyDays < 1 ||
      p.everyDays > 365 ||
      !date(p.nextDate) ||
      typeof p.active !== "boolean" ||
      !date(nextDue(p))
    ) {
      throw new Error("Check the budget, reminder date and interval of 1–365 whole days.");
    }
  }
  for (const t of theses) {
    if (![t.reasoning, t.risks, t.invalidation, t.horizon].every((x) => text(x)) || !date(t.reviewDate)) {
      throw new Error("Check thesis fields and review date.");
    }
  }
  if (
    new Set(marks.map(assetKey)).size !== marks.length ||
    marks.some((m) => !date(m.date) || !positive(m.priceUsd))
  ) {
    throw new Error("Use one dated, positive USD price per asset and network.");
  }
  const ledger = buildLedger(transactions);
  const closed = new Set(ledger.filter((p) => p.quantity === 0).map((p) => p.swingId));
  for (const s of swings) {
    if (s.review && !closed.has(s.id))
      throw new Error("Remove the closing review before reopening this swing.");
  }

  // Whitelist nested fields too. Never spread unchecked imports into preferences.
  const clean: InvestingBook = {
    transactions: transactions.map(
      ({ id, asset, network, side, quantity, priceUsd, feeUsd, date, note, swingId }) => ({
        id,
        asset,
        network,
        side,
        quantity,
        priceUsd,
        feeUsd,
        date,
        note,
        ...(swingId ? { swingId } : {}),
      }),
    ),
    plans: plans.map(({ id, asset, network, budgetUsd, everyDays, nextDate, active }) => ({
      id,
      asset,
      network,
      budgetUsd,
      everyDays,
      nextDate,
      active,
    })),
    theses: theses.map(({ id, asset, network, reasoning, risks, invalidation, horizon, reviewDate }) => ({
      id,
      asset,
      network,
      reasoning,
      risks,
      invalidation,
      horizon,
      reviewDate,
    })),
  };
  if (strategies.length)
    clean.strategies = strategies.map(({ id, name, timeframe, rules, exitRule }) => ({
      id,
      name,
      timeframe,
      rules: [...rules],
      exitRule,
    }));
  if (swings.length)
    clean.swings = swings.map(
      ({
        id,
        asset,
        network,
        setup,
        strategyId,
        timeframe,
        checks,
        rationale,
        exitRule,
        entry,
        stop,
        target,
        quantity,
        reviewDate,
        review,
      }) => ({
        id,
        asset,
        network,
        setup,
        ...(strategyId ? { strategyId } : {}),
        timeframe,
        checks: checks.map(({ rule, done }) => ({ rule, done })),
        rationale,
        exitRule,
        entry,
        stop,
        target,
        quantity,
        reviewDate,
        ...(review
          ? {
              review: {
                wouldRepeat: review.wouldRepeat,
                exitReason: review.exitReason,
                lesson: review.lesson,
                reviewedOn: review.reviewedOn,
              },
            }
          : {}),
      }),
    );
  if (marks.length)
    clean.marks = marks.map(({ id, asset, network, priceUsd, date }) => ({
      id,
      asset,
      network,
      priceUsd,
      date,
    }));
  return clean;
}

// Older books remain readable for correction and export. Never accept a new
// execution in the future via an import or API when the editor would refuse it.
export function parseInvestingUpdate(value: unknown): InvestingBook {
  const book = parseInvestingBook(value);
  const today = utcDay();
  if (book.transactions.some((fill) => fill.date > today))
    throw new Error("A trade is dated in the future. Use a plan or reminder for future activity.");
  if (book.marks?.some((mark) => mark.date > today))
    throw new Error("A manual price is dated in the future.");
  if (book.swings?.some((swing) => swing.review && swing.review.reviewedOn > today))
    throw new Error("A completed review is dated in the future.");
  return book;
}

type Holding = Asset & {
  swingId?: string;
  amount: Decimal;
  cost: Decimal;
  realized: Decimal;
  fees: Decimal;
  bought: Decimal;
  sold: Decimal;
  buyGross: Decimal;
  sellGross: Decimal;
  buyFees: Decimal;
  lastSale: Decimal | null;
  opened: string;
  last: string;
};
export type Position = ReturnType<typeof buildLedger>[number];
export function buildLedger(transactions: InvestmentTransaction[]) {
  const holdings = new Map<string, Holding>();
  // Stable sort preserves same-day execution order, including after an edit.
  for (const t of [...transactions].sort((a, b) => a.date.localeCompare(b.date))) {
    const key = JSON.stringify([assetKey(t), t.swingId ?? null]);
    let p = holdings.get(key);
    if (!p) {
      p = {
        asset: t.asset,
        network: t.network,
        swingId: t.swingId,
        amount: new D(0),
        cost: new D(0),
        realized: new D(0),
        fees: new D(0),
        bought: new D(0),
        sold: new D(0),
        buyGross: new D(0),
        sellGross: new D(0),
        buyFees: new D(0),
        lastSale: null,
        opened: t.date,
        last: t.date,
      };
      holdings.set(key, p);
    } else if (p.swingId && p.amount.isZero()) {
      throw new Error("This swing already closed. Start a new swing for a re-entry.");
    }
    const gross = new D(t.quantity).times(t.priceUsd);
    if (t.side === "buy") {
      p.amount = p.amount.plus(t.quantity);
      p.cost = p.cost.plus(gross).plus(t.feeUsd);
      p.bought = p.bought.plus(t.quantity);
      p.buyGross = p.buyGross.plus(gross);
      p.buyFees = p.buyFees.plus(t.feeUsd);
    } else {
      if (p.amount.lt(t.quantity))
        throw new Error(`Sale exceeds recorded holdings for ${t.asset}. Add missing buys first.`);
      // Release all remaining cost on the last fill, including any fractional residue.
      const released = p.amount.eq(t.quantity) ? p.cost : p.cost.times(t.quantity).div(p.amount);
      p.lastSale = gross.minus(t.feeUsd).minus(released);
      p.realized = p.realized.plus(p.lastSale);
      p.amount = p.amount.minus(t.quantity);
      p.cost = p.cost.minus(released);
      p.sold = p.sold.plus(t.quantity);
      p.sellGross = p.sellGross.plus(gross);
    }
    p.fees = p.fees.plus(t.feeUsd);
    p.last = t.date;
  }
  return [...holdings.values()].map((p) => ({
    asset: p.asset,
    network: p.network,
    swingId: p.swingId,
    quantity: p.amount.toNumber(),
    quantityText: p.amount.toFixed(),
    costUsd: p.cost.toNumber(),
    realizedUsd: p.amount.isZero()
      ? p.sellGross.minus(p.buyGross).minus(p.fees).toNumber()
      : p.realized.toDecimalPlaces(36, D.ROUND_HALF_EVEN).toNumber(),
    entryPrice: p.buyGross.div(p.bought).toNumber(),
    exitPrice: p.sold.isZero() ? null : p.sellGross.div(p.sold).toNumber(),
    invested: p.buyGross.plus(p.buyFees).toNumber(),
    lastSale: p.lastSale?.toDecimalPlaces(36, D.ROUND_HALF_EVEN).toNumber() ?? null,
    fees: p.fees.toNumber(),
    bought: p.bought.toNumber(),
    sold: p.sold.toNumber(),
    opened: p.opened,
    last: p.last,
    average: p.amount.isZero() ? null : p.cost.div(p.amount).toNumber(),
  }));
}

// Calculate against only the fills preceding this execution. A backdated sale
// must not borrow a later purchase or use the latest average entry price.
export function previewSale(transactions: InvestmentTransaction[], sale: InvestmentTransaction) {
  const index = transactions.findIndex((item) => item.id === sale.id);
  const prior = transactions.filter(
    (item, i) =>
      (item.date < sale.date || (item.date === sale.date && (index < 0 || i < index))) &&
      item.id !== sale.id &&
      item.swingId === sale.swingId &&
      assetKey(item) === assetKey(sale),
  );
  if (sale.side !== "sell" || !validQuantity(sale.quantity)) return null;
  try {
    const after = buildLedger([...prior, sale])[0];
    return { held: new D(after.quantityText).plus(sale.quantity).toFixed(), result: after.lastSale! };
  } catch {
    // Removing an old buy to preview an edit can invalidate a subsequent sale.
    // Submission validates the entire proposed history and explains the issue.
    return null;
  }
}

export function calculatePositions(transactions: InvestmentTransaction[]) {
  return buildLedger(transactions).map(({ asset, network, quantity, costUsd, realizedUsd }) => ({
    asset,
    network,
    quantity,
    costUsd,
    realizedUsd,
  }));
}

export function valuation(p: Position, marks: Mark[]) {
  const mark = marks.find((m) => assetKey(m) === assetKey(p));
  if (!p.quantity || !mark || mark.date < p.last || mark.date > utcDay()) return null;
  const value = new D(mark.priceUsd).times(p.quantityText);
  return {
    date: mark.date,
    price: mark.priceUsd,
    value: value.toNumber(),
    unrealized: value.minus(p.costUsd).toNumber(),
  };
}
export function total(values: number[]) {
  return values.reduce((sum, n) => sum.plus(n), new D(0)).toNumber();
}
export function performance(swings: Swing[], ledger: Position[]) {
  const closed = swings.flatMap((s) => {
    const position = ledger.find((p) => p.swingId === s.id);
    const plan = riskMetrics(s);
    if (!position || position.quantity || !plan) return [];
    return [{ pnl: position.realizedUsd, r: position.realizedUsd / plan.risk }];
  });
  const count = closed.length;
  return {
    count,
    wins: closed.filter((v) => v.pnl > 0).length,
    net: total(closed.map((v) => v.pnl)),
    meanR: count ? total(closed.map((v) => v.r)) / count : null,
  };
}
