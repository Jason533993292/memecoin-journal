import type { User } from "./firebase";
import { toTradeRow } from "./journalBackend";
import { walletTrade, type WalletContext } from "./walletJournal";
import type { WalletPosition } from "./walletPositions";
import { publishTradeSync } from "./tradeSync";

export class WalletRequestError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function authenticatedFetch(user: User, url: string, init?: RequestInit) {
  const token = await user.getIdToken().catch(() => {
    throw new WalletRequestError(
      "We couldn’t verify your session. Check your connection or sign in again.",
      401,
    );
  });
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(url === "/api/wallet-sync" ? 65_000 : 20_000),
  }).catch((error: unknown) => {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    throw new WalletRequestError(
      timeout
        ? "The wallet service took too long to reply. Refresh Wallets to check the latest activity before retrying."
        : "We couldn’t reach the journal. Check your connection, then refresh Wallets and try again.",
      timeout ? 504 : 0,
    );
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new WalletRequestError(
      typeof payload?.error === "string"
        ? payload.error
        : "The wallet service didn’t respond as expected. Check your inbox in Wallets and retry shortly.",
      response.status,
    );
  }
  return payload;
}

export async function saveWalletTrade(
  user: User,
  position: WalletPosition,
  solPrice: number,
  context?: WalletContext,
) {
  const row = toTradeRow(user.uid, position.eventIds[0], walletTrade(position, solPrice, context));
  // The same server transaction locks the receipts and writes the trade for
  // both paths. A timeout is never proof of a save.
  const saved = await authenticatedFetch(user, "/api/wallet-events", {
    method: "POST",
    body: JSON.stringify({ ids: position.eventIds, row }),
  });
  if (typeof saved.id !== "string" || !saved.id)
    throw new WalletRequestError(
      "Check Trades before retrying. The server didn’t confirm the saved trade.",
      502,
    );
  publishTradeSync({ type: "saved", tradeId: saved.id, sentAt: Date.now() });
  return saved.id as string;
}
