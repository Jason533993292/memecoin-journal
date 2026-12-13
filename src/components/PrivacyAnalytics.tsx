"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import LegalModal from "./LegalModal";

const CONSENT_KEY = "memecoin_journal_analytics_consent_v1";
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
const ConsentHost = createContext<((node: HTMLDivElement | null) => void) | null>(null);

export function PrivacyChoicesSlot({ className }: { className: string }) {
  const setHost = useContext(ConsentHost);
  return <div ref={setHost} className={className} />;
}

export default function PrivacyAnalytics({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return (
    <ConsentHost.Provider value={setHost}>
      {children}
      <AnalyticsControls host={host} />
    </ConsentHost.Provider>
  );
}

function AnalyticsControls({ host }: { host: HTMLDivElement | null }) {
  const pathname = usePathname();
  const configured = /^GTM-[A-Z0-9]+$/i.test(GTM_CONTAINER_ID);
  const [consent, setConsent] = useState<Consent>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [legal, setLegal] = useState<"privacy" | "terms" | null>(null);

  useEffect(() => {
    if (!configured) return;
    const timer = window.setTimeout(() => {
      let saved: string | null = null;
      try {
        saved = window.localStorage.getItem(CONSENT_KEY);
      } catch {
        // Private browsing or browser policy can disable local storage.
      }
      if (saved === "allow" || saved === "deny") {
        if (saved === "allow" && window.navigator.doNotTrack !== "1") prepareGoogleTagManager();
        setConsent(saved);
      } else {
        setOpen(true);
      }
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [configured]);

  function choose(next: Exclude<Consent, null>) {
    try {
      window.localStorage.setItem(CONSENT_KEY, next);
    } catch {
      // Honor the choice for this page even if the browser blocks persistence.
    }
    if (next === "allow" && window.navigator.doNotTrack !== "1") prepareGoogleTagManager();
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
  if (!configured || !ready || pathname !== "/") return null;

  const choices = (
    <>
      {legal !== null ? null : open ? (
        <aside
          aria-label="Optional visitor analytics choice"
          className="fixed bottom-4 right-4 z-[140] w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-surface)] p-4 text-[var(--ui-text)] shadow-2xl"
        >
          <h2 className="text-sm font-semibold">Optional Google Analytics</h2>
          <p className="mt-1 text-xs leading-5 text-[var(--ui-muted)]">
            Allow Google Analytics to count site visits and page views. Google may use analytics cookies and processes browser, device, network, and page-activity data. We do not send your account email, wallet addresses, journal entries, or investing records. You can decline or change this choice later.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => choose("allow")}
              className="rounded-lg bg-[#0b4f8a] px-3 py-2 text-xs font-semibold text-white hover:bg-[#093f6e]"
            >
              Allow Google Analytics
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
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-3 right-3 z-[139] rounded-full border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--ui-muted)] shadow-sm hover:text-[var(--ui-text)]"
          aria-label="Privacy choices: change your Google Analytics choice"
        >
          Privacy choices
        </button>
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
      {host ? createPortal(choices, host) : choices}
    </>
  );
}
