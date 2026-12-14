import type { FeedbackCategory } from "./feedback";

// Only UI destinations belong here. Never use a URL or replay an operation.
export const features = {
  "daily-journal": { name: "Daily Journal", purpose: "keep your notes and link them to trades", tab: "daily-journal", guest: true },
  wallets: { name: "Wallets", purpose: "manage real wallets and review activity", tab: "wallets", guest: true },
  research: { name: "Coin Research & Thesis", purpose: "save your research and investment theses", tab: "research", guest: true },
  "ai-coach": { name: "AI Trader Coach", purpose: "use AI Trader Coach", tab: "ai-coach", guest: false },
  "add-wallet": { name: "Add a wallet", purpose: "add a trading wallet to your journal", tab: "wallets", guest: false },
  "wallet-sync": { name: "Wallet sync", purpose: "link a wallet and review its activity", tab: "wallets", guest: false },
  trade: { name: "New trade", purpose: "save a trade to your journal", tab: "journal", guest: true },
  rules: { name: "Trading rules", purpose: "edit your trading rules", tab: "dashboard", guest: false },
  goals: { name: "Trading goals", purpose: "edit your trading goals", tab: "dashboard", guest: false },
  feedback: { name: "Feedback", purpose: "send feedback and track replies", tab: "dashboard", guest: false },
  tour: { name: "Guided tour", purpose: "start the guided tour", tab: "dashboard", guest: true },
} as const;

export type Feature = keyof typeof features;
export type FeedbackDraft = { category: FeedbackCategory; message: string };
export type SignInIntent = { feature: Feature; feedback?: FeedbackDraft };

const REDIRECT_KEY = "memecoin_journal_sign_in_return_v1";
const MAX_AGE = 15 * 60 * 1000;
let pending: SignInIntent | null = null;

export function setSignInIntent(next: SignInIntent | null) {
  pending = next;
  try {
    window.sessionStorage.removeItem(REDIRECT_KEY);
  } catch {
    // Same-page sign-in also works without storage.
  }
}

// Only Google redirect leaves the page. A guest's draft stays in memory.
export function rememberRedirect() {
  if (!pending) return;
  try {
    window.sessionStorage.setItem(REDIRECT_KEY, JSON.stringify({ feature: pending.feature, at: Date.now() }));
  } catch {
    // Sign-in can still continue without a saved destination.
  }
}

export function readSignInIntent(): SignInIntent | null {
  if (typeof window === "undefined") return null;
  if (pending) return pending;
  try {
    const saved = window.sessionStorage.getItem(REDIRECT_KEY);
    if (!saved) return null;
    const { feature, at } = JSON.parse(saved);
    if (typeof feature !== "string" || !Object.hasOwn(features, feature) || !Number.isFinite(at)) return null;
    const age = Date.now() - at;
    return age >= 0 && age < MAX_AGE ? { feature: feature as Feature } : null;
  } catch {
    return null;
  }
}
