"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import AdminUsage from "./AdminUsage";
import ThemePreviewControl from "./ThemePreviewControl";
import MarketPricePicker from "./MarketPricePicker";
import {
  LayoutDashboard,
  BookOpen,
  BookHeart,
  Wallet,
  BarChart3,
  Bot,
  Search,
  Sparkles,
  Plus,
  Microscope,
  ChevronsLeftRight,
  ChevronsRightLeft,
  NotebookPen,
  ChevronDown,
  MessageSquarePlus,
  BookOpenCheck,
  Wifi,
  WifiOff,
  KeyRound,
  ShieldCheck,
  HeartHandshake,
} from "lucide-react";

import { useAuth } from "../context/AuthContext";
import { LogIn, LogOut, MailCheck, Trash2, User as UserIcon } from "lucide-react";
import { useToast } from "./Toast";
import InstallAppButton from "./InstallAppButton";
import AccountSecurityHistoryModal from "./AccountSecurityHistoryModal";

interface TopBannerProps {
  openInvesting?: () => void;
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  onOpenNewTrade: () => void;
  onOpenCommandPalette?: () => void;
  onOpenDailyRecap?: () => void;
  onDeleteAccount?: () => void;
  onDeleteTradingData?: () => void;
  onOpenFeedback?: () => void;
  onOpenGuide?: () => void;
  onOpenSignIn?: () => void;
  compact?: boolean;
  onCompactChange?: (collapsed: boolean) => void;
}

export default function TopBanner({
  openInvesting,
  currentTab,
  setCurrentTab,
  onOpenNewTrade,
  onOpenCommandPalette,
  onOpenDailyRecap,
  onDeleteAccount,
  onDeleteTradingData,
  onOpenFeedback,
  onOpenGuide,
  onOpenSignIn,
  compact = false,
  onCompactChange,
}: TopBannerProps) {
  const { user, investingEnabled, loginWithGoogle, logout, resendVerification, resetPassword } = useAuth();
  const { showToast } = useToast();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [shortcut, setShortcut] = useState("");
  const [usageOpen, setUsageOpen] = useState(false);
  const [presence, setPresence] = useState("");
  useEffect(() => {
    if (!user || presence !== user.uid || navigator.doNotTrack === "1") return;
    let active = true;
    const ping = async () => {
      if (document.hidden) return;
      try {
        const token = await user.getIdToken();
        if (active && !document.hidden) await fetch("/api/account/presence", {
          method: "POST", headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(8000),
        });
      } catch { /* Optional reporting must not disrupt journal actions. */ }
    };
    void ping();
    const timer = window.setInterval(ping, 120000);
    document.addEventListener("visibilitychange", ping);
    return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", ping); };
  }, [user, presence]);
  const [securityHistoryOpen, setSecurityHistoryOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const previousTab = useRef(currentTab);
  useLayoutEffect(() => {
    if (previousTab.current !== currentTab) {
      previousTab.current = currentTab;
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [currentTab]);
  const [connectionState, setConnectionState] = useState<"online" | "offline" | "reconnecting">("online");

  useEffect(() => {
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const goOffline = () => setConnectionState("offline");
    const goOnline = () => {
      setConnectionState("reconnecting");
      reconnectTimer = setTimeout(() => setConnectionState("online"), 1_200);
    };
    const initialTimer = setTimeout(() => {
      setConnectionState(navigator.onLine ? "online" : "offline");
      setShortcut(/Macintosh|Mac OS X|iPad|iPhone/.test(navigator.userAgent) ? "⌘ K" : "Ctrl K");
    }, 0);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      clearTimeout(initialTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const closeOutside = (event: Event) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) setAccountMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountMenuOpen(false);
        accountMenuRef.current?.querySelector("button")?.focus();
      }
    };
    window.addEventListener("pointerdown", closeOutside);
    window.addEventListener("focusin", closeOutside);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("focusin", closeOutside);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [accountMenuOpen]);

  const recordSecurityEvent = async (
    eventType: "password_reset_requested" | "verification_email_requested" | "signed_out",
  ) => {
    if (!user) return;
    const token = await user.getIdToken();
    await fetch("/api/account/security-history", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ eventType }),
      keepalive: eventType === "signed_out",
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  };

  const tabs = [
    { id: "dashboard", label: "Dashboard", title: "MemeCoins Dashboard", icon: LayoutDashboard },
    { id: "journal", label: "Trades", title: "Trades", icon: BookOpen },
    { id: "daily-journal", label: "Daily Journal", title: "Daily Journal", icon: BookHeart },
    { id: "wallets", label: "Wallets", title: "Wallets", icon: Wallet },
    { id: "statistics", label: "Analytics", title: "Analytics", icon: BarChart3 },
    { id: "research", label: "Research", title: "Coin Research & Thesis", icon: Microscope },
    { id: "ai-coach", label: "AI Coach", title: "AI Trader Coach", icon: Bot },
    { id: "support", label: "Support", title: "Support the Project", icon: HeartHandshake },
  ];

  return (
    <>
      <header className="app-header mj-header">
        <div className="mj-width mj-bar">
          <div className="mj-brand">
            <span className="mj-mark" aria-hidden="true">
              <NotebookPen size={22} />
            </span>
            <div>
              <strong>Memecoin Journal</strong>
              {openInvesting ? (
                <label className="mj-workspace">
                  <select
                    aria-label="Journal workspace"
                    value="dashboard"
                    onChange={(event) => {
                      if (event.target.value === "investing") openInvesting();
                    }}
                  >
                    <option value="dashboard">Memecoin trading</option>
                    <option value="investing">Crypto investing · Private</option>
                  </select>
                  <ChevronDown size={13} aria-hidden="true" />
                </label>
              ) : (
                <small>Solana trading journal</small>
              )}
            </div>
          </div>
          <div className="mj-tools">
            <InstallAppButton />
            {connectionState !== "online" && (
              <span role="status" className="mj-signal">
                {connectionState === "offline" ? <WifiOff size={13} /> : <Wifi size={13} />}
                {connectionState === "offline" ? "Offline" : "Reconnecting"}
              </span>
            )}
            <MarketPricePicker />
            <button
              type="button"
              className="mj-action mj-icon-action"
              title={shortcut ? `Open Command Palette (${shortcut})` : "Open Command Palette"}
              aria-keyshortcuts="Control+k Meta+k"
              onClick={onOpenCommandPalette}
            >
              <Search size={15} />
              <span className="sr-only">Open Command Palette</span>
              <kbd>{shortcut}</kbd>
            </button>
            {onOpenFeedback && (
              <button
                type="button"
                className="mj-action mj-icon-action"
                data-tour="feedback"
                aria-label="Send feedback"
                title="Send feedback"
                onClick={onOpenFeedback}
              >
                <MessageSquarePlus size={16} />
              </button>
            )}
            <ThemePreviewControl />
          </div>
          {user ? (
            <div ref={accountMenuRef} className="mj-account">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((open) => !open)}
                aria-label="Open account menu"
                aria-expanded={accountMenuOpen}
                aria-controls="journal-account"
                className="mj-action"
                title="Account & privacy"
              >
                <UserIcon size={16} />
                <span>Account</span>
                <ChevronDown size={13} />
              </button>
              <div id="journal-account" className="mj-account-menu" hidden={!accountMenuOpen}>
                <div className="sidebar-user-section">
                  <strong>{user.displayName || "Account & privacy"}</strong>
                  <span>{user.email}</span>
                </div>
                {investingEnabled ? (
                  <button type="button" onClick={() => { setAccountMenuOpen(false); setUsageOpen(true); }}>
                    <LayoutDashboard size={14} /> Site usage
                  </button>
                ) : user.emailVerified && (
                  <button type="button" aria-pressed={presence === user.uid}
                    onClick={() => setPresence(presence === user.uid ? "" : user.uid)}>
                    Include me in online count · {presence === user.uid ? "On" : "Off"}
                  </button>
                )}
                {!user.emailVerified && (
                  <button
                    type="button"
                    onClick={() => {
                      void resendVerification()
                        .then(() =>
                          recordSecurityEvent("verification_email_requested").catch(() => undefined),
                        )
                        .then(() => {
                          setAccountMenuOpen(false);
                          showToast(
                            "Verification email sent",
                            "success",
                            "Check your inbox and spam folder.",
                          );
                        })
                        .catch(() =>
                          showToast(
                            "Could not send verification email",
                            "error",
                            "Wait a moment and try again.",
                          ),
                        );
                    }}
                  >
                    <MailCheck size={14} /> Resend verification email
                  </button>
                )}
                {user.email && (
                  <button
                    type="button"
                    onClick={() => {
                      void resetPassword(user.email!)
                        .then(() => recordSecurityEvent("password_reset_requested").catch(() => undefined))
                        .then(() => {
                          setAccountMenuOpen(false);
                          showToast(
                            "Password reset email sent",
                            "success",
                            "Check your inbox and spam folder.",
                          );
                        })
                        .catch(() =>
                          showToast("Could not send password reset", "error", "Wait a moment and try again."),
                        );
                    }}
                  >
                    <KeyRound size={14} /> Send password reset email
                  </button>
                )}
                {onDeleteTradingData && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onDeleteTradingData?.();
                    }}
                    className="mj-destructive"
                  >
                    <Trash2 size={14} /> Delete all trades & stats
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setSecurityHistoryOpen(true);
                  }}
                >
                  <ShieldCheck size={14} /> Security history
                </button>
                {onDeleteAccount && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onDeleteAccount();
                    }}
                    className="mj-destructive"
                  >
                    <Trash2 size={14} /> Delete account and data
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    // A slow history service must not keep the local session active.
                    void recordSecurityEvent("signed_out").catch(() => undefined);
                    void logout();
                  }}
                >
                  <LogOut size={14} /> Sign out
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="mj-action mj-login"
              aria-label="Sign In"
              onClick={() => (onOpenSignIn ? onOpenSignIn() : void loginWithGoogle())}
            >
              <LogIn size={15} />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </header>
      <div className="mj-width mj-navigation">
        <nav className="mj-tabs" aria-label="Journal sections" data-compact={compact || undefined}>
          {tabs.map(({ id, title, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              data-tour={`nav-${id}`}
              aria-label={id === "ai-coach" ? label : title}
              title={title}
              aria-current={currentTab === id ? "page" : undefined}
              onClick={() => setCurrentTab(id)}
            >
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
          {onCompactChange && (
            <button
              type="button"
              className="mj-density"
              aria-label={compact ? "Show navigation labels" : "Compact navigation"}
              title={compact ? "Show navigation labels" : "Compact navigation"}
              onClick={() => onCompactChange(!compact)}
            >
              {compact ? <ChevronsLeftRight size={16} /> : <ChevronsRightLeft size={16} />}
            </button>
          )}
        </nav>
        <div className="mj-quick">
          {onOpenGuide && (
            <button
              type="button"
              className="mj-link"
              aria-label="Guide"
              title="Help and tutorial"
              onClick={onOpenGuide}
              aria-current={currentTab === "guide" ? "page" : undefined}
            >
              <BookOpenCheck size={16} />
              Guide
            </button>
          )}
          {onOpenDailyRecap && (
            <button
              type="button"
              onClick={onOpenDailyRecap}
              className="mj-action"
              title="Today's Trading Recap"
            >
              <Sparkles size={15} />
              Recap
            </button>
          )}
          <button
            type="button"
            aria-label="New Trade"
            data-tour="new-trade"
            className="mj-primary"
            onClick={onOpenNewTrade}
          >
            <Plus size={16} />
            New trade
          </button>
        </div>
      </div>
      {usageOpen && investingEnabled && user && (
        <AdminUsage key={user.uid} user={user} close={() => setUsageOpen(false)} />
      )}
      {securityHistoryOpen && user && (
        <AccountSecurityHistoryModal user={user} onClose={() => setSecurityHistoryOpen(false)} />
      )}
    </>
  );
}
