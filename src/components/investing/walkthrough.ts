import type { InvestingBook, InvestmentTransaction, Strategy, Swing } from "@/lib/investing";
import type { Page } from "./workspace";

type Lesson = {
  page: Page;
  target: string;
  title: string;
  copy: string;
  tip: string;
  fills?: 1 | 2 | 3;
};

export const lessons: Lesson[] = [
  {
    page: "Overview",
    target: "basis",
    title: "Start with what you hold",
    copy: "You bought one NOVA for $100. Open cost includes fees on the units you still own.",
    tip: "Let’s try a NOVA swing. Nothing here is saved.",
  },
  {
    page: "Strategies",
    target: "rules",
    title: "Define a repeatable setup",
    copy: "Choose New strategy to set rules. This setup needs a breakout and a retest on the four-hour chart.",
    tip: "Select Use strategy to copy these rules into a plan. Later edits leave that plan intact.",
  },
  {
    page: "Swings",
    target: "plan",
    title: "Plan before you enter",
    copy: "Choose Plan swing, set your entry, stop and target, then add your reason. Enter a size or calculate it from a risk amount.",
    tip: "A plan alone leaves balances unchanged. The first buy locks the plan.",
  },
  {
    page: "Swings",
    target: "levels",
    title: "Read the risk and reward",
    copy: "Two units at $100 with a stop at $95 put $10 at risk. The $115 target offers $30 of planned reward before fees.",
    tip: "One R is the planned price risk. Here the target is 3R.",
  },
  {
    page: "Swings",
    target: "entry",
    title: "Log the actual buy",
    copy: "Use Log entry for an executed order. Our two NOVA units cost $100 each plus a $2 fee.",
    tip: "The swing starts with $202 of cost, or $101 per unit. It has no realized loss.",
  },
  {
    page: "Swings",
    target: "exit",
    title: "Scale out of the position",
    copy: "Use Log exit to record the sale of one unit at $110 with a $1 fee. Use Add buy to record another purchase.",
    tip: "Only the sold unit counts toward realized profit. The other unit stays open.",
    fills: 1,
  },
  {
    page: "Transactions",
    target: "sale",
    title: "What did the sale earn?",
    copy: "You received $109 for a $101 unit after fees. What’s the realized profit?",
    tip: "$109 minus $101 leaves $8. The open unit still has a $101 basis.",
    fills: 2,
  },
  {
    page: "Swings",
    target: "review",
    title: "Close the loop",
    copy: "The last unit sold at $115 with a $1 fee. Choose Review swing to record why you exited and what you’d repeat.",
    tip: "Check fills in Transactions before reviewing. A review locks them until you remove it.",
    fills: 3,
  },
  {
    page: "Performance",
    target: "results",
    title: "Check the result against the plan",
    copy: "The first sale earned $8 and the second earned $13. That’s $21 net after $4 in fees, or 2.10R on $10 of planned risk.",
    tip: "Performance counts one closed swing. Filter by strategy to compare setups.",
    fills: 3,
  },
  {
    page: "Recurring",
    target: "reminder",
    title: "Record a recurring purchase",
    copy: "Set a budget and schedule in New reminder. After buying elsewhere, record the price, quantity and fee here.",
    tip: "Each confirmation advances this reminder by seven days. The journal never places orders.",
  },
  {
    page: "Theses",
    target: "thesis",
    title: "Define when to reconsider",
    copy: "Use New thesis to capture your reasoning, risks, horizon and review date. Choose Edit thesis when the evidence changes.",
    tip: "Choose Plan swing to copy the idea without changing the original thesis.",
  },
  {
    page: "Overview",
    target: "spot",
    title: "Keep long-term holdings separate",
    copy: "Use Log spot trade for long-term buys and sells. Closing the NOVA swing left your original spot unit untouched.",
    tip: "Use Transactions to find and correct a fill. Record same-day fills in execution order.",
    fills: 3,
  },
  {
    page: "Overview",
    target: "price",
    title: "Value an open position",
    copy: "Use Add price to enter a dated USD price. The journal compares it with your remaining cost to estimate unrealized profit or loss.",
    tip: "Prices are manual. An outdated price needs updating after a newer trade.",
    fills: 3,
  },
  {
    page: "Overview",
    target: "queue",
    title: "See what needs attention",
    copy: "The review queue brings together due thesis checks, swing reviews and purchase reminders. Each item opens the relevant record.",
    tip: "Changing a review date moves the reminder. It leaves trade amounts alone.",
    fills: 3,
  },
  {
    page: "Overview",
    target: "export",
    title: "Keep a private copy",
    copy: "Use Data & export to download a backup. Restoring replaces this workspace. The privacy policy and terms are beside it.",
    tip: "Finish returns to your own portfolio. Reopen this tour with Tutorial or the ? key.",
    fills: 3,
  },
];

const asset = { asset: "NOVA", network: "demo" };
const setup: Strategy = {
  id: "practice-strategy",
  name: "Breakout retest",
  timeframe: "4H",
  rules: ["Close above the range", "Hold the level on a retest"],
  exitRule: "Take profit at the target or leave at the stop.",
};

// A single worked example uses the normal ledger. Stepping back reconstructs
// the earlier fills, without ever touching the signed-in user's snapshot.
export function practiceBook(step: Lesson, day: string): InvestingBook {
  const swing: Swing = {
    ...asset,
    id: "practice-swing",
    strategyId: setup.id,
    setup: setup.name,
    timeframe: setup.timeframe,
    checks: setup.rules.map((rule) => ({ rule, done: true })),
    rationale: "The retest held.",
    exitRule: setup.exitRule,
    entry: 100,
    stop: 95,
    target: 115,
    quantity: 2,
    reviewDate: day,
  };
  const shared = { ...asset, date: day, note: "", swingId: swing.id };
  const fills: InvestmentTransaction[] = [
    { ...shared, id: "entry", side: "buy", quantity: 2, priceUsd: 100, feeUsd: 2 },
    { ...shared, id: "partial", side: "sell", quantity: 1, priceUsd: 110, feeUsd: 1 },
    { ...shared, id: "close", side: "sell", quantity: 1, priceUsd: 115, feeUsd: 1 },
  ];
  return {
    strategies: [setup],
    swings: [swing],
    transactions: [
      { ...asset, id: "spot", side: "buy", date: day, quantity: 1, priceUsd: 100, feeUsd: 0, note: "" },
      ...fills.slice(0, step.fills ?? 0),
    ],
    plans: [{ ...asset, id: "weekly", budgetUsd: 50, everyDays: 7, nextDate: day, active: true }],
    theses: [
      {
        ...asset,
        id: "idea",
        reasoning: "Network usage has grown for three months.",
        risks: "A competing network could attract developers.",
        invalidation: "Usage falls for two months in a row.",
        horizon: "6 months",
        reviewDate: day,
      },
    ],
  };
}
