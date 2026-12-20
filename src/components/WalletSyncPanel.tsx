"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import bs58 from "bs58";
import BetaBadge from "./BetaBadge";
import {
  CheckCircle2,
  History,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { authenticatedFetch, saveWalletTrade, WalletRequestError } from "@/lib/walletClient";
import { errorFeedback } from "@/lib/errorFeedback";
import { manualReviewReason } from "@/lib/walletJournal";
import type { WalletAutomation } from "./useWalletAutomation";
import { formatSol } from "@/lib/utils";
import { useToast } from "@/components/Toast";
import {
  walletHistoryWarning,
  buildWalletPositions,
  walletNetSol,
  type WalletEventLike,
  type WalletPosition,
} from "@/lib/walletPositions";

type WalletLink = {
  id: string;
  address: string;
  label: string;
  last_synced_signature: string | null;
  last_synced_at: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
};
type WalletEvent = WalletEventLike;
type ReviewCandidate = WalletPosition;
type SolanaProvider = {
  publicKey?: { toBase58(): string };
  connect(): Promise<{ publicKey: { toBase58(): string } }>;
  signMessage(message: Uint8Array, encoding: "utf8"): Promise<{ signature: Uint8Array }>;
};

export default function WalletSyncPanel({
  automation,
  onImportWalletTrade,
  onViewSaved,
  solPrice,
  existingWalletSignatures = [],
  focusAddress,
  onRequestSignIn,
}: {
  automation?: WalletAutomation;
  solPrice: number;
  onImportWalletTrade?: () => void;
  onViewSaved?: (id: string) => void;
  existingWalletSignatures?: string[];
  focusAddress?: boolean;
  onRequestSignIn?: () => void;
}) {
  const { user } = useAuth();
  const { showToast, toasts, removeToast } = useToast();
  const [links, setLinks] = useState<WalletLink[]>([]);
  const [limitedHistory, setLimitedHistory] = useState(false);
  const [inboxFilter, setInboxFilter] = useState("All");
  const ranges = useRef<Record<string, number[]>>({});
  const [events, setEvents] = useState<WalletEvent[]>([]);
  const [label, setLabel] = useState("");
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<ReviewCandidate | null>(null);
  const [backfillId, setBackfillId] = useState("");
  const [autoLinkId, setAutoLinkId] = useState("");
  const [scanReports, setScanReports] = useState<Record<string, string>>({});
  const savedButton = useRef<HTMLButtonElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const [lastSaved, setLastSaved] = useState("");
  const [lastDismissed, setLastDismissed] = useState<ReviewCandidate | null>(null);
  useEffect(() => {
    if (lastSaved) savedButton.current?.focus({ preventScroll: true });
  }, [lastSaved]);
  useEffect(() => {
    if (lastDismissed) undoButton.current?.focus({ preventScroll: true });
  }, [lastDismissed]);
  const [saving, setSaving] = useState(false);
  const [attemptedReview, setAttemptedReview] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const reviewDialog = useRef<HTMLDivElement>(null);
  const saveError = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (reviewError) saveError.current?.focus();
  }, [reviewError]);
  useEffect(() => {
    if (!reviewing) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    reviewDialog.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    return () => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [reviewing]);
  const [entryCap, setEntryCap] = useState("");
  const [exitCap, setExitCap] = useState("");
  const [reason, setReason] = useState("");
  const [setup, setSetup] = useState("");
  const [confidence, setConfidence] = useState("50");

  const requestId = useRef(0);
  const load = useCallback(async () => {
    if (!user) return;
    const id = ++requestId.current;
    try {
      const payload = await authenticatedFetch(user, "/api/wallet-links");
      if (id !== requestId.current) return;
      if (!Array.isArray(payload.links) || !Array.isArray(payload.events)) {
        throw new Error("The inbox response was incomplete. Reload wallets before reviewing trades.");
      }
      setLoadError(false);
      setLinks(payload.links);
      setLimitedHistory(payload.limitedHistory === true);
      setEvents(Array.isArray(payload.events) ? payload.events : []);
    } catch (error) {
      if (id !== requestId.current) return;
      setLoadError(true);
      showToast(
        "Wallet sync could not load",
        "error",
        error instanceof Error ? error.message : "Try again shortly.",
      );
    } finally {
      setLoading(false);
    }
  }, [showToast, user]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener("wallet-events-updated", refresh);
    return () => window.removeEventListener("wallet-events-updated", refresh);
  }, [load]);

  const existingSignatureSet = useMemo(() => new Set(existingWalletSignatures), [existingWalletSignatures]);
  const positions = useMemo(
    () => buildWalletPositions(events, existingSignatureSet),
    [events, existingSignatureSet],
  );
  const candidates = useMemo(() => positions.filter((position) => !position.dismissed), [positions]);
  const groupOf = (item: WalletPosition) =>
    item.status === "closed"
      ? "Ready to save"
      : item.status === "exit_only"
        ? "Needs investigation"
        : "Still open";
  const unsupported = events.filter(
    (event) => event.direction === "unknown" && event.event_index === 9999 && event.status === "needs_review",
  );
  const visible = candidates.filter((item) => inboxFilter === "All" || groupOf(item) === inboxFilter);
  const dismissedPositions = useMemo(() => positions.filter((position) => position.dismissed), [positions]);

  const linkWallet = async () => {
    if (!user) return;
    ++requestId.current;
    setBusyId("link");
    try {
      const payload = await authenticatedFetch(user, "/api/wallet-links", {
        method: "POST",
        body: JSON.stringify({ address, label }),
      });
      if (!payload.link?.id) throw new Error("Refresh Wallets to check whether the wallet was linked.");
      setLinks((current) => [payload.link, ...current.filter((item) => item.id !== payload.link.id)]);
      setAddress("");
      setLabel("");
      showToast("Read-only wallet linked", "success", "No private key or seed phrase is stored.");
    } catch (error) {
      showToast(
        error instanceof WalletRequestError && error.status === 404
          ? "Wallet not found"
          : "Wallet could not be linked",
        "error",
        error instanceof Error ? error.message : "Check the address.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const sync = useCallback(
    async (link: WalletLink, mode: "incremental" | "rescan" = "incremental", signatures?: string[]) => {
      if (!user) return;
      if (
        mode === "rescan" &&
        !window.confirm(
          `Repair history for ${link.label}? This re-checks the 50 most recent successful transactions and reclassifies activity that was not understood before. Your dismissed and imported decisions are kept and nothing is duplicated.`,
        )
      )
        return;
      if (!automation) return;
      ++requestId.current;
      setBusyId(link.id);
      try {
        const payload = await automation.sync(link.id, mode, signatures);
        setLimitedHistory(payload.limitedHistory === true);
        setEvents(Array.isArray(payload.events) ? payload.events : []);
        if (!signatures)
          setLinks((current) =>
            current.map((item) =>
              item.id === link.id
                ? {
                    ...item,
                    last_synced_at: new Date().toISOString(),
                    last_synced_signature: payload.result?.cursor || item.last_synced_signature,
                  }
                : item,
            ),
          );
        const result = payload.result || {};
        const checked = Number(result.checkedTransactions) || 0;
        const failed = Number(result.failedTransactions) || 0;
        const swaps = Number(result.swapTransactions) || 0;
        const transfers = Number(result.transferTransactions) || 0;
        const unclassified = Number(result.unclassifiedTransactions) || 0;
        const detail =
          [
            `${checked} checked`,
            `${swaps} swap${swaps === 1 ? "" : "s"} detected`,
            `${transfers} transfer${transfers === 1 ? "" : "s"}`,
            `${unclassified} need${unclassified === 1 ? "s" : ""} review or ${unclassified === 1 ? "is" : "are"} unsupported`,
            failed ? `${failed} failed on-chain attempt${failed === 1 ? "" : "s"} skipped` : "",
          ]
            .filter(Boolean)
            .join(" · ") + ".";
        if (!signatures && mode === "incremental")
          setBackfillId(!payload.autoSummary && result.hasMore && !result.incomplete ? link.id : "");
        const more =
          result.hasMore && !signatures && mode === "incremental" && !result.incomplete
            ? payload.autoSummary
              ? " Auto-log will check the next batch."
              : " Loading the next batch in 15 seconds while Wallets is open."
            : result.hasMore
              ? " More activity is waiting. Press Sync wallet again to continue."
              : "";
        const times = [result.firstCheckedAt, result.lastCheckedAt]
          .filter((time): time is number => typeof time === "number")
          .sort((a, b) => a - b);
        const dates =
          signatures || mode === "rescan" ? times : [...(ranges.current[link.id] ?? []), ...times];
        const bounds = dates.length ? [Math.min(...dates), Math.max(...dates)] : [];
        if (!signatures && mode === "incremental") ranges.current[link.id] = bounds;
        const coverage = bounds.length
          ? " Checked range this session · " +
            bounds.map((time) => new Date(time * 1000).toLocaleString()).join(" – ") +
            "."
          : "";
        setScanReports((previous) => ({
          ...previous,
          [link.id]:
            detail +
            coverage +
            (result.hasMore
              ? more
              : signatures || mode === "rescan"
                ? ""
                : " Up to date for available history.") +
            (result.incomplete ? " Some receipts are still pending." : ""),
        }));
        if (result.incomplete)
          showToast(
            "Wallet partly synced",
            "info",
            `${detail} The provider did not return every transaction, so the sync stopped early and will retry the rest.`,
          );
        else if (payload.autoLogged) return;
        else if (checked > 0 && swaps === 0 && transfers === 0)
          showToast(
            "No supported trades found",
            "info",
            `${detail} These were successful on-chain transactions, but none contained a swap or transfer this tracker can safely identify. No journal trades were created.${result.rescan ? " Repair finished; repeating it will not change these transactions until parser support improves." : " You can use Repair history after a parser update."}${more}`,
          );
        else
          showToast(
            signatures
              ? "Receipts checked"
              : result.rescan
                ? "History repaired"
                : result.incremental
                  ? "Wallet synced"
                  : "First sync complete",
            "success",
            `${detail}${more}`,
          );
      } catch (error) {
        setBackfillId("");
        setAutoLinkId("");
        showToast(
          error instanceof WalletRequestError && error.status === 404
            ? "Wallet not found"
            : "Wallet sync failed",
          "error",
          error instanceof Error ? error.message : "Try again shortly.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [user, showToast, automation],
  );

  const refreshLink = useEffectEvent((link: WalletLink) => {
    if (!automation?.busy && !automation?.selected.includes(link.id)) void sync(link);
  });
  useEffect(() => {
    const link = links.find((item) => item.id === backfillId);
    if (!link || busyId || reviewing || automation?.busy) return;
    const timer = window.setTimeout(() => refreshLink(link), 15_000);
    return () => window.clearTimeout(timer);
  }, [links, backfillId, busyId, reviewing, automation?.busy]);

  useEffect(() => {
    const link = links.find((item) => item.id === autoLinkId);
    if (!link || busyId || reviewing || backfillId) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshLink(link);
    }, 120_000);
    return () => window.clearInterval(timer);
  }, [links, autoLinkId, backfillId, busyId, reviewing]);

  const unlink = async (link: WalletLink) => {
    if (!user || !window.confirm(`Unlink ${link.label}? Its pending review events will also be removed.`))
      return;
    ++requestId.current;
    const previousLinks = links;
    const previousEvents = events;
    setBusyId(link.id);
    setLinks((current) => current.filter((item) => item.id !== link.id));
    setEvents((current) => current.filter((event) => event.wallet_link_id !== link.id));
    try {
      await authenticatedFetch(user, "/api/wallet-links", {
        method: "DELETE",
        body: JSON.stringify({ id: link.id }),
      });
      if (automation?.selected.includes(link.id)) automation.configure(link.id, false);
      if (autoLinkId === link.id) setAutoLinkId("");
      if (backfillId === link.id) setBackfillId("");
      showToast("Wallet unlinked", "success");
    } catch (error) {
      setLinks(previousLinks);
      setEvents(previousEvents);
      showToast(
        "Wallet could not be unlinked",
        "error",
        error instanceof Error ? error.message : "Try again.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const verify = async (link: WalletLink) => {
    if (!user) return;
    const provider = (window as typeof window & { solana?: SolanaProvider }).solana;
    if (!provider?.signMessage) {
      showToast(
        "Wallet app not found",
        "info",
        "Open this page in a browser with Phantom or Solflare installed. Verification is optional.",
      );
      return;
    }
    setBusyId(link.id);
    try {
      const connected = await provider.connect();
      if (connected.publicKey.toBase58() !== link.address)
        throw new Error("Connect the same address that you linked.");
      const challenge = await authenticatedFetch(user, "/api/wallet-verify", {
        method: "POST",
        body: JSON.stringify({ action: "challenge", linkId: link.id }),
      });
      const signed = await provider.signMessage(new TextEncoder().encode(challenge.challenge), "utf8");
      await authenticatedFetch(user, "/api/wallet-verify", {
        method: "POST",
        body: JSON.stringify({
          action: "confirm",
          linkId: link.id,
          signature: bs58.encode(signed.signature),
        }),
      });
      await load();
      showToast(
        "Wallet ownership verified",
        "success",
        "The signature proved ownership without sending a transaction.",
      );
    } catch (error) {
      showToast(
        "Verification was not completed",
        "error",
        error instanceof Error ? error.message : "Try again.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const setCandidateStatus = async (candidate: ReviewCandidate, status: "ignored" | "needs_review") => {
    if (!user) return;
    try {
      await authenticatedFetch(user, "/api/wallet-events", {
        method: "PATCH",
        body: JSON.stringify({ ids: candidate.eventIds, status }),
      });
      // Events stay in memory: a dismissed buy is still needed to value a later sell.
      ++requestId.current;
      setEvents((current) =>
        current.map((event) => (candidate.eventIds.includes(event.id) ? { ...event, status } : event)),
      );
      setLastDismissed(status === "ignored" ? candidate : null);
      if (status === "ignored")
        showToast(
          "Dismissed for now",
          "success",
          "It comes back automatically if a matching sell or new buy appears.",
        );
      else showToast("Restored to the review inbox", "success");
    } catch (error) {
      showToast(
        "Review inbox could not update",
        "error",
        error instanceof Error ? error.message : "Try again.",
      );
    }
  };

  const createDraft = async () => {
    if (!reviewing || !user || saving || !onImportWalletTrade) return;
    if (reviewing.status === "exit_only") {
      const warning = walletHistoryWarning(reviewing);
      showToast(warning.title, "info", warning.detail);
      return;
    }
    if (reviewing.status === "partial") {
      showToast(
        "Part of this position is still open",
        "info",
        "Wait for the remaining exit before importing. This keeps the original entry cost attached to the position and prevents incorrect realized P&L.",
      );
      return;
    }
    if (!reviewing.exitAt || reviewing.soldSol <= 0) {
      showToast(
        "This position is still open",
        "info",
        "A buy without a detected sell is not a realized loss. Sync again after an exit appears.",
      );
      return;
    }
    setReviewError("");
    setAttemptedReview(true);
    if (!reason.trim() || !setup.trim()) {
      reviewDialog.current?.querySelector<HTMLElement>(!reason.trim() ? "textarea" : "[name=setup]")?.focus();
      return;
    }
    setSaving(true);
    try {
      const id = await saveWalletTrade(user, reviewing, solPrice, {
        reason,
        setup,
        confidence,
        entryCap,
        exitCap,
      });
      setLastSaved(id);
      onImportWalletTrade();
      setEvents((items) => items.filter((item) => !reviewing.eventIds.includes(item.id)));
      setReviewing(null);
      showToast("Trade added to your journal", "success");
    } catch (error) {
      const feedback = errorFeedback(
        "Review could not finish",
        error instanceof Error ? error.message : undefined,
      );
      setReviewError(feedback.description || "We couldn’t confirm the save. Check Trades before retrying.");
    } finally {
      setSaving(false);
    }
  };

  if (!user)
    return (
      <section
        data-tour="wallet-sync"
        className="rounded-xl border border-[#e9e9e7]"
        aria-labelledby="wallet-sync-guest-heading"
      >
        <div className="rounded-[9px] bg-white p-4 shadow-xs">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700"
            >
              <Wallet size={18} />
            </span>
            <div>
              <h2 id="wallet-sync-guest-heading" className="text-sm font-semibold text-[#37352f]">
                Linked wallet activity <BetaBadge />
              </h2>
              <p className="mt-1 max-w-2xl text-[11px] leading-5 text-[#787774]">
                Sign in to sync a public Solana address or auto-log supported closed trades. This guest
                preview uses sample data. Never enter your private key or seed phrase.
              </p>
            </div>
          </div>
          {onRequestSignIn && (
            <button
              type="button"
              className="mt-3 rounded-lg bg-[#1a73ca] px-3 py-2 text-xs font-semibold text-white"
              onClick={onRequestSignIn}
            >
              Sign in to sync a wallet
            </button>
          )}
          <div data-tour="wallet-review" className="mt-4 rounded-lg border border-[#e9e9e7] p-3 text-xs">
            <strong>Sample position · Fictional</strong>
            <p className="mt-1">Bought 1 SOL · Sold 1.20 SOL · Fees and tips 0.02 SOL · Net +0.18 SOL</p>
          </div>
        </div>
      </section>
    );
  return (
    <section
      data-tour="wallet-sync"
      className="wallet-sync-panel min-w-0 rounded-xl border border-[#e9e9e7] [overflow-wrap:anywhere]"
      aria-labelledby="wallet-sync-heading"
    >
      <div className="rounded-[9px] bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700"
            >
              <Wallet size={18} />
            </span>
            <div>
              <h2 id="wallet-sync-heading" className="text-sm font-semibold text-[#37352f]">
                Linked wallet activity <BetaBadge />
              </h2>
              <p className="mt-1 max-w-2xl text-[11px] text-[#787774]">
                Read-only Solana sync checks up to 50 successful transactions per batch, oldest first.
                Unsupported swaps and missing receipts can leave gaps.
              </p>
            </div>
          </div>
          {loading && (
            <span role="status" className="flex items-center gap-2 text-[11px] text-[#787774]">
              <Loader2 size={13} className="animate-spin" />
              Loading
            </span>
          )}
        </div>

        {loadError && (
          <p className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            We couldn’t refresh your wallets. The list may be out of date.
            <button
              type="button"
              disabled={loading}
              className="font-semibold underline"
              onClick={() => {
                setLoading(true);
                void load();
              }}
            >
              Reload wallets
            </button>
          </p>
        )}
        <div className="mt-4 grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto]">
          <input
            aria-label="Wallet label"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Wallet label (e.g. Phantom main)"
            maxLength={80}
            className="rounded-lg border border-[#d8d7d3] bg-[#fbfbfa] px-3 py-2 text-xs text-[#37352f] focus:border-blue-500 focus:outline-none"
          />
          <input
            autoFocus={focusAddress}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="Public Solana address"
            aria-label="Public Solana address to link"
            className="rounded-lg border border-[#d8d7d3] bg-[#fbfbfa] px-3 py-2 font-mono text-xs text-[#37352f] focus:border-blue-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void linkWallet()}
            disabled={loading || !!busyId || !!automation?.busy || !address.trim()}
            className="flex items-center justify-center gap-2 rounded-lg bg-[#1a73ca] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {busyId === "link" ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />}Link
            wallet
          </button>
        </div>

        {links.length > 0 && (
          <div className="mt-4 grid gap-2">
            {links.map((link) => (
              <article
                key={link.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e9e9e7] bg-[#fbfbfa] p-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-xs text-[#37352f]">{link.label}</strong>
                    {link.verified_at && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-semibold text-emerald-700">
                        <CheckCircle2 size={10} />
                        Verified owner
                      </span>
                    )}
                  </div>
                  <p className="mt-1 break-all font-mono text-[10px] text-[#787774]" title={link.address}>
                    {link.address}
                  </p>
                  <p className="mt-1 text-[10px] text-[#9b9a97]">
                    {link.last_synced_at
                      ? `Last synced ${new Date(link.last_synced_at).toLocaleString()}`
                      : "Not synced yet"}
                  </p>
                  {scanReports[link.id] && <p className="mt-1 text-xs">{scanReports[link.id]}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void sync(link)}
                    disabled={!!busyId || !!automation?.busy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-2 text-[10px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-50"
                  >
                    {busyId === link.id || automation?.busy === link.id ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <RefreshCw size={12} />
                    )}
                    Sync wallet
                  </button>
                  <details className="min-w-0 max-w-full open:basis-full open:order-last">
                    <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-semibold text-[#5a5957] hover:bg-[#f1f1ef]">
                      <History size={12} />
                      Advanced
                    </summary>
                    <div className="mt-2 w-full max-w-md rounded-lg border border-[#e9e9e7] bg-white p-2 shadow-lg">
                      <button
                        type="button"
                        onClick={() => void sync(link, "rescan")}
                        disabled={!!busyId || !!automation?.busy}
                        className="w-full rounded-md px-2 py-2 text-left text-[10px] font-semibold text-[#37352f] hover:bg-[#f1f1ef] disabled:opacity-50"
                        title="Re-checks the 50 most recent transactions and reclassifies activity that was not understood. Dismissed and imported decisions are kept."
                      >
                        Repair history
                        <span className="mt-0.5 block font-normal text-[#787774]">
                          Re-check recent transactions if a trade looks missing.
                        </span>
                      </button>
                      <form
                        className="space-y-2 border-t p-2 text-xs"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const value = new FormData(event.currentTarget).get("signatures");
                          const signatures = String(value ?? "")
                            .trim()
                            .split(/[,\s]+/);
                          void sync(link, "incremental", signatures);
                        }}
                      >
                        <label className="block">
                          Older transaction signatures
                          <textarea
                            name="signatures"
                            required
                            rows={3}
                            placeholder="Buy and sell signatures, up to four"
                            className="mt-1 w-full rounded border p-1"
                          />
                        </label>
                        <button
                          disabled={!!busyId || !!automation?.busy}
                          type="submit"
                          className="font-semibold underline"
                        >
                          Import by signature
                        </button>
                      </form>
                    </div>
                  </details>
                  {!link.verified_at && (
                    <button
                      type="button"
                      onClick={() => void verify(link)}
                      disabled={!!busyId || !!automation?.busy}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-[10px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 disabled:opacity-50"
                    >
                      <ShieldCheck size={12} />
                      Verify ownership
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void unlink(link)}
                    disabled={!!busyId || !!automation?.busy}
                    aria-label={`Unlink ${link.label}`}
                    className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                {backfillId === link.id && (
                  <button
                    type="button"
                    disabled={!!busyId || !!automation?.busy}
                    onClick={() => setBackfillId("")}
                    className="text-xs underline"
                  >
                    Pause history import
                  </button>
                )}
                <div className="wallet-automation w-full">
                  <label className="flex items-center gap-2 text-xs font-semibold">
                    <input
                      type="checkbox"
                      aria-label={`Auto-log closed trades for ${link.label}`}
                      aria-describedby={`auto-details-${link.id}`}
                      disabled={
                        !automation || (!automation.enabled && !automation.selected.includes(link.id))
                      }
                      checked={automation?.selected.includes(link.id) ?? false}
                      onChange={(event) => {
                        if (event.target.checked) {
                          if (autoLinkId === link.id) setAutoLinkId("");
                          if (backfillId === link.id) setBackfillId("");
                        }
                        automation?.configure(link.id, event.target.checked);
                      }}
                    />
                    Auto-log closed trades
                  </label>
                  <p id={`auto-details-${link.id}`} className="text-xs leading-relaxed text-[#787774]">
                    Save past and new closed trades with confirmed amounts. Open trades and uncertain receipts
                    stay in review. Checks every 2 minutes while the journal is visible on this browser, up to
                    100 syncs a day across wallets. Add your reasons later in Trades. USD uses the SOL price
                    at import.
                    {automation && !automation.enabled && !automation.selected.includes(link.id) && (
                      <strong className="block mt-1">
                        Return to your own data and finish syncing before enabling auto-log.
                      </strong>
                    )}
                  </p>
                  {automation?.selected.includes(link.id) ? (
                    <p className="text-xs" role="status">
                      {!automation.enabled
                        ? "Auto-log is paused. Return to your own data and make sure journal sync is working."
                        : !automation.priced
                          ? "Waiting for a SOL price. No trades will be saved until the price returns."
                          : automation.busy === link.id
                            ? "Checking activity…"
                            : automation.reports[link.id] || "Auto-log is on."}
                    </p>
                  ) : (
                    <label className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        aria-label={`Auto-sync for review only while viewing Wallets for ${link.label}`}
                        checked={autoLinkId === link.id}
                        onChange={(e) => setAutoLinkId(e.target.checked ? link.id : "")}
                      />
                      Auto-sync for review only while viewing Wallets
                    </label>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}

        <div data-tour="wallet-review" className="mt-5 border-t border-[#f1f1ef] pt-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-[#37352f]">Review inbox</h3>
              <p className="mt-1 text-[10px] text-[#787774]">
                Review open, estimated or unclassified activity here. Without auto-log, add your reason and
                setup before saving.
              </p>
            </div>
            <span className="rounded-full bg-[#f1f1ef] px-2 py-1 text-[10px] font-semibold text-[#5a5957]">
              {loadError || loading ? "—" : candidates.length + unsupported.length + " pending"}
            </span>
          </div>
          {!loadError && !loading && (
            <div className="my-3 flex flex-wrap gap-2">
              {["All", "Ready to save", "Still open", "Needs investigation"].map((label) => (
                <button
                  key={label}
                  aria-pressed={inboxFilter === label}
                  className="rounded-lg border px-3 py-2 text-xs aria-pressed:font-bold aria-pressed:underline"
                  onClick={() => setInboxFilter(label)}
                >
                  {label} ·{" "}
                  {candidates.filter((item) => label === "All" || groupOf(item) === label).length +
                    (label === "All" || label === "Needs investigation" ? unsupported.length : 0)}
                </button>
              ))}
            </div>
          )}
          {!loadError &&
            !loading &&
            (inboxFilter === "All" || inboxFilter === "Needs investigation") &&
            unsupported.length > 0 && (
              <details className="mb-3 text-xs">
                <summary className="cursor-pointer">Unsupported receipts · {unsupported.length}</summary>
                <div className="max-h-48 overflow-auto">
                  {unsupported.map((event) => (
                    <p key={event.id} className="py-2">
                      {event.raw?.reason || "Could not identify a supported SOL trade."}{" "}
                      <a
                        className="underline"
                        href={"https://explorer.solana.com/tx/" + encodeURIComponent(event.signature)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Receipt {event.signature.slice(0, 8)}
                      </a>
                    </p>
                  ))}
                </div>
              </details>
            )}
          {!loadError && !loading && limitedHistory && (
            <p className="mt-2 text-xs">
              Showing up to 500 pending or dismissed events per wallet. Positions with missing entry history
              cannot be saved.
            </p>
          )}
          {loadError || loading ? (
            <p className="mt-3 text-xs">
              {loading
                ? "Checking your linked wallets…"
                : "Inbox unavailable. Reload wallets before reviewing trades."}
            </p>
          ) : candidates.length === 0 ? (
            <p className="mt-3 rounded-lg bg-[#fbfbfa] p-4 text-center text-[11px] text-[#787774]">
              Supported SOL buys and sells appear here after sync. Token-to-token swaps without a SOL trade
              amount cannot be imported.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {!visible.length && <p className="text-xs">No positions in this group.</p>}
              {visible.map((candidate) => {
                const pnl = walletNetSol(candidate);
                const heldPct =
                  candidate.tokensBought > 0
                    ? Number(((candidate.remainingTokens / candidate.tokensBought) * 100).toPrecision(3))
                    : 0;
                const warning = walletHistoryWarning(candidate);
                const statusLabel =
                  candidate.status === "closed"
                    ? "Ready to review"
                    : candidate.status === "partial"
                      ? `Partly sold · ${candidate.remainingTokens.toLocaleString(undefined, { maximumSignificantDigits: 8 })} tokens still held (${heldPct}%)`
                      : candidate.status === "exit_only"
                        ? warning.title
                        : "Open position";
                const canImport = candidate.status === "closed";
                const buttonLabel =
                  candidate.status === "closed"
                    ? "Review as trade"
                    : candidate.status === "partial"
                      ? "Waiting for full exit"
                      : candidate.status === "exit_only"
                        ? "Needs investigation"
                        : "Waiting for exit";
                const buttonHint =
                  candidate.status === "closed"
                    ? "Review and import this completed position"
                    : candidate.status === "partial"
                      ? "The remaining position must close before it can be imported with accurate realized P&L."
                      : candidate.status === "exit_only"
                        ? warning.detail
                        : "Sync again after a sell is detected";
                return (
                  <article
                    key={candidate.key}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e9e9e7] p-3"
                  >
                    <div className="min-w-0">
                      <strong className="block truncate text-xs text-[#37352f]">
                        {candidate.tokenName} · ${candidate.tokenSymbol}
                      </strong>
                      <p className="mt-0.5 truncate font-mono text-[9px] text-[#9b9a97]">{candidate.mint}</p>
                      <p className="mt-1 text-[10px] text-[#787774]">
                        <span className="font-semibold text-[#5a5957]">{statusLabel}</span> ·{" "}
                        {candidate.walletLabel}{" "}
                      </p>
                      <dl className="my-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                        <div>
                          <dt className="text-[#787774]">Bought</dt>
                          <dd>
                            {candidate.tokensBought.toLocaleString(undefined, {
                              maximumSignificantDigits: 6,
                            })}{" "}
                            tokens · {formatSol(candidate.boughtSol, 9)} SOL
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#787774]">Sold</dt>
                          <dd>
                            {candidate.tokensSold.toLocaleString(undefined, { maximumSignificantDigits: 6 })}{" "}
                            tokens · {formatSol(candidate.soldSol, 9)} SOL
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#787774]">Remaining</dt>
                          <dd>
                            {candidate.remainingTokens.toLocaleString(undefined, {
                              maximumSignificantDigits: 6,
                            })}{" "}
                            tokens
                          </dd>
                        </div>
                      </dl>
                      <p className="text-xs">
                        {candidate.status === "closed"
                          ? ` · ${pnl >= 0 ? "+" : ""}${formatSol(pnl)} SOL estimated P&L`
                          : ""}{" "}
                        · Entry MC{" "}
                        {candidate.entryMarketCapUsd
                          ? "Estimated $" + candidate.entryMarketCapUsd.toLocaleString()
                          : "unavailable"}{" "}
                        · Exit MC{" "}
                        {candidate.exitMarketCapUsd
                          ? "Estimated $" + candidate.exitMarketCapUsd.toLocaleString()
                          : "unavailable"}
                        {candidate.currentMarketCapUsd !== null
                          ? ` · MC at sync $${candidate.currentMarketCapUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                          : ""}
                      </p>
                      {candidate.status === "closed" && manualReviewReason(candidate) && (
                        <p className="mt-2 text-xs font-medium">{manualReviewReason(candidate)}</p>
                      )}
                      <details className="mt-2 text-xs">
                        <summary className="cursor-pointer">
                          Transaction receipts ({candidate.signatures.length})
                        </summary>
                        {candidate.unknownOutgoing.map((item, index) => (
                          <p key={index} className="break-all">
                            Unclassified payment · {formatSol(item.lamports / 1e9, 9)} SOL to{" "}
                            {item.destination}
                          </p>
                        ))}
                        {candidate.status !== "closed" && (
                          <p>
                            {candidate.status === "exit_only"
                              ? warning.detail
                              : "These are the fills detected so far. An unsupported or older sale may be missing."}
                          </p>
                        )}
                        {candidate.signatures.map((signature) => (
                          <a
                            key={signature}
                            className="block underline"
                            href={`https://explorer.solana.com/tx/${encodeURIComponent(signature)}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Receipt {signature.slice(0, 8)}…{signature.slice(-6)}
                          </a>
                        ))}
                      </details>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void setCandidateStatus(candidate, "ignored")}
                        className="rounded-lg px-3 py-2 text-[10px] font-semibold text-[#787774] hover:bg-[#f1f1ef]"
                        title="Hide this for now. It returns automatically if a matching sell or new buy appears."
                      >
                        Dismiss for now
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          // Clear passive notices before they cover a narrow dialog. Keep errors and undo actions.
                          for (const toast of toasts) {
                            if (toast.type !== "error" && !toast.onAction) removeToast(toast.id);
                          }
                          setAttemptedReview(false);
                          setReviewError("");
                          setReason("");
                          setSetup("");
                          setConfidence("50");
                          setEntryCap(String(candidate.entryMarketCapUsd ?? ""));
                          setExitCap(String(candidate.exitMarketCapUsd ?? ""));
                          setReviewing(candidate);
                        }}
                        disabled={!canImport}
                        title={buttonHint}
                        className="rounded-lg bg-[#1a73ca] px-3 py-2 text-[10px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {buttonLabel}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {lastSaved && onViewSaved && (
            <button
              ref={savedButton}
              className="mt-2 text-sm underline"
              onClick={() => onViewSaved(lastSaved)}
            >
              View saved trade
            </button>
          )}
          {lastDismissed && dismissedPositions.some((item) => item.key === lastDismissed.key) && (
            <button
              ref={undoButton}
              className="mt-2 text-sm underline"
              onClick={() => void setCandidateStatus(lastDismissed, "needs_review")}
            >
              Undo dismiss
            </button>
          )}
          {dismissedPositions.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-[10px] font-semibold text-[#787774]">
                {dismissedPositions.length} dismissed for now
              </summary>
              <div className="mt-2 space-y-1">
                {dismissedPositions.map((position) => (
                  <div
                    key={position.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#fbfbfa] px-3 py-2"
                  >
                    <span className="truncate text-[10px] text-[#5a5957]">
                      {position.tokenName} · ${position.tokenSymbol} ·{" "}
                      {position.status === "closed"
                        ? "closed"
                        : position.status === "partial"
                          ? "partly sold"
                          : position.status === "exit_only"
                            ? "sell only"
                            : "open"}
                    </span>
                    <button
                      type="button"
                      onClick={() => void setCandidateStatus(position, "needs_review")}
                      className="rounded-lg px-2 py-1 text-[10px] font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>

        {reviewing && (
          <div
            ref={reviewDialog}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !saving) {
                event.stopPropagation();
                setReviewing(null);
              }
              if (event.key !== "Tab") return;
              const controls = Array.from(
                reviewDialog.current?.querySelectorAll<HTMLElement>(
                  "button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]",
                ) ?? [],
              ).filter((el) => el.getClientRects().length);
              const first = controls[0],
                last = controls.at(-1);
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }}
            className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto bg-black/55 p-3"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-review-title"
          >
            <div className="max-h-[90dvh] w-full min-w-0 max-w-lg overflow-y-auto overscroll-contain rounded-2xl bg-white p-4 shadow-2xl [overflow-wrap:anywhere] sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 id="wallet-review-title" className="text-base font-semibold text-[#37352f]">
                    Add your trade context
                  </h3>
                  <p className="mt-1 text-xs text-[#787774]">
                    {reviewing.tokenName} · {reviewing.walletLabel}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setReviewing(null)}
                  aria-label="Close wallet review"
                  className="rounded-lg p-2 text-[#787774] hover:bg-[#f1f1ef]"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="mt-4 space-y-3">
                <label className="block text-xs font-medium text-[#37352f]">
                  Reason for entering <span className="text-rose-600">*</span>
                  <textarea
                    required
                    aria-invalid={attemptedReview && !reason.trim()}
                    aria-describedby={attemptedReview && !reason.trim() ? "review-reason-error" : undefined}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    rows={3}
                    maxLength={1000}
                    placeholder="What did you see before entering?"
                    className="mt-1 w-full rounded-lg border border-[#d8d7d3] bg-[#fbfbfa] px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
                  />
                  {attemptedReview && !reason.trim() && (
                    <span id="review-reason-error" className="block mt-1 text-[var(--mj-loss)]">
                      Describe why you entered this trade.
                    </span>
                  )}
                </label>
                <label className="block text-xs font-medium text-[#37352f]">
                  Setup <span className="text-rose-600">*</span>
                  <input
                    name="setup"
                    required
                    aria-invalid={attemptedReview && !setup.trim()}
                    aria-describedby={attemptedReview && !setup.trim() ? "review-setup-error" : undefined}
                    value={setup}
                    onChange={(event) => setSetup(event.target.value)}
                    maxLength={120}
                    placeholder="e.g. Breakout / ATH Push"
                    className="mt-1 w-full rounded-lg border border-[#d8d7d3] bg-[#fbfbfa] px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
                  />
                  {attemptedReview && !setup.trim() && (
                    <span id="review-setup-error" className="block mt-1 text-[var(--mj-loss)]">
                      Name the setup you traded.
                    </span>
                  )}
                </label>
                {[
                  {
                    label: "Entry",
                    value: entryCap,
                    set: setEntryCap,
                    sample: reviewing.entrySampleAt,
                    time: reviewing.entryAt,
                  },
                  {
                    label: "Exit",
                    value: exitCap,
                    set: setExitCap,
                    sample: reviewing.exitSampleAt,
                    time: reviewing.exitAt,
                  },
                ].map((field) => (
                  <label key={field.label} className="block text-xs">
                    {field.label} market cap (USD)
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={field.value}
                      onChange={(event) => field.set(event.target.value)}
                      placeholder="Unknown"
                      className="mt-1 block w-full min-w-0 rounded border px-2 py-1"
                    />
                    {field.sample && field.time && (
                      <span className="ml-2">
                        CoinGecko estimate · {new Date(field.sample).toLocaleString()} ·{" "}
                        {Math.round((field.time - field.sample) / 60000)} min before fill
                      </span>
                    )}
                  </label>
                ))}
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 rounded-lg border border-[var(--mj-line)] bg-[var(--mj-tint)] p-3 text-xs tabular-nums">
                  {[
                    ["Gross swap P&L", reviewing.soldSol - reviewing.boughtSol],
                    ["Network fees", reviewing.tipsSol - reviewing.feesSol],
                    ["Identified tips", -reviewing.tipsSol],
                    ["Estimated net", walletNetSol(reviewing)],
                  ].map(([label, amount]) => (
                    <div className="contents" key={label}>
                      <dt>{label}</dt>
                      <dd className="text-right">{formatSol(Number(amount), 9)} SOL</dd>
                    </div>
                  ))}
                </dl>
                <div className="text-xs space-y-1">
                  <p>
                    {reviewing.measuredQuotes
                      ? "Swap amounts from receipts"
                      : "Estimated amounts from wallet balances"}{" "}
                    · Bought {reviewing.boughtSol.toFixed(9)} SOL · Sold {reviewing.soldSol.toFixed(9)} SOL
                  </p>

                  <p>
                    Detected account rent · Paid {(reviewing.rentPaid / 1e9).toFixed(9)} SOL · Returned{" "}
                    {(reviewing.rentReturned / 1e9).toFixed(9)} SOL
                  </p>
                  {reviewing.measuredQuotes && (
                    <p>
                      Estimated trade profit excludes account rent and separate payments of unknown purpose.
                    </p>
                  )}
                </div>
                {reviewing.unknownOutgoing.length > 0 && (
                  <div className="text-xs">
                    <strong>Review outgoing SOL transfers</strong>
                    <p>
                      These payments have an unknown purpose. Check the receipts before using the estimated
                      profit.
                    </p>
                    <ul>
                      {reviewing.unknownOutgoing.map((transfer, index) => (
                        <li className="break-all" key={index}>
                          <a
                            className="underline"
                            href={`https://explorer.solana.com/tx/${transfer.signature}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {transfer.lamports / 1e9} SOL to {transfer.destination}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <details className="text-xs">
                  <summary>Source transactions ({reviewing.signatures.length})</summary>
                  {reviewing.signatures.map((signature) => (
                    <a
                      className="block underline"
                      key={signature}
                      target="_blank"
                      rel="noreferrer"
                      href={`https://explorer.solana.com/tx/${signature}`}
                    >
                      View receipt {signature.slice(0, 8)}…
                    </a>
                  ))}
                </details>
                <p className="text-xs">
                  Historical market caps are estimates. Leave either field empty if no historical price is
                  available.
                </p>
                <p className="text-xs">
                  {Number.isFinite(solPrice) && solPrice > 0
                    ? `USD conversion uses the current SOL price of $${solPrice}. Receipts record SOL amounts.`
                    : "Waiting for a SOL price. You can review this trade now and save when the price returns."}
                </p>
                <label className="block text-xs font-medium text-[#37352f]">
                  Confidence at entry · {confidence}%
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={confidence}
                    onChange={(event) => setConfidence(event.target.value)}
                    className="mt-2 w-full"
                  />
                </label>
              </div>
              {reviewError && (
                <p
                  ref={saveError}
                  tabIndex={-1}
                  role="alert"
                  className="mt-4 rounded-lg border border-current p-3 text-xs leading-relaxed text-[var(--mj-loss)]"
                >
                  {reviewError}
                </p>
              )}
              <button
                type="button"
                disabled={saving || !Number.isFinite(solPrice) || solPrice <= 0}
                onClick={() => void createDraft()}
                className="mt-5 w-full rounded-lg bg-[#1a73ca] px-4 py-2.5 text-xs font-semibold text-white"
              >
                {saving ? "Saving…" : "Save to Trades"}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
