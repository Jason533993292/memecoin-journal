"use client";

import { useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { getSupabaseClient } from "@/lib/supabase";
import { usesSupabaseJournal } from "@/lib/journalBackend";
import { parseLocalStorageValue, useCurrentTime, useLocalStorageValue, writeLocalStorageValue } from "@/lib/useLocalStorage";
import { getTradeTimestamp } from "@/lib/utils";
import type { Trade } from "@/lib/types";
import { useToast } from "./Toast";

export default function TradeReviewQueue({ trades, userId, open, onSaved }: {
  trades: Trade[];
  userId: string;
  open: (trade: Trade) => void;
  onSaved: (id: string, answer: boolean) => void;
}) {
  const key = "memecoin_journal_" + userId + "_review_schedule";
  const schedule = parseLocalStorageValue<Record<string, number>>(useLocalStorageValue(key), {}) ?? {};
  const now = useCurrentTime();
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const pending = trades.filter(t => t.wouldTakeAgain == null && (t.result === "Loss" || schedule[t.id]));
  const due = pending.filter(t => !(schedule[t.id] > now));
  const later = pending.filter(t => schedule[t.id] > now);
  const next = due[0];
  function scheduleReview(id: string, time: number) {
    if (!writeLocalStorageValue(key, JSON.stringify({ ...schedule, [id]: time }))) {
      showToast("Reminder could not be saved", "error", "Check browser storage.");
    }
  }
  async function answer(trade: Trade, value: boolean) {
    setBusy(true);
    try {
      if (usesSupabaseJournal()) {
        const { error } = await getSupabaseClient().from("trades").update({ would_take_again: value })
          .eq("user_id", userId).eq("id", trade.id).select("id").single();
        if (error) throw error;
      } else {
        await updateDoc(doc(db, "users", userId, "trades", trade.id), { wouldTakeAgain: value });
      }
      onSaved(trade.id, value);
    } catch {
      showToast("Review could not be saved", "error", "Refresh and try again.");
    } finally {
      setBusy(false);
    }
  }
  if (!now || !trades.length) return null;
  return <section className="mb-4 rounded-xl border border-[#e9e9e7] bg-white p-4 text-xs">
    <div className="flex flex-wrap items-center gap-3">
      <strong>Review queue · {due.length} due</strong>
      {next ? <>
        <button className="font-semibold underline" onClick={() => open(next)}>{next.name} · {next.setupType}</button>
        <span>Would you take this trade again?</span>
        <div className="flex flex-wrap gap-2">
          {["Yes", "No"].map(label => <button key={label} disabled={busy} className="rounded-lg border px-3 py-2 hover:underline" onClick={() => void answer(next, label === "Yes")}>{label}</button>)}
          <button disabled={busy} className="underline" onClick={() => scheduleReview(next.id, now + 86400000)}>Snooze 24h</button>
        </div>
      </> : <span>All caught up</span>}
    </div>
    <details className="mt-2">
      <summary className="cursor-pointer">Review list · {later.length} snoozed</summary>
      <p className="mt-2">Losses enter automatically. Reminders stay in this browser.</p>
      <div className="max-h-52 overflow-auto">{pending.map(t => <div key={t.id} className="flex justify-between gap-2 border-b py-2">
        <button className="underline" onClick={() => open(t)}>{t.name} · {t.setupType}</button>
        {schedule[t.id] > now && <button onClick={() => scheduleReview(t.id, 1)}>Resume · {new Date(schedule[t.id]).toLocaleString()}</button>}
      </div>)}</div>
      <label className="mt-3 block">Revisit in 24 hours <select className="max-w-full rounded border p-1" value="" onChange={event => scheduleReview(event.target.value, now + 86400000)}>
        <option value="" disabled>Choose an unreviewed trade</option>
        {trades.filter(t => t.wouldTakeAgain == null).map(t => <option key={t.id} value={t.id}>{t.name} · {t.setupType} · {new Date(getTradeTimestamp(t)).toLocaleString()}</option>)}
      </select></label>
    </details>
  </section>;
}
