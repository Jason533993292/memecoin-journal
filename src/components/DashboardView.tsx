"use client";

import { JournalHeading } from "./JournalHeading";
import { CoinAvatar } from "./CoinAvatar";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@heroui/react";
import { Trade, JournalRules, AiCoachBrief, GoalSettings } from "../lib/types";
import { formatRealizedPnl, formatSol, getTradeTimestamp } from "../lib/utils";
import { getUsdValueStatus } from "../lib/tradeCalculations";
import {
  Clock3,
  CircleDot,
  ArrowUpRight,
  ArrowRight,
  AlertOctagon,
  SlidersHorizontal,
} from "lucide-react";
import TiltStreakHeatmap from "./TiltStreakHeatmap";
import EquityCurveCard from "./EquityCurveCard";
import GoalTracker from "./GoalTracker";
import { parseLocalStorageValue, useLocalStorageValue, writeLocalStorageValue } from "../lib/useLocalStorage";
import DashboardReviewHub from "./DashboardReviewHub";

interface DashboardViewProps {
  trades: Trade[];
  rules: JournalRules;
  goals: GoalSettings;
  onNavigateTab: (tab: string) => void;
  onOpenNewTrade: () => void;
  onOpenRuleEditor: () => void;
  onOpenGoalEditor: () => void;
  onOpenDailyRecap: () => void;
  aiBrief: AiCoachBrief | null;
  onRefreshAiBrief: () => void;
  loadingAi: boolean;
  loading?: boolean;
  solPrice?: number;
  preferencesStorageKey: string;
  onSelectTrade: (trade: Trade) => void;
  demoMode: boolean;
  onDemoModeChange: (enabled: boolean) => void;
}

type MetricKey = "pnl" | "winRate" | "totalTrades" | "today";
const METRIC_LABELS: Record<MetricKey, string> = {
  pnl: "Net P&L",
  winRate: "Win rate",
  totalTrades: "Total trades",
  today: "Today",
};

export default function DashboardView({
  trades,
  rules,
  goals,
  onNavigateTab,
  onOpenNewTrade,
  onOpenRuleEditor,
  onOpenGoalEditor,
  loading = false,
  solPrice = 150,
  preferencesStorageKey,
  onSelectTrade,
  demoMode,
  onDemoModeChange,
}: DashboardViewProps) {
  const [currency, setCurrency] = useDisplayCurrency();
  const storedVisibleMetrics = useLocalStorageValue(preferencesStorageKey);
  const visibleMetrics = useMemo(() => {
    const parsed = parseLocalStorageValue<unknown>(storedVisibleMetrics, null);
    if (!Array.isArray(parsed)) return ["pnl", "winRate", "totalTrades", "today"] as MetricKey[];
    const valid = parsed.filter((value): value is MetricKey => typeof value === "string" && value in METRIC_LABELS);
    return valid.length > 0 ? valid : ["pnl", "winRate", "totalTrades", "today"];
  }, [storedVisibleMetrics]);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const customizeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!customizeOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!customizeRef.current?.contains(event.target as Node)) setCustomizeOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCustomizeOpen(false);
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", dismissOnEscape);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", dismissOnEscape);
    };
  }, [customizeOpen]);

  const toggleMetric = (metric: MetricKey) => {
    const next = visibleMetrics.includes(metric)
      ? visibleMetrics.length === 1 ? visibleMetrics : visibleMetrics.filter((item) => item !== metric)
      : [...visibleMetrics, metric];
    writeLocalStorageValue(preferencesStorageKey, JSON.stringify(next));
  };
  // Memoized Calculations
  const {
    totalTrades,
    winRate,
    netPnlSol,
    netPnlUsd,
    pnlTodayUsd,
    tradesToday,
    pnlTodaySol,
    todayLossSol,
    isDailyLossExceeded,
  } = useMemo(() => {
    const totalTrades = trades.length;
    const wins = trades.filter((t) => t.result === "Win");
    const winRate = totalTrades > 0 ? ((wins.length / totalTrades) * 100).toFixed(0) : "0";

    const netPnlSol = trades.reduce((acc, t) => acc + (t.pnlSol || 0), 0);
    const sumUsd = (items: Trade[]) => {
      let total = 0;
      for (const trade of items) {
        const { value } = getUsdValueStatus(trade, solPrice);
        if (value === null) return null;
        total += value;
      }
      return total;
    };
    const netPnlUsd = sumUsd(trades);

    // Calculate Today's calendar bounds
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    const tradesToday = trades.filter((t) => getTradeTimestamp(t) >= startOfToday && getTradeTimestamp(t) < tomorrow);
    const pnlTodaySol = tradesToday.reduce((acc, t) => acc + (t.pnlSol || 0), 0);
    const todayLossSol = tradesToday
      .filter((t) => (t.pnlSol || 0) < 0)
      .reduce((acc, t) => acc + Math.abs(t.pnlSol || 0), 0);

    const isDailyLossExceeded = goals.maxDailyLossSol > 0 && todayLossSol >= goals.maxDailyLossSol;

    return {
      totalTrades,
      winRate,
      netPnlSol,
      netPnlUsd,
      pnlTodayUsd: sumUsd(tradesToday),
      tradesToday,
      pnlTodaySol,
      todayLossSol,
      isDailyLossExceeded,
    };
  }, [trades, solPrice, goals.maxDailyLossSol]);

  if (loading) {
    return (
      <div className="journal-page" role="status" aria-label="Loading dashboard">
        <div className="h-14 w-52 max-w-full rounded-xl bg-[#f1f1ef] motion-safe:animate-pulse" />
        <div className="mj-lead">
          <div className="notion-card min-h-64 motion-safe:animate-pulse" />
          <div className="notion-card min-h-64 motion-safe:animate-pulse" />
        </div>
        <div className="notion-card min-h-80 motion-safe:animate-pulse" />
      </div>
    );
  }

  const total = currency === "SOL" ? netPnlSol : netPnlUsd;
  const today = currency === "SOL" ? pnlTodaySol : pnlTodayUsd;
  const format = (amount: number | null) => amount === null ? "Unavailable" : formatRealizedPnl(amount, currency);
  const tone = (amount: number | null) => !amount ? "" : amount > 0 ? "mj-win" : "mj-loss";
  return (
    <div className="journal-page mj-overview">
      <JournalHeading
        eyebrow={`Solana · ${demoMode ? "Demo" : "Trading"} · ${currency}`}
        title="Trading overview"
      >
        <div className="mj-actions mj-dash-actions">
          <button type="button" onClick={() => onDemoModeChange(!demoMode)} className={`h-8 min-w-0 rounded-lg border px-3 text-xs font-medium transition-colors ${demoMode ? "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100" : "border-[#e3e2de] bg-white text-[#5a5957] hover:bg-[#f7f6f3]"}`}>
            {demoMode ? "Hide demo data" : "Preview demo data"}
          </button>
          <div ref={customizeRef}>
            <Button type="button" size="sm" variant="ghost" aria-expanded={customizeOpen} onPress={() => setCustomizeOpen((open) => !open)} className="h-8 min-w-0 rounded-lg border border-[#e3e2de] bg-white px-3 text-xs text-[#5a5957]">
              <SlidersHorizontal size={13} /> Customize
            </Button>
        {customizeOpen && (
          <div className="absolute right-0 top-full mt-2 z-20 w-56 max-w-full max-h-[50dvh] overflow-y-auto rounded-xl border border-[#e3e2de] bg-white p-3 shadow-xl">
            <p className="text-xs font-semibold text-[#37352f]">Dashboard cards</p>
            <p className="mt-1 text-[10px] text-[#787774]">Choose the metrics shown on this device.</p>
            <div className="mt-3 space-y-1">
              {(Object.keys(METRIC_LABELS) as MetricKey[]).map((metric) => (
                <label key={metric} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-xs hover:bg-[#f7f6f3]">
                  <input type="checkbox" checked={visibleMetrics.includes(metric)} onChange={() => toggleMetric(metric)} className="accent-[#2383e2]" />
                  <span>{METRIC_LABELS[metric]}</span>
                </label>
              ))}
            </div>
          </div>
        )}
          </div>
        </div>
      </JournalHeading>

      {/* Daily Loss Limit Enforcement Banner */}
      {isDailyLossExceeded && (
        <div className="p-4 bg-rose-50 border-2 border-rose-400 rounded-xl text-xs text-rose-900 flex items-start gap-3 shadow-md animate-pulse">
          <AlertOctagon size={20} className="text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <strong className="text-sm font-bold text-rose-950 block">
              Daily max loss cap exceeded (-{formatSol(todayLossSol)} SOL / max {formatSol(goals.maxDailyLossSol)} SOL)
            </strong>
            <p className="text-rose-800">
              Discipline Rule Triggered: You have reached your maximum daily loss threshold for today. Do not revenge trade. Step away from BullX / Photon to protect your capital.
            </p>
          </div>
        </div>
      )}

      <div className="mj-lead">
        <section className="notion-card mj-summary" data-tour="dashboard-summary" aria-label="Performance summary">
          <div className="mj-balance-row">
            <div className="mj-balance">
              <div className="mj-summary-caption">
                <span>{visibleMetrics.includes("pnl") ? "Net P&L" : "Trading performance"}</span>
                <div role="group" aria-label="Dashboard currency" className="mj-currency">
                  {(["SOL", "USD"] as const).map(unit => (
                    <button type="button" key={unit} aria-pressed={currency === unit} onClick={() => setCurrency(unit)}>
                      {unit}
                    </button>
                  ))}
                </div>
              </div>
              {visibleMetrics.includes("pnl") && <>
                <strong className="mj-net">{format(total)}</strong>
                <span className="mj-equivalent">{netPnlUsd === null && currency === "SOL"
                  ? "Missing USD price for one or more trades"
                  : formatRealizedPnl(currency === "SOL" ? netPnlUsd! : netPnlSol, currency === "SOL" ? "USD" : "SOL")}</span>
              </>}
            </div>
            <div className="mj-journal-art" aria-hidden="true">
              <span/><span/><span>
                <svg viewBox="0 0 64 54" fill="currentColor">
                  <path d="M12 3H62L51 14H1ZM1 22H51L62 33H12ZM12 41H62L51 52H1Z" />
                </svg>
              </span>
            </div>
          </div>
          {visibleMetrics.some(key => key !== "pnl") && <dl className="mj-metrics">
            {visibleMetrics.includes("winRate") && <div><dt>Win rate</dt><dd>{totalTrades ? winRate+"%" : "—"}</dd></div>}
            {visibleMetrics.includes("totalTrades") && <div><dt>Total trades</dt><dd>{totalTrades.toLocaleString()}</dd></div>}
            {visibleMetrics.includes("today") && <div><dt>Today · {tradesToday.length} {tradesToday.length===1?"trade":"trades"}</dt><dd className={tone(today)}>{format(today)}</dd></div>}
          </dl>}
        </section>

        <aside className="notion-card mj-recent flex flex-col" aria-labelledby="recent-activity-title">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e9e9e7] pb-2">
            <div>
              <h2 id="recent-activity-title" className="flex items-center gap-2 text-base font-semibold text-[#37352f]"><Clock3 size={17} /> Recent activity</h2>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onPress={() => onNavigateTab("journal")}
              className="h-7 min-w-0 px-2 text-[11px]"
            >
              View all <ArrowUpRight size={12} />
            </Button>
          </div>

          {trades.length > 0 ? (
            <div className="divide-y divide-[#e9e9e7]">
              {[...trades]
                .sort((a, b) => getTradeTimestamp(b) - getTradeTimestamp(a))
                .slice(0, 3)
                .map((trade) => (
                  <button
                    key={trade.id}
                    type="button"
                    onClick={() => onSelectTrade(trade)}
                    className="group flex w-full min-w-0 items-center gap-3 py-2.5 text-left"
                  >
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                      trade.result === "Win"
                        ? "bg-emerald-500/10 text-emerald-600"
                        : trade.result === "Loss"
                          ? "bg-rose-500/10 text-rose-600"
                          : "bg-[#f1f1ef] text-[#787774]"
                    }`}>
                      <CoinAvatar mint={trade.ca} symbol={trade.symbol || trade.name} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-[#37352f] group-hover:text-[#2383e2]">
                        {trade.symbol || trade.name || "Unnamed token"}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-[#787774]">
                        {getTradeTimestamp(trade) > 0
                          ? new Date(getTradeTimestamp(trade)).toLocaleDateString("en-US", { month: "short", day: "numeric" })
                          : "Date unavailable"}
                      </span>
                    </span>
                    <span className={`mj-recent-result font-mono text-xs font-semibold tabular-nums ${
                      trade.pnlSol >= 0 ? "text-emerald-600" : "text-rose-600"
                    }`}>
                      {formatRealizedPnl(currency === "SOL" ? trade.pnlSol : (getUsdValueStatus(trade, solPrice).value ?? NaN), currency)}
                    </span>
                  </button>
                ))}
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center px-3 py-4 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#f1f1ef] text-[#787774]">
                <CircleDot size={16} />
              </span>
              <h3 className="mt-3 text-xs font-semibold text-[#37352f]">No activity yet</h3>
              <p className="mt-1 max-w-[220px] text-[11px] leading-5 text-[#787774]">
                Your latest wins, losses and break-even trades will appear here.
              </p>
              <Button size="sm" onPress={onOpenNewTrade} className="mt-4 h-8 text-xs">
                Log a trade
              </Button>
            </div>
          )}
        </aside>
      </div>
      <EquityCurveCard trades={trades} solPrice={solPrice} onSelectTrade={onSelectTrade} />


      <DashboardReviewHub
        trades={trades}
        storageKey={`${preferencesStorageKey}_trading_session`}
        onSelectTrade={onSelectTrade}
        onOpenJournal={() => onNavigateTab("journal")}
      />

      {/* Feature 7: Visual Goal Tracker */}
      <GoalTracker
        trades={trades}
        goals={goals}
        onOpenGoalEditor={onOpenGoalEditor}
      />

      {/* Tilt & Win/Loss Streak Heatmap Calendar */}
      <TiltStreakHeatmap trades={trades} solPrice={solPrice} />

      {/* Onboarding Banner if 0 trades logged */}
      {totalTrades === 0 && (
        <div className="bg-gradient-to-r from-blue-50/70 via-indigo-50/50 to-neutral-50 border border-blue-100 rounded-2xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="space-y-1 text-center sm:text-left">
            <h3 className="font-bold text-sm text-[#37352f] flex items-center gap-1.5 justify-center sm:justify-start">
              Ready to log your first trade?
            </h3>
            <p className="text-xs text-[#787774] max-w-xl">
              Paste any Solana contract address, attach your setup chart, calculate P&L, and track your emotional mistakes.
            </p>
          </div>
          <button
            onClick={onOpenNewTrade}
            className="shrink-0 bg-[#1a73ca] hover:bg-[#155fa8] text-white px-4 py-2 rounded-lg text-xs font-semibold shadow-xs transition-colors flex items-center gap-1.5"
          >
            <span>Log First Trade</span>
            <ArrowRight size={13} />
          </button>
        </div>
      )}

      {/* Risk Management + Trade Plan */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Risk Management Card (Left) */}
        <div className="bg-[#fbfbfa] border border-[#e9e9e7] rounded-xl p-5 min-h-[260px]">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-[#e9e9e7]">
              <div className="flex items-center gap-2 font-semibold text-sm text-[#37352f]">
                <span>Risk Management</span>
              </div>
              <button
                onClick={onOpenRuleEditor}
                className="text-[11px] text-[#9b9a97] hover:text-[#2383e2] transition-colors"
                title="Edit rules"
              >
                Edit
              </button>
            </div>

            <ol className="mt-4 space-y-2.5 text-xs text-[#37352f] list-decimal list-inside leading-relaxed">
              {rules.riskManagement.map((rule, idx) => (
                <li key={idx} className="pl-1">
                  <span className="font-normal text-[#4a4946]">{rule}</span>
                </li>
              ))}
            </ol>
          </div>

        </div>

        {/* Trade Plan Card (Middle) */}
        <div className="bg-[#fbfbfa] border border-[#e9e9e7] rounded-xl p-5 min-h-[260px]">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-[#e9e9e7]">
              <div className="flex items-center gap-2 font-semibold text-sm text-[#37352f]">
                <span>Trade Plan</span>
              </div>
              <button
                onClick={onOpenRuleEditor}
                className="text-[11px] text-[#9b9a97] hover:text-[#2383e2] transition-colors"
                title="Edit rules"
              >
                Edit
              </button>
            </div>

            <ol className="mt-4 space-y-2.5 text-xs text-[#37352f] list-decimal list-inside leading-relaxed">
              {rules.tradePlan.map((rule, idx) => (
                <li key={idx} className="pl-1">
                  <span className="font-normal text-[#4a4946]">{rule}</span>
                </li>
              ))}
            </ol>
          </div>

        </div>
      </div>
    </div>
  );
}
