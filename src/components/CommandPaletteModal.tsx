"use client";

import { CoinAvatar } from "./CoinAvatar";
import { useState, useEffect, useRef } from "react";
import {
  Search,
  LayoutDashboard,
  BookOpen,
  BookHeart,
  Wallet,
  BarChart3,
  Bot,
  Plus,
  Microscope,
} from "lucide-react";
import { DailyJournalEntry, ResearchItem, Trade } from "../lib/types";
import { db } from "../lib/firebase";
import { collection, getDocs } from "firebase/firestore";
import { listSupabaseDailyJournalEntries, listSupabaseResearch, usesSupabaseJournal } from "../lib/journalBackend";
import { formatSol } from "../lib/utils";

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab: (tab: string) => void;
  onOpenNewTrade: () => void;
  trades: Trade[];
  onSelectTrade: (trade: Trade) => void;
  userId?: string;
}

export default function CommandPaletteModal({
  isOpen,
  onClose,
  onNavigateTab,
  onOpenNewTrade,
  trades,
  onSelectTrade,
  userId,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState("");
  const [journalEntries, setJournalEntries] = useState<DailyJournalEntry[]>([]);
  const [researchItems, setResearchItems] = useState<ResearchItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !userId) return;
    let active = true;
    const load = async () => {
      try {
        const [journal, research] = await Promise.all([
          listSupabaseDailyJournalEntries(userId),
          usesSupabaseJournal()
            ? listSupabaseResearch(userId)
            : getDocs(collection(db, "users", userId, "research")).then((snapshot) => snapshot.docs.map((entry) => entry.data() as ResearchItem)),
        ]);
        if (active) { setJournalEntries(journal); setResearchItems(research); }
      } catch {
        if (active) { setJournalEntries([]); setResearchItems([]); }
      }
    };
    void load();
    return () => { active = false; };
  }, [isOpen, userId]);

  if (!isOpen) return null;

  const filteredTrades = trades
    .filter((t) => {
      const q = query.toLowerCase().trim();
      if (!q) return true;
      return (
        t.name?.toLowerCase().includes(q) ||
        t.symbol?.toLowerCase().includes(q) ||
        t.ca?.toLowerCase().includes(q) ||
        t.notes?.toLowerCase().includes(q) ||
        t.setupType?.toLowerCase().includes(q) ||
        t.mistakes?.some((m) => m.toLowerCase().includes(q)) ||
        t.goodTags?.some((g) => g.toLowerCase().includes(q))
      );
    })
    .slice(0, 8);
  const normalizedQuery = query.toLowerCase().trim();
  const filteredJournal = normalizedQuery ? journalEntries.filter((entry) => [entry.title, entry.plainText, ...entry.tags, ...entry.emotions].some((value) => value?.toLowerCase().includes(normalizedQuery))).slice(0, 5) : [];
  const filteredResearch = normalizedQuery ? researchItems.filter((item) => [item.name, item.symbol, item.ca, item.thesis, ...item.tags].some((value) => value?.toLowerCase().includes(normalizedQuery))).slice(0, 5) : [];

  const actions = [
    {
      id: "action-new-trade",
      title: "Log New Trade",
      category: "Actions",
      icon: Plus,
      shortcut: "N",
      run: () => {
        onClose();
        onOpenNewTrade();
      },
    },
    {
      id: "nav-dashboard",
      title: "Go to Dashboard",
      category: "Navigation",
      icon: LayoutDashboard,
      run: () => {
        onClose();
        onNavigateTab("dashboard");
      },
    },
    {
      id: "nav-journal",
      title: "Go to Trades",
      category: "Navigation",
      icon: BookOpen,
      run: () => {
        onClose();
        onNavigateTab("journal");
      },
    },
    {
      id: "nav-daily-journal",
      title: "Open Daily Journal",
      category: "Navigation",
      icon: BookHeart,
      run: () => {
        onClose();
        onNavigateTab("daily-journal");
      },
    },
    {
      id: "nav-wallets",
      title: "Go to Wallets",
      category: "Navigation",
      icon: Wallet,
      run: () => {
        onClose();
        onNavigateTab("wallets");
      },
    },
    {
      id: "nav-stats",
      title: "Go to Analytics",
      category: "Navigation",
      icon: BarChart3,
      run: () => {
        onClose();
        onNavigateTab("statistics");
      },
    },
    {
      id: "nav-research",
      title: "Open Coin Research & Thesis",
      category: "Research",
      icon: Microscope,
      run: () => {
        onClose();
        onNavigateTab("research");
      },
    },
    {
      id: "nav-ai",
      title: "Open AI Trader Coach",
      category: "AI Trader Coach",
      icon: Bot,
      run: () => {
        onClose();
        onNavigateTab("ai-coach");
      },
    },
  ].filter((a) => a.title.toLowerCase().includes(query.toLowerCase()) || a.category.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/40 backdrop-blur-xs p-4">
      <div className="command-palette-panel bg-white border border-[#e9e9e7] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-[#37352f]">
        {/* Search Input Bar */}
        <div className="flex items-center px-4 py-3.5 border-b border-[#f1f1ef] gap-2.5">
          <Search size={17} className="text-[#9b9a97] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
            }}
            placeholder="Type a command, coin name, CA, or navigate..."
            className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-[#9b9a97]"
          />
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono text-[#9b9a97] bg-[#f1f1ef] rounded border border-[#e3e2de]">
            Esc
          </kbd>
        </div>

        {/* Results List */}
        <div className="command-palette-results max-h-[26rem] overflow-y-auto p-3 text-xs">
          {/* Recent Trades matching query */}
          {filteredTrades.length > 0 && (
            <div className="command-palette-section pb-2">
              <span className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#9b9a97] block">
                Matching Trades
              </span>
              {filteredTrades.map((trade) => (
                <button
                  key={trade.id}
                  onClick={() => {
                    onClose();
                    onSelectTrade(trade);
                  }}
                  className="command-palette-item w-full flex items-center justify-between px-3 py-2.5 rounded-lg hover:bg-[#f7f6f3] transition-colors text-left group"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-neutral-100 border border-neutral-200 flex items-center justify-center text-[10px] font-bold">
                      <CoinAvatar mint={trade.ca} symbol={trade.symbol || trade.name} />
                    </span>
                    <span className="font-semibold text-[#37352f]">{trade.name}</span>
                    <span className="text-[#9b9a97]">${trade.symbol}</span>
                  </div>
                  <span
                    className={`font-mono font-bold text-[11px] ${
                      (trade.pnlSol || 0) >= 0 ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    {(trade.pnlSol || 0) >= 0 ? `+${formatSol(trade.pnlSol || 0)}` : formatSol(trade.pnlSol || 0)} SOL
                  </span>
                </button>
              ))}
            </div>
          )}
          {filteredJournal.length > 0 && <div className="pb-2"><span className="block px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#9b9a97]">Daily reflections</span>{filteredJournal.map((entry) => <button key={entry.id} onClick={() => { sessionStorage.setItem("memecoin_journal_open_daily_entry", entry.id); onClose(); onNavigateTab("daily-journal"); }} className="w-full rounded-lg px-2.5 py-2 text-left hover:bg-[#f7f6f3]"><div className="font-semibold text-[#37352f]">{entry.title}</div><div className="truncate text-[10px] text-[#787774]">{entry.entryDate} · {entry.plainText}</div></button>)}</div>}
          {filteredResearch.length > 0 && <div className="pb-2"><span className="block px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#9b9a97]">Coin research</span>{filteredResearch.map((item) => <button key={item.ca} onClick={() => { sessionStorage.setItem("memecoin_journal_open_research", item.ca); onClose(); onNavigateTab("research"); }} className="w-full rounded-lg px-2.5 py-2 text-left hover:bg-[#f7f6f3]"><div className="font-semibold text-[#37352f]">{item.name} <span className="font-normal text-[#787774]">${item.symbol}</span></div><div className="truncate text-[10px] text-[#787774]">{item.stage} · {item.thesis}</div></button>)}</div>}

          {/* Quick Actions & Navigation */}
          <div className="command-palette-section">
            <span className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#9b9a97] block">
              Commands & Navigation
            </span>
            {actions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  onClick={action.run}
                  className="command-palette-item w-full flex items-center justify-between px-3 py-2.5 rounded-lg hover:bg-[#f7f6f3] transition-colors text-left group"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="p-1.5 rounded-md bg-[#f1f1ef] text-[#787774] group-hover:bg-blue-50 group-hover:text-[#2383e2] transition-colors">
                      <Icon size={14} />
                    </span>
                    <span className="font-medium text-[#37352f]">{action.title}</span>
                  </div>
                  {action.shortcut && (
                    <kbd className="px-1.5 py-0.5 text-[10px] font-mono text-[#9b9a97] bg-[#f1f1ef] rounded border border-[#e3e2de]">
                      {action.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })}
          </div>

          {filteredTrades.length === 0 && filteredJournal.length === 0 && filteredResearch.length === 0 && actions.length === 0 && (
            <div className="py-8 text-center text-[#9b9a97] text-xs">No matching commands or trades found.</div>
          )}
        </div>

        {/* Footer info */}
        <div className="px-4 py-2 bg-[#fcfbf9] border-t border-[#f1f1ef] flex items-center justify-between text-[11px] text-[#9b9a97]">
          <span>Tip: Press <kbd className="font-mono bg-white px-1 border rounded">Cmd+K</kbd> anywhere</span>
          <span>Antigravity Journal Engine</span>
        </div>
      </div>
    </div>
  );
}
