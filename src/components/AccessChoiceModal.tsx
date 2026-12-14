"use client";

import Image from "next/image";
import { useState } from "react";
import {
  ArrowRight, BookOpen, ChartNoAxesCombined, Check, ChevronRight, Clock3,
  Layers3, NotebookPen, ShieldCheck, Sparkles, X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { buildDemoTrades } from "../lib/demoTrades";
import { formatSol } from "../lib/utils";
import EntryDialog from "./EntryDialog";
import styles from "./EntryDialog.module.css";

type Choice = "guest" | "signup" | "signin";
type Props = {
  onClose: () => void;
  onGuest: () => void;
  onSignUp: () => void;
  onSignIn: () => void;
};

const descriptions: Record<Choice, string> = {
  guest: "Try trades, notes and research in this tab. Wallet sync and AI require sign-in. Refreshing or closing clears guest work.",
  signup: "Create a private account so your trades, research, and reflections stay saved.",
  signin: "Continue with an account you already created.",
};

const previews = [
  { title: "Overview", icon: Layers3, content: JournalArt },
  { title: "Analytics", icon: ChartNoAxesCombined, content: ChartPreview },
  { title: "Journal", icon: NotebookPen, content: JournalPreview },
  { title: "AI Coach", icon: Sparkles, content: CoachPreview },
];

export default function AccessChoiceModal({ onClose, onGuest, onSignUp, onSignIn }: Props) {
  const { googleRedirectFailed } = useAuth();
  const [hovered, setHovered] = useState<Choice | null>(null);
  const [focused, setFocused] = useState<Choice | null>(null);
  const active = hovered ?? focused;

  const describe = (choice: Choice) => ({
    onMouseEnter: () => setHovered(choice),
    onMouseLeave: () => setHovered(null),
    onFocus: () => setFocused(choice),
    onBlur: () => setFocused(null),
  });

  return (
    <EntryDialog kind="welcome" onClose={onClose}>
      <div className={styles.panel}>
        <div className={styles.intro}>
          <div className={styles.brand}>
            <Image src="/journal-logo.png" alt="" width={42} height={42} loading="eager" unoptimized />
            Memecoin Journal
          </div>
          <div className={styles.pitch}>
            <h2 id="access-choice-title">Trade less blindly. <span>Review every decision.</span></h2>
            <p id="access-description">
              Log your Solana trades, capture why you entered, and see which setups work for you.
            </p>
          </div>
          <div className={styles.actions}>
            <div className={styles.hint} aria-live="polite" aria-atomic="true">
              {active === "guest" ? <Clock3 size={17} /> : <ShieldCheck size={18} />}
              <span>{active ? descriptions[active] : "Sign up to save your journal. Guest entries disappear when you refresh or close this tab."}</span>
            </div>
            {googleRedirectFailed && (
              <p role="alert" className={styles.error}>Google sign-in couldn’t finish. Try signing in again or use email.</p>
            )}
            <div className={styles.buttons}>
              <button type="button" className={styles.signup} onClick={onSignUp} {...describe("signup")}>
                Sign up <ArrowRight size={18} aria-hidden="true" />
              </button>
              <button type="button" className={styles.guest} onClick={onGuest} {...describe("guest")}>
                Guest mode <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
            <p className={styles.returning}>
              Already have an account?{" "}
              <button type="button" onClick={onSignIn} {...describe("signin")}>Sign in</button>
            </p>
          </div>
        </div>
        <WorkspacePreview />
        <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
          <X size={19} />
        </button>
      </div>
    </EntryDialog>
  );
}

function WorkspacePreview() {
  const [index, setIndex] = useState(0);
  const Preview = previews[index].content;
  return (
    <div className={styles.showcase} role="group" aria-label="Workspace previews">
      <div className={styles.stage} key={index}><Preview /></div>
      <div className={styles.switcher} role="group" aria-label="Choose a preview">
        {previews.map(({ title, icon: Icon }, i) => (
          <button type="button" key={title} aria-pressed={i === index} onClick={() => setIndex(i)}>
            <Icon size={15} aria-hidden="true" />{title}
          </button>
        ))}
      </div>
    </div>
  );
}

function JournalArt() {
  return (
    <div className={styles.art} aria-hidden="true">
      <svg className={styles.orbits} viewBox="0 0 500 460" fill="none">
        <defs>
          <linearGradient id="journal-orbit" x1="0" x2="1" y1="0" y2="1">
            <stop stopColor="#52f4db" /><stop offset=".48" stopColor="#4092ff" /><stop offset="1" stopColor="#bb91ff" />
          </linearGradient>
        </defs>
        <g stroke="url(#journal-orbit)">
          <ellipse cx="250" cy="228" rx="232" ry="134" transform="rotate(-27 250 228)" opacity=".46" />
          <ellipse cx="250" cy="228" rx="253" ry="154" transform="rotate(-27 250 228)" opacity=".16" />
          <ellipse cx="250" cy="228" rx="207" ry="183" transform="rotate(32 250 228)" opacity=".13" strokeDasharray="2 7" />
        </g>
        <g fill="#ccf8ff">
          <path d="M383 66q1 10 10 10-9 1-10 10-1-9-10-10 9 0 10-10M66 265q1 7 7 7-6 1-7 7-1-6-7-7 6 0 7-7" />
          <circle cx="186" cy="42" r="2" /><circle cx="445" cy="239" r="3" /><circle cx="78" cy="204" r="2" />
          <circle cx="150" cy="397" r="2" /><circle cx="310" cy="397" r="1.5" />
        </g>
      </svg>
      <Image src="/welcome/book.webp" alt="" className={styles.book} width={880} height={880} unoptimized loading="eager" />
      <Image src="/welcome/bitcoin.webp" alt="" className={styles.bitcoin} width={300} height={300} unoptimized loading="eager" />
      <Image src="/welcome/ether.webp" alt="" className={styles.ether} width={300} height={300} unoptimized loading="eager" />
    </div>
  );
}

function ChartPreview() {
  const trades = buildDemoTrades(0).reverse();
  const wins = trades.filter((trade) => trade.result === "Win").length;
  const totals = [0];
  for (const trade of trades) totals.push(totals[totals.length - 1] + trade.pnlSol);
  const net = totals[totals.length - 1];
  const low = Math.min(...totals);
  const range = Math.max(...totals) - low || 1;
  const points = totals.map((value, i) => [i * 400 / trades.length, 139 - ((value - low) / range * 128)].join(",")).join(" ");
  return (
    <div className={styles.sample}>
      <p className={styles.sampleLabel}><ChartNoAxesCombined size={17} /> Realized P&amp;L · Demo</p>
      <strong className={styles.amount}>{net > 0 ? "+" : ""}{formatSol(net)} SOL</strong>
      <svg viewBox="0 0 400 155" className={styles.curve} role="img" aria-label="Cumulative profit from the sample trades">
        <defs><linearGradient id="welcome-chart" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#50f0cb" stopOpacity=".36" /><stop offset="1" stopColor="#50f0cb" stopOpacity="0" /></linearGradient></defs>
        <polygon points={`0,155 ${points} 400,155`} fill="url(#welcome-chart)" />
        <polyline points={points} fill="none" stroke="#62f3ce" strokeWidth="3" strokeLinejoin="round" />
      </svg>
      <div className={styles.stats}>
        <span><strong>{trades.length}</strong> Trades</span>
        <span><strong>{Math.round(wins / trades.length * 100)}%</strong> Win rate</span>
      </div>
    </div>
  );
}

function JournalPreview() {
  return (
    <div className={styles.sample}>
      <p className={styles.sampleLabel}><BookOpen size={17} /> Daily journal · Demo</p>
      <h3>Why I took the trade</h3>
      <p className={styles.pageLine}>I waited for BONK to retest the breakout before entering.</p>
      <p className={styles.pageLine}>Next time, I’ll write down my exit before I buy.</p>
      <p className={styles.linked}><Check size={16} /> Linked to BONK · Breakout</p>
    </div>
  );
}

function CoachPreview() {
  return (
    <div className={styles.sample}>
      <p className={styles.sampleLabel}><Sparkles size={17} /> AI Coach · Example review</p>
      <h3>What changed on your best trades?</h3>
      <p className={styles.observation}>You waited for a retest on your planned entries. Your notes mention chasing the price on two losing trades.</p>
      <p className={styles.reflection}>For your next review, mark which trades followed your entry rule.</p>
    </div>
  );
}
