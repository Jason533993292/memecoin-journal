"use client";

import type { Trade } from "@/lib/types";
import { BookOpen, Download, Plus, Wand2 } from "lucide-react";

export type GuestNote = { title: string; text: string; tradeId: string };
export const blankNote: GuestNote = { title: "", text: "", tradeId: "" };

type Props = {
  notes: GuestNote[];
  trades: Trade[];
  index: number;
  select: (index: number) => void;
  change: (notes: GuestNote[]) => void;
};

export default function GuestJournal({ notes, trades, index, select, change }: Props) {
  const note = notes[index];
  const update = (patch: Partial<GuestNote>) =>
    change(notes.map((item, i) => i === index ? { ...item, ...patch } : item));
  function start(guided: boolean) {
    const next = { ...blankNote, text: guided ? "Why did I enter?\n\nWhat changed during the trade?\n\nWhat will I repeat or change?\n" : "" };
    if (!note.title && !note.text && !note.tradeId) update(next);
    else {
      change([...notes, next]);
      select(notes.length);
    }
  }
  function download() {
    const text = notes.map((item, i) => {
      const trade = trades.find(t => t.id === item.tradeId);
      return [item.title || "Reflection " + (i + 1), trade?.name, item.text].filter(Boolean).join("\n\n");
    }).join("\n\n---\n\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "guest-reflections.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return <section data-tour="daily-journal-workspace" className="journal-page space-y-5 py-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-xl font-bold"><BookOpen size={22} /> Daily Journal</h2>
      <div className="flex gap-2 text-xs font-semibold">
        <button onClick={() => start(false)} className="flex items-center gap-2 rounded-xl bg-[#1a73ca] px-4 py-2 text-white"><Plus size={16}/> Free writing</button>
        <button onClick={() => start(true)} className="flex items-center gap-2 rounded-xl border px-4 py-2"><Wand2 size={16}/> Guided entry</button>
      </div>
    </header>
    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
      <p>Kept in this tab only. Download your notes before signing in, refreshing or closing.</p>
      <button onClick={download} className="flex items-center gap-2 font-semibold underline"><Download size={14}/> Download notes</button>
    </div>
    <div className="grid gap-4 md:grid-cols-[minmax(160px,1fr)_3fr]">
      <nav aria-label="Reflections" className="space-y-1">
        {notes.map((item, i) => <button key={i} aria-pressed={i === index} onClick={() => select(i)}
          className="block w-full truncate rounded-lg p-3 text-left text-sm hover:bg-blue-500/10 aria-pressed:bg-blue-500/15 aria-pressed:font-bold">
          {item.title || "Reflection " + (i + 1)}
        </button>)}
      </nav>
      <div className="space-y-4 rounded-2xl border border-[#e9e9e7] bg-white p-5">
        <input aria-label="Reflection title" value={note.title} onChange={e => update({ title: e.target.value })}
          placeholder="Title your reflection" maxLength={150} className="w-full border-b bg-transparent py-2 text-xl font-bold"/>
        <select aria-label="Link a trade" className="max-w-full rounded-lg border p-2 text-xs" value={note.tradeId}
          onChange={e => update({ tradeId: e.target.value })}>
          <option value="">Link a trade (optional)</option>
          {trades.map(t => <option key={t.id} value={t.id}>{t.name} · {t.pnlSol.toFixed(2)} SOL</option>)}
        </select>
        <textarea aria-label="Journal reflection" value={note.text} onChange={e => update({ text: e.target.value })}
          className="min-h-72 w-full bg-transparent p-1 text-base leading-8" placeholder="What did you notice today?" />
      </div>
    </div>
  </section>;
}
