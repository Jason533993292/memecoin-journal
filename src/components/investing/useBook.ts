import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@/lib/firebase";
import { fetchWithTimeout } from "@/lib/fetchWithTimeout";
import { parseInvestingBook, type InvestingBook } from "@/lib/investing";

type Snapshot = { book: InvestingBook; version: string | null; usedBytes: number };
class Conflict extends Error {}
class AccessLost extends Error {}

async function request(user: User, body?: string, signal?: AbortSignal) {
  const token = await user.getIdToken();
  const response = await fetchWithTimeout(
    "/api/investing",
    {
      method: body ? "PUT" : "GET",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      cache: "no-store",
      body,
      signal,
    },
    15_000,
  );
  const data = await response.json();
  if (response.status === 409) throw new Conflict(data.error);
  if ([401, 403, 404].includes(response.status))
    throw new AccessLost("This private preview is unavailable for this account. Sign in again.");
  if (!response.ok) throw new Error(data.error || "Could not reach your investing records.");
  if (typeof data.version !== "string" && (body || data.version !== null))
    throw new Error("Invalid save confirmation. Reload to check your records.");
  return data;
}

export function useBook(user: User) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(true);
  const [revoked, setRevoked] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState<InvestingBook | null>(null);
  const [notice, setNotice] = useState("");
  const writing = useRef(false);
  const clearPrivateState = useCallback(() => {
    setSnapshot(null);
    setConflict(null);
    setRevoked(true);
  }, []);

  const load = useCallback(
    (signal?: AbortSignal) =>
      request(user, undefined, signal)
        .then((data) => {
          if (signal?.aborted) return false;
          setSnapshot({
            book: parseInvestingBook(data.book),
            version: data.version,
            usedBytes: data.usedBytes ?? 0,
          });
          setConflict(null);
          return true;
        })
        .catch((reason: unknown) => {
          if (signal?.aborted) return false;
          if (reason instanceof AccessLost) clearPrivateState();
          setError(
            reason instanceof TypeError
              ? "Unable to connect. Check your connection and retry."
              : reason instanceof Error
                ? reason.message
                : "Could not load records.",
          );
          return false;
        })
        .finally(() => {
          if (!signal?.aborted) setBusy(false);
        }),
    [user, clearPrivateState],
  );

  function reload() {
    setBusy(true);
    setError("");
    return load();
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 3000);
    return () => clearTimeout(timeout);
  }, [notice]);

  async function save(next: InvestingBook, message = "Saved") {
    if (!snapshot || busy || writing.current || conflict) return false;
    writing.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const book = parseInvestingBook(next);
      const data = await request(user, JSON.stringify({ schema: 2, book, version: snapshot.version }));
      setSnapshot({ book, version: data.version, usedBytes: data.usedBytes ?? 0 });
      setNotice(message);
      return true;
    } catch (reason) {
      if (reason instanceof AccessLost) clearPrivateState();
      if (reason instanceof Conflict) setConflict(next);
      setError(
        reason instanceof TypeError || reason instanceof DOMException || reason instanceof SyntaxError
          ? "Could not confirm this save. Reload to check before trying again."
          : reason instanceof Error
            ? reason.message
            : "Could not save.",
      );
      return false;
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  return { snapshot, busy, revoked, error, setError, conflict, notice, reload, save };
}
