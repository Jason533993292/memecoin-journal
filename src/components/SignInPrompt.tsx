"use client";

import { useLayoutEffect, useRef } from "react";
import { LockKeyhole } from "lucide-react";
import { features, type Feature } from "@/lib/signInIntent";
import styles from "./SignInPrompt.module.css";

type Props = {
  feature: Feature;
  anchor: HTMLElement | null;
  onCancel: () => void;
  onSignIn: () => void;
  onGuest: () => void;
};

function place(dialog: HTMLDialogElement, anchor: HTMLElement | null) {
  const { innerWidth: width, innerHeight: height } = window;
  const { offsetWidth: w, offsetHeight: h } = dialog;
  const margin = 12;
  let x = (width - w) / 2;
  let y = (height - h) / 2;
  if (anchor?.isConnected && anchor.getClientRects().length) {
    const box = anchor.getBoundingClientRect();
    if (box.right + w + 2 * margin <= width || box.left >= w + 2 * margin) {
      x = box.right + w + 2 * margin <= width ? box.right + margin : box.left - w - margin;
      y = box.top + (box.height - h) / 2;
    } else {
      x = box.left + (box.width - w) / 2;
      y = box.bottom + h + 2 * margin <= height ? box.bottom + margin : box.top - h - margin;
    }
  }
  dialog.style.left = Math.round(Math.max(margin, Math.min(x, width - w - margin))) + "px";
  dialog.style.top = Math.round(Math.max(margin, Math.min(y, height - h - margin))) + "px";
}

export default function SignInPrompt({ feature, anchor, onCancel, onSignIn, onGuest }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { name, purpose, guest } = features[feature];
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    // A native modal keeps the workspace inert, including the floating controls.
    dialog.showModal();
    const position = () => place(dialog, anchor);
    position();
    const resize = new ResizeObserver(position);
    resize.observe(dialog);
    window.addEventListener("resize", position);
    const shake = anchor?.isConnected && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? anchor.animate([0, -3, 3, -2, 1, 0].map(x => ({ translate: x + "px 0" })), {
          duration: 250, easing: "ease-out", id: "sign-in-nudge",
        })
      : null;
    return () => {
      shake?.cancel();
      resize.disconnect();
      window.removeEventListener("resize", position);
      dialog.close();
      if (anchor?.isConnected) anchor.focus({ preventScroll: true });
    };
  }, [anchor]);

  return (
    <dialog
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby="access-prompt-title"
      aria-describedby="access-prompt-body"
      className={styles.prompt}
      onCancel={event => { event.preventDefault(); onCancel(); }}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
      onClick={event => { if (event.target === event.currentTarget) onCancel(); }}
    >
      <div className={styles.content}>
        <div className={styles.title}>
          <span><LockKeyhole size={16} aria-hidden="true" /></span>
          <h2 id="access-prompt-title">{guest ? name : "Sign-in required"}</h2>
        </div>
        <p id="access-prompt-body">
          Sign in to {purpose}.
          {guest && (feature === "wallets"
            ? " You can try paper balances as a guest."
            : " Guest mode is temporary. Refreshing or closing this tab clears guest work.")}
        </p>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={onSignIn}>Sign in</button>
          <button type="button" className={styles.cancel} onClick={onCancel}>Never mind</button>
        </div>
        {guest && <button type="button" className={styles.guest} onClick={onGuest}>Guest mode</button>}
      </div>
    </dialog>
  );
}
