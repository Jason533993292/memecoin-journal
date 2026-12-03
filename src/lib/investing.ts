export const INVESTING_ADMIN = "philippekojoanaman@gmail.com";
export function canUseInvesting(email: unknown, verified: unknown) {
  return verified === true && typeof email === "string" && email.toLowerCase() === INVESTING_ADMIN;
}
export type InvestmentTransaction = { id: string; asset: string; network: string; side: "buy" | "sell"; quantity: number; priceUsd: number; feeUsd: number; date: string; note: string };
export type PurchasePlan = { id: string; asset: string; network: string; budgetUsd: number; everyDays: number; nextDate: string; active: boolean };
export type InvestmentThesis = { id: string; asset: string; network: string; reasoning: string; risks: string; invalidation: string; horizon: string; reviewDate: string };
export type InvestingBook = { transactions: InvestmentTransaction[]; plans: PurchasePlan[]; theses: InvestmentThesis[] };
export const emptyInvestingBook = (): InvestingBook => ({ transactions: [], plans: [], theses: [] });
const text = (v: unknown, max = 2000): v is string => typeof v === "string" && v.length <= max;
const positive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 1e15;
const date = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const asset = (v: unknown): v is string => typeof v === "string" && /^[A-Z0-9][A-Z0-9._:-]{0,79}$/.test(v);
export function parseInvestingBook(value: unknown): InvestingBook {
  if (!value || typeof value !== "object") throw new Error("Invalid investing records.");
  const b = value as InvestingBook;
  for (const list of [b.transactions, b.plans, b.theses]) {
    if (!Array.isArray(list) || list.length > 1000 || list.some(x => !x || !text(x.id, 100) || !x.id || !asset(x.asset) || !text(x.network, 80) || !x.network.trim()) || new Set(list.map(x => x.id)).size !== list.length) throw new Error("Invalid or duplicate records (maximum 1,000 per section).");
  }
  for (const t of b.transactions) if (!['buy', 'sell'].includes(t.side) || !positive(t.quantity) || !positive(t.priceUsd) || !Number.isFinite(t.quantity * t.priceUsd) || typeof t.feeUsd !== 'number' || !Number.isFinite(t.feeUsd) || t.feeUsd < 0 || !date(t.date) || !text(t.note)) throw new Error("Check transaction amounts, fees and date.");
  for (const p of b.plans) if (!positive(p.budgetUsd) || !Number.isInteger(p.everyDays) || p.everyDays < 1 || p.everyDays > 365 || !date(p.nextDate) || typeof p.active !== 'boolean') throw new Error("Check recurring purchase schedule.");
  for (const t of b.theses) if (![t.reasoning, t.risks, t.invalidation, t.horizon].every(x => text(x)) || !date(t.reviewDate)) throw new Error("Check thesis fields and review date.");
  calculatePositions(b.transactions);
  // Strip unknown fields before storing.
  return { transactions: b.transactions.map(({id,asset,network,side,quantity,priceUsd,feeUsd,date,note}) => ({id,asset,network,side,quantity,priceUsd,feeUsd,date,note})), plans: b.plans.map(({id,asset,network,budgetUsd,everyDays,nextDate,active}) => ({id,asset,network,budgetUsd,everyDays,nextDate,active})), theses: b.theses.map(({id,asset,network,reasoning,risks,invalidation,horizon,reviewDate}) => ({id,asset,network,reasoning,risks,invalidation,horizon,reviewDate})) };
}
export function calculatePositions(transactions: InvestmentTransaction[]) {
  const positions = new Map<string, { asset: string; network: string; quantity: number; costUsd: number; realizedUsd: number }>();
  // Same-day transactions retain their recorded order.
  for (const t of [...transactions].sort((a,b) => a.date.localeCompare(b.date))) {
    const key = `${t.network}:${t.asset}`;
    const p = positions.get(key) ?? { asset: t.asset, network: t.network, quantity: 0, costUsd: 0, realizedUsd: 0 };
    if (t.side === 'buy') { p.quantity += t.quantity; p.costUsd += t.quantity * t.priceUsd + t.feeUsd; }
    else {
      if (t.quantity > p.quantity || p.quantity <= 0) throw new Error(`Sale exceeds recorded holdings for ${t.asset}. Add missing buys first.`);
      const released = p.costUsd * (t.quantity / p.quantity);
      p.realizedUsd += t.quantity * t.priceUsd - t.feeUsd - released;
      p.quantity -= t.quantity; p.costUsd -= released;
      if (p.quantity === 0) p.costUsd = 0;
    }
    if (![p.quantity,p.costUsd,p.realizedUsd].every(Number.isFinite)) throw new Error("Amounts are too large.");
    positions.set(key,p);
  }
  return [...positions.values()];
}
