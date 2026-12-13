"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { FocusScope } from "react-aria";
import { PrivacyChoicesSlot } from "./PrivacyAnalytics";
import styles from "./EntryDialog.module.css";

type Props = {
  kind: "welcome" | "auth";
  onClose?: () => void;
  children: ReactNode;
};

export default function EntryDialog({ kind, onClose, children }: Props) {
  const panel = useRef<HTMLElement>(null);
  const welcome = kind === "welcome";

  useEffect(() => {
    if (!welcome || !panel.current) return;
    panel.current.dataset.accessChoiceHydrated = "true";
    panel.current.focus({ preventScroll: true });
  }, [welcome]);

  // A second Escape can arrive before focus returns from the legal panel.
  useEffect(() => {
    if (!onClose) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.repeat) return;
      event.preventDefault();
      onClose?.();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <FocusScope contain restoreFocus autoFocus={!welcome}>
      <div className={styles.backdrop} onClick={(event) => {
        if (welcome && event.target === event.currentTarget) onClose?.();
      }}>
        <section
          ref={panel}
          role="dialog"
          aria-modal="true"
          tabIndex={-1}
          aria-labelledby={welcome ? "access-choice-title" : "auth-modal-title"}
          aria-describedby={welcome ? "access-description" : undefined}
          className={styles.stack}
        >
          {children}
          <PrivacyChoicesSlot className={styles.privacy} />
        </section>
      </div>
    </FocusScope>
  );
}
