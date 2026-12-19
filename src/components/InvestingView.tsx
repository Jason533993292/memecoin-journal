"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  Boxes,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  CircleHelp,
  Database,
  Layers3,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Plus,
  Repeat2,
  Waypoints,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import type { User } from "@/lib/firebase";
import { buildLedger, investingLimit, type InvestingBook } from "@/lib/investing";
import LegalModal from "./LegalModal";
import { PrivacyChoicesSlot } from "./PrivacyAnalytics";
import ThemePreviewControl from "./ThemePreviewControl";
import { Activity, Recurring, Theses } from "./investing/Activity";
import Performance from "./investing/Performance";
import Portfolio, { type ViewProps } from "./investing/Portfolio";
import { Guide } from "./investing/Guide";
import RecordDialog, { SaveProblem } from "./investing/RecordDialog";
import { Strategies, Swings } from "./investing/Swings";
import { useBook } from "./investing/useBook";
import type { Editor, Page } from "./investing/workspace";
import "./investing/crypto.css";

const sections = [
  ["Overview", LayoutDashboard],
  ["Swings", Waypoints],
  ["Strategies", Layers3],
  ["Transactions", ArrowLeftRight],
  ["Recurring", Repeat2],
  ["Theses", BookOpen],
  ["Performance", ChartNoAxesCombined],
] as const;
const actions: Record<Page, [string, Editor]> = {
  Overview: ["Plan swing", { kind: "swing" }],
  Swings: ["Plan swing", { kind: "swing" }],
  Strategies: ["New strategy", { kind: "strategy" }],
  Transactions: ["Log spot trade", { kind: "fill" }],
  Recurring: ["New reminder", { kind: "recurring" }],
  Theses: ["New thesis", { kind: "thesis" }],
  Performance: ["Plan swing", { kind: "swing" }],
};

export default function InvestingView({ onLeave }: { onLeave: () => void }) {
  const { user, investingEnabled } = useAuth();
  if (!user || !investingEnabled) return null;
  return <Workspace key={user.uid} user={user} onLeave={onLeave} />;
}

function Workspace({ user, onLeave }: { user: User; onLeave: () => void }) {
  const { logout } = useAuth();
  const state = useBook(user);
  const { snapshot, notice, busy, error, conflict, setError } = state;
  const [page, setPage] = useState<Page>("Overview");
  const [focusId, setFocusId] = useState<string>();
  const [editor, setEditor] = useState<Editor>();
  const [legal, setLegal] = useState<"privacy" | "terms" | null>(null);
  const form = actions[page][1];
  function navigate(next: Page, id?: string) {
    setPage(next);
    setFocusId(id);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function open(next: Editor) {
    if (busy || (conflict && !["privacy", "terms", "tour"].includes(next.kind))) return;
    if (!conflict) setError("");
    setEditor(next);
  }
  function close() {
    if (!conflict) setError("");
    setEditor(undefined);
  }
  useEffect(() => {
    if (editor || legal || !snapshot || busy || conflict) return;
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        document.querySelector("dialog[open],[aria-modal=true]") ||
        (event.target instanceof Element &&
          event.target.closest("input,textarea,select,[contenteditable=true]"))
      )
        return;
      if (event.key.toLowerCase() === "n" || event.key === "?") {
        event.preventDefault();
        setError("");
        setEditor(event.key === "?" ? { kind: "tour" } : form);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [editor, legal, snapshot, busy, conflict, form, setError]);

  return (
    <div className="crypto-book">
      <header className="cj-header">
        <div className="cj-width cj-row">
          <div className="cj-inline">
            <span className="cj-logo">
              <Boxes size={23} />
            </span>
            <div>
              <strong>Crypto Journal</strong>
              <small className="cj-inline">
                <LockKeyhole size={12} /> Private preview
              </small>
            </div>
          </div>
          <div className="cj-actions">
            <button className="cj-link" onClick={onLeave} disabled={busy && !!snapshot}>
              <ArrowLeft />
              Memecoin Journal
            </button>
            <ThemePreviewControl />
            <button
              className="cj-action"
              disabled={busy && !!snapshot}
              aria-label="Sign out"
              onClick={() => void logout()}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </header>
      <main className="cj-width">
        {snapshot ? (
          <>
            <JournalPage
              page={page}
              book={snapshot.book}
              focusId={focusId}
              live={{ open, navigate, busy, save: state.save }}
            >
              <div role="status" aria-live="polite" className="cj-notice">
                {notice && (
                  <span>
                    <Check size={16} />
                    {notice}
                  </span>
                )}
              </div>
              {!editor && <SaveProblem state={state} />}
              {snapshot.usedBytes >= investingLimit * 0.85 && (
                <p className="cj-callout">
                  Preview storage is almost full.{" "}
                  <button className="cj-link" onClick={() => open({ kind: "data" })}>
                    Data &amp; export
                  </button>
                </p>
              )}
            </JournalPage>
            {editor?.kind === "tour" ? (
              <Guide
                close={close}
                finish={(next) => {
                  close();
                  navigate(next);
                }}
              >
                {(section, example) => <JournalPage page={section} book={example} />}
              </Guide>
            ) : (
              editor && (
                <RecordDialog
                  state={state}
                  editor={editor}
                  close={close}
                  finish={(next, id) => {
                    close();
                    if (next) navigate(next, id);
                  }}
                  full={(kind) => {
                    close();
                    setLegal(kind);
                  }}
                />
              )
            )}
            <LegalModal kind={legal} onChange={setLegal} onClose={() => setLegal(null)} />
          </>
        ) : (
          <section className="cj-panel cj-empty">
            <h1>Crypto Journal</h1>
            {error ? (
              <>
                <p role="alert">{error}</p>
                {!state.revoked && (
                  <button className="cj-action" onClick={() => void state.reload()}>
                    Retry
                  </button>
                )}
              </>
            ) : (
              <p role="status">Loading your investing records…</p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

// The tutorial renders the same controls with a practice book. It never receives
// the account's data, editor or persistence callbacks.
const ignore = () => {};
const ignoreSave = async () => false;

function JournalPage({
  page,
  focusId,
  book,
  live,
  children,
}: {
  page: Page;
  focusId?: string;
  book: InvestingBook;
  live?: Pick<ViewProps, "open" | "navigate"> & Pick<ReturnType<typeof useBook>, "busy" | "save">;
  children?: ReactNode;
}) {
  const { open, navigate } = live ?? { open: ignore, navigate: ignore };
  const props = { book, ledger: buildLedger(book.transactions), open, navigate };
  const [action, form] = actions[page];
  return (
    <>
      <nav aria-label="Investing sections" className="cj-nav">
        {sections.map(([key, Icon]) => (
          <button key={key} aria-current={page === key ? "page" : undefined} onClick={() => navigate(key)}>
            <Icon size={16} />
            {key}
          </button>
        ))}
      </nav>
      <div className="cj-row cj-title">
        <div>
          <p className="cj-kicker">Spot &amp; swing · USD</p>
          <h1>{page === "Overview" ? "Portfolio overview" : page}</h1>
        </div>
        <div className="cj-actions">
          <button className="cj-action" onClick={() => open({ kind: "tour" })}>
            <CircleHelp />
            Tutorial
          </button>
          {page === "Overview" && (
            <button className="cj-action" data-cj-guide="spot" onClick={() => open({ kind: "fill" })}>
              <ArrowLeftRight />
              Log spot trade
            </button>
          )}
          <button
            className="cj-primary"
            data-cj-guide="plan"
            aria-keyshortcuts="N"
            onClick={() => open(form)}
          >
            <Plus />
            {action}
          </button>
        </div>
      </div>
      {children}
      <div key={page + (focusId ?? "")} className="cj-stack cj-view">
        {page === "Overview" && <Portfolio {...props} />}
        {page === "Swings" && <Swings {...props} focusId={focusId} />}
        {page === "Strategies" && <Strategies {...props} />}
        {page === "Transactions" && <Activity {...props} />}
        {page === "Recurring" && (
          <Recurring {...props} busy={live?.busy ?? false} save={live?.save ?? ignoreSave} />
        )}
        {page === "Theses" && <Theses {...props} />}
        {page === "Performance" && <Performance {...props} />}
      </div>
      <footer className="cj-footer cj-row">
        <div className="cj-actions">
          <button className="cj-link" data-cj-guide="export" onClick={() => open({ kind: "data" })}>
            <Database />
            Data &amp; export
          </button>
          <button className="cj-link" onClick={() => open({ kind: "privacy" })}>
            Privacy policy
          </button>
          <button className="cj-link" onClick={() => open({ kind: "terms" })}>
            Terms of service
          </button>
          {live && <PrivacyChoicesSlot location="footer" inline className="empty:hidden" />}
        </div>
        <details>
          <summary>
            Shortcuts <ChevronDown size={14} />
          </summary>
          <small>
            N · New item on this page
            <br />? · Tutorial
            <br />
            Esc · Close panel
          </small>
        </details>
      </footer>
    </>
  );
}
