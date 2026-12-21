import type { Trade } from "./types";
import { getTradeCreateValidationError, tradeResult } from "./tradeInput";
import {
  buildWalletPositions,
  walletNetSol,
  type WalletEventLike,
  type WalletPosition,
} from "./walletPositions";

// A single receipt that fails local validation must not block other tokens.
export class WalletReviewRequired extends Error {}

export type WalletContext = {
  reason: string;
  setup: string;
  confidence: string;
  entryCap: string;
  exitCap: string;
};

// The user can review estimated amounts manually. Automation requires measured
// quotes, contiguous balances, a complete exit and no unexplained SOL payments.
export function manualReviewReason(position: WalletPosition) {
  if (
    position.status !== "closed" ||
    position.incompleteHistory ||
    position.historyReason ||
    position.lastBalance !== 0 ||
    !position.exitAt ||
    !Number.isFinite(position.entryAt) ||
    position.exitAt < position.entryAt ||
    position.boughtSol <= 0 ||
    position.soldSol <= 0 ||
    position.eventIds.length > 100 ||
    position.fills.length < 2 ||
    !Number.isFinite(position.tokensBought) ||
    !Number.isFinite(position.tokensSold) ||
    Math.abs(position.tokensBought - position.tokensSold) >
      Number.EPSILON * position.fills.length * Math.max(position.tokensBought, position.tokensSold)
  )
    return "Check the complete buy and sell history first.";
  if (position.unknownOutgoing.length) return "Check the unrecognized SOL payments before saving.";
  if (!position.measuredQuotes) return "Check the estimated amounts against both receipts before saving.";
  if (position.eventIds.length !== position.signatures.length)
    return "Review the multiple fills on this receipt.";
  return null;
}

export function autoLogCandidates(events: WalletEventLike[], linkId: string, saved: ReadonlySet<string>) {
  const relevant = events.filter((event) => event.wallet_link_id === linkId);
  const pending = new Set(
    relevant
      .filter(
        (event) =>
          event.status === "needs_review" &&
          event.signature &&
          Number.isFinite(event.raw?.balanceBefore) &&
          Number.isFinite(event.raw?.balanceAfter) &&
          Number.isFinite(event.token_change) &&
          Number.isFinite(event.sol_change) &&
          Number.isFinite(Date.parse(event.block_time)),
      )
      .map((event) => event.id),
  );
  const result = [];
  const seen = new Set(saved);
  // Preserve dismissed buys and non-swap movements while reconstructing the ledger.
  for (const position of buildWalletPositions(relevant, saved)) {
    if (
      manualReviewReason(position) ||
      position.dismissed ||
      !position.eventIds.every((id) => pending.has(id)) ||
      position.signatures.some((signature) => seen.has(signature))
    )
      continue;
    result.push(position);
    for (const signature of position.signatures) seen.add(signature);
  }
  return result;
}

export function walletTrade(reviewing: WalletPosition, solPrice: number, context?: WalletContext) {
  if (!Number.isFinite(solPrice) || solPrice <= 0)
    throw new Error(
      "The current SOL price is unavailable. Your receipts are still in the inbox. Try again when the price returns.",
    );
  if (reviewing.status !== "closed" || !reviewing.exitAt || reviewing.incompleteHistory) {
    throw new Error("Wait for a complete entry and exit before saving this position.");
  }
  if (!context) {
    const reason = manualReviewReason(reviewing);
    if (reason) throw new Error(reason);
  }
  const entryCap =
    context?.entryCap ??
    String(reviewing.entrySampleAt && reviewing.entryMarketCapUsd ? reviewing.entryMarketCapUsd : "");
  const exitCap =
    context?.exitCap ??
    String(reviewing.exitSampleAt && reviewing.exitMarketCapUsd ? reviewing.exitMarketCapUsd : "");
  const pnl = walletNetSol(reviewing);
  const provenance = [
    ["Entry", entryCap, reviewing.entryMarketCapUsd, reviewing.entrySampleAt],
    ["Exit", exitCap, reviewing.exitMarketCapUsd, reviewing.exitSampleAt],
  ] as const;
  const pricingNotes = provenance
    .filter(([, value]) => value.trim())
    .map(
      ([label, value, estimate, sampled]) =>
        label +
        " market cap: " +
        (sampled && Number(value) === estimate
          ? "CoinGecko estimate sampled " + new Date(sampled).toISOString()
          : "reviewed value"),
    );
  const trade: Omit<Trade, "id"> = {
    createdAt: Date.now(),
    date: reviewing.entryAt,
    tradeMode: "real",
    isPaper: false,
    pnlUsd: pnl * solPrice,
    solUsdRate: solPrice,
    solUsdRateSource: "imported",
    boughtUsd: reviewing.boughtSol * solPrice,
    soldUsd: reviewing.soldSol * solPrice,
    mistakes: [],
    goodTags: [],
    ca: reviewing.mint,
    name: reviewing.tokenName,
    symbol: reviewing.tokenSymbol,
    entryMarketCapUsd: entryCap.trim() ? Number(entryCap) : undefined,
    exitMarketCapUsd: exitCap.trim() ? Number(exitCap) : undefined,
    wallet: reviewing.walletLabel,
    setupType: context?.setup.trim() || "Unclassified",
    confidenceAtEntry: context ? Math.max(0, Math.min(100, Number(context.confidence) || 0)) : undefined,
    boughtSol: reviewing.boughtSol,
    soldSol: reviewing.soldSol,
    pnlSol: pnl,
    feesSol: reviewing.feesSol,
    result: tradeResult(pnl),
    entryTime: new Date(reviewing.entryAt).toISOString(),
    exitTime: reviewing.exitAt ? new Date(reviewing.exitAt).toISOString() : undefined,
    tradedAt: reviewing.entryAt,
    durationMinutes: Math.round((reviewing.exitAt - reviewing.entryAt) / 60_000),
    fills: reviewing.fills,
    notes:
      `${context ? "Reason for entry: " + context.reason.trim() : "Auto-logged from wallet receipts. Reason and setup not supplied."}\nUSD amounts use the SOL price at import.
${reviewing.measuredQuotes ? "Swap amounts measured from receipts." : "Execution amounts estimated from wallet balances."}
Network fees: ${(reviewing.feesSol - reviewing.tipsSol).toFixed(9)} SOL. Identified tips: ${reviewing.tipsSol.toFixed(9)} SOL.
Account rent detected: ${(reviewing.rentPaid / 1e9).toFixed(9)} SOL paid, ${(reviewing.rentReturned / 1e9).toFixed(9)} SOL returned.
${reviewing.unknownOutgoing.length ? "Review payments of unknown purpose: " + reviewing.unknownOutgoing.map((item) => item.lamports / 1e9 + " SOL to " + item.destination).join(", ") : ""}
${pricingNotes.join("\n")}`.trim(),
    walletSource: reviewing.source,
    walletSourceSignatures: reviewing.signatures,
    walletEventIds: reviewing.eventIds,
  };

  const issue = getTradeCreateValidationError(trade);
  if (issue) throw new WalletReviewRequired(issue);
  return trade;
}
