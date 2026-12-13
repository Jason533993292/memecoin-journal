"use client";

import { useState, useEffect, useRef } from "react";
import { db, auth } from "../lib/firebase";
import { collection, doc, getDocs, Timestamp, updateDoc } from "firebase/firestore";
import {
  X,
  Loader2,
  Check,
  Trash2,
  Wallet as WalletIcon,
  Image as ImageIcon,
  Clock,
  Upload,
  Layers,
  BookOpenCheck,
} from "lucide-react";
import TradeDateTimePicker from "./TradeDateTimePicker";
import { ResearchItem, Trade, TradeFill } from "../lib/types";
import { useToast } from "./Toast";
import { COMMON_SETUPS, DURATION_PRESETS, DEFAULT_GOOD_TAGS, DEFAULT_MISTAKE_TAGS } from "../lib/constants";
import { compressImage, getTradeTimestamp } from "../lib/utils";
import { getTradeCreateValidationError, quoteAmountsToBase, defaultQuoteUsdRate, QUOTE_CURRENCIES, TRADING_VENUES, tradeResult, netQuoteText, grossProceeds } from "../lib/tradeInput";
import { listSupabaseResearch, saveSupabaseTrade, usesSupabaseJournal } from "../lib/journalBackend";
import { useTradeFills } from "./useTradeFills";
import TradeFillsEditor from "./TradeFillsEditor";
import { isTradeSyncMessage, publishTradeSync, TRADE_SYNC_CHANNEL } from "../lib/tradeSync";

type EditTradeModalProps = {
  trade: Trade | null;
  isOpen: boolean;
  onClose: () => void;
  solPrice?: number;
} & (
  | { guest: { save: (trade: Trade) => boolean; research: ResearchItem[] }; onTradeUpdated?: never }
  | { guest?: never; onTradeUpdated: () => void }
);

function toLocalDateTimeInput(timestamp: number): string {
  const date = new Date(timestamp);
  return new Date(timestamp - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function EditTradeModal({
  trade,
  isOpen,
  onClose,
  onTradeUpdated,
  guest,
  solPrice = 150,
}: EditTradeModalProps) {
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  const [ca, setCa] = useState(trade?.ca || "");
  const [name, setName] = useState(trade?.name || "");
  const [symbol, setSymbol] = useState(trade?.symbol || "");
  const [saving, setSaving] = useState(false);

  const [mcap] = useState<number | undefined>(trade?.mcap);
  const [liquidity] = useState<number | undefined>(trade?.liquidity);
  const [price] = useState<number | undefined>(trade?.price);

  // Trade fields
  const [wallet, setWallet] = useState(trade?.wallet || "Main");
  const [manualResult, setResult] = useState<"Win" | "Loss" | "BE">(trade?.result || "Win");
  const [setupType, setSetupType] = useState<string>(trade?.setupType || "Breakout / ATH Push");
  const [customSetup, setCustomSetup] = useState("");
  const [durationMinutes, setDurationMinutes] = useState<number | undefined>(trade?.durationMinutes || 15);
  const [tradedAtInput, setTradedAtInput] = useState(() => toLocalDateTimeInput(trade ? getTradeTimestamp(trade) : Date.now()));
  const [screenshotUrl, setScreenshotUrl] = useState<string>(trade?.screenshotUrl || "");

  const [initialRiskSol, setInitialRiskSol] = useState(trade?.initialRiskSol != null ? String(trade.initialRiskSol) : "");
  const [manualFeesSol, setFeesSol] = useState(trade?.feesSol != null ? String(trade.feesSol) : "");
  const [stopPrice, setStopPrice] = useState(trade?.stopPrice != null ? String(trade.stopPrice) : "");
  const [entryLiquidityUsd, setEntryLiquidityUsd] = useState(trade?.entryLiquidityUsd != null ? String(trade.entryLiquidityUsd) : "");
  const [exitLiquidityUsd, setExitLiquidityUsd] = useState(trade?.exitLiquidityUsd != null ? String(trade.exitLiquidityUsd) : "");
  const [entryMarketCapUsd, setEntryMarketCapUsd] = useState(trade?.entryMarketCapUsd != null ? String(trade.entryMarketCapUsd) : "");
  const [exitMarketCapUsd, setExitMarketCapUsd] = useState(trade?.exitMarketCapUsd != null ? String(trade.exitMarketCapUsd) : "");
  const [slippagePct, setSlippagePct] = useState(trade?.slippagePct != null ? String(trade.slippagePct) : "");
  const [quoteCurrency, setQuoteCurrency] = useState<Trade["quoteCurrency"]>(trade?.quoteCurrency || "SOL");
  const [quoteUsdRate, setQuoteUsdRate] = useState(String(trade?.quoteUsdRate ?? (trade?.quoteCurrency === "SOL" ? trade.solUsdRate : undefined) ?? (defaultQuoteUsdRate(trade?.quoteCurrency || "SOL", solPrice) || "")));
  const [venue, setVenue] = useState(trade?.venue || "");
  const [otherQuoteSymbol, setOtherQuoteSymbol] = useState(trade?.quoteCurrency === "OTHER" ? trade.quoteSymbol || "" : "");
  const [otherVenue, setOtherVenue] = useState("");
  const [manualBoughtQuote, setBoughtQuote] = useState(trade?.boughtQuote != null ? String(trade.boughtQuote) : trade?.boughtSol != null ? String(trade.boughtSol) : "");
  const [manualSoldQuote, setSoldQuote] = useState(trade?.soldQuote != null ? String(trade.soldQuote) : trade?.soldSol != null ? String(trade.soldSol) : "");
  const [manualPnlQuote, setPnlQuote] = useState(trade?.pnlQuote != null ? String(trade.pnlQuote) : trade?.pnlSol != null ? String(trade.pnlSol) : "");
  const solUsdRateAtTrade = trade?.solUsdRate ?? solPrice;
  const activeQuoteRate = quoteCurrency === "SOL"
    ? solUsdRateAtTrade
    : Number(quoteUsdRate || defaultQuoteUsdRate(quoteCurrency || "SOL", solPrice));
  const quotePerSol = quoteCurrency === "SOL" ? 1 : solUsdRateAtTrade / activeQuoteRate;
  const position = useTradeFills(trade, true, quotePerSol);
  const { fills, summary, remaining: remainingPct, setRemaining: setRemainingPct } = position;
  const boughtQuote = summary ? String(summary.boughtQuote) : manualBoughtQuote;
  const soldQuote = summary ? String(summary.soldQuote) : manualSoldQuote;
  const feesSol = summary ? String(summary.feesSol) : manualFeesSol;
  const pnlQuote = netQuoteText(boughtQuote, soldQuote, manualPnlQuote, feesSol, quotePerSol, summary?.pnlQuote);
  const result = pnlQuote ? tradeResult(Number(pnlQuote)) : manualResult;
  const amountsLocked = fills.length > 0 || position.receipt;


  const [selectedMistakes, setSelectedMistakes] = useState<string[]>(trade?.mistakes || []);
  const [selectedGoodTags, setSelectedGoodTags] = useState<string[]>(trade?.goodTags || []);
  const [notes, setNotes] = useState(trade?.notes || "");
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(trade?.initialRiskSol || trade?.feesSol || trade?.stopPrice)
  );
  const [accountResearch, setResearchItems] = useState<ResearchItem[]>([]);
  const researchItems = guest?.research ?? accountResearch;
  const [researchLoading, setResearchLoading] = useState(false);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  const [allowOverwrite, setAllowOverwrite] = useState(false);

  useEffect(() => {
    if (guest || !isOpen || !trade || !("BroadcastChannel" in window)) return;
    const channel = new BroadcastChannel(TRADE_SYNC_CHANNEL);
    channel.onmessage = (event) => {
      if (isTradeSyncMessage(event.data) && event.data.tradeId === trade.id) {
        setChangedElsewhere(true);
        setAllowOverwrite(false);
      }
    };
    return () => channel.close();
  }, [guest, isOpen, trade]);

  useEffect(() => {
    if (guest || !isOpen) return;
    let active = true;
    const loadResearch = async () => {
      const currentUser = auth.currentUser;
      if (!currentUser) return;
      setResearchLoading(true);
      try {
        const items = usesSupabaseJournal()
          ? await listSupabaseResearch(currentUser.uid)
          : (await getDocs(collection(db, "users", currentUser.uid, "research"))).docs.map((entry) => entry.data() as ResearchItem);
        if (active) setResearchItems(items.filter((item) => item.ca && item.name).sort((a, b) => b.updatedAt - a.updatedAt));
      } catch {
        if (active) setResearchItems([]);
      } finally {
        if (active) setResearchLoading(false);
      }
    };
    void loadResearch();
    return () => { active = false; };
  }, [guest, isOpen]);

  const selectResearchThesis = (researchCa: string) => {
    const thesis = researchItems.find((item) => item.ca === researchCa);
    if (!thesis) return;
    setCa(thesis.ca);
    setName(thesis.name);
    setSymbol(thesis.symbol || symbol || "MEME");
  };

  // Global Clipboard Paste Listener for screenshots with compression
  useEffect(() => {
    if (!isOpen) return;

    const handlePaste = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf("image") !== -1) {
          const blob = items[i].getAsFile();
          if (blob) {
            const reader = new FileReader();
            reader.onload = async (event) => {
              if (event.target?.result) {
                const rawUrl = event.target.result as string;
                const compressed = await compressImage(rawUrl);
                setScreenshotUrl(compressed);
                showToast("Chart screenshot attached & optimized!", "success");
              }
            };
            reader.readAsDataURL(blob);
          }
          break;
        }
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [isOpen, showToast]);

  // Close on Escape & Save on Cmd+Enter
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        formRef.current?.requestSubmit();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !trade) return null;

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Please choose an image file", "error");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast("Image must be smaller than 10 MB", "error");
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      if (event.target?.result) {
        const rawUrl = event.target.result as string;
        const compressed = await compressImage(rawUrl);
        setScreenshotUrl(compressed);
        showToast("Chart screenshot updated & optimized!", "success");
      }
    };
    reader.readAsDataURL(file);
  };

  const updateFills = (next: TradeFill[]) => {
    position.update(next);
    if (!next.length) {
      setBoughtQuote(""); setSoldQuote(""); setPnlQuote(""); setFeesSol("");
    }
  };

  const toggleGoodTag = (tag: string) => {
    if (selectedGoodTags.includes(tag)) {
      setSelectedGoodTags(selectedGoodTags.filter((current) => current !== tag));
    } else if (selectedGoodTags.length >= 20) {
      showToast("Tag limit reached", "error", "Choose up to 20 execution tags per trade.");
    } else {
      setSelectedGoodTags([...selectedGoodTags, tag]);
    }
  };

  const toggleMistake = (tag: string) => {
    if (selectedMistakes.includes(tag)) {
      setSelectedMistakes(selectedMistakes.filter((current) => current !== tag));
    } else if (selectedMistakes.length >= 20) {
      showToast("Tag limit reached", "error", "Choose up to 20 mistakes per trade.");
    } else {
      setSelectedMistakes([...selectedMistakes, tag]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (position.issue) {
      showToast("Check the position", "info", position.issue);
      return;
    }
    if (!trade) return;
    if (changedElsewhere && !allowOverwrite) {
      showToast("This trade changed in another tab", "error", "Close and reopen it to use the latest version, or explicitly keep your current edits.");
      return;
    }
    setSaving(true);
    try {
      const rawBought = Number(boughtQuote);
      const rawPnl = Number(pnlQuote);
      const rawSold = soldQuote ? Number(soldQuote) : grossProceeds(rawBought, rawPnl, Number(feesSol), quotePerSol);
      if (quoteCurrency === "OTHER" && !otherQuoteSymbol.trim()) throw new RangeError("Enter the ticker for your other quote currency.");
      const quoteBase = quoteAmountsToBase({ bought: rawBought, sold: rawSold, pnl: rawPnl, quoteUsdRate: activeQuoteRate, solPrice: solUsdRateAtTrade });
      const parsedInitialRiskSol = parseFloat(initialRiskSol) || null;
      const parsedFeesSol = parseFloat(feesSol) || null;
      const parsedStopPrice = parseFloat(stopPrice) || null;
      const parsedEntryLiquidity = parseFloat(entryLiquidityUsd) || null;
      const parsedExitLiquidity = parseFloat(exitLiquidityUsd) || null;
      const parsedEntryMcap = parseFloat(entryMarketCapUsd) || null;
      const parsedExitMcap = parseFloat(exitMarketCapUsd) || null;
      const parsedSlippage = parseFloat(slippagePct) || null;

      const finalSetup = customSetup.trim() || setupType;
      const tradedAt = new Date(tradedAtInput).getTime();
      if (!Number.isFinite(tradedAt)) throw new RangeError("Choose a valid trade date and time.");

      const updateData = {
        ca: ca.trim(),
        name: name.trim(),
        symbol: symbol.trim(),
        wallet,
        result,
        setupType: finalSetup,
        durationMinutes: durationMinutes || null,
        screenshotUrl: screenshotUrl || null,
        mcap: mcap || 0,
        liquidity: liquidity || 0,
        price: price || 0,
        boughtSol: quoteBase.boughtSol,
        boughtUsd: quoteBase.boughtUsd,
        soldSol: quoteBase.soldSol,
        soldUsd: quoteBase.soldUsd,
        pnlSol: quoteBase.pnlSol,
        pnlUsd: quoteBase.pnlUsd,
        quoteCurrency: quoteCurrency || "SOL",
        quoteSymbol: quoteCurrency === "OTHER" ? otherQuoteSymbol.trim().toUpperCase() : quoteCurrency,
        boughtQuote: rawBought,
        soldQuote: rawSold,
        pnlQuote: rawPnl,
        quoteUsdRate: activeQuoteRate,
        venue: venue === "Other" ? otherVenue.trim().slice(0, 80) || "Other" : venue,
        initialRiskSol: parsedInitialRiskSol,
        feesSol: parsedFeesSol,
        stopPrice: parsedStopPrice,
        entryLiquidityUsd: parsedEntryLiquidity,
        exitLiquidityUsd: parsedExitLiquidity,
        entryMarketCapUsd: parsedEntryMcap,
        exitMarketCapUsd: parsedExitMcap,
        slippagePct: parsedSlippage,
        tradedAt,
        date: Timestamp.fromMillis(tradedAt),
        solUsdRate: solUsdRateAtTrade > 0 ? solUsdRateAtTrade : null,
        solUsdRateSource: trade.solUsdRateSource ?? (solPrice > 0 ? "live-at-entry" : "unknown"),
        tradeMode: wallet === "Paper" ? "paper" : "real",
        goodTags: selectedGoodTags,
        mistakes: selectedMistakes,
        notes: notes.trim(),
        fills,
      };
      const storedTrade = Object.fromEntries(
        Object.entries(trade).filter(([field]) => field !== "id")
      );
      const validationError = getTradeCreateValidationError(
        { ...storedTrade, ...updateData },
        false
      );
      if (validationError) throw new RangeError(validationError);
      if (guest) {
        // Clearing an optional field must also clear the old in-memory value.
        const changes = Object.fromEntries(Object.entries(updateData).map(([key, value]) => [key, value ?? undefined]));
        if (!guest.save({ ...trade, ...changes, date: tradedAt })) {
          throw new Error("This guest trade is no longer available in this tab.");
        }
        showToast("Trade updated in this tab", "success");
      } else {
        const currentUser = auth.currentUser;
        if (!currentUser) throw new Error("Please sign in before editing a trade.");
        if (usesSupabaseJournal()) {
          await saveSupabaseTrade(currentUser.uid, { ...storedTrade, ...updateData }, trade.id);
        } else {
          await updateDoc(doc(db, "users", currentUser.uid, "trades", trade.id), updateData);
        }
        publishTradeSync({ type: "saved", tradeId: trade.id, sentAt: Date.now() });
        showToast("Trade updated successfully", "success");
        onTradeUpdated();
      }
      onClose();
    } catch (error: unknown) {
      console.error("Error updating trade:", error);
      showToast(
        "Failed to update trade",
        "error",
        error instanceof Error && error.message ? error.message : "Check the trade values and try again."
      );
    }
    setSaving(false);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-trade-title"
        className="bg-white border border-[#e9e9e7] rounded-2xl p-4 sm:p-6 w-full max-w-xl shadow-xl relative my-6 text-[#37352f] max-h-[92vh] overflow-y-auto"
      >
        <button aria-label="Close edit trade"
          onClick={onClose}
          className="absolute top-4 right-4 text-[#9b9a97] hover:text-[#37352f] transition-colors p-1.5 rounded-lg hover:bg-[#f1f1ef]"
        >
          <X size={18} />
        </button>

        <div className="flex items-center gap-2 mb-5 pb-3 border-b border-[#f1f1ef]">
          <div>
            <h2 id="edit-trade-title" className="text-base sm:text-lg font-semibold tracking-tight text-[#37352f]">
              Edit Trade: ${symbol || trade.symbol}
            </h2>
            <p className="text-xs text-[#787774]">Modify financial metrics, chart screenshots, and notes.</p>
          </div>
        </div>

        <form ref={formRef} id="edit-trade-form" onSubmit={handleSubmit} className="space-y-4 text-xs">
          {changedElsewhere && (
            <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
              <p className="font-semibold">This trade changed in another browser tab.</p>
              <p className="mt-1 text-[11px] text-amber-800">Close and reopen this editor to load the latest version. If your edits should replace it, confirm that choice first.</p>
              <label className="mt-2 flex cursor-pointer items-center gap-2 font-medium">
                <input type="checkbox" checked={allowOverwrite} onChange={(event) => setAllowOverwrite(event.target.checked)} />
                Keep my current edits and overwrite the other tab
              </label>
            </div>
          )}
          {/* Token Identification */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[#787774] mb-1">Token Name</label>
              <input
                type="text"
                aria-label="Token Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
                required
              />
            </div>
            <div>
              <label className="block font-medium text-[#787774] mb-1">Token Symbol</label>
              <input
                type="text"
                aria-label="Token Symbol"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                maxLength={40}
                className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
                required
              />
            </div>
          </div>

          {/* Setup Type Selector */}
          <div>
            <label className="block font-medium text-[#787774] mb-1.5 flex items-center gap-1">
              <Layers size={12} className="text-[#2383e2]" />
              <span>Setup Strategy / Play</span>
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {COMMON_SETUPS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSetupType(s);
                    setCustomSetup("");
                  }}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all border ${
                    setupType === s && !customSetup
                      ? "bg-blue-50 border-[#2383e2] text-[#2383e2] font-semibold shadow-xs"
                      : "bg-[#fbfbfa] border-[#e3e2de] text-[#5a5957] hover:bg-[#f1f1ef]"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={customSetup}
              onChange={(e) => setCustomSetup(e.target.value)}
              maxLength={120}
              placeholder="Or custom setup..."
              className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
            />
          </div>

          {/* Trade Duration */}
          <div>
            <label className="block font-medium text-[#787774] mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <Clock size={12} className="text-amber-600" />
                <span>Trade Duration</span>
              </span>
              <span className="text-[10px] text-[#9b9a97]">
                {durationMinutes ? `${durationMinutes} minutes` : "Not specified"}
              </span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DURATION_PRESETS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => setDurationMinutes(d.value)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all border ${
                    durationMinutes === d.value
                      ? "bg-amber-50 border-amber-400 text-amber-900 font-semibold shadow-xs"
                      : "bg-[#fbfbfa] border-[#e3e2de] text-[#5a5957] hover:bg-[#f1f1ef]"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="edit-trade-date" className="mb-1.5 block font-medium text-[#787774]">Trade date and time</label>
            <TradeDateTimePicker id="edit-trade-date" value={tradedAtInput} onChange={setTradedAtInput} />
          </div>

          {/* Chart Screenshot */}
          <div>
            <label className="block font-medium text-[#787774] mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <ImageIcon size={12} className="text-purple-600" />
                <span>Chart Screenshot</span>
              </span>
              <span className="text-[10px] text-purple-600 font-medium">Cmd+V to paste screenshot</span>
            </label>

            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImageUpload}
              accept="image/*"
              className="hidden"
            />

            {screenshotUrl ? (
              <div className="relative rounded-xl border border-[#e3e2de] overflow-hidden bg-neutral-900 group">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={screenshotUrl}
                  alt="Chart Screenshot"
                  className="w-full h-36 object-contain bg-black/60"
                />
                <button
                  type="button"
                  onClick={() => setScreenshotUrl("")}
                  className="absolute top-2 right-2 p-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg shadow-md transition-colors text-xs flex items-center gap-1"
                >
                  <Trash2 size={12} />
                  <span>Remove</span>
                </button>
              </div>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border border-dashed border-[#e3e2de] hover:border-[#2383e2] rounded-xl p-4 text-center cursor-pointer bg-[#fbfbfa] hover:bg-blue-50/20 transition-all"
              >
                <Upload size={18} className="mx-auto text-[#787774] mb-1" />
                <p className="text-xs font-medium text-[#37352f]">Upload Chart Image or Paste (Cmd+V)</p>
                <p className="text-[10px] text-[#9b9a97] mt-0.5">Supports PNG, JPG, WebP (auto-compressed)</p>
              </div>
            )}
          </div>

          {/* Trade Result (Win/Loss/BE) */}
          <div>
            <label className="block font-medium text-[#787774] mb-1.5">Trade Result</label>
            <div className="grid grid-cols-3 gap-2">
              {(["Win", "Loss", "BE"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={result === r} disabled={amountsLocked || Boolean(pnlQuote)} onClick={() => setResult(r)}
                  className={`py-2 rounded-lg font-semibold text-xs transition-all border ${
                    result === r
                      ? r === "Win"
                        ? "bg-emerald-50 border-emerald-500 text-emerald-700 shadow-xs"
                        : r === "Loss"
                        ? "bg-rose-50 border-rose-500 text-rose-700 shadow-xs"
                        : "bg-neutral-100 border-neutral-400 text-neutral-800 shadow-xs"
                      : "bg-[#fbfbfa] border-[#e3e2de] text-[#787774] hover:bg-[#f1f1ef]"
                  }`}
                >
                  {r === "Win" ? "Win" : r === "Loss" ? "Loss" : "Break-even"}
                </button>
              ))}
            </div>
          </div>

          {/* Financial Numbers with Currency Toggle */}
          <div className="space-y-3 p-3.5 bg-[#fbfbfa] border border-[#e9e9e7] rounded-xl">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-xs text-[#37352f]">Financial Metrics</span>
              <select disabled={position.receipt || (amountsLocked && !summary)} aria-label="Trade quote currency" value={quoteCurrency || "SOL"} onChange={(e) => { const currency = e.target.value as NonNullable<Trade["quoteCurrency"]>; setQuoteCurrency(currency); if (soldQuote) setPnlQuote(""); const rate = currency === "SOL" ? trade?.solUsdRate || solPrice : defaultQuoteUsdRate(currency, solPrice); setQuoteUsdRate(rate ? String(rate) : ""); }} className="rounded-md border border-[#e3e2de] bg-white px-2 py-1 text-xs">
                {QUOTE_CURRENCIES.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <div>
                <label className="block font-medium text-[#787774] mb-1">
                  Bought ({quoteCurrency})
                </label>
                <input
                  type="number"
                  min="0"
                  aria-label={`Bought (${quoteCurrency})`}
                  step="any"
                  readOnly={amountsLocked} value={boughtQuote}
                  onChange={(e) => { setBoughtQuote(e.target.value); if (soldQuote) setPnlQuote(""); }}
                  onWheel={(e) => e.currentTarget.blur()}
                  className="w-full bg-white border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2] font-mono"
                  required
                />
              </div>

              <div>
                <label className="block font-medium text-[#787774] mb-1">
                  Sold ({quoteCurrency})
                </label>
                <input
                  type="number"
                  min="0"
                  aria-label={`Sold (${quoteCurrency})`}
                  step="any"
                  readOnly={amountsLocked} value={soldQuote}
                  onChange={(e) => { setSoldQuote(e.target.value); setPnlQuote(""); }}
                  onWheel={(e) => e.currentTarget.blur()}
                  className="w-full bg-white border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2] font-mono"
                />
              </div>

              <div>
                <label className="block font-medium text-[#787774] mb-1">
                  Net P&L ({quoteCurrency})
                </label>
                <input
                  type="number"
                  aria-label={`Net P&L (${quoteCurrency})`}
                  step="any"
                  onWheel={e => e.currentTarget.blur()} readOnly={amountsLocked} value={pnlQuote}
                  onChange={(e) => { setPnlQuote(e.target.value); setSoldQuote(""); }}
                  className={`w-full bg-white border rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold focus:outline-none ${
                    (parseFloat(pnlQuote) || 0) >= 0
                      ? "text-emerald-700 border-emerald-300 focus:border-emerald-500"
                      : "text-rose-700 border-rose-300 focus:border-rose-500"
                  }`}
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] text-[#787774]">Trading venue
                <select value={venue} onChange={(e) => setVenue(e.target.value)} className="mt-1 w-full rounded-lg border border-[#e3e2de] bg-white px-2.5 py-2 text-xs text-[#37352f]"><option value="">Select venue (optional)</option>{venue && !TRADING_VENUES.some((item) => item === venue) && <option value={venue}>{venue}</option>}{TRADING_VENUES.map((item) => <option key={item}>{item}</option>)}</select>
                {venue === "Other" && <input aria-label="Other trading venue" maxLength={80} value={otherVenue} onChange={(e) => setOtherVenue(e.target.value)} placeholder="Enter venue" className="mt-2 w-full rounded-lg border border-[#e3e2de] bg-white px-2.5 py-2 text-xs text-[#37352f]" />}
              </label>
              <label className="text-[11px] text-[#787774]">USD value of 1 {quoteCurrency}
                <input type="number" min="0" step="any" value={quoteUsdRate} onWheel={e => e.currentTarget.blur()} onChange={(e) => { setQuoteUsdRate(e.target.value); if (soldQuote) setPnlQuote(""); }} disabled={position.receipt || (amountsLocked && !summary) || ["SOL", "USD", "USDC", "USDT"].includes(quoteCurrency || "SOL")} className="mt-1 w-full rounded-lg border border-[#e3e2de] bg-white px-2.5 py-2 text-xs text-[#37352f] disabled:bg-neutral-100" />
                {quoteCurrency === "OTHER" && <input aria-label="Other currency ticker" maxLength={12} value={otherQuoteSymbol} onChange={(e) => setOtherQuoteSymbol(e.target.value)} placeholder="Currency ticker" className="mt-2 w-full rounded-lg border border-[#e3e2de] bg-white px-2.5 py-2 text-xs text-[#37352f]" />}
              </label>
            </div>
            <p className="text-[10px] text-[#787774]">Enter gross proceeds in Sold to deduct fees automatically. Entering net P&L clears Sold and calculates proceeds when saved. For ETH, BTC, EUR, GBP, or Other, enter the USD exchange rate at the time of the trade. Changing currency keeps your entered amount unchanged.</p>
          </div>

          {position.receipt ? <p className="text-xs">Wallet receipt amounts already include the recorded costs. Net profit is preserved.</p> :
            <TradeFillsEditor fills={fills} net={pnlQuote} remaining={remainingPct} onRemaining={setRemainingPct}
              zeroConfirmed={position.zeroConfirmed} onZeroConfirmed={position.setZeroConfirmed}
              showClosure={Boolean(summary)} quoteSymbol={quoteCurrency === "OTHER" ? otherQuoteSymbol || "OTHER" : quoteCurrency || "SOL"} onChange={updateFills} />}

          {/* Advanced Metrics Accordion */}
          <details open={showAdvanced} onToggle={(event) => setShowAdvanced(event.currentTarget.open)} className="rounded-xl border border-[#e3e2de] bg-white p-3">
            <summary className="cursor-pointer text-xs font-semibold text-[#37352f]">
              <span>Expert / Advanced Fields</span>
            </summary>

            {showAdvanced && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-3 mt-2 border-t border-[#f1f1ef]">
                <div>
                  <label className="block font-medium text-[#787774] mb-1">
                    Initial Risk (SOL)
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={initialRiskSol}
                    onChange={(e) => setInitialRiskSol(e.target.value)}
                    placeholder="e.g. 0.25 SOL"
                    className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
                  />
                  <span className="text-[10px] text-[#9b9a97] block mt-0.5">
                    Max loss plan (1R)
                  </span>
                </div>

                <div>
                  <label className="block font-medium text-[#787774] mb-1">
                    Priority Fees (SOL)
                  </label>
                  <input
                    type="number"
                    step="any"
                    onWheel={e => e.currentTarget.blur()} readOnly={amountsLocked} value={feesSol}
                    aria-label="Priority fees (SOL)" min="0"
                    onChange={(e) => { setFeesSol(e.target.value); if (soldQuote) setPnlQuote(""); }}
                    placeholder="e.g. 0.008 SOL"
                    className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
                  />
                  <span className="text-[10px] text-[#9b9a97] block mt-0.5">
                    Leave blank if already included in your gross amounts.
                  </span>
                </div>

                <div className="col-span-2 sm:col-span-1">
                  <label className="block font-medium text-[#787774] mb-1">
                    Stop Loss Price ($)
                  </label>
                  <input
                    type="number"
                    step="0.0000001"
                    value={stopPrice}
                    onChange={(e) => setStopPrice(e.target.value)}
                    placeholder="e.g. 0.0042"
                    className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
                  />
                  <span className="text-[10px] text-[#9b9a97] block mt-0.5">
                    Target invalidation
                  </span>
                  </div>
                <div className="col-span-2 sm:col-span-3 pt-2 border-t border-[#f1f1ef]">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#9b9a97] mb-2">Expert market context</p>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {[["Entry liquidity ($)", entryLiquidityUsd, setEntryLiquidityUsd], ["Exit liquidity ($)", exitLiquidityUsd, setExitLiquidityUsd], ["Entry mcap ($)", entryMarketCapUsd, setEntryMarketCapUsd], ["Exit mcap ($)", exitMarketCapUsd, setExitMarketCapUsd], ["Slippage (%)", slippagePct, setSlippagePct]].map(([label, value, setter]) => (
                      <label key={String(label)} className="text-[10px] text-[#787774]">{String(label)}<input type="number" step="any" value={String(value)} onChange={(e) => (setter as (v: string) => void)(e.target.value)} className="mt-1 w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]" /></label>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </details>

          {/* Wallet */}
          <div>
            <label className="block font-medium text-[#787774] mb-1 flex items-center gap-1">
              <WalletIcon size={12} />
              <span>Wallet</span>
            </label>
            <select
              value={wallet}
              onChange={(e) => setWallet(e.target.value)}
              className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
            >
              <option value="Main">Main Wallet (Phantom)</option>
              <option value="Sniper">Sniper Bot (BullX / Axiom)</option>
              <option value="Degen">Degen Bag (Photon / Trojan)</option>
              <option value="Moonbag">Moonbag Long Term</option>
              <option value="Paper">Paper Trading Bag (Simulated)</option>
            </select>
          </div>

          {/* Good Execution Habits Tags */}
          <div className="space-y-1.5">
            <label className="font-semibold text-xs text-emerald-800 flex items-center gap-1.5">
              <span>Good Execution Habits</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_GOOD_TAGS.map((g) => {
                const isSelected = selectedGoodTags.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => toggleGoodTag(g)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-all flex items-center gap-1 border ${
                      isSelected
                        ? "bg-emerald-50 border-emerald-500 text-emerald-800 font-semibold shadow-xs"
                        : "bg-[#fbfbfa] border-[#e3e2de] text-[#5a5957] hover:bg-[#f1f1ef]"
                    }`}
                  >
                    {isSelected && <Check size={11} />}
                    <span>{g}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mistakes & Psychology Tags */}
          <div className="space-y-1.5">
            <label className="font-semibold text-xs text-rose-800 flex items-center gap-1.5">
              <span>Discipline Errors & Tilt</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_MISTAKE_TAGS.map((m) => {
                const isSelected = selectedMistakes.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleMistake(m)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-all flex items-center gap-1 border ${
                      isSelected
                        ? "bg-rose-50 border-rose-500 text-rose-800 font-semibold shadow-xs"
                        : "bg-[#fbfbfa] border-[#e3e2de] text-[#5a5957] hover:bg-[#f1f1ef]"
                    }`}
                  >
                    {isSelected && <Check size={11} />}
                    <span>{m}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block font-medium text-[#787774] mb-1">Trade Notes & Rationale</label>
            <textarea
              rows={2}
              aria-label="Trade Notes & Rationale"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={4000}
              className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg p-2.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2] resize-none"
            />
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3">
            <label htmlFor="edit-linked-thesis" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-blue-900">
              <BookOpenCheck size={13} />
              Linked coin thesis
            </label>
            <select
              id="edit-linked-thesis"
              value={researchItems.some((item) => item.ca === ca.trim()) ? ca.trim() : ""}
              onChange={(event) => selectResearchThesis(event.target.value)}
              disabled={researchLoading || researchItems.length === 0}
              className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs text-[#37352f] disabled:opacity-60"
            >
              <option value="">{researchLoading ? "Loading saved theses…" : researchItems.length ? "Not linked to a saved thesis" : "No saved theses yet"}</option>
              {researchItems.map((item) => <option key={item.ca} value={item.ca}>{item.name}{item.symbol ? ` ($${item.symbol})` : ""} · {item.stage}</option>)}
            </select>
            <p className="mt-1.5 text-[10px] text-blue-800">
              {researchItems.some((item) => item.ca === ca.trim())
                ? "Linked by exact contract address. This trade appears in the thesis execution review."
                : "Choose a thesis to update this trade's contract address and keep research and execution connected."}
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#f1f1ef]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-[#787774] hover:bg-[#f1f1ef] transition-colors"
            >
              Cancel
            </button>
            <button
              id="edit-trade-submit-btn"
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-[#1a73ca] hover:bg-[#155fa8] text-white font-medium rounded-lg text-xs shadow-xs transition-colors flex items-center gap-1.5 disabled:opacity-50"
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <span>Save changes</span>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
