"use client";
import { useEffect } from "react";

const consent = "mj_guest_metrics_v1";
const key = "mj_visitor_v1";

export function setVisitConsent(allowed: boolean) {
  try {
    if (allowed) localStorage.setItem(consent, "allow");
    else {
      localStorage.removeItem(consent);
      localStorage.removeItem(key);
    }
  } catch { return; }
  window.dispatchEvent(new Event(consent));
}

export function useGuestVisit(guest: boolean) {
  useEffect(() => {
    if (navigator.doNotTrack === "1" || navigator.webdriver ||
        (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
    const controller = new AbortController();
    function visit() {
      if (document.visibilityState !== "visible") return;
      try {
        if (localStorage.getItem(consent) !== "allow") return;
        const now = Date.now();
        const saved = localStorage.getItem(key);
        const previous = saved && JSON.parse(saved);
        const valid = previous && previous.expires > now;
        if (valid && now - previous.sent < 110000 && (!guest || previous.guest)) return;
        const id = valid ? previous.id : crypto.randomUUID();
        const expires = valid ? previous.expires : now + 30 * 86400000;
        localStorage.setItem(key, JSON.stringify({ id, sent: now, expires, guest }));
        void fetch("/api/guest-visit", {
          method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
          signal: controller.signal,
          headers: { "X-Visit-Consent": "allow", "X-Visit-Id": id, "X-Visit-Mode": guest ? "guest" : "public" },
        }).catch(() => undefined);
      } catch { /* Storage unavailable. Skip optional reporting. */ }
    }
    const timer = window.setTimeout(visit, 250);
    const interval = window.setInterval(visit, 120000);
    document.addEventListener("visibilitychange", visit);
    window.addEventListener(consent, visit);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", visit);
      window.removeEventListener(consent, visit);
    };
  }, [guest]);
}
