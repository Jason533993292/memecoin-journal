import type { TradeFill } from "./types";

export type WalletEventLike = {
  id: string;
  wallet_link_id: string;
  signature: string;
  event_index: number;
  block_time: string;
  mint: string;
  direction: "buy" | "sell" | "transfer" | "unknown";
  sol_change: number;
  token_change: number;
  fee_sol: number;
  status: string;
  source: "rpc" | "webhook";
  raw?: { reason?: string; measuredQuote?: boolean; rentPaid?: number; rentReturned?: number; tipSol?: number; unknownOutgoing?: { destination: string; lamports: number }[]; balanceBefore?: number; balanceAfter?: number; slot?: number; marketCapSampleAt?: number; executionMarketCapUsd?: number; token?: { name?: string; symbol?: string; marketCapUsd?: number | null } };
  wallet_links?: { label?: string; address?: string } | null;
};

/**
 * open        bought, nothing sold yet
 * partial     some of the tokens were sold, a meaningful amount is still held
 * closed      a verified sale leaves a zero balance
 * exit_only   unsupported movements or missing history prevent a reliable result
 */
export type PositionStatus = "open" | "partial" | "closed" | "exit_only";

export type WalletPosition = {
  key: string;
  walletLinkId: string;
  walletLabel: string;
  mint: string;
  tokenName: string;
  tokenSymbol: string;
  entryMarketCapUsd?: number;
  exitMarketCapUsd?: number;
  entrySampleAt?: number;
  exitSampleAt?: number;
  currentMarketCapUsd: number | null;
  eventIds: string[];
  signatures: string[];
  boughtSol: number;
  soldSol: number;
  tokensBought: number;
  tokensSold: number;
  remainingTokens: number;
  incompleteHistory: boolean;
  historyReason?: "transfer_in" | "transfer_out" | "unsupported";
  lastBalance?: number;
  feesSol: number;
  measuredQuotes: boolean;
  tipsSol: number;
  rentPaid: number;
  rentReturned: number;
  unknownOutgoing: { destination: string; lamports: number; signature: string }[];
  entryAt: number;
  exitAt?: number;
  source: "sync" | "webhook";
  fills: TradeFill[];
  status: PositionStatus;
  /** Every event in this position was dismissed. New activity reopens it automatically. */
  dismissed: boolean;
};

export function walletHistoryWarning(position: WalletPosition) {
  switch (position.historyReason) {
    case "transfer_in":
      return { title: "Transferred-in tokens", detail: "An incoming transfer supplied tokens used in this position. The transfer receipt does not show their original purchase cost, so realized profit is unavailable." };
    case "transfer_out":
      return { title: "Transferred-out tokens", detail: "Tokens left this wallet in a transfer. A transfer does not establish a sale price, so this position cannot be logged as a completed trade." };
    case "unsupported":
      return { title: "Unsupported wallet activity", detail: "A transaction changed this token balance outside the recognized buys and sells. Unsupported swaps or other balance movements can leave the trade amounts incomplete." };
    default:
      return { title: "Incomplete entry history", detail: "The available receipts do not establish the purchase cost. If you have the original buy and sell signatures, import them from Advanced." };
  }
}

/** Receipts are denominated in whole lamports. Sum costs only once, including tips. */
export function walletNetSol(position: Pick<WalletPosition, "boughtSol" | "soldSol" | "feesSol">) {
  const lamports = (sol: number) => Math.round(sol * 1e9);
  return (lamports(position.soldSol) - lamports(position.boughtSol) - lamports(position.feesSol)) / 1e9;
}

function isClosed(position: WalletPosition) {
  return position.tokensSold > 0 && position.lastBalance === 0;
}

function finalize(position: WalletPosition, statuses: string[]): WalletPosition {
  const remaining = position.lastBalance ?? Math.max(0, position.tokensBought - position.tokensSold);
  const status: PositionStatus = position.incompleteHistory || position.tokensBought <= 0 ? "exit_only" : position.tokensSold <= 0 ? "open" : isClosed(position) ? "closed" : "partial";
  return { ...position, remainingTokens: remaining, status, dismissed: statuses.length > 0 && statuses.every((value) => value === "ignored") };
}

/** Multiple signatures can share a slot. Their text order is unrelated to execution order. */
function orderWalletReceipts(events: WalletEventLike[]) {
  const bySlot = new Map<string, WalletEventLike[]>();
  for (const event of events) {
    const key = JSON.stringify([event.wallet_link_id, event.mint, event.raw?.slot || event.block_time]);
    const bucket = bySlot.get(key);
    if (bucket) bucket.push(event);
    else bySlot.set(key, [event]);
  }
  const balances = new Map<string, number>();
  const ordered: WalletEventLike[] = [];
  for (const bucket of bySlot.values()) {
    const key = bucket[0].wallet_link_id + ":" + bucket[0].mint;
    let balance = balances.get(key);
    while (bucket.length) {
      let index = 0;
      if (bucket.length > 1) {
        let starts = bucket.filter(event => event.raw?.balanceBefore === (balance ?? 0));
        if (!starts.length) {
          starts = bucket.filter(event => !bucket.some(other => other !== event && other.raw?.balanceAfter === event.raw?.balanceBefore));
        }
        if (starts.length !== 1) {
          // The ordering is ambiguous. Missing opening balances block these imports.
          ordered.push(...bucket.map(event => ({ ...event, raw: { ...event.raw, balanceBefore: undefined } })));
          balances.delete(key);
          break;
        }
        index = bucket.indexOf(starts[0]);
      }
      const [next] = bucket.splice(index, 1);
      ordered.push(next);
      balance = next.raw?.balanceAfter;
      if (balance === undefined) balances.delete(key);
      else balances.set(key, balance);
    }
  }
  return ordered;
}

/**
 * Builds positions from every wallet event that is not yet in the journal.
 *
 * Dismissed events stay in the calculation. Hiding them only hides the finished position, so a
 * later sell still sees the original buy. When the token is bought again after a position closed,
 * a new round trip starts instead of merging two separate trades together.
 */
export function buildWalletPositions(events: WalletEventLike[], journaledSignatures: ReadonlySet<string> = new Set()): WalletPosition[] {
  // Match the database event identity even if two overlapping pages are replayed.
  const seen = new Set<string>();
  const ordered = events
    .filter(event => {
      if (!event.mint || event.status === "imported" || journaledSignatures.has(event.signature)) return false;
      const key = JSON.stringify([event.wallet_link_id, event.signature, event.event_index]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => Date.parse(a.block_time) - Date.parse(b.block_time) || (a.raw?.slot ?? 0) - (b.raw?.slot ?? 0) || a.event_index - b.event_index || a.signature.localeCompare(b.signature));

  const finished: WalletPosition[] = [];
  const active = new Map<string, { position: WalletPosition; statuses: string[] }>();

  const intervening = new Map<string, WalletEventLike[]>();
  for (const event of orderWalletReceipts(ordered)) {
    const groupKey = `${event.wallet_link_id}:${event.mint}`;
    if (event.direction === "transfer" || event.direction === "unknown") {
      const current = active.get(groupKey)?.position;
      // A balance can drop to zero without a sale, or leave and return between
      // fills. Neither proves a completed trade, even if the next balance matches.
      if (current && !isClosed(current) && event.token_change !== 0) {
        current.incompleteHistory = true;
        if (event.direction === "unknown") current.historyReason = "unsupported";
        else if (current.historyReason !== "unsupported" && event.token_change < 0) current.historyReason = "transfer_out";
        else current.historyReason ??= "transfer_in";
        current.lastBalance = event.raw?.balanceAfter;
      }
      const movements = intervening.get(groupKey) ?? [];
      movements.push(event);
      intervening.set(groupKey, movements);
      continue;
    }
    const movements = intervening.get(groupKey) ?? [];
    intervening.delete(groupKey);
    const time = Date.parse(event.block_time);
    const fee = Number(event.fee_sol) || 0;
    const solChange = Number(event.sol_change) || 0;
    const tokenChange = Number(event.token_change) || 0;
    let entry = active.get(groupKey);

    // A later sell of transferred-in tokens cannot be part of a prior round trip.
    if (entry && (isClosed(entry.position) || (event.direction === "buy" &&
        (entry.position.tokensBought === 0 || event.raw?.balanceBefore === 0)))) {
      if (!isClosed(entry.position) && entry.position.lastBalance !== 0) entry.position.incompleteHistory = true;
      finished.push(finalize(entry.position, entry.statuses));
      active.delete(groupKey);
      entry = undefined;
    }

    if (!entry) {
      const token = event.raw?.token;
      entry = {
        statuses: [],
        position: {
          key: `${groupKey}:${event.id}`,
          walletLinkId: event.wallet_link_id,
          walletLabel: event.wallet_links?.label || "Linked wallet",
          mint: event.mint,
          tokenName: token?.name || "Solana token",
          tokenSymbol: token?.symbol || event.mint.slice(0, 5),
          currentMarketCapUsd: typeof token?.marketCapUsd === "number" ? token.marketCapUsd : null,
          eventIds: [], signatures: [], boughtSol: 0, soldSol: 0, tokensBought: 0, tokensSold: 0, remainingTokens: 0, incompleteHistory: false, feesSol: 0, measuredQuotes: true, tipsSol: 0, rentPaid: 0, rentReturned: 0, unknownOutgoing: [],
          entryAt: time, source: event.source === "webhook" ? "webhook" : "sync", fills: [], status: "open", dismissed: false,
        },
      };
      active.set(groupKey, entry);
    }

    const { position } = entry;
    const previousBalance = position.lastBalance ?? 0;
    if (event.raw?.balanceBefore !== previousBalance || typeof event.raw?.balanceAfter !== "number") {
      position.incompleteHistory = true;
      // Attribute a gap only when the intervening receipts connect both known balances.
      let balance: number | undefined = previousBalance;
      for (const movement of movements) {
        if (typeof balance !== "number" || movement.raw?.balanceBefore !== balance) {
          balance = undefined;
          break;
        }
        balance = movement.raw?.balanceAfter;
      }
      if (movements.length && typeof balance === "number" && balance === event.raw?.balanceBefore && balance !== previousBalance) {
        if (movements.some(m => m.direction === "unknown")) position.historyReason = "unsupported";
        else if (!position.historyReason && movements.every(m => m.token_change > 0)) position.historyReason = "transfer_in";
      }
    }
    position.lastBalance = event.raw?.balanceAfter;
    const gross = Math.round(solChange * 1e9) + Math.round(fee * 1e9);
    const quoteAmount = (event.direction === "buy" ? -gross : gross) / 1e9;
    const { balanceBefore, balanceAfter } = event.raw ?? {};
    if (typeof balanceBefore === "number" && typeof balanceAfter === "number" &&
        (balanceBefore < 0 || balanceAfter < 0 || !Number.isFinite(balanceAfter) ||
        Math.abs(balanceAfter - balanceBefore - tokenChange) >
          4 * Number.EPSILON * Math.max(balanceBefore, balanceAfter, Math.abs(tokenChange)))) {
      position.incompleteHistory = true;
    }
    if (quoteAmount <= 0 || !Number.isSafeInteger(gross) || fee < 0 || !Number.isFinite(event.fee_sol) ||
        (event.direction === "buy" ? tokenChange <= 0 : tokenChange >= 0)) {
      position.incompleteHistory = true;
      position.historyReason = "unsupported";
    }
    const fillId = event.id;
    if (event.direction === "buy") {
      if (!position.tokensBought) {
        position.entryMarketCapUsd = event.raw?.executionMarketCapUsd;
        position.entrySampleAt = event.raw?.marketCapSampleAt;
      }
      position.boughtSol += quoteAmount;
      position.tokensBought += Math.max(0, tokenChange);
      position.entryAt = Math.min(position.entryAt, time);
      position.fills.push({ id: fillId, side: "entry", quoteAmount, feeSol: fee, executedAt: time });
    } else {
      position.exitSampleAt = event.raw?.marketCapSampleAt;
      position.exitMarketCapUsd = event.raw?.executionMarketCapUsd;
      position.soldSol += quoteAmount;
      position.tokensSold += Math.max(0, -tokenChange);
      position.exitAt = Math.max(position.exitAt || 0, time);
      position.fills.push({ id: fillId, side: "exit", quoteAmount, feeSol: fee, executedAt: time });
    }
    position.feesSol += fee;
    position.measuredQuotes &&= event.raw?.measuredQuote === true;
    position.tipsSol += event.raw?.tipSol ?? 0;
    position.rentPaid += event.raw?.rentPaid ?? 0;
    position.rentReturned += event.raw?.rentReturned ?? 0;
    for (const transfer of event.raw?.unknownOutgoing ?? []) {
      position.unknownOutgoing.push({ ...transfer, signature: event.signature });
    }
    position.eventIds.push(event.id);
    if (!position.signatures.includes(event.signature)) position.signatures.push(event.signature);
    if (event.source === "webhook") position.source = "webhook";
    entry.statuses.push(event.status);
  }

  for (const entry of active.values()) finished.push(finalize(entry.position, entry.statuses));
  return finished.sort((a, b) => (b.exitAt || b.entryAt) - (a.exitAt || a.entryAt));
}
