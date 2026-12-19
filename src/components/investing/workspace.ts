import Decimal from "decimal.js-light";
import {
  assetKey,
  emptyInvestingBook,
  nextDue,
  parseInvestingUpdate,
  parseQuantity,
  utcDay,
  type InvestingBook,
  type InvestmentThesis,
  type InvestmentTransaction,
  type Mark,
  type Position,
  type PurchasePlan,
  type Strategy,
  type Swing,
} from "@/lib/investing";

export type Page =
  | "Overview"
  | "Swings"
  | "Strategies"
  | "Transactions"
  | "Recurring"
  | "Theses"
  | "Performance";
export type Editor =
  | {
      kind: "fill";
      item?: InvestmentTransaction;
      swing?: Swing;
      plan?: PurchasePlan;
      position?: Position;
      side?: "buy" | "sell";
    }
  | { kind: "swing"; item?: Swing; strategy?: Strategy; thesis?: InvestmentThesis }
  | { kind: "strategy"; item?: Strategy }
  | { kind: "recurring"; item?: PurchasePlan }
  | { kind: "thesis"; item?: InvestmentThesis }
  | { kind: "price"; item?: Mark; position: Position }
  | { kind: "reschedule" | "removeReview"; swing: Swing }
  | { kind: "review"; swing: Swing }
  | { kind: "remove"; list: keyof InvestingBook; id: string; label: string }
  | { kind: "data" }
  | { kind: "privacy" | "terms" }
  | { kind: "tour" };
export type Open = (editor: Editor) => void;

export const money = (n: number) => {
  const magnitude = Math.abs(n);
  if (magnitude > 0 && magnitude < 0.00000001) return (n < 0 ? "−" : "") + "$" + magnitude.toExponential(3);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: magnitude > 0 && magnitude < 1 ? 8 : 2,
  }).format(n);
};
export const units = (n: number | string) =>
  typeof n === "string" && !new Decimal(n).eq(Number(n))
    ? n
    : new Intl.NumberFormat("en-US", { maximumFractionDigits: 18 }).format(Number(n));
export const price = (n: number) =>
  n < 0.00000001
    ? money(n)
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 8 }).format(
        n,
      );
export const tone = (n: number) => (n > 0 ? "cj-gain" : n < 0 ? "cj-loss" : "");
export const signed = (n: number) => (n > 0 ? "+" : "") + money(n);
export const status = (p?: Position) =>
  !p ? "Planned" : !p.quantity ? "Closed" : p.sold ? "Partial exit" : "Open";
export function download(book: InvestingBook, draft = false) {
  const blob = new Blob([JSON.stringify({ version: 2, book }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `crypto-investing${draft ? "-unsaved" : ""}-${utcDay()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function readBackup(source: string) {
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new Error("Choose a valid investing JSON export.");
  }
  if (![1, 2].includes(parsed?.version) || !parsed?.book)
    throw new Error("Choose a v1 or v2 investing export.");
  if (
    Object.keys(parsed.book).some(
      (key) => !["transactions", "plans", "theses", "marks", "swings", "strategies"].includes(key),
    )
  ) {
    throw new Error("This export contains unknown sections. Nothing was replaced.");
  }
  return parseInvestingUpdate(parsed.book);
}
function upsert<T extends { id: string }>(list: T[] | undefined, row: T) {
  return list?.some((item) => item.id === row.id)
    ? list.map((item) => (item.id === row.id ? row : item))
    : [...(list ?? []), row];
}
export function decimalInput(source: string) {
  const value = source.trim().replace(",", ".");
  if (value.length > 64 || !/^([0-9]+(\.[0-9]*)?|\.[0-9]+)(e[+-]?\d{1,3})?$/i.test(value)) {
    throw new Error("Enter a number without spaces or thousands separators.");
  }
  const number = Number(value);
  if (!Number.isFinite(number) || !new Decimal(value).eq(number))
    throw new Error("That value would lose precision. Use fewer significant digits.");
  return number;
}

export function updateBook(
  book: InvestingBook,
  editor: Editor,
  fields: FormData,
  restored?: InvestingBook,
): InvestingBook {
  const get = (name: string) => String(fields.get(name) ?? "").trim();
  const amount = (name: string) => decimalInput(get(name));
  const common = { asset: get("asset").toUpperCase(), network: get("network").toLowerCase() };
  const id = "item" in editor && editor.item ? editor.item.id : crypto.randomUUID();
  switch (editor.kind) {
    case "fill": {
      const { item, plan, swing } = editor;
      if (plan && (!plan.active || get("side") !== "buy" || assetKey(common) !== assetKey(plan))) {
        throw new Error("Only a completed buy of the scheduled asset can advance this reminder.");
      }
      const swingId = item?.swingId ?? swing?.id;
      if (editor.side && get("side") !== editor.side)
        throw new Error("Start a new entry to change this action.");
      if (swingId && book.swings?.find((s) => s.id === swingId)?.review)
        throw new Error("Remove the review before changing a completed swing.");
      if (get("date") > utcDay())
        throw new Error("Record only completed trades. Use a swing plan for a future order.");
      const row = {
        ...common,
        id,
        date: get("date"),
        side: get("side") as InvestmentTransaction["side"],
        quantity: parseQuantity(get("quantity")),
        priceUsd: amount("priceUsd"),
        feeUsd: amount("feeUsd"),
        note: get("note"),
        ...(swingId ? { swingId } : {}),
      };
      return {
        ...book,
        transactions: upsert(book.transactions, row),
        plans: plan
          ? book.plans.map((p) => (p.id === plan.id ? { ...p, nextDate: nextDue(p) } : p))
          : book.plans,
      };
    }
    case "swing": {
      if (editor.item && book.transactions.some((t) => t.swingId === id))
        throw new Error("A filled plan is locked.");
      const strategy = book.strategies?.find((item) => item.id === get("strategyId"));
      const sameSnapshot = editor.item && editor.item.strategyId === strategy?.id;
      const rules = sameSnapshot ? editor.item!.checks.map((check) => check.rule) : (strategy?.rules ?? []);
      const row = {
        ...common,
        id,
        setup: get("setup"),
        timeframe: get("timeframe"),
        rationale: get("rationale"),
        exitRule: get("exitRule"),
        entry: amount("entry"),
        stop: amount("stop"),
        target: amount("target"),
        quantity: amount("quantity"),
        reviewDate: get("reviewDate"),
        strategyId: strategy?.id,
        checks: rules.map((rule, index) => ({ rule, done: fields.has("check" + index) })),
      };
      return { ...book, swings: upsert(book.swings, row) };
    }
    case "strategy":
      return {
        ...book,
        strategies: upsert(book.strategies, {
          id,
          name: get("name"),
          timeframe: get("timeframe"),
          rules: get("rules")
            .split(/\r?\n/)
            .map((x) => x.trim())
            .filter(Boolean),
          exitRule: get("exitRule"),
        }),
      };
    case "reschedule":
      return { ...book, swings: upsert(book.swings, { ...editor.swing, reviewDate: get("reviewDate") }) };
    case "removeReview":
      return { ...book, swings: upsert(book.swings, { ...editor.swing, review: undefined }) };
    case "review":
      return {
        ...book,
        swings: upsert(book.swings, {
          ...editor.swing,
          review: {
            wouldRepeat: get("wouldRepeat") as "yes" | "no" | "unsure",
            exitReason: get("exitReason"),
            lesson: get("lesson"),
            reviewedOn: utcDay(),
          },
        }),
      };
    case "price":
      if (get("date") > utcDay() || get("date") < editor.position.last)
        throw new Error("Choose a price date from the latest fill through today.");
      return {
        ...book,
        marks: upsert(book.marks, {
          id,
          asset: editor.position.asset,
          network: editor.position.network,
          priceUsd: amount("priceUsd"),
          date: get("date"),
        }),
      };
    case "recurring":
      return {
        ...book,
        plans: upsert(book.plans, {
          ...common,
          id,
          budgetUsd: amount("budgetUsd"),
          everyDays: amount("everyDays"),
          nextDate: get("nextDate"),
          active: editor.item?.active ?? true,
        }),
      };
    case "thesis": {
      if (["reasoning", "risks", "invalidation", "horizon"].some((key) => !get(key)))
        throw new Error("Complete the thesis before saving.");
      return {
        ...book,
        theses: upsert(book.theses, {
          ...common,
          id,
          horizon: get("horizon"),
          reviewDate: get("reviewDate"),
          reasoning: get("reasoning"),
          risks: get("risks"),
          invalidation: get("invalidation"),
        }),
      };
    }
    case "remove": {
      const fill = editor.list === "transactions" && book.transactions.find((item) => item.id === editor.id);
      if (fill && fill.swingId && book.swings?.find((s) => s.id === fill.swingId)?.review) {
        throw new Error("Remove the review before changing a completed swing.");
      }
      return { ...book, [editor.list]: book[editor.list]?.filter((item) => item.id !== editor.id) };
    }
    case "data":
      if (restored && get("confirm") === "REPLACE") return restored;
      if (!restored && get("confirm") === "CLEAR") return emptyInvestingBook();
      throw new Error(
        restored ? "Type REPLACE to restore this file." : "Type CLEAR to remove investing records.",
      );
    default:
      throw new Error("Choose an editor first.");
  }
}
