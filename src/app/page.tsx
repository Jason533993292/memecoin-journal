"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import GuestJournal, { blankNote } from "@/components/GuestJournal";
import type { ResearchItem } from "@/lib/types";
import type { StoredTradeDraft } from "@/lib/tradeDraft";
import TradeReviewQueue from "@/components/TradeReviewQueue";
import { db, type User } from "../lib/firebase";
import { useWalletAutomation } from "@/components/useWalletAutomation";
import { collection, onSnapshot, query, orderBy, doc, deleteDoc, setDoc, Timestamp } from "firebase/firestore";
import { Trade, JournalRules, AiCoachBrief, GoalSettings } from "../lib/types";
import TopBanner from "../components/TopBanner";
const InvestingView = dynamic(() => import("../components/InvestingView"), { loading: () => <SectionLoading /> });
import CommunityLinks from "../components/CommunityLinks";
import LoadingState from "../components/LoadingState";
import { fetchWithTimeout } from "../lib/fetchWithTimeout";
const DashboardView = dynamic(() => import("../components/DashboardView"), { loading: () => <SectionLoading /> });
const TradeJournalView = dynamic(() => import("../components/TradeJournalView"), { loading: () => <SectionLoading /> });
const DailyJournalView = dynamic(() => import("../components/DailyJournalView"), { loading: () => <SectionLoading /> });
const WalletsView = dynamic(() => import("../components/WalletsView"), { loading: () => <SectionLoading /> });
const StatisticsView = dynamic(() => import("../components/StatisticsView"), { loading: () => <SectionLoading /> });
const AiCoachView = dynamic(() => import("../components/AiCoachView"), { loading: () => <SectionLoading /> });
const ResearchView = dynamic(() => import("../components/ResearchView"), { loading: () => <SectionLoading /> });
const LogTradeModal = dynamic(() => import("../components/LogTradeModal"));
const EditTradeModal = dynamic(() => import("../components/EditTradeModal"));
const TradeDetailDrawer = dynamic(() => import("../components/TradeDetailDrawer"));
const RuleEditorModal = dynamic(() => import("../components/RuleEditorModal"));
const CommandPaletteModal = dynamic(() => import("../components/CommandPaletteModal"));
const ShareablePnlCardModal = dynamic(() => import("../components/ShareablePnlCardModal"));
const GoalEditorModal = dynamic(() => import("../components/GoalEditorModal"));
const DailyRecapModal = dynamic(() => import("../components/DailyRecapModal"));
const AccountDeletionModal = dynamic(() => import("../components/AccountDeletionModal"));
const TradingDataDeletionModal = dynamic(() => import("../components/TradingDataDeletionModal"));
const FeedbackModal = dynamic(() => import("../components/FeedbackModal"));
const WelcomeTourModal = dynamic(() => import("../components/WelcomeTourModal"));
const GuideView = dynamic(() => import("../components/GuideView"), { loading: () => <SectionLoading /> });
const SupportView = dynamic(() => import("../components/SupportView"), { loading: () => <SectionLoading /> });
import { ToastProvider, useToast } from "../components/Toast";
import { parseLocalStorageValue, readTransientKey, useLocalStorageValue, writeLocalStorageValue } from "../lib/useLocalStorage";
import { AlertTriangle, Trash2 } from "lucide-react";
import { getTradeTimestamp } from "../lib/utils";
import {
  deleteSupabaseTrade,
  listSupabaseTrades,
  loadSupabasePreferences,
  patchSupabasePreferences,
  usesSupabaseJournal,
  saveSupabaseTrade,
} from "@/lib/journalBackend";

import { useAuth } from "../context/AuthContext";
import AuthModal from "../components/AuthModal";
import LegalModal from "../components/LegalModal";
import { buildDemoTrades } from "../lib/demoTrades";
import { isTradeSyncMessage, publishTradeSync, TRADE_SYNC_CHANNEL } from "../lib/tradeSync";
import AccessChoiceModal from "../components/AccessChoiceModal";
import SignInPrompt from "../components/SignInPrompt";
import { features, readSignInIntent, setSignInIntent, type Feature, type FeedbackDraft, type SignInIntent } from "@/lib/signInIntent";
import { PrivacyChoicesSlot } from "../components/PrivacyAnalytics";
import GuestImportModal from "../components/GuestImportModal";
import { clearGuestTrades, clearTransientGuestTrades, readTransientGuestTrades, writeTransientGuestTrades } from "../lib/guestSession";
import { stripUndefinedFields } from "../lib/firestoreSanitize";

const DEFAULT_RULES: JournalRules = {
  riskManagement: [
    "Max risk 1 SOL per trade — never risk your rent money.",
    "Never size more than 10% of total portfolio into a newly launched coin.",
    "Cut loss immediately if narrative breaks or developer dumps.",
    "Never average down on a dumping coin. Losers average losers.",
    "Max 3 losses per session — step away from the keyboard if tilting.",
  ],
  tradePlan: [
    "Filter DexScreener & BullX for volume > $500k and liquidity > $50k.",
    "Inspect developer wallet, top 10 holders, and bundle percentage on Bubblemaps.",
    "Wait for 5m consolidation pullback before entering green pumps.",
    "Take initial investment (50%) out at 2x. Let house money ride.",
    "Leave a 10-20% moonbag with trailing stop on psychological levels.",
  ],
  playbooks: [
    { id: "breakout", name: "Breakout / ATH push", checklist: ["Volume expansion confirmed", "Liquidity is sufficient for my size", "Invalidation level is defined", "Entry is not an emotional chase"] },
    { id: "pullback", name: "Pullback entry", checklist: ["Trend remains intact", "Pullback reached a planned level", "Selling pressure is slowing", "Risk and first scale-out are defined"] },
  ],
};

const DEFAULT_GOALS: GoalSettings = {
  weeklyPnlSolTarget: 5,
  monthlyPnlSolTarget: 20,
  targetWinRate: 60,
  maxDailyLossSol: 2,
  maxDailyTrades: 6,
};

function SectionLoading() {
  return <LoadingState />;
}

function MainApp() {
  const { user, loading: authLoading, backendSetupError, retryBackendSetup, logout } = useAuth();
  if (authLoading) return <main className="min-h-screen bg-white p-8"><LoadingState label="Restoring your journal session" /></main>;
  if (!user) return <PublicWorkspace />;
  if (backendSetupError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white px-6 text-[#37352f]">
        <section role="alert" className="w-full max-w-lg rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold">Your account is signed in, but the journal could not connect.</h1>
          <p className="mt-2 text-sm text-[#787774]">Your data has not been changed. Check your connection, then retry. If this keeps happening, the app’s authentication setup needs attention.</p>
          <div className="mt-5 flex justify-center gap-3">
            <button type="button" onClick={retryBackendSetup} className="rounded-lg bg-[#1a73ca] px-4 py-2 text-sm font-medium text-white hover:bg-[#155fa8]">Retry connection</button>
            <button type="button" onClick={() => void logout()} className="rounded-lg border border-[#d8d7d3] px-4 py-2 text-sm font-medium hover:bg-white">Sign out</button>
          </div>
        </section>
      </main>
    );
  }
  return <SignedInWorkspace key={user.uid} user={user} />;
}

const tradesFragment = /^#trades(?:\?|$)/;

// A trade filter is a deep link on entry. While viewing the other workspace,
// retain it only in this browser history entry so refresh stays in Crypto.
function switchTradeFragment(toInvesting: boolean, fromTrades: boolean) {
  const url = new URL(window.location.href);
  const state = { ...window.history.state };
  if (toInvesting) {
    if (!tradesFragment.test(url.hash)) return;
    if (fromTrades) state.journalReturnFilter = url.hash;
    else delete state.journalReturnFilter;
    url.hash = "";
  } else {
    const saved = state.journalReturnFilter;
    if (typeof saved !== "string" || !tradesFragment.test(saved)) return;
    delete state.journalReturnFilter;
    if (!url.hash) url.hash = saved;
  }
  window.history.replaceState(state, "", url);
}

function SignedInWorkspace({ user }: { user: User }) {
  // Resolve the guest import before opening the requested editor or tour.
  const [pendingGuestTrades, setPendingGuestTrades] = useState(readTransientGuestTrades);
  const [arrival, setArrival] = useState(readSignInIntent);
  const { investingEnabled } = useAuth();
  const workspaceKey = `memecoin_journal_${user.uid}_workspace`;
  const [investing, setInvesting] = useState(() => {
    if (!investingEnabled || arrival || pendingGuestTrades.length || tradesFragment.test(window.location.hash)) return false;
    try { return localStorage.getItem(workspaceKey) === "investing"; } catch { return false; }
  });
  const switchWorkspace = (next: boolean, fromTrades = false) => {
    // A one-time sign-in destination must not run again on a workspace remount.
    setArrival(null);
    switchTradeFragment(next, fromTrades);
    writeLocalStorageValue(workspaceKey, next ? "investing" : null);
    setInvesting(next);
    window.scrollTo({top: 0, behavior: "instant"});
  };
  useEffect(() => { setSignInIntent(null); }, []);

  const importGuestTrades = async () => {
    for (const [index, guestTrade] of pendingGuestTrades.entries()) {
      const { id, ...trade } = guestTrade;
      const timestamp = getTradeTimestamp(guestTrade);
      if (!Number.isFinite(timestamp) || timestamp <= 0) throw new Error(`Temporary trade ${index + 1} has an invalid date.`);
      try {
        if (usesSupabaseJournal()) await saveSupabaseTrade(user.uid, { ...trade, date: new Date(timestamp) }, id);
        else {
          const cleanTrade = stripUndefinedFields(trade);
          await setDoc(doc(db, "users", user.uid, "trades", id), { ...cleanTrade, date: Timestamp.fromMillis(timestamp) });
        }
      } catch (reason) {
        const detail = reason instanceof Error ? reason.message : "Unknown storage error";
        throw new Error(`Trade ${index + 1} of ${pendingGuestTrades.length} failed: ${detail}`);
      }
    }
    clearGuestTrades(window.sessionStorage);
    clearTransientGuestTrades();
    setPendingGuestTrades([]);
  };

  const discardGuestTrades = () => {
    clearGuestTrades(window.sessionStorage);
    clearTransientGuestTrades();
    setPendingGuestTrades([]);
  };

  if (pendingGuestTrades.length > 0) {
    return <GuestImportModal count={pendingGuestTrades.length} onImport={importGuestTrades} onDiscard={discardGuestTrades} />;
  }
  // Mount only one workspace. Memecoin shortcuts, account polling and the
  // public tutorial should never run behind the private investing editor.
  if (investingEnabled && investing) return <InvestingView key={user.uid} onLeave={() => switchWorkspace(false)} />;
  return (
    <AuthenticatedApp
      user={user}
      arrival={arrival}
      openInvesting={investingEnabled ? (fromTrades) => switchWorkspace(true, fromTrades) : undefined}
    />
  );
}

function PublicWorkspace() {
  const { showToast } = useToast();
  const [currentTab, setCurrentTab] = useState("dashboard");
  const [accessChoiceOpen, setAccessChoiceOpen] = useState(true);
  const trigger = useRef<HTMLElement | null>(null);
  const [prompt, setPrompt] = useState<{ feature: Feature; anchor: HTMLElement | null } | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [legalPanel, setLegalPanel] = useState<"privacy" | "terms" | null>(null);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signup");
  const draftRef = useRef<StoredTradeDraft | null>(null);
  const guestDraft = useMemo(() => ({
    read: () => draftRef.current,
    write: (value: StoredTradeDraft | null) => { draftRef.current = value; },
  }), []);
  const [guestMode, setGuestMode] = useState(false);
  const [guestTutorialOpen, setGuestTutorialOpen] = useState(false);
  const [guestFeedbackOpen, setGuestFeedbackOpen] = useState(false);
  const [feedbackDraft, setFeedbackDraft] = useState<FeedbackDraft>();
  const [destination, setDestination] = useState<Feature | null>(null);
  const [guestNotes, setGuestNotes] = useState([blankNote]);
  const [noteIndex, setNoteIndex] = useState(0);
  const [ideas, setIdeas] = useState<ResearchItem[]>([]);
  const [paperCapital, setPaperCapital] = useState(25);
  const [editingGuestTrade, setEditingGuestTrade] = useState<Trade | null>(null);
  const [inspect, setInspect] = useState<Trade | null>(null);
  const [palette, setPalette] = useState(false);
  const [recap, setRecap] = useState(false);
  const [demoVisible, setDemoVisible] = useState(true);
  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [guestTrades, setGuestTrades] = useState<Trade[]>(() => readTransientGuestTrades());
  const [solPrice, setSolPrice] = useState(0);
  const demoTrades = useMemo(() => buildDemoTrades(), []);
  const preview = demoVisible || guestTutorialOpen;
  const activeTrades = preview ? demoTrades : guestMode ? guestTrades : [];

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (document.querySelector('[role="dialog"]') && !palette) return;
      event.preventDefault();
      setPalette(!palette);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [palette]);

  useEffect(() => {
    setSignInIntent(null);
    // Remove temporary data written by older builds. The current guest session
    // deliberately starts clean after every refresh.
    clearGuestTrades(window.sessionStorage);
    const restoreDemoPreference = window.setTimeout(() => {
      setDemoVisible(window.sessionStorage.getItem("memecoin_journal_public_demo_visible") !== "false");
    }, 0);
    return () => window.clearTimeout(restoreDemoPreference);
  }, []);

  useEffect(() => {
    if (!guestMode) return;
    const warnBeforeClose = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warnBeforeClose);
    return () => window.removeEventListener("beforeunload", warnBeforeClose);
  }, [guestMode, guestTrades.length]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchWithTimeout("/api/sol-price", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (typeof data?.price === "number") setSolPrice(data.price); })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const requestFeature = (feature: Feature) => {
    const anchor = trigger.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setPrompt({ feature, anchor: anchor === document.body ? null : anchor });
  };
  const requestPersonalAction = () => {
    if (guestMode) { setPublicDemoVisible(false); setTradeModalOpen(true); }
    else requestFeature("trade");
  };
  const startGuestTour = () => {
    if (!guestMode) {
      requestFeature("tour");
      return;
    }
    setGuestFeedbackOpen(false);
    setCurrentTab("dashboard");
    setDestination(null);
    setGuestTutorialOpen(true);
  };
  const setPublicDemoVisible = (visible: boolean) => {
    window.sessionStorage.setItem("memecoin_journal_public_demo_visible", String(visible));
    setDemoVisible(visible);
  };
  const chooseGuest = () => {
    setDestination(prompt?.feature ?? null);
    setPrompt(null);
    setGuestMode(true);
    setPublicDemoVisible(false);
    setAccessChoiceOpen(false);

    setGuestTutorialOpen(true);
  };
  const finishGuestTour = () => {
    setGuestTutorialOpen(false);
    setGuestFeedbackOpen(false);
    if (destination) setCurrentTab(features[destination].tab);
    if (destination === "trade") setTradeModalOpen(true);
    setDestination(null);
  };
  const openAuth = (mode: "signin" | "signup") => {
    setSignInIntent(prompt ? { feature: prompt.feature, feedback: prompt.feature === "feedback" ? feedbackDraft : undefined } : null);
    setPrompt(null);
    setDestination(null);
    setAuthMode(mode);
    setAccessChoiceOpen(false);
    setAuthOpen(true);
  };
  const closeAuth = () => {
    setSignInIntent(null);
    setAuthOpen(false);
  };
  const saveGuestTrades = (next: Trade[]) => {
    if (!writeTransientGuestTrades(next)) {
      return false;
    }
    setGuestTrades(next);
    return true;
  };
  const addGuestTrade = (trade: Trade) => saveGuestTrades([trade, ...guestTrades]);
  const canEditGuest = guestMode && !preview;
  const updateGuestTrade = (updated: Trade) => {
    if (!canEditGuest || updated.id !== editingGuestTrade?.id) return false;
    const index = guestTrades.findIndex(trade => trade.id === updated.id);
    if (index < 0) return false;
    const next = guestTrades.slice();
    next[index] = updated;
    return saveGuestTrades(next);
  };
  const deleteGuestData = () => {
    const notes = guestNotes.filter(note => note.title || note.text || note.tradeId).length;
    if (!window.confirm(`Delete all guest data in this tab? This removes ${guestTrades.length} trades, ${notes} notes, ${ideas.length} research entries, any unfinished drafts and your practice balance. This cannot be undone.`)) return;
    guestDraft.write(null);
    setGuestNotes([blankNote]);
    setNoteIndex(0);
    setPaperCapital(25);
    setIdeas([]);
    setCurrentTab("dashboard");
    setDestination(null);
    setPublicDemoVisible(false);
    clearGuestTrades(window.sessionStorage);
    clearTransientGuestTrades();
    setGuestTrades([]);
    setEditingGuestTrade(null);
    setInspect(null);
    setGuestMode(false);
    showToast("Guest data deleted", "success", "No temporary trades remain in this tab.");
  };
  const navigate = (tab: string) => {
    if (guestMode || ["dashboard", "journal", "statistics", "guide", "support"].includes(tab)) setCurrentTab(tab);
    else if (tab === "daily-journal" || tab === "wallets" || tab === "research" || tab === "ai-coach") requestFeature(tab);
  };

  return (
    <div className="journal-app-shell min-h-screen bg-white text-[#37352f] font-sans"
      onClickCapture={event => { trigger.current = event.target instanceof Element ? event.target.closest("button") : null; }}
      onKeyDownCapture={() => { trigger.current = null; }}
    >
      <TopBanner currentTab={currentTab} setCurrentTab={navigate} onOpenNewTrade={requestPersonalAction} onOpenCommandPalette={() => setPalette(true)} onOpenDailyRecap={() => setRecap(true)} onOpenFeedback={() => guestMode ? setGuestFeedbackOpen(true) : requestFeature("feedback")} onOpenGuide={() => setCurrentTab("guide")} onOpenSignIn={() => openAuth("signin")} />
      <main className="mx-auto min-h-screen w-full max-w-[1680px] px-5 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-20 md:pb-16 md:pl-[calc(15rem+2rem)] lg:pl-[calc(15rem+2.5rem)] xl:pl-[calc(15rem+3rem)] md:pr-8 lg:pr-10 xl:pr-12">
        <div className={`public-session-banner mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${guestMode ? "guest-session-banner border-amber-300 bg-amber-50 text-amber-950" : "border-blue-200 bg-blue-50 text-blue-950"}`}>
          <div><strong>{guestMode ? "Temporary guest session" : "Explore before signing in"}</strong><span className="ml-2">{guestMode ? "Only saved trades can be imported. Download notes and research before signing in. Refreshing or closing clears this tab." : "Demo information is fictional and is never saved."}</span></div>
          <div className="flex gap-2">{guestMode && <button type="button" onClick={deleteGuestData} className="rounded-lg px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100">Delete guest data</button>}<button type="button" onClick={() => openAuth(guestMode ? "signup" : "signin")} className="rounded-lg bg-[#1a73ca] px-3 py-1.5 font-semibold text-white hover:bg-[#155fa8]">{guestMode ? "Create account and keep my trades" : "Sign in"}</button></div>
        </div>
        {guestMode && demoVisible && !guestTutorialOpen && <div className="mb-4 flex items-center justify-between rounded-xl border p-3 text-xs">
          Fictional demo trades are showing. Your guest trades are kept separately.
          <button onClick={() => setPublicDemoVisible(false)} className="font-semibold underline">Show my guest trades</button>
        </div>}
        {currentTab === "dashboard" && <DashboardView trades={activeTrades} rules={DEFAULT_RULES} goals={DEFAULT_GOALS} onNavigateTab={navigate} onOpenNewTrade={requestPersonalAction}
          onOpenRuleEditor={() => requestFeature("rules")} onOpenGoalEditor={() => requestFeature("goals")} onOpenDailyRecap={() => setRecap(true)}
          aiBrief={null} onRefreshAiBrief={() => requestFeature("ai-coach")} loadingAi={false} loading={false} solPrice={solPrice} preferencesStorageKey="memecoin_journal_public_dashboard_cards" onSelectTrade={setInspect} demoMode={demoVisible} onDemoModeChange={setPublicDemoVisible} />}
        {currentTab === "journal" && <TradeJournalView userId="guest-session" trades={activeTrades} solPrice={solPrice} onOpenNewTrade={requestPersonalAction} onTradeDeleted={() => undefined} onOpenEditTrade={canEditGuest ? setEditingGuestTrade : undefined} onSelectTrade={setInspect} readOnly />}
        {currentTab === "daily-journal" && (guestTutorialOpen
          ? <DailyJournalView userId="guest-session" trades={activeTrades} tutorialMode />
          : <GuestJournal notes={guestNotes} trades={guestTrades} index={noteIndex} select={setNoteIndex} change={setGuestNotes} />)}
        {currentTab === "wallets" && <WalletsView trades={activeTrades} solPrice={solPrice} guestCapital={paperCapital} onGuestCapital={setPaperCapital} onRequestSignIn={requestFeature} />}
        {currentTab === "statistics" && <StatisticsView trades={activeTrades} solPrice={solPrice} onSelectTrade={setInspect} />}
        {currentTab === "research" && <ResearchView userId="guest-session" trades={guestTrades} guestItems={ideas} onGuestItems={setIdeas} />}
        {currentTab === "ai-coach" && <AiCoachView onRequestSignIn={() => requestFeature("ai-coach")} trades={activeTrades} aiBrief={null} onRefreshAiBrief={() => requestFeature("ai-coach")} loadingAi={false} />}
        {currentTab === "guide" && <GuideView onStartTour={startGuestTour} />}
        {currentTab === "support" && <SupportView />}
        <footer className="mt-10 border-t border-[#e9e9e7] py-4 text-xs text-[#787774]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setLegalPanel("privacy")} className="hover:text-[#2383e2]">Privacy</button>
              <span aria-hidden="true">·</span>
              <button type="button" onClick={() => setLegalPanel("terms")} className="hover:text-[#2383e2]">Terms</button>
              <PrivacyChoicesSlot location="footer" className="empty:hidden" />
            </div>
            <CommunityLinks />
          </div>
        </footer>
      </main>
      {accessChoiceOpen && <AccessChoiceModal onClose={() => setAccessChoiceOpen(false)} onGuest={chooseGuest} onSignUp={() => openAuth("signup")} onSignIn={() => openAuth("signin")} />}
      {prompt && <SignInPrompt {...prompt} onGuest={chooseGuest} onCancel={() => setPrompt(null)} onSignIn={() => openAuth("signin")} />}
      {authOpen && <AuthModal key={authMode} initialMode={authMode} guestMode={guestMode} onClose={closeAuth} onOpenLegal={setLegalPanel} />}
      <LegalModal kind={legalPanel} onClose={() => setLegalPanel(null)} onChange={setLegalPanel} />
      {tradeModalOpen && <LogTradeModal isOpen onClose={() => setTradeModalOpen(false)} onTradeLogged={() => undefined} onGuestTradeLogged={addGuestTrade} guestMode guestDraft={guestDraft} initialData={null} solPrice={solPrice} trades={guestTrades} rules={DEFAULT_RULES} goals={DEFAULT_GOALS} />}
      {guestTutorialOpen && <WelcomeTourModal guest isOpen onClose={finishGuestTour} onComplete={finishGuestTour} onNavigateTab={navigate} />}
      {editingGuestTrade && canEditGuest && <EditTradeModal
        key={editingGuestTrade.id}
        trade={editingGuestTrade}
        isOpen
        onClose={() => setEditingGuestTrade(null)}
        guest={{ save: updateGuestTrade, research: ideas }}
        solPrice={solPrice}
      />}
      {inspect && <TradeDetailDrawer trade={inspect} isOpen readOnly={!canEditGuest} allTrades={activeTrades} onSelectRelatedTrade={setInspect}
        onEdit={canEditGuest ? setEditingGuestTrade : undefined}
        onClose={() => setInspect(null)} solPrice={solPrice} />}
      {recap && <DailyRecapModal isOpen onClose={() => setRecap(false)} trades={activeTrades} solPrice={solPrice} />}
      {palette && <CommandPaletteModal isOpen onClose={() => setPalette(false)} onNavigateTab={navigate}
        onOpenNewTrade={requestPersonalAction} trades={activeTrades} onSelectTrade={setInspect} />}
      {guestFeedbackOpen && !authOpen && <FeedbackModal isOpen initialDraft={feedbackDraft}
        onClose={() => { setGuestFeedbackOpen(false); setFeedbackDraft(undefined); }}
        user={null} currentSection={currentTab}
        onRequestSignIn={draft => { setFeedbackDraft(draft); requestFeature("feedback"); }} />}
    </div>
  );
}

function AuthenticatedApp({ user, arrival, openInvesting }: { user: User; arrival: SignInIntent | null; openInvesting?: (fromTrades: boolean) => void }) {
  const { showToast } = useToast();
  const currentTabStorageKey = `memecoin_journal_${user.uid}_current_tab`;
  const [currentTab, switchTab] = useState<string>(() => {
    if (arrival) return features[arrival.feature].tab;
    const allowed = new Set(["dashboard", "journal", "daily-journal", "wallets", "statistics", "research", "ai-coach", "guide", "support"]);
    if (typeof window !== "undefined" && tradesFragment.test(window.location.hash)) return "journal";
    const saved = typeof window === "undefined" ? null : localStorage.getItem(currentTabStorageKey);
    return saved && allowed.has(saved) ? saved : "dashboard";
  });
  const [walletAction, setWalletAction] = useState(
    arrival?.feature === "add-wallet" || arrival?.feature === "wallet-sync" ? arrival.feature : undefined
  );
  const setCurrentTab = useCallback((tab: string) => {
    setWalletAction(undefined);
    switchTab(tab);
  }, []);
  const sidebarCollapsed = useLocalStorageValue("memecoin_journal_sidebar_collapsed") === "true";
  const demoMode = useLocalStorageValue(`memecoin_journal_${user.uid}_demo_mode`) === "true";
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);

  // Live SOL Price State
  const [solPrice, setSolPrice] = useState<number>(0);

  // Modals & Drawers
  const [isNewTradeModalOpen, setIsNewTradeModalOpen] = useState(arrival?.feature === "trade");
  const [isRuleEditorOpen, setIsRuleEditorOpen] = useState(arrival?.feature === "rules");
  const [isGoalEditorOpen, setIsGoalEditorOpen] = useState(arrival?.feature === "goals");
  const [isDailyRecapOpen, setIsDailyRecapOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState<Trade | null>(null);
  const [inspectingTrade, setInspectingTrade] = useState<Trade | null>(null);
  const [sharingTrade, setSharingTrade] = useState<Trade | null>(null);
  const [clonedTrade, setClonedTrade] = useState<Partial<Trade> | null>(null);
  const [tradeToDeleteDirectly, setTradeToDeleteDirectly] = useState<string | null>(null);
  const [isAccountDeletionOpen, setIsAccountDeletionOpen] = useState(false);
  const [isTradingDataDeletionOpen, setIsTradingDataDeletionOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(arrival?.feature === "feedback");
  const [legalPanel, setLegalPanel] = useState<"privacy" | "terms" | null>(null);
  const welcomeStorageKey = `memecoin_journal_${user.uid}_welcome_complete`;
  const welcomeComplete = useLocalStorageValue(welcomeStorageKey) === "true";
  // An explicit return takes priority for this visit without marking the tour complete.
  const [welcomeTourOverride, setWelcomeTourOverride] = useState<boolean | null>(arrival ? arrival.feature === "tour" : null);

  useEffect(() => {
    writeLocalStorageValue(currentTabStorageKey, currentTab);
  }, [currentTab, currentTabStorageKey]);

  // Rules and goals are stored in Firestore per account, not in shared browser keys.
  const [rules, setRules] = useState<JournalRules>(DEFAULT_RULES);
  const [goals, setGoals] = useState<GoalSettings>(DEFAULT_GOALS);

  // AI Brief state
  const aiBriefStorageKey = "memecoin_journal_" + user.uid + "_ai_brief";
  const providerApiKey = useLocalStorageValue("ai_" + user.uid + "_provider_api_key");
  const storedProvider = useLocalStorageValue("ai_" + user.uid + "_provider");
  const selectedProvider = storedProvider === "gemini" || storedProvider === "openai"
    ? storedProvider
    : "deepseek";
  const cachedAiBrief = useLocalStorageValue(aiBriefStorageKey);
  const aiBrief = parseLocalStorageValue<AiCoachBrief | null>(cachedAiBrief, null);
  const [loadingAi, setLoadingAi] = useState(false);
  const [permissionError, setPermissionError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const updateSolPrice = async () => {
      try {
        const response = await fetchWithTimeout("/api/sol-price", { signal: controller.signal });
        if (!active || !response.ok) return;
        const data = await response.json();
        if (typeof data.price === "number" && Number.isFinite(data.price) && data.price > 0) setSolPrice(data.price);
      } catch (error) {
        if (active) console.warn("Live SOL price is unavailable", error);
      }
    };
    void updateSolPrice();
    const interval = setInterval(() => void updateSolPrice(), 60_000);
    return () => {
      active = false;
      controller.abort();
      clearInterval(interval);
    };
  }, []);

  const demoTrades = useMemo(() => buildDemoTrades(), []);
  const isWelcomeTourOpen = !loading && (welcomeTourOverride ?? (!welcomeComplete && trades.length < 10));
  const tutorialDemoMode = isWelcomeTourOpen && !loading && trades.length === 0;
  const isExampleMode = demoMode || tutorialDemoMode;
  const activeTrades = isExampleMode ? demoTrades : trades;
  const activeRules = rules;
  const activeGoals = goals;
  const activeAiBrief = aiBrief;
  const activeLoading = loading;

  useEffect(() => {
    if (usesSupabaseJournal()) {
      let active = true;
      let requestInFlight = false;
      const loadJournal = async () => {
        if (requestInFlight) return;
        requestInFlight = true;
        try {
          const [nextTrades, preferences] = await Promise.all([
            listSupabaseTrades(user.uid),
            loadSupabasePreferences(user.uid),
          ]);
          if (!active) return;
          setTrades(nextTrades);
          setRules(preferences.rules || DEFAULT_RULES);
          setGoals(preferences.goals || DEFAULT_GOALS);
          setPermissionError(false);
        } catch (error) {
          console.error("Supabase journal load failed", error);
          if (active) setPermissionError(true);
        } finally {
          if (active) setLoading(false);
          requestInFlight = false;
        }
      };
      void loadJournal();
      const interval = window.setInterval(() => void loadJournal(), 20_000);
      return () => {
        active = false;
        window.clearInterval(interval);
      };
    }
    const uid = user.uid;
    const tradeQuery = query(
      collection(db, "users", uid, "trades"),
      orderBy("date", "desc")
    );
    const unsubscribeTrades = onSnapshot(
      tradeQuery,
      (snapshot) => {
        setTrades(
          snapshot.docs.map((tradeDocument) => ({
            id: tradeDocument.id,
            ...tradeDocument.data(),
          })) as Trade[]
        );
        setPermissionError(false);
        setLoading(false);
      },
      (error: unknown) => {
        console.error("Firestore trade listener failed", error);
        setTrades([]);
        setPermissionError(true);
        setLoading(false);
      }
    );

    const unsubscribePreferences = onSnapshot(
      doc(db, "users", uid, "settings", "preferences"),
      (snapshot) => {
        const preferences = snapshot.data();
        setRules((preferences?.rules as JournalRules | undefined) || DEFAULT_RULES);
        setGoals((preferences?.goals as GoalSettings | undefined) || DEFAULT_GOALS);
      },
      (error: unknown) => {
        console.error("Firestore settings listener failed", error);
        setPermissionError(true);
      }
    );

    return () => {
      unsubscribeTrades();
      unsubscribePreferences();
    };
  }, [user.uid]);

  const handleSaveRules = async (updated: JournalRules) => {
    try {
      if (usesSupabaseJournal()) {
        await patchSupabasePreferences(user.uid, { rules: updated });
      } else {
        await setDoc(doc(db, "users", user.uid, "settings", "preferences"), { rules: updated }, { merge: true });
      }
      setRules(updated);
    } catch {
      showToast("Could not save rules", "error", "Check your connection and try again.");
      throw new Error("Rule settings could not be saved.");
    }
  };

  const handleSaveGoals = async (updated: GoalSettings) => {
    try {
      if (usesSupabaseJournal()) {
        await patchSupabasePreferences(user.uid, { goals: updated });
      } else {
        await setDoc(doc(db, "users", user.uid, "settings", "preferences"), { goals: updated }, { merge: true });
      }
      setGoals(updated);
    } catch {
      showToast("Could not save goals", "error", "Check your connection and try again.");
      throw new Error("Goal settings could not be saved.");
    }
  };

  // Backwards-compatible trigger for modals
  const fetchTrades = useCallback(() => {
    if (!usesSupabaseJournal()) return;
    void listSupabaseTrades(user.uid)
      .then((nextTrades) => setTrades(nextTrades))
      .catch((error) => console.error("Supabase trade refresh failed", error));
  }, [user.uid]);

  const walletAutomation = useWalletAutomation({
    user, trades, solPrice, refresh: fetchTrades,
    enabled: usesSupabaseJournal() && !loading && !permissionError && !isExampleMode && !isWelcomeTourOpen,
  });

  useEffect(() => {
    if (!usesSupabaseJournal() || !("BroadcastChannel" in window)) return;
    const channel = new BroadcastChannel(TRADE_SYNC_CHANNEL);
    channel.onmessage = (event) => {
      if (isTradeSyncMessage(event.data)) fetchTrades();
    };
    return () => channel.close();
  }, [fetchTrades]);

  // Delete trade
  const handleDeleteTradeDirectly = (id: string) => {
    setTradeToDeleteDirectly(id);
  };

  const offerTradeUndo = (deletedTrade: Trade) => {
    const { id, ...tradeData } = deletedTrade;
    showToast("Trade deleted", "info", "You can restore it for the next 10 seconds.", {
      label: "Undo",
      onClick: () => {
        void (async () => {
          try {
            if (usesSupabaseJournal()) await saveSupabaseTrade(user.uid, tradeData, id);
            else await setDoc(doc(db, "users", user.uid, "trades", id), tradeData);
            publishTradeSync({ type: "saved", tradeId: id, sentAt: Date.now() });
            fetchTrades();
            showToast("Trade restored", "success");
          } catch {
            showToast("Could not restore trade", "error", "Check your connection and try again.");
          }
        })();
      },
    });
  };

  const confirmDeleteTradeDirectly = async () => {
    if (!tradeToDeleteDirectly || !user) return;
    const id = tradeToDeleteDirectly;
    const deletedTrade = trades.find((trade) => trade.id === id);
    setTradeToDeleteDirectly(null);
    try {
      if (usesSupabaseJournal()) {
        await deleteSupabaseTrade(user.uid, id);
        fetchTrades();
      } else {
        await deleteDoc(doc(db, "users", user.uid, "trades", id));
      }
      publishTradeSync({ type: "deleted", tradeId: id, sentAt: Date.now() });
      if (deletedTrade) offerTradeUndo(deletedTrade);
    } catch {
      showToast("Could not delete this trade", "error", "Check your connection and try again.");
    }
  };

  // Global Keyboard Shortcuts (Cmd+K, N, Esc, /)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isWelcomeTourOpen || e.defaultPrevented || document.querySelector('.journal-workbench[aria-modal="true"]')) return;
      // Cmd+K / Ctrl+K Palette
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      // Don't trigger letter shortcuts if user is inside an input or textarea
      const target = e.target as HTMLElement;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        if (e.key === "Escape") {
          setIsNewTradeModalOpen(false);
          setIsRuleEditorOpen(false);
          setIsGoalEditorOpen(false);
          setIsDailyRecapOpen(false);
          setIsCommandPaletteOpen(false);
          setEditingTrade(null);
          setInspectingTrade(null);
          setSharingTrade(null);
        }
        return;
      }

      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        setIsNewTradeModalOpen(true);
      } else if (e.key === "Escape") {
        setIsNewTradeModalOpen(false);
        setIsRuleEditorOpen(false);
        setIsGoalEditorOpen(false);
        setIsDailyRecapOpen(false);
        setIsCommandPaletteOpen(false);
        setEditingTrade(null);
        setInspectingTrade(null);
        setSharingTrade(null);
      } else if (e.key === "/") {
        e.preventDefault();
        setCurrentTab("journal");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isWelcomeTourOpen, setCurrentTab]);

  const refreshAiBrief = useCallback(async (
    providerOverride?: "deepseek" | "gemini" | "openai",
    apiKeyOverride?: string
  ) => {
    if (!user || activeTrades.length === 0) return;
    const sessionKey = readTransientKey("ai_" + user.uid + "_provider_api_key") || "";
    const requestApiKey = apiKeyOverride?.trim() || sessionKey || providerApiKey || "";
    const requestProvider = providerOverride || selectedProvider;
    if (!requestApiKey) {
      showToast("AI review could not run", "error", "Save an API key for the selected provider first.");
      return;
    }
    setLoadingAi(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({
          trades: activeTrades.slice(0, 100).map((trade) => ({
            symbol: trade.symbol,
            result: trade.result,
            pnlSol: trade.pnlSol,
            pnlUsd: trade.pnlUsd,
            mistakes: trade.mistakes,
            goodTags: trade.goodTags,
            setupType: trade.setupType,
            createdAt: trade.createdAt,
            date: trade.date,
          })),
          clientApiKey: requestApiKey,
          provider: requestProvider,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const newBrief: AiCoachBrief = {
          advice: data.advice,
          timestamp: Date.now(),
        };
        writeLocalStorageValue(aiBriefStorageKey, JSON.stringify(newBrief));
      } else {
        const data = await res.json().catch(() => ({}));
        showToast("AI review could not run", "error", data.error || "Check the provider key and try again.");
      }
    } catch {
      showToast("AI review could not run", "error", "Check your connection and try again.");
    } finally {
      setLoadingAi(false);
    }
  }, [activeTrades, aiBriefStorageKey, providerApiKey, selectedProvider, showToast, user]);

  return (
    <div className="journal-app-shell min-h-screen bg-white text-[#37352f] font-sans">
      <TopBanner
        openInvesting={openInvesting ? () => openInvesting(currentTab === "journal") : undefined}
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        onOpenNewTrade={() => setIsNewTradeModalOpen(true)}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onOpenDailyRecap={() => setIsDailyRecapOpen(true)}
        onDeleteAccount={() => setIsAccountDeletionOpen(true)}
        onDeleteTradingData={() => setIsTradingDataDeletionOpen(true)}
        onOpenFeedback={() => setIsFeedbackOpen(true)}
        onOpenGuide={() => setCurrentTab("guide")}
        sidebarCollapsed={sidebarCollapsed}
        onSidebarCollapsedChange={(collapsed) => writeLocalStorageValue("memecoin_journal_sidebar_collapsed", String(collapsed))}
      />

      {/* Main Content View Container */}
      <main className={`mx-auto min-h-screen w-full max-w-[1680px] px-5 pb-16 pt-16 transition-[padding] duration-200 md:pr-8 lg:pr-10 xl:pr-12 ${sidebarCollapsed ? "md:pl-[calc(4.5rem+2rem)] lg:pl-[calc(4.5rem+2.5rem)] xl:pl-[calc(4.5rem+3rem)]" : "md:pl-[calc(15rem+2rem)] lg:pl-[calc(15rem+2.5rem)] xl:pl-[calc(15rem+3rem)]"}`}>
        {isExampleMode && (
          <div className="demo-data-banner mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-950">
            <div><strong>{tutorialDemoMode ? "Tutorial examples are active." : "Demo data is active."}</strong> These paper trades are only for previewing the interface and are never saved.</div>
            {!tutorialDemoMode && <button type="button" onClick={() => writeLocalStorageValue(`memecoin_journal_${user.uid}_demo_mode`, null)} className="rounded-lg border border-blue-300 bg-white px-3 py-1.5 font-semibold text-blue-800 hover:bg-blue-100">Return to my data</button>}
          </div>
        )}
        {/* Firestore Permission Alert Banner */}
        {permissionError && (
          <div className="mt-4 p-4 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5">
              <AlertTriangle size={18} className="shrink-0 text-amber-700" />
              <div>
                <strong className="font-semibold block text-amber-950">
                  Journal sync is unavailable
                </strong>
                <p className="text-amber-800 text-[11px] mt-0.5">
                  We could not read your private journal data. Check the deployed Firebase rules and your connection. The app never needs public database rules.
                </p>
              </div>
            </div>
            <a
              href="https://console.firebase.google.com/project/memecoin-journal/firestore/rules"
              target="_blank"
              rel="noreferrer"
              className="shrink-0 bg-amber-800 hover:bg-amber-900 text-white px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors"
            >
              Open Firebase Rules →
            </a>
          </div>
        )}

        {(currentTab === "dashboard" || currentTab === "journal") && !isExampleMode && (
          <TradeReviewQueue userId={user.uid} trades={activeTrades} open={setInspectingTrade}
            onSaved={(id, answer) => setTrades(current => current.map(t => t.id === id ? { ...t, wouldTakeAgain: answer } : t))} />
        )}
        {currentTab === "dashboard" && (
          <DashboardView
            key={user.uid}
            trades={activeTrades}
            rules={activeRules}
            goals={activeGoals}
            onNavigateTab={setCurrentTab}
            onOpenNewTrade={() => setIsNewTradeModalOpen(true)}
            onOpenRuleEditor={() => setIsRuleEditorOpen(true)}
            onOpenGoalEditor={() => setIsGoalEditorOpen(true)}
            onOpenDailyRecap={() => setIsDailyRecapOpen(true)}
            aiBrief={activeAiBrief}
            onRefreshAiBrief={refreshAiBrief}
            loadingAi={loadingAi}
            loading={activeLoading}
            solPrice={solPrice}
            preferencesStorageKey={`memecoin_journal_${user.uid}_dashboard_cards`}
            onSelectTrade={setInspectingTrade}
            demoMode={isExampleMode}
            onDemoModeChange={(enabled) => writeLocalStorageValue(`memecoin_journal_${user.uid}_demo_mode`, enabled ? "true" : null)}
          />
        )}

        {currentTab === "journal" && (
          <TradeJournalView
            key={user.uid}
            userId={user.uid}
            trades={activeTrades}
            solPrice={solPrice}
            onOpenNewTrade={() => setIsNewTradeModalOpen(true)}
            onTradeDeleted={fetchTrades}
            onUndoAvailable={offerTradeUndo}
            onOpenEditTrade={isExampleMode ? undefined : setEditingTrade}
            onSelectTrade={(trade) => setInspectingTrade(trade)}
            readOnly={isExampleMode}
          />
        )}

        {currentTab === "daily-journal" && (
          <DailyJournalView
            key={`${user.uid}:${tutorialDemoMode ? "tutorial" : "live"}`}
            userId={user.uid}
            trades={activeTrades}
            tutorialMode={tutorialDemoMode}
          />
        )}

        {currentTab === "wallets" && <WalletsView key={user.uid} automation={walletAutomation} initialAction={walletAction} trades={activeTrades} solPrice={solPrice} onViewSaved={async id => {
          try {
            const refreshed = await listSupabaseTrades(user.uid);
            setTrades(refreshed);
            const saved = refreshed.find(trade => trade.id === id);
            if (saved) { setCurrentTab("journal"); setInspectingTrade(saved); }
            else showToast("This trade is no longer in your journal", "info");
          } catch { showToast("Could not open the saved trade", "error", "Please try again."); }
        }} onImportWalletTrade={fetchTrades} />}

        {currentTab === "statistics" && <StatisticsView key={user.uid} trades={activeTrades} solPrice={solPrice} onSelectTrade={setInspectingTrade} />}

        {currentTab === "research" && <ResearchView key={user.uid} userId={user.uid} trades={activeTrades} onLogTradeFromResearch={(item) => { setClonedTrade({ ca: item.ca, name: item.name, symbol: item.symbol, notes: `Thesis: ${item.thesis}\nEntry plan: ${item.entryPlan}\nInvalidation: ${item.invalidation}`, initialRiskSol: item.sizeSol }); setIsNewTradeModalOpen(true); }} />}

        {currentTab === "ai-coach" && (
          <AiCoachView
            key={user.uid}
            trades={activeTrades}
            aiBrief={activeAiBrief}
            onRefreshAiBrief={refreshAiBrief}
            loadingAi={loadingAi}
          />
        )}

        {currentTab === "guide" && <GuideView onStartTour={() => setWelcomeTourOverride(true)} />}
        {currentTab === "support" && <SupportView />}
      </main>

      {/* Log New Trade Modal */}
      {isNewTradeModalOpen && <LogTradeModal
        key={`${user.uid}:${isNewTradeModalOpen ? clonedTrade?.id || "new" : "closed"}`}
        isOpen={isNewTradeModalOpen}
        onClose={() => {
          setIsNewTradeModalOpen(false);
          setClonedTrade(null);
        }}
        onTradeLogged={() => {
          fetchTrades();
          const eventIds = clonedTrade?.walletEventIds;
          if (eventIds?.length) {
            void user.getIdToken().then((token) => fetch("/api/wallet-events", {
              method: "PATCH",
              headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
              body: JSON.stringify({ ids: eventIds, status: "imported" }),
            })).then((response) => {
              if (!response.ok) throw new Error("Wallet review status could not update.");
              window.dispatchEvent(new Event("wallet-events-updated"));
            }).catch(() => showToast("Trade saved, but the wallet inbox needs a refresh", "info", "Sync again to reconcile the review status."));
          }
        }}
        initialData={clonedTrade}
        solPrice={solPrice}
        trades={activeTrades}
        rules={rules}
        goals={goals}
        onClonePreviousTrade={() => {
          const previousTrade = [...trades].sort((a, b) => {
            const aTime = a.tradedAt ?? getTradeTimestamp(a);
            const bTime = b.tradedAt ?? getTradeTimestamp(b);
            return bTime - aTime;
          })[0];
          if (previousTrade) setClonedTrade(previousTrade);
        }}
        canClonePreviousTrade={trades.length > 0}
      />}

      {/* Edit Trade Modal */}
      {editingTrade && <EditTradeModal
        key={`${user.uid}:edit-trade:${editingTrade.id}`}
        trade={editingTrade}
        isOpen={!!editingTrade}
        onClose={() => setEditingTrade(null)}
        onTradeUpdated={fetchTrades}
        solPrice={solPrice}
      />}

      {/* Trade Detail Inspector Drawer */}
      {inspectingTrade && <TradeDetailDrawer
        key={user.uid}
        trade={trades.find(item => item.id === inspectingTrade.id) ?? inspectingTrade}
        isOpen={!!inspectingTrade}
        onClose={() => setInspectingTrade(null)}
        onEdit={(trade) => setEditingTrade(trade)}
        onDelete={handleDeleteTradeDirectly}
        onDuplicate={(trade) => {
          setClonedTrade(trade);
          setIsNewTradeModalOpen(true);
        }}
        onShare={(trade) => setSharingTrade(trade)}
        solPrice={solPrice}
        readOnly={isExampleMode}
        allTrades={activeTrades}
        onSelectRelatedTrade={setInspectingTrade}
      />}

      {/* Rule Editor Modal */}
      {isRuleEditorOpen && !loading && !permissionError && <RuleEditorModal
        key={`${user.uid}:rule-editor`}
        isOpen={isRuleEditorOpen}
        onClose={() => setIsRuleEditorOpen(false)}
        rules={activeRules}
        onSaveRules={handleSaveRules}
      />}

      {/* Goal Tracker Editor Modal */}
      {isGoalEditorOpen && !loading && !permissionError && <GoalEditorModal
        key={`${user.uid}:goal-editor`}
        isOpen={isGoalEditorOpen}
        onClose={() => setIsGoalEditorOpen(false)}
        goals={activeGoals}
        onSaveGoals={handleSaveGoals}
      />}

      {/* Daily P&L Recap Modal */}
      {isDailyRecapOpen && <DailyRecapModal
        isOpen={isDailyRecapOpen}
        onClose={() => setIsDailyRecapOpen(false)}
        trades={activeTrades}
        solPrice={solPrice}
      />}

      {/* Cmd+K Quick Command Palette */}
      {isCommandPaletteOpen && <CommandPaletteModal
        key={isCommandPaletteOpen ? "open" : "closed"}
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onNavigateTab={setCurrentTab}
        onOpenNewTrade={() => setIsNewTradeModalOpen(true)}
        trades={activeTrades}
        userId={user.uid}
        onSelectTrade={(trade) => setInspectingTrade(trade)}
      />}

      {/* 1-Click Shareable PnL Card Graphic Modal */}
      {sharingTrade && <ShareablePnlCardModal
        key={`${user.uid}:shareable-pnl`}
        trade={sharingTrade}
        isOpen={!!sharingTrade}
        onClose={() => setSharingTrade(null)}
        solPrice={solPrice}
      />}

      {isAccountDeletionOpen && <AccountDeletionModal
        key={`${user.uid}:account-deletion`}
        isOpen={isAccountDeletionOpen}
        onClose={() => setIsAccountDeletionOpen(false)}
      />}

      {isTradingDataDeletionOpen && <TradingDataDeletionModal
        key={`${user.uid}:trading-data-deletion`}
        isOpen={isTradingDataDeletionOpen}
        onClose={() => setIsTradingDataDeletionOpen(false)}
        onDeleted={() => {
          setTrades([]);
          setInspectingTrade(null);
          setEditingTrade(null);
          fetchTrades();
        }}
      />}

      <FeedbackModal
        isOpen={isFeedbackOpen}
        initialDraft={arrival?.feedback}
        onClose={() => setIsFeedbackOpen(false)}
        user={user}
        currentSection={currentTab}
      />

      <LegalModal kind={legalPanel} onClose={() => setLegalPanel(null)} onChange={setLegalPanel} />

      {isWelcomeTourOpen && <WelcomeTourModal
        key={`${user.uid}:welcome-tour`}
        isOpen={isWelcomeTourOpen}
        onClose={() => setWelcomeTourOverride(false)}
        onComplete={() => {
          writeLocalStorageValue(welcomeStorageKey, "true");
          setWelcomeTourOverride(false);
        }}
        onNavigateTab={setCurrentTab}
      />}

      {/* Custom Delete Trade Confirmation Modal */}
      {tradeToDeleteDirectly && (
        <div
          onClick={() => setTradeToDeleteDirectly(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-xl border border-[#e9e9e7] shadow-xl p-5 space-y-4 animate-in fade-in zoom-in-95 duration-100"
          >
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#37352f] flex items-center gap-1.5">
                <Trash2 size={16} className="text-rose-600" />
                <span>Delete Trade</span>
              </h3>
              <p className="text-xs text-[#787774]">
                This removes the trade from your journal and analytics. You can restore it for 10 seconds using the confirmation toast.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#f1f1ef]">
              <button
                onClick={() => setTradeToDeleteDirectly(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#787774] hover:bg-[#f7f6f3] transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmDeleteTradeDirectly}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors shadow-xs"
              >
                Delete Trade
              </button>
            </div>
          </div>
        </div>
      )}
      <footer className="mt-auto mb-[calc(6rem+env(safe-area-inset-bottom))] border-t border-[#e9e9e7] px-4 py-4 text-center text-xs text-[#787774] md:mb-0">
        <button type="button" onClick={() => setLegalPanel("privacy")} className="hover:text-[#2383e2]">Privacy</button>
        <span className="mx-3" aria-hidden="true">·</span>
        <button type="button" onClick={() => setLegalPanel("terms")} className="hover:text-[#2383e2]">Terms</button>
        <span className="mx-3" aria-hidden="true">·</span>
        <button type="button" onClick={() => setCurrentTab("support")} className="hover:text-[#2383e2]">Support the project</button>
        <PrivacyChoicesSlot location="footer" className="ml-3 inline-block empty:hidden" />
        <span className="mx-3" aria-hidden="true">·</span>
        <CommunityLinks className="inline-flex" />
      </footer>
    </div>
  );
}

export default function Home() {
  return (
    <ToastProvider>
      <MainApp />
    </ToastProvider>
  );
}
