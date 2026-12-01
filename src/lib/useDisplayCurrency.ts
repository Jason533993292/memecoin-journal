"use client";

import { useAuth } from "../context/AuthContext";
import { useLocalStorageValue, writeLocalStorageValue } from "./useLocalStorage";

export function useDisplayCurrency() {
  const { user } = useAuth();
  // Reuse the existing account preference so calendar selections carry forward.
  const key = user ? `memecoin_journal_${user.uid}_calendar_currency` : "calendar_currency";
  const stored = useLocalStorageValue(key);
  const currency: "SOL" | "USD" = stored === "USD" ? "USD" : "SOL";
  const setCurrency = (next: "SOL" | "USD") => writeLocalStorageValue(key, next);
  return [currency, setCurrency] as const;
}
