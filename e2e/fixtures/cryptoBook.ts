import { utcDay, type InvestingBook, type InvestmentTransaction, type Swing } from "../../src/lib/investing";

// Deterministic examples for local browser coverage only.
export function cryptoBook(): InvestingBook {
  const today = utcDay();
  const day = (offset: number) => new Date(Date.parse(today) - offset * 86400000).toISOString().slice(0, 10);
  const strategies = [
    {
      id: "retest",
      name: "Breakout retest",
      timeframe: "4H",
      rules: ["Range high marked", "Retest confirmed"],
      exitRule: "Close back inside the prior range.",
    },
    {
      id: "trend",
      name: "Trend pullback",
      timeframe: "1D",
      rules: ["Trend intact", "Pivot confirmed"],
      exitRule: "Daily close below the prior pivot.",
    },
  ];
  const fills: InvestmentTransaction[] = [];
  const swings: Swing[] = [];
  const examples = [
    ["ETH", "ethereum", 3000, 3200, 2],
    ["BTC", "bitcoin", 92000, 91000, 0.1],
    ["SOL", "solana", 120, 128, 5],
    ["ETH", "ethereum", 3300, 3250, 1],
    ["BTC", "bitcoin", 97000, 100000, 0.1],
    ["SOL", "solana", 140, 152, 8],
    ["ETH", "ethereum", 3150, 3100, 1],
    ["BTC", "bitcoin", 99000, 101000, 0.1],
    ["SOL", "solana", 124, 0, 4],
  ] as const;
  examples.forEach(([asset, network, entry, exit, quantity], index) => {
    const strategy = strategies[index % 2];
    const id = "swing" + index;
    const days = (examples.length - index) * 4;
    swings.push({
      id,
      asset,
      network,
      entry,
      target: Number((entry * 1.1).toFixed(2)),
      stop: Number((entry * 0.95).toFixed(2)),
      quantity,
      timeframe: strategy.timeframe,
      setup: strategy.name,
      strategyId: strategy.id,
      reviewDate: today,
      checks: strategy.rules.map((rule, i) => ({ rule, done: i === 0 || index % 3 !== 1 })),
      exitRule: strategy.exitRule,
      rationale: "Waited for a fresh test of the range before entering.",
      ...(exit && index !== 7
        ? {
            review: {
              exitReason: "Price reached the planned zone.",
              lesson: "Record the level and wait for confirmation.",
              reviewedOn: day(days - 2),
              wouldRepeat: exit > entry ? ("yes" as const) : ("no" as const),
            },
          }
        : {}),
    });
    const buy = {
      asset,
      network,
      swingId: id,
      side: "buy" as const,
      priceUsd: entry,
      quantity,
      date: day(days),
      feeUsd: 1,
      id: "b" + index,
      note: "",
    };
    fills.push(buy);
    if (exit) fills.push({ ...buy, side: "sell", priceUsd: exit, date: day(days - 2), id: "s" + index });
  });
  return {
    strategies,
    swings,
    transactions: [
      {
        id: "hold",
        asset: "BTC",
        network: "bitcoin",
        side: "buy",
        date: day(55),
        priceUsd: 103000,
        quantity: 0.1,
        feeUsd: 4,
        note: "Long-term holding",
      },
      {
        id: "old",
        asset: "ETH",
        network: "ethereum",
        side: "buy",
        date: day(48),
        priceUsd: 3100,
        quantity: 2,
        feeUsd: 5,
        note: "Long-term holding",
      },
      {
        id: "exit",
        asset: "ETH",
        network: "ethereum",
        side: "sell",
        date: day(41),
        priceUsd: 3500,
        quantity: 1,
        feeUsd: 5,
        note: "Rebalance",
      },
      ...fills,
    ],
    plans: [
      {
        id: "plan",
        asset: "ETH",
        network: "ethereum",
        everyDays: 7,
        nextDate: today,
        budgetUsd: 120,
        active: true,
      },
    ],
    marks: [
      { id: "a", asset: "BTC", network: "bitcoin", date: today, priceUsd: 104000 },
      { id: "b", asset: "ETH", network: "ethereum", date: today, priceUsd: 3000 },
      { id: "c", asset: "SOL", network: "solana", date: today, priceUsd: 131 },
    ],
    theses: [
      {
        id: "eth",
        asset: "ETH",
        network: "ethereum",
        reasoning: "Compare quarterly usage to the original investment case.",
        horizon: "One year",
        risks: "Usage and liquidity may decline.",
        invalidation: "Revisit if network activity falls for two quarters.",
        reviewDate: day(-30),
      },
    ],
  };
}
