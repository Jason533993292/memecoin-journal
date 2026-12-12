"use client";

import { CoinAvatar } from "./CoinAvatar";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { db } from "../lib/firebase";
import { collection, addDoc, getDocs, Timestamp } from "firebase/firestore";
import {
  X,
  Search,
  Loader2,
  Check,
  Plus,
  AlertCircle,
  ShieldCheck,
  AlertTriangle,
  Wallet as WalletIcon,
  Tag,
  Image as ImageIcon,
  Clock,
  Trash2,
  Upload,
  Layers,
  CloudCheck,
  CloudOff,
  BookOpenCheck,
  CopyPlus,
} from "lucide-react";
import TradeDateTimePicker from "./TradeDateTimePicker";
import { GoalSettings, JournalRules, ResearchItem, Trade, TradeFill } from "../lib/types";
import { useToast } from "./Toast";
import {
  DEFAULT_GOOD_TAGS,
  DEFAULT_MISTAKE_TAGS,
  COMMON_SETUPS,
  DURATION_PRESETS,
} from "../lib/constants";
import { compressImage, formatSol } from "../lib/utils";
import { getTradeCreateValidationError, parseQuickTradePaste, quoteAmountsToBase, defaultQuoteUsdRate, QUOTE_CURRENCIES, TRADING_VENUES, calculatedAmount, manualTokenIdentity } from "../lib/tradeInput";
import BetaBadge from "./BetaBadge";
import { useAuth } from "../context/AuthContext";
import { parseLocalStorageValue, useLocalStorageValue, writeLocalStorageValue } from "../lib/useLocalStorage";
import { lookupTokenMetadata } from "../lib/tokenLookupClient";
import { listSupabaseResearch, saveSupabaseTrade, usesSupabaseJournal } from "../lib/journalBackend";
import { stripUndefinedFields } from "../lib/firestoreSanitize";
import { hasMeaningfulTradeDraft, parseStoredTradeDraft, TRADE_DRAFT_VERSION, tradeDraftStorageKey, type TradeDraftData, type StoredTradeDraft } from "../lib/tradeDraft";
import { useTradeFills } from "./useTradeFills";
import TradeFillsEditor from "./TradeFillsEditor";

// Re-export for backward compatibility
interface LogTradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onTradeLogged: () => void;
  initialData?: Partial<Trade> | null;
  solPrice?: number;
  trades?: Trade[];
  rules?: JournalRules;
  goals?: GoalSettings;
  onClonePreviousTrade?: () => void;
  canClonePreviousTrade?: boolean;
  guestMode?: boolean;
  guestDraft?: { read: () => StoredTradeDraft | null; write: (draft: StoredTradeDraft | null) => void };
  onGuestTradeLogged?: (trade: Trade) => boolean;
}

function toLocalDateTimeInput(timestamp: number): string {
  const date = new Date(timestamp);
  return new Date(timestamp - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function LogTradeModal({
  isOpen,
  onClose,
  onTradeLogged,
  initialData = null,
  solPrice = 150,
  trades = [],
  rules,
  goals,
  onClonePreviousTrade,
  canClonePreviousTrade = false,
  guestMode = false,
  guestDraft,
  onGuestTradeLogged,
}: LogTradeModalProps) {
  const { showToast } = useToast();
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const caDebounceRef = useRef<NodeJS.Timeout | null>(null);
  const tokenLookupRef = useRef(0);
  const formRef = useRef<HTMLFormElement | null>(null);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [ca, setCa] = useState(initialData?.ca || "");
  const [manualName, setManualName] = useState("");
  const [manualSymbol, setManualSymbol] = useState("");
  const [loadingToken, setLoadingToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [quickPaste, setQuickPaste] = useState("");

  const [tokenData, setTokenData] = useState<{
    name: string;
    symbol: string;
    priceUsd: string;
    marketCap: number;
    liquidity: number;
    imageUrl?: string;
  } | null>(initialData?.name ? {
    name: initialData.name,
    symbol: initialData.symbol || "MEME",
    priceUsd: String(initialData.price || 0),
    marketCap: initialData.mcap || 0,
    liquidity: initialData.liquidity || 0,
  } : null);

  // Trade fields
  const initialSetup = initialData?.setupType || "Breakout / ATH Push";
  const isKnownInitialSetup = COMMON_SETUPS.includes(initialSetup);
  const [wallet, setWallet] = useState(initialData?.wallet || "Paper");
  const [manualResult, setResult] = useState<"Win" | "Loss" | "BE" | "">(initialData?.result || "");
  const [setupType, setSetupType] = useState<string>(isKnownInitialSetup ? initialSetup : "Custom");
  const [customSetup, setCustomSetup] = useState(isKnownInitialSetup ? "" : initialSetup);
  const [durationMinutes, setDurationMinutes] = useState<number | undefined>(initialData?.durationMinutes ?? 15);
  const [tradedAtInput, setTradedAtInput] = useState(() => toLocalDateTimeInput(initialData?.walletSource && initialData.tradedAt ? initialData.tradedAt : Date.now()));

  // Financial fields
  const [initialRiskSol, setInitialRiskSol] = useState(initialData?.initialRiskSol ? String(initialData.initialRiskSol) : "");
  const [manualFeesSol, setFeesSol] = useState(initialData?.feesSol ? String(initialData.feesSol) : "");
  const [stopPrice, setStopPrice] = useState(initialData?.stopPrice ? String(initialData.stopPrice) : "");
  const [entryLiquidityUsd, setEntryLiquidityUsd] = useState(initialData?.entryLiquidityUsd ? String(initialData.entryLiquidityUsd) : "");
  const [exitLiquidityUsd, setExitLiquidityUsd] = useState(initialData?.exitLiquidityUsd ? String(initialData.exitLiquidityUsd) : "");
  const [entryMarketCapUsd, setEntryMarketCapUsd] = useState(initialData?.entryMarketCapUsd ? String(initialData.entryMarketCapUsd) : "");
  const [exitMarketCapUsd, setExitMarketCapUsd] = useState(initialData?.exitMarketCapUsd ? String(initialData.exitMarketCapUsd) : "");
  const [slippagePct, setSlippagePct] = useState(initialData?.slippagePct ? String(initialData.slippagePct) : "");
  const [quoteCurrency, setQuoteCurrency] = useState<Trade["quoteCurrency"]>(initialData?.quoteCurrency || "SOL");
  const [quoteUsdRate, setQuoteUsdRate] = useState(String(initialData?.quoteUsdRate ?? (initialData?.quoteCurrency === "SOL" ? initialData.solUsdRate : undefined) ?? (defaultQuoteUsdRate(initialData?.quoteCurrency || "SOL", solPrice) || "")));
  const [venue, setVenue] = useState(initialData?.venue || "");
  const [otherQuoteSymbol, setOtherQuoteSymbol] = useState(initialData?.quoteCurrency === "OTHER" ? initialData.quoteSymbol || "" : "");
  const [otherVenue, setOtherVenue] = useState("");
  const [manualBoughtQuote, setBoughtQuote] = useState(initialData?.boughtQuote != null ? String(initialData.boughtQuote) : initialData?.boughtSol != null ? String(initialData.boughtSol) : "");
  const [manualSoldQuote, setSoldQuote] = useState(initialData?.soldQuote != null ? String(initialData.soldQuote) : initialData?.soldSol != null ? String(initialData.soldSol) : "");
  const [manualPnlQuote, setPnlQuote] = useState(initialData?.pnlQuote != null ? String(initialData.pnlQuote) : initialData?.pnlSol != null ? String(initialData.pnlSol) : "");
  const solUsdRateAtTrade = initialData?.solUsdRate ?? solPrice;
  const activeQuoteRate = quoteCurrency === "SOL"
    ? solUsdRateAtTrade
    : Number(quoteUsdRate || defaultQuoteUsdRate(quoteCurrency || "SOL", solPrice));
  const position = useTradeFills(initialData, false, quoteCurrency === "SOL" ? 1 : solUsdRateAtTrade / activeQuoteRate);
  const { fills, summary, remaining: remainingPct, setRemaining: setRemainingPct, setFills } = position;
  const boughtQuote = summary ? String(summary.boughtQuote) : manualBoughtQuote;
  const soldQuote = summary ? String(summary.soldQuote) : manualSoldQuote;
  const feesSol = summary ? String(summary.feesSol) : manualFeesSol;
  const pnlQuote = summary ? (Number.isFinite(summary.pnlQuote) ? String(summary.pnlQuote) : "") : manualPnlQuote;
  const result = position.result ?? manualResult;
  const amountsLocked = fills.length > 0 || position.receipt;


  // Screenshot / Chart attachment
  const [screenshotUrl, setScreenshotUrl] = useState<string>("");

  // Tags - separated into Good Execution vs Mistakes
  const [selectedGoodTags, setSelectedGoodTags] = useState<string[]>(initialData?.goodTags || []);
  const [selectedMistakes, setSelectedMistakes] = useState<string[]>(initialData?.mistakes || []);
  const [customTagInput, setCustomTagInput] = useState("");
  const [customTagType, setCustomTagType] = useState<"good" | "mistake">("mistake");
  const customTagStorageKey = user ? "memecoin_journal_" + user.uid + "_custom_tags" : "";
  const storedCustomTags = useLocalStorageValue(customTagStorageKey);
  const customTagPool = useMemo(() => {
    const parsed = parseLocalStorageValue<unknown>(storedCustomTags, []);
    return Array.isArray(parsed)
      ? parsed.filter((tag): tag is string => typeof tag === "string").slice(0, 40)
      : [];
  }, [storedCustomTags]);

  const [notes, setNotes] = useState(initialData?.notes ? `${initialData.walletSourceSignatures?.length ? "" : "[Clone] "}${initialData.notes}` : "");
  const [lockedAt, setLockedAt] = useState("");
  const [planFields, setPlanFields] = useState(["", "", "", ""]);
  const planLabels = ["Thesis", "Exit target", "Invalidation", "Why this size?"];
  const [processGrade, setProcessGrade] = useState<Trade["processGrade"]>(initialData?.processGrade);
  const [confidenceAtEntry, setConfidenceAtEntry] = useState(String(initialData?.confidenceAtEntry ?? 50));
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(initialData?.initialRiskSol || initialData?.feesSol || initialData?.stopPrice)
  );
  const [showAllTags, setShowAllTags] = useState(false);
  const [draftHydrated, setDraftHydrated] = useState(Boolean(initialData));
  const [draftStatus, setDraftStatus] = useState<"idle" | "restored" | "saving" | "saved" | "offline" | "error">("idle");
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [discardArmed, setDiscardArmed] = useState(false);
  const [researchItems, setResearchItems] = useState<ResearchItem[]>([]);
  const [researchLoading, setResearchLoading] = useState(false);
  const [selectedPlaybookId, setSelectedPlaybookId] = useState(initialData?.playbookId || "");
  const [completedPlaybookChecks, setCompletedPlaybookChecks] = useState<string[]>(initialData?.playbookChecks || []);
  const activePlaybook = rules?.playbooks?.find((playbook) => playbook.id === selectedPlaybookId);
  const draftKey = user ? tradeDraftStorageKey(user.uid) : "";

  const clearDraft = useCallback(() => {
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    guestDraft?.write(null);
    if (draftKey) writeLocalStorageValue(draftKey, null);
    setDraftStatus("idle");
    setDraftSavedAt(null);
  }, [draftKey, guestDraft]);

  const requestDiscard = useCallback(() => {
    if (!discardArmed) {
      setDiscardArmed(true);
      return;
    }
    clearDraft();
    setDiscardArmed(false);
    onClose();
  }, [clearDraft, discardArmed, onClose]);

  useEffect(() => {
    if (!isOpen || initialData) return;
    const stored = guestDraft ? guestDraft.read() : user ? parseStoredTradeDraft(window.localStorage.getItem(tradeDraftStorageKey(user.uid))) : null;
    const hydrateTimer = window.setTimeout(() => {
      if (stored && hasMeaningfulTradeDraft(stored.data)) {
        const draft = stored.data;
        setManualName(draft.manualName ?? ""); setManualSymbol(draft.manualSymbol ?? "");
        setCa(draft.ca); setWallet(draft.wallet); setResult(draft.result); setSetupType(draft.setupType); setCustomSetup(draft.customSetup);
        setDurationMinutes(draft.durationMinutes); setTradedAtInput(draft.tradedAtInput); setInitialRiskSol(draft.initialRiskSol); setFeesSol(draft.feesSol);
        setStopPrice(draft.stopPrice); setEntryLiquidityUsd(draft.entryLiquidityUsd); setExitLiquidityUsd(draft.exitLiquidityUsd);
        setEntryMarketCapUsd(draft.entryMarketCapUsd); setExitMarketCapUsd(draft.exitMarketCapUsd); setSlippagePct(draft.slippagePct);
        setQuoteCurrency(draft.quoteCurrency as Trade["quoteCurrency"]); setQuoteUsdRate(draft.quoteUsdRate); setVenue(draft.venue);
        setOtherQuoteSymbol(draft.otherQuoteSymbol); setOtherVenue(draft.otherVenue); setBoughtQuote(draft.boughtQuote); setSoldQuote(draft.soldQuote);
        setPnlQuote(draft.pnlQuote); setScreenshotUrl(draft.screenshotUrl); setSelectedGoodTags(draft.selectedGoodTags.slice(0, 20));
        if (typeof draft.remainingPct === "string") setRemainingPct(draft.remainingPct);
        if (draft.lockedAt && draft.planFields) setLockedAt(draft.lockedAt);
        if (draft.planFields) setPlanFields(draft.planFields);
        setFills(Array.isArray(draft.fills) ? draft.fills.slice(0, 100) : []);
        setSelectedMistakes(draft.selectedMistakes.slice(0, 20)); setNotes(draft.notes); setProcessGrade(draft.processGrade);
        setConfidenceAtEntry(draft.confidenceAtEntry); setDraftSavedAt(stored.savedAt); setDraftStatus(navigator.onLine ? "restored" : "offline");
      }
      setDraftHydrated(true);
    }, 0);
    return () => window.clearTimeout(hydrateTimer);
  }, [initialData, isOpen, user, guestDraft, setFills, setRemainingPct]);

  useEffect(() => {
    if (!draftHydrated || !isOpen || (!user && !guestDraft) || initialData) return;
    const data: TradeDraftData = { manualName, manualSymbol, remainingPct, lockedAt, planFields, ca, wallet, result, setupType, customSetup, durationMinutes, tradedAtInput, initialRiskSol, feesSol, stopPrice, entryLiquidityUsd, exitLiquidityUsd, entryMarketCapUsd, exitMarketCapUsd, slippagePct, quoteCurrency: quoteCurrency || "SOL", quoteUsdRate, venue, otherQuoteSymbol, otherVenue, boughtQuote, soldQuote, pnlQuote, screenshotUrl, selectedGoodTags, selectedMistakes, notes, processGrade, confidenceAtEntry, fills };
    if (guestDraft) {
      guestDraft.write(hasMeaningfulTradeDraft(data) ? { version: TRADE_DRAFT_VERSION, savedAt: Date.now(), data } : null);
      return;
    }
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    if (!hasMeaningfulTradeDraft(data)) {
      writeLocalStorageValue(draftKey, null);
      draftTimerRef.current = setTimeout(() => { setDraftStatus("idle"); setDraftSavedAt(null); }, 0);
      return;
    }
    draftTimerRef.current = setTimeout(() => setDraftStatus(navigator.onLine ? "saving" : "offline"), 0);
    draftTimerRef.current = setTimeout(() => {
      const savedAt = Date.now();
      const saved = writeLocalStorageValue(draftKey, JSON.stringify({ version: TRADE_DRAFT_VERSION, savedAt, data }));
      setDraftSavedAt(saved ? savedAt : null);
      setDraftStatus(saved ? (navigator.onLine ? "saved" : "offline") : "error");
    }, 450);
    return () => { if (draftTimerRef.current) clearTimeout(draftTimerRef.current); };
  }, [guestDraft, manualName, manualSymbol, remainingPct, lockedAt, planFields, boughtQuote, ca, confidenceAtEntry, customSetup, draftHydrated, draftKey, durationMinutes, entryLiquidityUsd, entryMarketCapUsd, exitLiquidityUsd, exitMarketCapUsd, feesSol, fills, initialData, initialRiskSol, isOpen, notes, otherQuoteSymbol, otherVenue, pnlQuote, processGrade, quoteCurrency, quoteUsdRate, result, screenshotUrl, selectedGoodTags, selectedMistakes, setupType, slippagePct, soldQuote, stopPrice, tradedAtInput, user, venue, wallet]);

  useEffect(() => {
    if (!isOpen) return;
    const update = () => setDraftStatus((current) => navigator.onLine ? (current === "offline" ? "saved" : current) : "offline");
    window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !user) return;
    let active = true;
    const loadResearch = async () => {
      try {
        const items = usesSupabaseJournal()
          ? await listSupabaseResearch(user.uid)
          : (await getDocs(collection(db, "users", user.uid, "research"))).docs.map((entry) => entry.data() as ResearchItem);
        if (active) setResearchItems(items.filter((item) => item.ca.length <= 64 && item.name).sort((a, b) => b.updatedAt - a.updatedAt));
      } catch {
        if (active) setResearchItems([]);
      } finally {
        if (active) setResearchLoading(false);
      }
    };
    const loadTimer = window.setTimeout(() => {
      setResearchLoading(true);
      void loadResearch();
    }, 0);
    return () => { active = false; window.clearTimeout(loadTimer); };
  }, [isOpen, user]);

  const planReview = useMemo(() => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const todayCount = trades.filter((trade) => (trade.tradedAt || trade.createdAt || 0) >= start.getTime()).length;
    const risk = Number(initialRiskSol);
    const checks = [
      { label: "Token verified", ok: Boolean(tokenData || initialData?.ca) },
      { label: "Setup named", ok: Boolean((customSetup || setupType).trim()) },
      { label: "Risk defined", ok: Number.isFinite(risk) && risk > 0 },
      { label: "Invalidation / stop defined", ok: Number(stopPrice) > 0 },
      { label: "Reason recorded", ok: notes.trim().length >= 12 },
      { label: "Daily trade limit", ok: !goals?.maxDailyTrades || todayCount < goals.maxDailyTrades },
    ];
    return { checks, ruleCount: (rules?.tradePlan.length || 0) + (rules?.riskManagement.length || 0) };
  }, [customSetup, goals?.maxDailyTrades, initialData?.ca, initialRiskSol, notes, rules, setupType, stopPrice, tokenData, trades]);

  const parseQuickPaste = (value: string) => {
    setQuickPaste(value);
    const parsed = parseQuickTradePaste(value);
    if (parsed.contractAddress) handleCaChange(parsed.contractAddress);
    if (parsed.bought && parsed.sold) syncQuoteAmounts(parsed.bought, parsed.sold, String(calculatedAmount(Number(parsed.sold) - Number(parsed.bought))));
  };

  const attachImage = useCallback(async (rawUrl: string) => {
    try {
      const compressed = await compressImage(rawUrl);
      setScreenshotUrl(compressed);
      showToast("Chart screenshot attached and optimized.", "success");
    } catch {
      showToast("Screenshot could not be attached", "error", "Choose a smaller image or another file.");
    }
  }, [showToast]);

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
            if (blob.size > 10 * 1024 * 1024) {
              showToast("Image must be smaller than 10 MB", "error");
              break;
            }
            const reader = new FileReader();
            reader.onload = async (event) => {
              if (event.target?.result) {
                await attachImage(event.target.result as string);
              }
            };
            reader.onerror = () => showToast("The pasted image could not be read", "error");
            reader.readAsDataURL(blob);
          }
          break;
        }
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [attachImage, isOpen, showToast]);

  // Clean up debounce on unmount
  useEffect(() => {
    return () => {
      if (caDebounceRef.current) clearTimeout(caDebounceRef.current);
    };
  }, []);

  // Close on Escape & Save on Cmd+Enter directly via form submit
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

  if (!isOpen) return null;

  const fetchTokenData = async (contractAddress = ca) => {
    const cleanCa = contractAddress.trim();
    if (!cleanCa) return;
    if (guestMode && !user) {
      setFetchError("Automatic token lookup requires an account. You can still save this as a custom guest trade.");
      return;
    }
    const lookupId = ++tokenLookupRef.current;
    setLoadingToken(true);
    setFetchError("");

    try {
      if (!user) throw new Error("auth-required");
      const idToken = await user.getIdToken();
      const result = await lookupTokenMetadata(cleanCa, idToken);
      if (lookupId !== tokenLookupRef.current) return;

      if (result.data) {
        setTokenData(result.data);
        showToast("Token found", "info", `${result.data.name} ($${result.data.symbol})`);
        setLoadingToken(false);
        return;
      }

      setFetchError(`${result.error || "Token not found."} You can enter the token name manually.`);
    } catch {
      if (lookupId === tokenLookupRef.current) {
        setFetchError("Token lookup is temporarily unavailable. You can enter the token name manually.");
      }
    }

    if (lookupId === tokenLookupRef.current) {
      setLoadingToken(false);
    }
  };

  const handleCaChange = (val: string) => {
    setCa(val);
    setTokenData(null);
    setFetchError("");
    tokenLookupRef.current += 1;
    if (caDebounceRef.current) clearTimeout(caDebounceRef.current);
    if (!guestMode && val.trim().length >= 32 && val.trim().length <= 44) {
      caDebounceRef.current = setTimeout(() => {
        fetchTokenData(val.trim());
      }, 450);
    }
  };

  const linkThesis = (researchCa: string) => {
    const thesis = researchItems.find((item) => item.ca === researchCa);
    if (!thesis) return;
    setCa(thesis.ca);
    setTokenData({
      name: thesis.name,
      symbol: thesis.symbol || "MEME",
      priceUsd: "0",
      marketCap: 0,
      liquidity: 0,
    });
    setFetchError("");
    if (caDebounceRef.current) clearTimeout(caDebounceRef.current);
    void fetchTokenData(thesis.ca);
  };

  const syncQuoteAmounts = (bought: string, sold: string, pnl: string) => {
    setBoughtQuote(bought); setSoldQuote(sold); setPnlQuote(pnl);
    if (!bought.trim() || !pnl.trim()) return;
    const boughtValue = Number(bought);
    const pnlValue = Number(pnl);
    const soldValue = sold.trim() ? Number(sold) : boughtValue + pnlValue;
    if (![boughtValue, pnlValue, soldValue, activeQuoteRate, solUsdRateAtTrade].every(Number.isFinite) || activeQuoteRate <= 0 || solUsdRateAtTrade <= 0) return;
    const base = quoteAmountsToBase({ bought: boughtValue, sold: soldValue, pnl: pnlValue, quoteUsdRate: activeQuoteRate, solPrice: solUsdRateAtTrade });
    setResult(base.pnlSol > 0.005 ? "Win" : base.pnlSol < -0.005 ? "Loss" : "BE");
  };

  const updateFills = (next: TradeFill[]) => {
    position.update(next);
    if (!next.length) {
      setBoughtQuote(""); setSoldQuote(""); setPnlQuote(""); setFeesSol("");
    }
  };

  // Image Upload / Drag & Drop Handler with compression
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
        await attachImage(event.target.result as string);
      }
    };
    reader.onerror = () => showToast("The selected image could not be read", "error");
    reader.readAsDataURL(file);
  };

  const toggleGoodTag = (tag: string) => {
    if (selectedGoodTags.includes(tag)) {
      setSelectedGoodTags(selectedGoodTags.filter((item) => item !== tag));
    } else if (selectedGoodTags.length >= 20) {
      showToast("Tag limit reached", "error", "Choose up to 20 execution tags per trade.");
    } else {
      setSelectedGoodTags([...selectedGoodTags, tag]);
    }
  };

  const toggleMistake = (tag: string) => {
    if (selectedMistakes.includes(tag)) {
      setSelectedMistakes(selectedMistakes.filter((item) => item !== tag));
    } else if (selectedMistakes.length >= 20) {
      showToast("Tag limit reached", "error", "Choose up to 20 mistakes per trade.");
    } else {
      setSelectedMistakes([...selectedMistakes, tag]);
    }
  };

  const handleAddCustomTag = (e?: React.MouseEvent | React.KeyboardEvent) => {
    if (e) e.preventDefault();
    const clean = customTagInput.trim();
    if (!clean) return;
    if (clean.length > 80) {
      showToast("Tag is too long", "error", "Keep custom tags to 80 characters or fewer.");
      return;
    }

    if (customTagType === "good") {
      if (!selectedGoodTags.includes(clean)) {
        if (selectedGoodTags.length >= 20) {
          showToast("Tag limit reached", "error", "Choose up to 20 execution tags per trade.");
          return;
        }
        setSelectedGoodTags((prev) => [...prev, clean]);
      }
    } else {
      if (!selectedMistakes.includes(clean)) {
        if (selectedMistakes.length >= 20) {
          showToast("Tag limit reached", "error", "Choose up to 20 mistakes per trade.");
          return;
        }
        setSelectedMistakes((prev) => [...prev, clean]);
      }
    }

    if (!guestMode && !customTagPool.includes(clean)) {
      const updatedPool = [...customTagPool, clean];
      if (!user || !writeLocalStorageValue(customTagStorageKey, JSON.stringify(updatedPool))) {
        showToast("Tag could not be saved", "error", "Browser storage may be full or disabled.");
      }
    }
    setCustomTagInput("");
    showToast(`Added ${customTagType} tag "${clean}"`, "success");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (position.issue) {
      showToast("Check the position", "info", position.issue);
      return;
    }
    if (!tokenData && !ca.trim() && !manualName.trim()) {
      showToast("Please enter a valid Contract Address or Token Name.", "error");
      return;
    }
    if (!result) {
      showToast("Choose the trade result", "error", "Select Win, Loss, or Break-Even before saving.");
      return;
    }
    if (setupType === "Custom" && !customSetup.trim()) {
      showToast("Describe the custom setup", "error", "Add a short setup name before saving.");
      return;
    }

    setSaving(true);
    try {
      const rawBought = Number(boughtQuote);
      const rawPnl = Number(pnlQuote);
      const rawSold = Number(soldQuote || (rawBought + rawPnl));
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

      if (!user && !guestMode) throw new Error("Please sign in before saving a trade.");

      const tradeDocument = {
        ...(tokenData ? { ca: ca.trim(), name: tokenData.name, symbol: tokenData.symbol } :
          manualTokenIdentity(ca, manualName, manualSymbol)),
        wallet,
        result,
        setupType: finalSetup,
        durationMinutes: durationMinutes ?? null,
        ...(initialData?.walletSource ? { entryTime: initialData.entryTime, exitTime: initialData.exitTime } : {}),
        screenshotUrl: screenshotUrl || null,
        mcap: tokenData?.marketCap || 0,
        liquidity: tokenData?.liquidity || 0,
        price: parseFloat(tokenData?.priceUsd || "0") || 0,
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
        entryTimezoneOffset: new Date().getTimezoneOffset(),
        tradedAt,
        solUsdRate: solUsdRateAtTrade > 0 ? solUsdRateAtTrade : null,
        solUsdRateSource: solPrice > 0 ? "live-at-entry" : "unknown",
        tradeMode: wallet === "Paper" ? "paper" : "real",
        ...(planFields.some(value => value.trim()) ? {
          entryPlan: (lockedAt ? "Locked " + lockedAt + "\n" : "") + planFields.flatMap((value, i) => value.trim() ? [planLabels[i] + " · " + value.trim()] : []).join("\n"),
        } : {}),
        processGrade,
        confidenceAtEntry: Math.max(0, Math.min(100, Number(confidenceAtEntry) || 0)),
        goodTags: selectedGoodTags,
        mistakes: selectedMistakes,
        notes: notes.trim(),
        fills,
        ...(initialData?.walletSource ? { walletSource: initialData.walletSource } : {}),
        ...(initialData?.walletSourceSignatures?.length ? { walletSourceSignatures: initialData.walletSourceSignatures } : {}),
        ...(initialData?.walletEventIds?.length ? { walletEventIds: initialData.walletEventIds } : {}),
        ...(activePlaybook ? {
          playbookId: activePlaybook.id,
          playbookName: activePlaybook.name,
          playbookChecks: completedPlaybookChecks,
        } : {}),
        date: Timestamp.fromMillis(tradedAt),
        createdAt: tradedAt,
      };
      const validationError = getTradeCreateValidationError(tradeDocument);
      if (validationError) throw new RangeError(validationError);

      if (guestMode) {
        const stored = onGuestTradeLogged?.({
          ...tradeDocument,
          id: crypto.randomUUID(),
          date: tradedAt,
        } as Trade);
        if (!stored) throw new Error("This tab could not store another guest trade. The guest limit is 200 trades. Your existing trades are safe. Create an account to keep them.");
      } else if (!user) {
        throw new Error("Please sign in before saving a trade.");
      } else if (usesSupabaseJournal()) {
        await saveSupabaseTrade(user.uid, tradeDocument);
      } else {
        const tradesCol = collection(db, "users", user.uid, "trades");
        const firestoreDocument = stripUndefinedFields(tradeDocument);
        await addDoc(tradesCol, firestoreDocument);
      }

      clearDraft();

      showToast(
        guestMode ? "Trade saved in this tab" : "Trade saved to Cloud",
        "success",
        guestMode
          ? `${tradeDocument.name} is temporary and will be removed when this tab closes.`
          : `${tradeDocument.name} logged (${quoteBase.pnlSol >= 0 ? "+" : ""}${formatSol(quoteBase.pnlSol)} SOL)`
      );
      onTradeLogged();
      onClose();
    } catch (error: unknown) {
      console.error("Error adding trade document:", error);
      const description = error instanceof Error && error.message
        ? error.message
        : "Check required fields and try again.";
      showToast("Could not save trade", "error", description);
    }
    setSaving(false);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="log-trade-title"
        className="trade-entry-panel bg-white border border-[#e9e9e7] rounded-2xl w-full max-w-xl shadow-xl relative text-[#37352f] flex flex-col max-h-[92vh] overflow-hidden"
      >
        {/* Sticky Header */}
        <div className="flex items-start justify-between gap-3 p-4 sm:p-6 pb-4 border-b border-[#f1f1ef] shrink-0 bg-white z-10 relative">
          <div className="flex items-center gap-2">
            <div>
              <h2 id="log-trade-title" className="text-base sm:text-lg font-semibold tracking-tight text-[#37352f]">
                Log New Trade
              </h2>
              <p className="text-xs text-[#787774]">Record entry, chart screenshot, setup strategy & discipline tags.</p>
              {!initialData && <div role="status" aria-live="polite" className={`mt-1.5 flex items-center gap-1 text-[10px] ${draftStatus === "error" || draftStatus === "offline" ? "text-amber-700" : "text-[#787774]"}`}>
                {draftStatus === "offline" ? <CloudOff size={11}/> : <CloudCheck size={11}/>}
                <span>{guestDraft ? "Draft kept in this tab until refresh or close" : draftStatus === "restored" ? "Recovered browser draft" : draftStatus === "saving" ? "Saving draft…" : draftStatus === "saved" ? `Draft saved in this browser${draftSavedAt ? ` · ${new Date(draftSavedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}` : draftStatus === "offline" ? "Offline · draft saved in this browser" : draftStatus === "error" ? "Draft could not be saved in this browser" : "Draft recovery ready"}</span>
                {(guestDraft || draftStatus === "restored" || draftStatus === "saved" || draftStatus === "offline") && <button type="button" onClick={requestDiscard} className="ml-1 font-semibold text-rose-600 hover:text-rose-700 hover:underline">{discardArmed ? "Are you sure?" : "Discard"}</button>}
              </div>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onClonePreviousTrade && (
              <button
                type="button"
                onClick={onClonePreviousTrade}
                disabled={!canClonePreviousTrade}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-[#e3e2de] bg-[#f7f6f3] px-2.5 text-[11px] font-semibold text-[#37352f] transition-colors hover:bg-[#eeece8] disabled:cursor-not-allowed disabled:opacity-45"
                title={canClonePreviousTrade ? "Copy the most recent saved trade into this form" : "Log a trade before using this shortcut"}
              >
                <CopyPlus size={13} />
                <span className="hidden sm:inline">Clone previous trade</span>
              </button>
            )}
            <button
              onClick={onClose}
              aria-label="Close trade entry"
              className="text-[#9b9a97] hover:text-[#37352f] transition-colors p-1.5 rounded-lg hover:bg-[#f1f1ef]"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div className="p-4 sm:p-6 pt-4 overflow-y-auto custom-scrollbar">
          <form ref={formRef} id="log-trade-form" onSubmit={handleSubmit} className="space-y-4 text-xs">
            {/* Contract Address Input */}
            <div>
              <label className="block font-medium text-[#787774] mb-1.5 flex items-center justify-between">
                <span>Solana contract address or token name</span>
                {!guestMode && <span className="flex items-center gap-1.5 text-[11px] text-[#2383e2]">Autofetches via DexScreener <BetaBadge /></span>}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  aria-label="Solana Contract Address"
                  value={ca}
                  onChange={(e) => handleCaChange(e.target.value)}
                  placeholder="Paste a mint address or enter a name" maxLength={64}
                  className="flex-1 bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-3 py-2 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2] focus:bg-white transition-all font-mono"
                />
                {!guestMode && <button
                  type="button"
                  aria-label="Look up token"
                  onClick={() => fetchTokenData()}
                  disabled={loadingToken || !ca}
                  className="px-3 py-2 bg-[#f1f1ef] hover:bg-[#e6e5e3] rounded-lg transition-colors flex items-center justify-center disabled:opacity-50 text-[#37352f] font-medium shrink-0"
                >
                  {loadingToken ? (
                    <Loader2 size={14} className="animate-spin text-[#2383e2]" />
                  ) : (
                    <Search size={14} />
                  )}
                </button>}
              </div>
              {!tokenData && <div className="mt-2 grid grid-cols-2 gap-2">
                <label>Token name<input className="mt-1 w-full rounded-lg border p-2" maxLength={120} value={manualName}
                  onChange={event => setManualName(event.target.value)} placeholder="Optional display name" /></label>
                <label>Ticker<input className="mt-1 w-full rounded-lg border p-2" maxLength={40} value={manualSymbol}
                  onChange={event => setManualSymbol(event.target.value)} placeholder="Optional symbol" /></label>
              </div>}
              {fetchError && (
                <p className="text-rose-600 text-[11px] mt-1 flex items-center gap-1">
                  <AlertCircle size={12} /> {fetchError}
                </p>
              )}
            </div>

            <div className="rounded-lg border border-dashed border-[#cfd8e3] bg-blue-50/30 p-3">
              <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#37352f]">Quick paste (optional) <BetaBadge /></label>
              <textarea
                disabled={amountsLocked} value={quickPaste}
                onChange={(e) => parseQuickPaste(e.target.value)}
                placeholder="Paste address + bought/sold, e.g. 9x... bought 0.5 sold 0.8"
                rows={2}
                className="w-full bg-white border border-[#d9e2ec] rounded-lg px-2.5 py-2 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2] font-mono"
              />
              <p className="text-[10px] text-[#787774] mt-1">Fills the contract address and SOL amounts. Review the values before saving.</p>
            </div>

            {/* Token Preview Card */}
            {tokenData && (
              <div className="p-3 bg-[#f7f6f3] border border-[#e9e9e7] rounded-lg flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center font-bold text-emerald-600 text-xs shrink-0">
                    <CoinAvatar mint={ca} symbol={tokenData.symbol} imageUrl={tokenData.imageUrl} />
                  </div>
                  <div>
                    <div className="font-semibold text-[#37352f] text-xs sm:text-sm">
                      {tokenData.name} <span className="text-[#787774] font-normal">(${tokenData.symbol})</span>
                    </div>
                    <div className="text-[11px] text-[#787774] flex gap-2 sm:gap-3 mt-0.5">
                      <span>MCap: ${(tokenData.marketCap || 0).toLocaleString()}</span>
                      <span>Liq: ${(tokenData.liquidity || 0).toLocaleString()}</span>
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono text-xs text-[#37352f] font-semibold">
                  ${parseFloat(tokenData.priceUsd || "0").toFixed(6)}
                </div>
              </div>
            )}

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
                <button
                  type="button"
                  onClick={() => setSetupType("Custom")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all border ${
                    setupType === "Custom"
                      ? "bg-blue-50 border-[#2383e2] text-[#2383e2] font-semibold shadow-xs"
                      : "bg-[#fbfbfa] border-[#e3e2de] text-[#5a5957] hover:bg-[#f1f1ef]"
                  }`}
                >
                  Custom
                </button>
              </div>
              {setupType === "Custom" && <input
                  type="text"
                  value={customSetup}
                  onChange={(e) => setCustomSetup(e.target.value)}
                  maxLength={120}
                  placeholder="Describe your custom setup..."
                  className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
                />}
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
              <label htmlFor="new-trade-date" className="mb-1.5 block font-medium text-[#787774]">Trade date and time</label>
              <TradeDateTimePicker id="new-trade-date" value={tradedAtInput} onChange={setTradedAtInput} />
            </div>

            {/* Optional chart screenshot */}
            <details className="rounded-xl border border-[#e9e9e7] bg-[#fbfbfa] p-3" open={screenshotUrl ? true : undefined}>
              <summary className="cursor-pointer list-none font-medium text-[#787774] flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <ImageIcon size={12} className="text-purple-600" />
                  <span>Chart Screenshot <span className="text-[#9b9a97]">(optional)</span></span>
                </span>
                <span className="text-[10px] text-purple-600 font-medium">Add image</span>
              </summary>

              <div className="mt-3">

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
            </details>

            {/* Trade Result (Win/Loss/BE) */}
            <div>
              <label className="block font-medium text-[#787774] mb-1.5">Trade Result</label>
              <div className="grid grid-cols-3 gap-2">
                {(["Win", "Loss", "BE"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    disabled={amountsLocked} onClick={() => setResult(r)}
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
                <span className="flex items-center gap-1.5 font-semibold text-xs text-[#37352f]">Financial Metrics <BetaBadge /></span>
                <select disabled={position.receipt || (amountsLocked && !summary)} aria-label="Trade quote currency" value={quoteCurrency || "SOL"} onChange={(e) => { const currency = e.target.value as NonNullable<Trade["quoteCurrency"]>; setQuoteCurrency(currency); const rate = currency === "SOL" ? initialData?.solUsdRate || solPrice : defaultQuoteUsdRate(currency, solPrice); setQuoteUsdRate(rate ? String(rate) : ""); }} className="rounded-md border border-[#e3e2de] bg-white px-2 py-1 text-xs">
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
                    aria-label={`Bought (${quoteCurrency})`}
                    step="any"
                    readOnly={amountsLocked} value={boughtQuote}
                    onChange={(e) => { const nextBought = e.target.value; const nextPnl = soldQuote && nextBought ? String(calculatedAmount(Number(soldQuote) - Number(nextBought))) : pnlQuote; syncQuoteAmounts(nextBought, soldQuote, nextPnl); }}
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder={`Amount in ${quoteCurrency}`}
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
                    aria-label={`Sold (${quoteCurrency})`}
                    step="any"
                    readOnly={amountsLocked} value={soldQuote}
                    onChange={(e) => { const nextSold = e.target.value; const nextPnl = boughtQuote && nextSold ? String(calculatedAmount(Number(nextSold) - Number(boughtQuote))) : pnlQuote; syncQuoteAmounts(boughtQuote, nextSold, nextPnl); }}
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder={`Amount in ${quoteCurrency}`}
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
                    onChange={(e) => syncQuoteAmounts(boughtQuote, soldQuote, e.target.value)}
                    placeholder={`Net amount in ${quoteCurrency}`}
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
                  <input type="number" min="0" step="any" value={quoteUsdRate} onChange={(e) => setQuoteUsdRate(e.target.value)} disabled={position.receipt || (amountsLocked && !summary) || ["SOL", "USD", "USDC", "USDT"].includes(quoteCurrency || "SOL")} className="mt-1 w-full rounded-lg border border-[#e3e2de] bg-white px-2.5 py-2 text-xs text-[#37352f] disabled:bg-neutral-100" />
                  {quoteCurrency === "OTHER" && <input aria-label="Other currency ticker" maxLength={12} value={otherQuoteSymbol} onChange={(e) => setOtherQuoteSymbol(e.target.value)} placeholder="Currency ticker" className="mt-2 w-full rounded-lg border border-[#e3e2de] bg-white px-2.5 py-2 text-xs text-[#37352f]" />}
                </label>
              </div>
              <p className="text-[10px] text-[#787774]">Totals stay comparable in SOL/USD. For ETH, BTC, EUR, GBP, or Other, enter the USD exchange rate at the time of the trade. Changing currency keeps your entered amount unchanged.</p>
            </div>

            <details className="rounded-xl border border-[#e9e9e7] p-3">
              <summary className="cursor-pointer font-semibold">Pre-trade plan {lockedAt ? "· Locked" : planFields.some(v => v.trim()) ? "· Draft" : "· Optional"}</summary>
              <p className="my-2">Your plan is frozen when you save the trade. Review it later in trade details.</p>
              <div className="grid gap-3 sm:grid-cols-2">{planLabels.map((label, index) =>
                <label key={label}>{label}<textarea className="mt-1 block w-full rounded-lg border p-2" rows={2} maxLength={500}
                  readOnly={Boolean(lockedAt)} value={planFields[index]} onChange={event => setPlanFields(planFields.map((value, i) => i === index ? event.target.value : value))} /></label>
              )}</div>
              {lockedAt && result && <fieldset className="my-2 space-y-2">
                <legend>Plan versus execution</legend>
                <p>Compare your exit with the target and invalidation above. Use the suggested grade only if it matches your review.</p>
                {["A · Followed the plan", "B · Minor deviation", "C · Missed a rule", "D · Abandoned the plan"].map(option =>
                  <button type="button" className="mr-2 rounded border p-2 aria-pressed:font-bold" key={option} aria-pressed={processGrade === option[0]}
                    onClick={() => setProcessGrade(option[0] as Trade["processGrade"])}>{option}</button>)}
              </fieldset>}
              {lockedAt ? <p className="mt-2">Locked {new Date(lockedAt).toLocaleString()}</p> :
                <button type="button" className="mt-2 rounded-lg border px-3 py-2 disabled:opacity-50" disabled={!planFields.some(v => v.trim())}
                  onClick={() => setLockedAt(new Date().toISOString())}>Lock plan before exit</button>}
            </details>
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
                      onChange={(e) => setFeesSol(e.target.value)}
                      placeholder="e.g. 0.008 SOL"
                      className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
                    />
                    <span className="text-[10px] text-[#9b9a97] block mt-0.5">
                      Jito tip / priority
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
                </div>
              )}
            </details>

            {/* Pre-trade discipline check */}
            <section className="rounded-xl border border-[#e3e2de] bg-[#fbfbfa] p-3">
              <div>
                <div><p className="text-xs font-semibold text-[#37352f]">Plan check</p><p className="text-[10px] text-[#787774]">A discipline prompt, not financial advice · checks {planReview.ruleCount} saved rules</p></div>
              </div>
              <div className="mt-3 grid gap-1.5 sm:grid-cols-2">{planReview.checks.map((check) => <div key={check.label} className="flex items-center gap-2 text-[11px]"><span className={check.ok ? "text-emerald-600" : "text-amber-600"}>{check.ok ? "✓" : "○"}</span><span className="text-[#5a5957]">{check.label}</span></div>)}</div>
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-[#e9e9e7] pt-3">
                <label className="text-[10px] text-[#787774]">Confidence at entry · {confidenceAtEntry}%<input type="range" min="0" max="100" step="5" value={confidenceAtEntry} onChange={(event) => setConfidenceAtEntry(event.target.value)} className="mt-1 w-full accent-[#2383e2]" /></label>
                <label className="text-[10px] text-[#787774]">Process grade<select value={processGrade || ""} onChange={(event) => setProcessGrade((event.target.value || undefined) as Trade["processGrade"])} className="mt-1 w-full rounded-lg border border-[#e3e2de] bg-white px-2 py-1.5 text-xs text-[#37352f]"><option value="">Not graded</option><option value="A">A · Followed plan</option><option value="B">B · Minor deviation</option><option value="C">C · Poor execution</option><option value="D">D · Broke rules</option></select></label>
              </div>
              {rules?.playbooks && rules.playbooks.length > 0 && <div className="mt-3 border-t border-[#e9e9e7] pt-3">
                <label className="text-[10px] font-semibold text-[#787774]">Strategy playbook
                  <select value={selectedPlaybookId} onChange={(event) => { setSelectedPlaybookId(event.target.value); setCompletedPlaybookChecks([]); }} className="mt-1 w-full rounded-lg border border-[#e3e2de] bg-white px-2.5 py-2 text-xs text-[#37352f]"><option value="">No playbook</option>{rules.playbooks.map((playbook) => <option key={playbook.id} value={playbook.id}>{playbook.name}</option>)}</select>
                </label>
                {activePlaybook && <div className="mt-2 space-y-1.5">{activePlaybook.checklist.map((item) => <label key={item} className="flex items-start gap-2 rounded-md bg-white px-2 py-1.5 text-[11px] text-[#5a5957]"><input type="checkbox" checked={completedPlaybookChecks.includes(item)} onChange={(event) => setCompletedPlaybookChecks(event.target.checked ? [...completedPlaybookChecks, item] : completedPlaybookChecks.filter((check) => check !== item))} className="mt-0.5"/><span>{item}</span></label>)}<p className="text-[10px] text-[#787774]">{completedPlaybookChecks.length}/{activePlaybook.checklist.length} conditions confirmed. Unchecked items do not block saving, but remain visible in review.</p></div>}
              </div>}
            </section>

            {/* Wallet Selection */}
            <div>
              <label className="block font-medium text-[#787774] mb-1 flex items-center gap-1">
                <WalletIcon size={12} />
                <span>Wallet Used</span>
              </label>
              <select
                aria-label="Wallet used"
                value={wallet}
                onChange={(e) => setWallet(e.target.value)}
                className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
              >
                <option value="Main">Main Wallet (Phantom)</option>
                <option value="Paper">Paper Trading Bag (Simulated)</option>
              </select>
            </div>

            {/* Categorized Tags: Separated into Good vs Mistakes */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-xs text-[#37352f] flex items-center gap-1.5">
                  <Tag size={13} className="text-[#2383e2]" />
                  <span>Execution & Psychology Tags</span>
                </label>
                <span className="text-[11px] text-[#9b9a97]">
                  {selectedGoodTags.length + selectedMistakes.length} selected
                </span>
              </div>

              {/* Section A: Good Execution & Discipline */}
              <div>
                <div className="flex items-center gap-1 text-[11px] font-medium text-emerald-700 mb-1.5">
                  <ShieldCheck size={12} />
                  <span>Good Execution & Discipline (Things you did right)</span>
                </div>
                <div className="flex flex-wrap gap-1.5 p-2 bg-emerald-50/40 border border-emerald-200/60 rounded-lg">
                  {DEFAULT_GOOD_TAGS.filter((tag, index) => showAllTags || index < 4 || selectedGoodTags.includes(tag)).map((tag) => {
                    const isSelected = selectedGoodTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleGoodTag(tag)}
                        data-selected={isSelected ? "true" : "false"}
                        className={`trade-tag-option trade-tag-option-good px-2 py-1 rounded-md text-[11px] font-medium transition-all flex items-center gap-1 border ${
                          isSelected
                            ? "bg-emerald-100 border-emerald-400 text-emerald-800 font-semibold shadow-xs"
                            : "bg-white border-emerald-200 text-emerald-900 hover:bg-emerald-50"
                        }`}
                      >
                        {isSelected && <Check size={11} />}
                        <span>{tag}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section B: Mistakes & Traps */}
              <div>
                <div className="flex items-center gap-1 text-[11px] font-medium text-rose-700 mb-1.5">
                  <AlertTriangle size={12} />
                  <span>Mistakes & Psychological Traps</span>
                </div>
                <div className="flex flex-wrap gap-1.5 p-2 bg-rose-50/40 border border-rose-200/60 rounded-lg">
                  {DEFAULT_MISTAKE_TAGS.filter((tag, index) => showAllTags || index < 5 || selectedMistakes.includes(tag)).map((tag) => {
                    const isSelected = selectedMistakes.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleMistake(tag)}
                        data-selected={isSelected ? "true" : "false"}
                        className={`trade-tag-option trade-tag-option-mistake px-2 py-1 rounded-md text-[11px] font-medium transition-all flex items-center gap-1 border ${
                          isSelected
                            ? "bg-rose-100 border-rose-400 text-rose-800 font-semibold shadow-xs"
                            : "bg-white border-rose-200 text-rose-900 hover:bg-rose-50"
                        }`}
                      >
                        {isSelected && <Check size={11} />}
                        <span>{tag}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowAllTags((visible) => !visible)}
                className="text-[11px] font-medium text-[#2383e2] hover:underline"
              >
                {showAllTags ? "Show fewer tags" : "Show all tags and custom tags"}
              </button>

              {/* Custom Tag Input with explicit Good vs Mistake selection */}
              {showAllTags && <div className="flex flex-wrap gap-2 pt-1 items-center">
                <div className="flex items-center gap-1 bg-[#f1f1ef] p-0.5 rounded-lg border border-[#e3e2de] text-[11px]">
                  <button
                    type="button"
                    onClick={() => setCustomTagType("mistake")}
                    className={`px-2 py-0.5 rounded font-medium transition-all ${
                      customTagType === "mistake"
                        ? "bg-white text-rose-700 shadow-xs font-semibold"
                        : "text-[#787774]"
                    }`}
                  >
                    Mistake
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomTagType("good")}
                    className={`px-2 py-0.5 rounded font-medium transition-all ${
                      customTagType === "good"
                        ? "bg-white text-emerald-700 shadow-xs font-semibold"
                        : "text-[#787774]"
                    }`}
                  >
                    Good Tag
                  </button>
                </div>
                <input
                  type="text"
                  value={customTagInput}
                  onChange={(e) => setCustomTagInput(e.target.value)}
                  maxLength={80}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomTag(e);
                    }
                  }}
                  placeholder="Add custom tag (e.g. Scalped 30s pump)..."
                  className="flex-1 min-w-[150px] bg-[#fbfbfa] border border-[#e3e2de] rounded-lg px-2.5 py-1.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2]"
                />
                <button
                  type="button"
                  onClick={(e) => handleAddCustomTag(e)}
                  className="px-3 py-1.5 bg-[#1a73ca] hover:bg-[#155fa8] text-white rounded-lg text-xs font-semibold flex items-center gap-1 shrink-0 transition-colors shadow-xs"
                >
                  <Plus size={13} />
                  <span>Add Tag</span>
                </button>
              </div>}
            </div>

            {/* Trade Notes */}
            <div>
              <label className="block font-medium text-[#787774] mb-1">Trade Notes & Rationale</label>
              <textarea
                rows={2}
                aria-label="Trade Notes & Rationale"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={4000}
                placeholder="Why did you enter? Did you stick to take-profit levels? What would you do differently?"
                className="w-full bg-[#fbfbfa] border border-[#e3e2de] rounded-lg p-2.5 text-xs text-[#37352f] focus:outline-none focus:border-[#2383e2] resize-none"
              />
            </div>

            {/* Saved thesis link. Research and trades share the exact contract address. */}
            <div className="rounded-xl border border-[#e3e2de] bg-[#fbfbfa] p-3">
              <label htmlFor="linked-thesis" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#37352f]">
                <BookOpenCheck size={14} className="text-[#2383e2]" />
                Link a saved coin thesis
              </label>
              <select
                id="linked-thesis"
                value={researchItems.some((item) => item.ca === ca.trim()) ? ca.trim() : ""}
                onChange={(event) => linkThesis(event.target.value)}
                disabled={researchLoading || researchItems.length === 0}
                className="w-full rounded-lg border border-[#e3e2de] bg-white px-2.5 py-2 text-xs text-[#37352f] outline-none focus:border-[#2383e2] disabled:bg-[#f1f1ef] disabled:text-[#9b9a97]"
              >
                <option value="">{researchLoading ? "Loading saved theses…" : researchItems.length ? "Choose a thesis…" : "No saved theses yet"}</option>
                {researchItems.map((item) => <option key={item.ca} value={item.ca}>{item.name}{item.symbol ? ` ($${item.symbol})` : ""} · {item.stage}</option>)}
              </select>
              <p className="mt-1.5 text-[10px] leading-4 text-[#787774]">
                {researchItems.some((item) => item.ca === ca.trim())
                  ? "Linked. This trade will appear in the thesis’s execution review."
                  : researchItems.length
                    ? "Selecting a thesis also uses its exact contract address so the trade stays linked."
                    : "Create and save a thesis in Research first, then return here to link it."}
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
                id="log-trade-submit-btn"
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-[#1a73ca] hover:bg-[#155fa8] text-white font-medium rounded-lg text-xs shadow-xs transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                {saving ? <Loader2 size={13} className="animate-spin" /> : <span>Save trade</span>}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
