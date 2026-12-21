"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { errorFeedback } from "@/lib/errorFeedback";
import type { User } from "@/lib/firebase";
import type { Trade } from "@/lib/types";
import { useLocalStorageValue, writeLocalStorageValue } from "@/lib/useLocalStorage";
import { autoLogCandidates, WalletReviewRequired } from "@/lib/walletJournal";
import { authenticatedFetch, saveWalletTrade, WalletRequestError } from "@/lib/walletClient";
import type { WalletEventLike } from "@/lib/walletPositions";
import { useToast } from "./Toast";

const POLL = 120_000;
const PAGE_DELAY = 15_000;
const SAVE_LIMIT = 12;

function choices(value: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(value || "[]");
    return Array.isArray(ids)
      ? [
          ...new Set(
            ids.filter((item): item is string => typeof item === "string" && /^[a-f0-9-]{36}$/i.test(item)),
          ),
        ]
      : [];
  } catch {
    return [];
  }
}

function currentChoices(key: string) {
  try {
    return choices(localStorage.getItem(key));
  } catch {
    return [];
  }
}

type Options = { user: User; enabled: boolean; trades: Trade[]; solPrice: number; refresh: () => void };
export type WalletAutomation = ReturnType<typeof useWalletAutomation>;

export function useWalletAutomation({ user, enabled, trades, solPrice, refresh }: Options) {
  const { showToast } = useToast();
  const key = "memecoin_journal_" + user.uid + "_wallet_autolog_v1";
  const stored = useLocalStorageValue(key);
  const selected = useMemo(() => choices(stored), [stored]);
  const [busy, setBusy] = useState("");
  const [reports, setReports] = useState<Record<string, string>>({});
  const active = useRef(false);
  const running = useRef(false);
  const due = useRef(new Map<string, number>());
  const confirmed = useRef(new Set<string>());
  const saved = useMemo(
    () => new Set(trades.flatMap((trade) => trade.walletSourceSignatures ?? [])),
    [trades],
  );
  useEffect(() => {
    active.current = enabled;
    return () => {
      active.current = false;
    };
  }, [enabled, key]);

  const configure = useCallback(
    (linkId: string, checked: boolean) => {
      const ids = new Set(currentChoices(key));
      if (checked) ids.add(linkId);
      else ids.delete(linkId);
      if (!writeLocalStorageValue(key, ids.size ? JSON.stringify([...ids]) : null)) {
        showToast("Auto-log setting unchanged", "error", "Allow storage for this site, then try again.");
        return;
      }
      due.current.delete(linkId);
      setReports((old) => ({ ...old, [linkId]: "" }));
    },
    [key, showToast],
  );

  const priced = Number.isFinite(solPrice) && solPrice > 0;
  const sync = useCallback(
    async (linkId: string, mode: "incremental" | "rescan" = "incremental", signatures?: string[]) => {
      if (running.current)
        throw new WalletRequestError("Wait for the current sync to finish and try again.", 409);
      running.current = true;
      setBusy(linkId);
      const automatic =
        enabled && mode === "incremental" && !signatures && currentChoices(key).includes(linkId);
      const logged = new Set<string>();
      let count = 0;
      try {
        const payload = await authenticatedFetch(user, "/api/wallet-sync", {
          method: "POST",
          body: JSON.stringify({ linkId, mode, signatures }),
        });
        if (
          !Array.isArray(payload.events) ||
          !payload.result ||
          typeof payload.result.incomplete !== "boolean"
        ) {
          throw new WalletRequestError("Activity was incomplete. Refresh Wallets before trying again.", 502);
        }
        if (!automatic) return payload;
        const events: WalletEventLike[] = payload.events;
        const incomplete = payload.result.incomplete;
        const pending = autoLogCandidates(events, linkId, new Set([...saved, ...confirmed.current]));
        const saveable = !incomplete && priced;
        if (saveable) {
          for (const position of pending) {
            // Revoking consent in another tab, switching workspace, or opening a
            // review stops the next write, even if a sync is already in flight.
            if (
              !active.current ||
              !currentChoices(key).includes(linkId) ||
              document.hidden ||
              document.querySelector('[aria-modal="true"]')
            )
              break;
            if (count === SAVE_LIMIT) break;
            try {
              await saveWalletTrade(user, position, solPrice);
            } catch (error) {
              if (error instanceof WalletReviewRequired) continue;
              throw error;
            }
            count++;
            for (const s of position.signatures) confirmed.current.add(s);
            for (const id of position.eventIds) logged.add(id);
          }
        }
        const remaining = events.filter((event) => !logged.has(event.id));
        const needsReview = remaining.some(
          (event) =>
            event.wallet_link_id === linkId &&
            event.status === "needs_review" &&
            event.direction !== "transfer",
        );
        const summary = incomplete
          ? "Some receipts are missing. Auto-log will retry."
          : pending.length && !saveable
            ? "Waiting for a SOL price. Receipts stay in your inbox."
            : (count
                ? count + (count === 1 ? " trade saved. " : " trades saved. ")
                : "No new closed trades. ") +
              (needsReview ? "Check open or uncertain activity in the inbox." : "");
        const more = saveable && (payload.result.hasMore || (count === SAVE_LIMIT && pending.length > count));
        due.current.set(linkId, Date.now() + (more ? PAGE_DELAY : POLL));
        if (active.current) {
          setReports((old) => ({ ...old, [linkId]: summary }));
          if (count)
            showToast(
              count === 1 ? "Trade auto-logged" : count + " trades auto-logged",
              "success",
              "Open Trades to review the amounts or add your reason and setup.",
            );
        }
        return { ...payload, events: remaining, autoSummary: summary, autoLogged: count };
      } catch (error) {
        if (automatic) {
          const status = error instanceof WalletRequestError ? error.status : 0;
          if (status === 404) configure(linkId, false);
          else
            due.current.set(
              linkId,
              Date.now() + (status === 429 ? 30 * 60_000 : status === 409 ? POLL : 5 * 60_000),
            );
          const message = errorFeedback(
            "Wallet auto-log paused",
            error instanceof Error ? error.message : undefined,
          ).description;
          setReports((old) => ({ ...old, [linkId]: "Auto-log paused. " + message }));
        }
        throw error;
      } finally {
        if (logged.size) refresh();
        running.current = false;
        setBusy("");
      }
    },
    [enabled, key, user, solPrice, priced, saved, showToast, refresh, configure],
  );

  const poll = useEffectEvent(async () => {
    if (
      !enabled ||
      !selected.length ||
      running.current ||
      document.hidden ||
      document.querySelector('[aria-modal="true"]')
    )
      return;
    const linkId = selected.find((id) => (due.current.get(id) ?? 0) <= Date.now());
    if (!linkId) return;
    const run = async () => {
      if (!active.current || !currentChoices(key).includes(linkId) || running.current) return;
      try {
        await sync(linkId);
      } catch (error) {
        if (error instanceof WalletRequestError && error.status === 409) return;
        showToast(
          error instanceof WalletRequestError && error.status === 404
            ? "Wallet not found"
            : "Wallet auto-log paused",
          "error",
          error instanceof Error ? error.message : "Check your connection and try again.",
        );
      } finally {
        if (active.current) window.dispatchEvent(new Event("wallet-events-updated"));
      }
    };
    if (navigator.locks)
      await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
        if (lock) await run();
      });
    else await run();
  });

  useEffect(() => {
    if (!enabled || !selected.length || !priced) return;
    const check = () => void poll();
    const first = window.setTimeout(check, 300);
    const timer = window.setInterval(check, PAGE_DELAY);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [enabled, selected, priced]);
  return { selected, enabled, priced, busy, configure, sync, reports };
}
