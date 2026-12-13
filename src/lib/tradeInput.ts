import type { TradeFill } from "./types";

const SOLANA_ADDRESS_PATTERN = /[1-9A-HJ-NP-Za-km-z]{32,44}/;
const NUMBER_PATTERN = /(?<![A-Za-z])[0-9]+(?:\.[0-9]+)?/g;

export interface QuickTradePasteResult {
  contractAddress?: string;
  bought?: string;
  sold?: string;
}

export interface TradeAmountInput {
  boughtSol: string;
  soldSol: string;
  pnlSol: string;
  boughtUsd: string;
  soldUsd: string;
  pnlUsd: string;
  solPrice: number;
}

export interface TradeAmountResult {
  boughtSol: number;
  soldSol: number;
  pnlSol: number;
  boughtUsd: number;
  soldUsd: number;
  pnlUsd: number;
}

export const QUOTE_CURRENCIES = ["SOL", "USD", "USDC", "USDT", "ETH", "BTC", "EUR", "GBP", "OTHER"] as const;
export const TRADING_VENUES = ["Robinhood", "Coinbase", "Binance", "Kraken", "Phantom", "Jupiter", "Raydium", "Other"] as const;

export function defaultQuoteUsdRate(currency: (typeof QUOTE_CURRENCIES)[number], solPrice: number): number {
  if (currency === "SOL") return solPrice > 0 ? solPrice : 0;
  if (["USD", "USDC", "USDT"].includes(currency)) return 1;
  return 0;
}

export function quoteAmountsToBase(input: {
  bought: number; sold: number; pnl: number; quoteUsdRate: number; solPrice: number;
}) {
  if (!Number.isFinite(input.quoteUsdRate) || input.quoteUsdRate <= 0 || !Number.isFinite(input.solPrice) || input.solPrice <= 0) {
    throw new RangeError("Enter a valid USD conversion rate and make sure the SOL price is available.");
  }
  const boughtUsd = input.bought * input.quoteUsdRate;
  const soldUsd = input.sold * input.quoteUsdRate;
  const pnlUsd = input.pnl * input.quoteUsdRate;
  const boughtSol = input.quoteUsdRate === input.solPrice ? input.bought : boughtUsd / input.solPrice;
  const soldSol = input.quoteUsdRate === input.solPrice ? input.sold : soldUsd / input.solPrice;
  const pnlSol = input.quoteUsdRate === input.solPrice ? input.pnl : pnlUsd / input.solPrice;
  const values = [input.bought, input.sold, input.pnl, boughtUsd, soldUsd, pnlUsd, boughtSol, soldSol, pnlSol];
  if (values.some((value) => !Number.isFinite(value)) || input.bought < 0 || input.sold < 0) {
    throw new RangeError("Trade amounts must be valid finite values; bought and sold cannot be negative.");
  }
  return {
    boughtSol,
    soldSol,
    pnlSol,
    boughtUsd,
    soldUsd,
    pnlUsd,
  };
}


const TRADE_CREATE_FIELDS = new Set([
  "ca", "name", "symbol", "wallet", "result", "setupType", "mcap",
  "liquidity", "entryLiquidityUsd", "exitLiquidityUsd", "entryMarketCapUsd",
  "exitMarketCapUsd", "slippagePct", "dex", "executionType", "wouldTakeAgain",
  "tradeQualityScore", "price", "boughtSol", "boughtUsd", "soldSol", "soldUsd",
  "pnlSol", "pnlUsd", "mistakes", "goodTags", "isPaper", "notes", "screenshotUrl",
  "durationMinutes", "entryTime", "exitTime", "initialRiskSol", "stopPrice", "feesSol",
  "entryTimezoneOffset", "tradedAt", "solUsdRate", "solUsdRateSource", "tradeMode",
  "date", "createdAt",
  "quoteCurrency", "quoteSymbol", "boughtQuote", "soldQuote", "pnlQuote", "quoteUsdRate", "venue",
  "entryPlan", "processGrade", "confidenceAtEntry",
  "walletSource", "walletSourceSignatures", "walletEventIds", "fills",
  "playbookId", "playbookName", "playbookChecks",
]);

const OPTIONAL_NUMBER_LIMITS: Record<string, [number, number]> = {
  createdAt: [0, 10_000_000_000_000],
  boughtUsd: [0, 100_000_000_000],
  soldSol: [0, 100_000_000],
  soldUsd: [0, 100_000_000_000],
  mcap: [0, 1_000_000_000_000],
  liquidity: [0, 1_000_000_000_000],
  entryLiquidityUsd: [0, 1_000_000_000_000],
  exitLiquidityUsd: [0, 1_000_000_000_000],
  entryMarketCapUsd: [0, 1_000_000_000_000],
  exitMarketCapUsd: [0, 1_000_000_000_000],
  slippagePct: [0, 100],
  price: [0, 1_000_000_000],
  initialRiskSol: [0, 100_000_000],
  stopPrice: [0, 1_000_000_000],
  feesSol: [0, 100_000_000],
  durationMinutes: [0, 525_600],
  entryTimezoneOffset: [-840, 840],
  tradedAt: [0, 10_000_000_000_000],
  solUsdRate: [0, 1_000_000_000],
  tradeQualityScore: [0, 100],
  confidenceAtEntry: [0, 100],
  boughtQuote: [0, 1_000_000_000_000],
  soldQuote: [0, 1_000_000_000_000],
  pnlQuote: [-1_000_000_000_000, 1_000_000_000_000],
  quoteUsdRate: [0, 1_000_000_000],
};

const OPTIONAL_STRING_LIMITS: Record<string, number> = {
  notes: 4_000,
  dex: 80,
  entryTime: 80,
  exitTime: 80,
  screenshotUrl: 500_000,
  executionType: 20,
  quoteSymbol: 12,
  venue: 80,
  playbookId: 80,
  playbookName: 120,
};

function validateStringField(data: Record<string, unknown>, field: string, maxLength: number, minLength = 0): string | null {
  const value = data[field];
  if (typeof value !== "string" || value.length < minLength || value.length > maxLength) {
    return `${field} must be text${minLength ? ` with at least ${minLength} character` : ""} and no more than ${maxLength} characters.`;
  }
  return null;
}

/** Returns a user-readable reason a trade create would fail the deployed Firestore schema rules. */
export function getTradeCreateValidationError(
  value: Record<string, unknown>,
  requireCreateMetadata = true
): string | null {
  const unknownField = Object.keys(value).find((field) => !TRADE_CREATE_FIELDS.has(field));
  if (unknownField) return `Unsupported trade field: ${unknownField}. Please refresh the page and try again.`;

  for (const [field, maxLength, minLength] of [
    ["ca", 64, 0], ["name", 120, 1], ["symbol", 40, 1], ["wallet", 80, 1], ["setupType", 120, 1],
  ] as const) {
    const error = validateStringField(value, field, maxLength, minLength);
    if (error) return error;
  }

  if (!["Win", "Loss", "BE"].includes(String(value.result))) {
    return "Choose Win, Loss, or Break-Even before saving.";
  }

  for (const field of ["boughtSol", "pnlSol", "pnlUsd"] as const) {
    const amount = value[field];
    const min = field === "pnlSol" || field === "pnlUsd" ? -100_000_000_000 : 0;
    const max = field === "pnlUsd" ? 100_000_000_000 : 100_000_000;
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < min || amount > max) {
      return `${field} is outside the range Firestore accepts. Check the trade amounts.`;
    }
  }

  const mistakes = value.mistakes;
  if (!Array.isArray(mistakes) || mistakes.length > 20 || mistakes.some((tag) => typeof tag !== "string" || tag.length > 80)) {
    return "Mistake tags must be text, with no more than 20 tags of 80 characters each.";
  }
  if (value.goodTags != null && (!Array.isArray(value.goodTags) || value.goodTags.length > 20 || value.goodTags.some((tag) => typeof tag !== "string" || tag.length > 80))) {
    return "Execution tags must be text, with no more than 20 tags of 80 characters each.";
  }

  for (const [field, [min, max]] of Object.entries(OPTIONAL_NUMBER_LIMITS)) {
    const amount = value[field];
    if (amount != null && (typeof amount !== "number" || !Number.isFinite(amount) || amount < min || amount > max)) {
      return `${field} must be between ${min} and ${max}.`;
    }
  }

  for (const [field, maxLength] of Object.entries(OPTIONAL_STRING_LIMITS)) {
    const error = value[field] == null ? null : validateStringField(value, field, maxLength);
    if (error) return error;
  }
  if (value.executionType != null && !["discretionary", "momentum", "sniper", "copy", "other"].includes(String(value.executionType))) {
    return "Execution type is not a supported option.";
  }
  if (value.wouldTakeAgain != null && typeof value.wouldTakeAgain !== "boolean") return "Would-take-again must be yes or no.";
  if (value.entryPlan != null && (typeof value.entryPlan !== "string" || value.entryPlan.length > 2200)) return "Invalid entry plan.";
  if (value.processGrade != null && !["A", "B", "C", "D"].includes(String(value.processGrade))) return "Process grade must be A, B, C, or D.";
  if (value.isPaper != null && typeof value.isPaper !== "boolean") return "Paper-trade status must be yes or no.";
  if (value.solUsdRateSource != null && !["user", "live-at-entry", "imported", "unknown"].includes(String(value.solUsdRateSource))) {
    return "SOL price source is not a supported option.";
  }
  if (value.tradeMode != null && !["real", "paper"].includes(String(value.tradeMode))) return "Trade mode is not a supported option.";
  if (value.quoteCurrency != null && !QUOTE_CURRENCIES.includes(String(value.quoteCurrency) as (typeof QUOTE_CURRENCIES)[number])) return "Quote currency is not supported.";
  if (value.notes != null && (typeof value.notes !== "string" || value.notes.length > 4_000)) return "Notes must be text and no more than 4,000 characters.";
  if (value.fills != null) {
    if (!Array.isArray(value.fills) || value.fills.length > 100) return "A trade can contain up to 100 partial fills.";
    for (const fill of value.fills) {
      if (!fill || typeof fill !== "object" || Array.isArray(fill)) return "Each partial fill must be a valid record.";
      const record = fill as Record<string, unknown>;
      if (typeof record.id !== "string" || record.id.length < 1 || record.id.length > 80) return "Each partial fill needs a valid ID.";
      if (!['entry', 'exit'].includes(String(record.side))) return "Each partial fill must be an entry or exit.";
      if (typeof record.quoteAmount !== "number" || !Number.isFinite(record.quoteAmount) || record.quoteAmount < 0 || record.quoteAmount > 1_000_000_000_000) return "Partial fill amounts must be valid positive numbers.";
      if (typeof record.feeSol !== "number" || !Number.isFinite(record.feeSol) || record.feeSol < 0 || record.feeSol > 100_000_000) return "Partial fill fees must be valid SOL amounts.";
      if (typeof record.executedAt !== "number" || !Number.isFinite(record.executedAt) || record.executedAt < 0 || record.executedAt > 10_000_000_000_000) return "Each partial fill needs a valid execution time.";
      if (record.note != null && (typeof record.note !== "string" || record.note.length > 200)) return "Partial fill notes must be 200 characters or fewer.";
    }
  }
  if (value.playbookChecks != null && (!Array.isArray(value.playbookChecks) || value.playbookChecks.length > 20 || value.playbookChecks.some((item) => typeof item !== "string" || item.length > 300))) return "Playbook checks must contain up to 20 checklist items.";
  if (requireCreateMetadata && typeof value.notes !== "string") return "Trade notes are missing. Refresh and try again.";
  if (requireCreateMetadata && (typeof value.createdAt !== "number" || !Number.isFinite(value.createdAt))) return "Trade creation time is missing. Refresh and try again.";

  return null;
}

// Keep calculation noise out of auto-filled fields without rounding typed values to display precision.
export function calculatedAmount(value: number) {
  return Number(value.toPrecision(15));
}

// A subtraction cannot require more decimal places than its inputs.
// Respect small quantities expressed in scientific notation as well.
export function quoteDifference(sold: number, bought: number) {
  const decimals = (value: number) => {
    const [digits, exponent = "0"] = String(value).split("e");
    return Math.max(0, (digits.split(".")[1]?.length ?? 0) - Number(exponent));
  };
  const places = Math.max(decimals(sold), decimals(bought));
  return places > 100 ? sold - bought : Number((sold - bought).toFixed(places));
}

export function manualTokenIdentity(input: string, name: string, ticker: string) {
  const value = input.trim();
  const mint = value.match(SOLANA_ADDRESS_PATTERN)?.[0] === value && value.length > 0;
  const label = name.trim() || (mint ? value.slice(0, 5) + "…" + value.slice(-4) : value);
  return {
    ca: mint ? value : "",
    name: label,
    symbol: (ticker.trim() || label).replace(/^\$+/, "").toUpperCase().slice(0, 40),
  };
}

export function fillClosureError(fills: TradeFill[], remaining: string, zeroConfirmed: boolean) {
  if (!fills.length) return null;
  if (!fills.some(fill => fill.side === "entry") || !fills.some(fill => fill.side === "exit")) {
    return "Add both an entry and an exit before closing the position.";
  }
  if (!/^0+(?:\.0+)?$/.test(remaining.trim())) {
    return "Enter 0% only after the final exit. Open positions cannot count toward realized profit.";
  }
  if (fills.some(fill => !Number.isFinite(fill.quoteAmount) || fill.quoteAmount < 0 ||
    (fill.side === "entry" && !fill.quoteAmount) || !Number.isFinite(fill.feeSol) || fill.feeSol < 0)) {
    return "Check each fill amount and fee. Entries must be greater than zero.";
  }
  if (!zeroConfirmed && fills.some(fill => fill.side === "exit" && fill.quoteAmount === 0)) {
    return "Confirm the zero-proceeds exit or enter the amount received.";
  }
  return null;
}

// The simple calculator and partial fills both take gross proceeds and SOL fees.
// A net amount entered directly already includes those fees.
export function netQuoteAmount(bought: number, sold: number, feesSol: number, quotePerSol: number) {
  const gross = quoteDifference(sold, bought);
  const costs = feesSol ? calculatedAmount(feesSol * quotePerSol) : 0;
  if (!Number.isFinite(costs) || costs < 0) return NaN;
  return Math.abs(gross - costs) <= Number.EPSILON * 4 * Math.max(Math.abs(gross), costs)
    ? 0 : quoteDifference(gross, costs);
}

// Preserve an entered or previously saved net amount until a gross field is edited.
export function netQuoteText(bought: string, sold: string, net: string, feesSol: string, quotePerSol: number, fillNet?: number) {
  if (fillNet === undefined && (net || !bought || !sold)) return net;
  const amount = fillNet ?? netQuoteAmount(Number(bought), Number(sold), Number(feesSol), quotePerSol);
  return Number.isFinite(amount) ? String(amount) : "";
}

export function grossProceeds(bought: number, net: number, feesSol: number, quotePerSol: number) {
  const costs = feesSol ? calculatedAmount(feesSol * quotePerSol) : 0;
  const grossProfit = quoteDifference(net, -costs);
  return quoteDifference(bought, -grossProfit);
}

// Manual fills contain gross quote amounts and additional fees in SOL.
// Receipt-backed trades already have a net result and never use this calculation.
export function summarizeTradeFills(fills: TradeFill[], quotePerSol = 1) {
  let boughtQuote = 0, soldQuote = 0, feesSol = 0;
  for (const fill of fills) {
    if (fill.side === "entry") boughtQuote += fill.quoteAmount;
    else soldQuote += fill.quoteAmount;
    feesSol += fill.feeSol;
  }
  boughtQuote = calculatedAmount(boughtQuote);
  soldQuote = calculatedAmount(soldQuote);
  feesSol = calculatedAmount(feesSol);
  const pnlQuote = netQuoteAmount(boughtQuote, soldQuote, feesSol, quotePerSol);
  return { boughtQuote, soldQuote, pnlQuote, feesSol };
}

function parseOptionalAmount(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    throw new RangeError("Amounts must be finite numbers.");
  }
  return parsed;
}

function parseRequiredAmount(value: string, field: string): number {
  const parsed = parseOptionalAmount(value);
  if (parsed === undefined) {
    throw new RangeError(`${field} is required.`);
  }
  return parsed;
}

export function parseQuickTradePaste(value: string): QuickTradePasteResult {
  const contractAddress = value.match(SOLANA_ADDRESS_PATTERN)?.[0];
  const withoutAddress = contractAddress ? value.replace(contractAddress, " ") : value;
  const labelledBought = withoutAddress.match(/(?:bought|buy|spent|entry)\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/i)?.[1];
  const labelledSold = withoutAddress.match(/(?:sold|sell|received|exit)\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/i)?.[1];
  const numbers = [...withoutAddress.matchAll(NUMBER_PATTERN)].map((match) => match[0]);

  return {
    contractAddress,
    bought: labelledBought || numbers[0],
    sold: labelledSold || numbers[1],
  };
}

export function buildTradeAmounts(input: TradeAmountInput): TradeAmountResult {
  const boughtSol = parseRequiredAmount(input.boughtSol, "Bought SOL");
  const pnlSol = parseRequiredAmount(input.pnlSol, "Net P&L SOL");
  const soldSolInput = parseOptionalAmount(input.soldSol);
  const boughtUsdInput = parseOptionalAmount(input.boughtUsd);
  const pnlUsdInput = parseOptionalAmount(input.pnlUsd);
  const soldUsdInput = parseOptionalAmount(input.soldUsd);
  const solPrice = Number.isFinite(input.solPrice) && input.solPrice > 0 ? input.solPrice : 0;

  const boughtUsd = boughtUsdInput ?? boughtSol * solPrice;
  const pnlUsd = pnlUsdInput ?? pnlSol * solPrice;
  const soldSol = soldSolInput ?? Math.max(0, boughtSol + pnlSol);
  const soldUsd = soldUsdInput ?? Math.max(0, boughtUsd + pnlUsd);

  if (boughtSol < 0 || pnlSol < -100_000_000 || boughtUsd < 0 || soldSol < 0 || soldUsd < 0) {
    throw new RangeError("Trade amounts cannot be negative except for Net P&L.");
  }

  return { boughtSol, soldSol, pnlSol, boughtUsd, soldUsd, pnlUsd };
}

/** Classify before formatting so display precision cannot change a trade's result. */
export function tradeResult(pnl: number): "Win" | "Loss" | "BE" {
  return pnl > 0 ? "Win" : pnl < 0 ? "Loss" : "BE";
}

export function calculateTradePnl(boughtSol: number, soldSol: number, solPrice: number) {
  if (
    !Number.isFinite(boughtSol) || boughtSol <= 0 ||
    !Number.isFinite(soldSol) || soldSol < 0
  ) return null;

  const pnlSol = quoteDifference(soldSol, boughtSol);
  const safeSolPrice = Number.isFinite(solPrice) && solPrice > 0 ? solPrice : 0;
  return {
    pnlSol: pnlSol.toFixed(3),
    pnlUsd: (pnlSol * safeSolPrice).toFixed(2),
    result: tradeResult(pnlSol),
  };
}

/** SOL uses at most nine decimal places (one lamport). */
export function isValidSolAmount(value: number, allowZero = true): boolean {
  if (!Number.isFinite(value) || value < 0 || value > 100_000_000 || (!allowZero && value === 0)) {
    return false;
  }
  const lamports = value * 1_000_000_000;
  return Math.abs(lamports - Math.round(lamports)) <= 0.0001;
}
