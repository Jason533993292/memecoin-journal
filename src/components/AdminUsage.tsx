"use client";

import { useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { RefreshCw, X } from "lucide-react";

type Totals = {
  visitors: null | {
    online: number; daily: number; weekly: number; monthly: number;
    guestOnline: number; guestDaily: number; guestWeekly: number; guestMonthly: number;
  };
  asOf: string; members: number; online: number; daily: number; weekly: number;
  monthly: number; trades: number; traders: number; wallets: number;
};

export default function AdminUsage({ user, close }: {user: User; close: () => void}) {
  const panel = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Totals>();
  const [error, setError] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const dialog = panel.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      const token = await user.getIdToken();
      if (controller.signal.aborted) return;
      const response = await fetch("/api/admin/usage", {
        cache: "no-store", headers: { Authorization: "Bearer " + token },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      });
      if (!response.ok) throw new Error();
      const totals = await response.json();
      if (!controller.signal.aborted) setData(totals);
    }
    let busy = false;
    async function update() {
      if (busy || document.hidden || controller.signal.aborted) return;
      busy = true;
      try {
        await read();
        if (!controller.signal.aborted) setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        busy = false;
      }
    }
    void update();
    const timer = window.setInterval(update, 30000);
    document.addEventListener("visibilitychange", update);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [revision, user]);

  return (
    <dialog ref={panel} aria-labelledby="usage-title" onCancel={close}
      onClick={e => { if (e.target === e.currentTarget) close(); }}
      className="m-auto max-h-[85dvh] w-[min(94vw,640px)] overflow-auto rounded-2xl bg-[var(--ui-raised)] text-inherit shadow-2xl backdrop:bg-black/60">
      <div className="p-5 sm:p-7">
        <header className="flex items-center gap-2">
          <h2 className="mr-auto text-xl font-bold" id="usage-title">Site usage</h2>
          <button type="button" disabled={!data && !error} aria-label="Refresh usage"
            onClick={() => { setError(false); setData(undefined); refresh(n => n+1); }} className="p-2"><RefreshCw size={17}/></button>
          <button type="button" onClick={close} aria-label="Close site usage" className="p-2"><X size={18}/></button>
        </header>
        {error ? <p role="alert">Usage unavailable. Refresh or sign in again.</p> : !data ?
          <p role="status">Counting activity…</p> : <>
          <p className="mt-1 text-xs">Private · Updated {new Date(data.asOf).toLocaleString()}</p>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-current/15 bg-emerald-500/10 p-3">
              <dt className="text-sm font-medium">Unique accounts</dt>
              <dd className="text-2xl font-bold tabular-nums">{data.members.toLocaleString()}</dd>
              <dd className="text-xs">Seen since rollout</dd>
            </div>
            <div className="rounded-xl border border-current/15 bg-sky-500/10 p-3">
              <dt className="text-sm font-medium">Guest mode</dt>
              <dd className="text-2xl font-bold tabular-nums">{data.visitors?.guestMonthly.toLocaleString() ?? "—"}</dd>
              <dd className="text-xs">Unique browsers · 30 days</dd>
            </div>
          </dl>
          <h3 className="mt-5 font-semibold">Signed-out browsers</h3>
          {data.visitors ? <table className="my-2 w-full text-right text-sm tabular-nums">
            <thead><tr><th className="text-left">Period</th><th>All visitors</th><th>Of those, guests</th></tr></thead>
            <tbody>{[
              ["Online · 5 min", data.visitors.online, data.visitors.guestOnline],
              ["Last 24 hours", data.visitors.daily, data.visitors.guestDaily],
              ["Last 7 days", data.visitors.weekly, data.visitors.guestWeekly],
              ["Last 30 days", data.visitors.monthly, data.visitors.guestMonthly],
            ].map(([label, total, guests]) => <tr key={label} className="border-t border-current/10">
              <th scope="row" className="py-2 text-left font-normal">{label}</th>
              <td>{total}</td><td>{guests}</td>
            </tr>)}</tbody>
          </table> : <p role="status">Visitor counts unavailable.</p>}
          <p className="text-xs">Consenting browsers only. Guests are included in visitors. Someone who signs in can appear in both sections.</p>
          <h3 className="mt-5 font-semibold">Signed-in accounts</h3>
          <dl className="my-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              ["Online · 5 min", data.online], ["Last 24 hours", data.daily], ["Last 7 days", data.weekly],
              ["Last 30 days", data.monthly], ["Traders", data.traders],
              ["Saved trades", data.trades], ["Linked wallets", data.wallets],
            ].map(([label, value],i) =>
              <div key={label} className={`rounded-xl border border-current/15 p-3 ${i===0 ? "col-span-2 sm:col-span-3 bg-emerald-500/10" : ""}`}>
                <dt className="text-xs font-medium">{label}</dt>
                <dd className="mt-2 text-2xl font-bold tabular-nums">{value.toLocaleString()}</dd>
              </div>)}
          </dl>
          <div className="space-y-2 text-sm leading-relaxed">
            <p>Account counts start at rollout and include verified members who open the journal. Guests, the owner and identified tests are excluded. Saved totals include earlier entries for those members.</p>
            <p>Signed-in online counts only members who opted in and had a visible tab in the past five minutes.</p>
          </div>
        </>}
      </div>
    </dialog>
  );
}
