"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { setVisitConsent } from "./useGuestVisit";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import LegalModal from "./LegalModal";

const CONSENT_KEY = "memecoin_journal_analytics_consent_v1";
const DISMISSED_KEY = "memecoin_journal_privacy_dismissed";
const GTM_CONTAINER_ID = "GTM-KQ7PW65P";
type GtagCommand = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[][];
    gtag?: GtagCommand;
  }
}

type Consent = "allow" | "deny" | null;

function prepareGoogleTagManager() {
  window.dataLayer ??= [];
  window.gtag ??= (...args: unknown[]) => window.dataLayer?.push(args);
  window.gtag("consent", "default", {
    analytics_storage: "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  window.gtag("js", new Date());
  window.gtag("consent", "update", {
    analytics_storage: "granted",
  });
}

// Entry dialogs host the existing consent controls in their own scroll and focus
// area. Keep one consent state and one script for the whole application.
type HostRef = (node: HTMLDivElement | null) => void;
const ConsentHost = createContext<{ entry: HostRef; footer: HostRef } | null>(null);

export function PrivacyChoicesSlot({ className, location = "entry", inline = false }: { className: string; location?: "entry" | "footer"; inline?: boolean }) {
  const hosts = useContext(ConsentHost);
  return <div ref={hosts?.[location]} data-inline-choices={inline || undefined} className={className} />;
}

export default function PrivacyAnalytics({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  return (
    <ConsentHost.Provider value={{ entry: setHost, footer: setFooter }}>
      {children}
      <AnalyticsControls host={host} footer={footer} />
    </ConsentHost.Provider>
  );
}

function AnalyticsControls({ host, footer }: { host: HTMLDivElement | null; footer: HTMLDivElement | null }) {
  const pathname = usePathname();
  const configured = /^GTM-[A-Z0-9]+$/i.test(GTM_CONTAINER_ID);
  const [consent, setConsent] = useState<Consent>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const prompt = useRef<HTMLElement>(null);
  const shortcut = useRef<HTMLButtonElement>(null);
  const [legal, setLegal] = useState<"privacy" | "terms" | null>(null);

  useEffect(() => {
    if (!configured) return;
    const timer = window.setTimeout(() => {
      let saved: string | null = null;
      let hidden = false;
      try {
        saved = window.localStorage.getItem(CONSENT_KEY);
        hidden = window.sessionStorage.getItem(DISMISSED_KEY) === "1";
      } catch {
        // Private browsing or browser policy can disable local storage.
      }
      setDismissed(hidden);
      if (saved === "allow" || saved === "deny") {
        if (saved === "allow" && window.navigator.doNotTrack !== "1") prepareGoogleTagManager();
        setConsent(saved);
      } else {
        setOpen(!hidden);
      }
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [configured]);

  function dismiss() {
    // Hiding the UI in this tab must never change analytics consent.
    setOpen(false);
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // The in-memory dismissal still works when storage is disabled.
    }
    window.requestAnimationFrame(() => shortcut.current?.focus({ preventScroll: true }));
  }

  function reopen() {
    setOpen(true);
    window.requestAnimationFrame(() => prompt.current?.focus());
  }

  function choose(next: Exclude<Consent, null>) {
    try {
      window.localStorage.setItem(CONSENT_KEY, next);
    } catch {
      // Honor the choice for this page even if the browser blocks persistence.
    }
    if (next === "allow" && window.navigator.doNotTrack !== "1") prepareGoogleTagManager();
    setVisitConsent(next === "allow");
    setConsent(next);
    setOpen(false);
    // A loaded analytics script cannot be reliably unloaded. Reload after
    // revocation so the next document starts without the tracker.
    if (next === "deny" && consent === "allow") window.location.reload();
  }

  // The standalone legal pages also render inside the app's legal modal; avoid
  // showing a duplicate prompt or counting the embedded legal document.
  // Keep the tag off auth, legal and app subroutes. The app itself is a
  // single-page workspace; only its sanitized root page view is needed here.
  // Wait for the session to resolve. A floating prompt on the loading screen
  // would jump into the welcome dialog and steal focus after an early click.
  if (!configured || !ready || pathname !== "/" || (!host && !footer)) return null;

  const inline = footer?.dataset.inlineChoices === "true";
  const target = host ?? ((dismissed || inline) && !open ? footer : null);
  const choices = (
    <>
      {legal !== null ? null : open ? (
        <aside
          ref={prompt}
          tabIndex={-1}
          aria-label="Optional visitor analytics choice"
          className={`rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-surface)] p-4 text-[var(--ui-text)] shadow-2xl ${
            host ? "relative" : "fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] right-4 z-[140] max-h-[calc(100dvh-7rem-env(safe-area-inset-bottom))] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto md:bottom-4 md:max-h-[calc(100dvh-2rem)]"
          }`}
        >
          <button
            type="button"
            aria-label="Dismiss analytics prompt"
            title="Close without changing your choice"
            onClick={dismiss}
            className="absolute right-2 top-2 grid size-7 place-items-center rounded-lg text-[var(--ui-muted)] hover:bg-[var(--ui-raised)] hover:text-[var(--ui-text)] focus-visible:outline-2 focus-visible:outline-[var(--ui-accent)]"
          >
            <X size={15} aria-hidden="true" />
          </button>
          <h2 className="mr-7 text-sm font-semibold">Optional Google Analytics</h2>
          <p className="mt-1 text-xs leading-5 text-[var(--ui-muted)]">
            Allow Google Analytics to count visits and page views. We also use a random 30-day browser ID to count signed-out visits and Guest mode while this tab is visible. Google may use analytics cookies and processes browser, device, network, and page-activity data. We do not send your account email, wallet addresses, journal entries, or investing records. You can decline or change this choice later.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => choose("allow")}
              className="rounded-lg bg-[#0b4f8a] px-3 py-2 text-xs font-semibold text-white hover:bg-[#093f6e]"
            >
              Allow analytics
            </button>
            <button
              type="button"
              onClick={() => choose("deny")}
              className="rounded-lg border border-[var(--ui-border)] px-3 py-2 text-xs font-semibold text-[var(--ui-text)] hover:bg-[var(--ui-raised)]"
            >
              No thanks
            </button>
            <button type="button" onClick={() => setLegal("privacy")} className="self-center px-1 text-xs text-[var(--ui-accent)] underline">
              Privacy notice
            </button>
          </div>
        </aside>
      ) : dismissed || inline ? (
        target && <button ref={shortcut} type="button" onClick={reopen} className="min-h-6 text-xs text-[var(--ui-muted)] underline underline-offset-2 hover:text-[var(--ui-text)]">
          Privacy choices
        </button>
      ) : (
        <div className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] left-3 z-[139] inline-flex items-center rounded-full border border-[var(--ui-border)] bg-[var(--ui-surface)] pr-1 text-[var(--ui-muted)] shadow-sm md:bottom-3 md:left-auto md:right-3">
          <button
            ref={shortcut}
            type="button"
            onClick={reopen}
            className="rounded-full py-1.5 pl-3 pr-1 text-[11px] font-medium hover:text-[var(--ui-text)]"
            aria-label="Privacy choices: change your Google Analytics choice"
          >
            Privacy choices
          </button>
          <button type="button" onClick={dismiss} aria-label="Hide privacy shortcut" title="Move privacy choices to the footer" className="grid size-6 place-items-center rounded-full hover:bg-[var(--ui-raised)] hover:text-[var(--ui-text)]">
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );

  return (
    <>
      {consent === "allow" && window.navigator.doNotTrack !== "1" && (
        <Script
          key={GTM_CONTAINER_ID}
          src={`https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}`}
          strategy="afterInteractive"
        />
      )}
      <LegalModal kind={legal} onClose={() => setLegal(null)} onChange={setLegal} />
      {target ? createPortal(choices, target) : choices}
    </>
  );
}
