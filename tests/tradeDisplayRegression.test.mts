import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { comparePnlDescending, getTradeBoughtUsd, getTradeSoldUsd } from "../src/lib/tradeCalculations.ts";
import { formatUsd } from "../src/lib/utils.ts";
import type { Trade } from "../src/lib/types.ts";

const trade: Trade = { id: "display", ca: "synthetic", name: "Example", symbol: "EX", wallet: "Test", result: "Win", boughtSol: 2, soldSol: 3, pnlSol: 1, mistakes: [] };

test("missing trade USD amounts stay unavailable; genuine zero stays zero", () => {
  for (const getAmount of [getTradeBoughtUsd, getTradeSoldUsd]) {
    const missing = getAmount(trade, 0);
    assert.equal(missing.value, null);
    assert.equal(formatUsd(missing.value ?? NaN), "—");
    assert.equal(formatUsd(getAmount({ ...trade, boughtUsd: 0, soldUsd: 0 }, 0).value ?? NaN), "$0.00");
  }
  assert.equal(formatUsd(getTradeBoughtUsd({ ...trade, solUsdRate: 80 }, 0).value ?? NaN), "$160.00");
  // Guard the actual drawer bindings against reintroducing a null-to-zero fallback.
  const drawer = readFileSync(new URL("../src/components/TradeDetailDrawer.tsx", import.meta.url), "utf8");
  for (const side of ["Bought", "Sold"]) assert.ok(drawer.includes(`formatUsd(getTrade${side}Usd(trade, solPrice).value ?? NaN)`));
});

test("setup leader changes with currency when historical rates differ", () => {
  const setups = [{ setup: "A", pnlSol: 2, pnlUsd: 100 }, { setup: "B", pnlSol: 1, pnlUsd: 200 }];
  assert.equal([...setups].sort((a, b) => comparePnlDescending(a, b, "SOL"))[0].setup, "A");
  assert.equal([...setups].sort((a, b) => comparePnlDescending(a, b, "USD"))[0].setup, "B");
  assert.equal(comparePnlDescending({ pnlSol: -2, pnlUsd: -100 }, { pnlSol: -1, pnlUsd: -200 }, "USD"), -100);
  assert.equal(comparePnlDescending(setups[0], setups[0], "SOL"), 0);
  const view = readFileSync(new URL("../src/components/StatisticsView.tsx", import.meta.url), "utf8");
  assert.ok(view.includes("comparePnlDescending(a, b, currencyMode)"));
  assert.ok(view.includes("[trades, solPrice, currencyMode]"));
});
