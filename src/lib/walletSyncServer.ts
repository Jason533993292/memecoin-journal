import { readWalletReceipt } from "./walletReceipt";
import { randomBytes } from "node:crypto";
import bs58 from "bs58";
import nacl from "tweetnacl";
import type { Json } from "@/lib/database.types";
import { nextSyncCursor, planSignatureWindow, SYNC_BATCH_LIMIT, type SignatureRow, type SignatureWindow } from "./walletSyncWindow";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";

import { SOLANA_ADDRESS_PATTERN, type WebhookEvent } from "./walletWebhookInput";
const HELIUS_RPC_URL = process.env.HELIUS_API_KEY?.trim() ? `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY.trim()}` : "";
const PRIVATE_RPC_URLS = [process.env.SOLANA_RPC_URL?.trim(), HELIUS_RPC_URL].filter(Boolean) as string[];
const RPC_URLS = PRIVATE_RPC_URLS.length ? PRIVATE_RPC_URLS : ["https://api.mainnet-beta.solana.com", "https://rpc.ankr.com/solana"];
const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
const TOKEN_PROGRAM_IDS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);
const TRANSACTION_BATCH_SIZE = 5;
const TRANSACTION_BATCH_DELAY_MS = 650;
const TRANSACTION_RETRY_DELAY_MS = 175;
const TRANSACTION_FETCH_DEADLINE_MS = 22_000;
const SIGNATURE_PAGE_LIMIT = 30;
const SIGNATURE_PAGE_DELAY_MS = 200;

type WalletLinkRow = { id: string; user_id: string; address: string; label: string; last_synced_signature: string | null; last_synced_at: string | null; verified_at: string | null; created_at: string; updated_at: string };
type ParsedEvent = { signature: string; event_index: number; block_time: string; mint: string; direction: "buy" | "sell" | "transfer" | "unknown"; sol_change: number; token_change: number; fee_sol: number; source: "rpc" | "webhook"; raw: NonNullable<Json> };
type TokenSnapshot = { name: string; symbol: string; marketCapUsd: number | null };

function admin() {
  return getSupabaseAdminClient();
}

// Only deliberate, user-actionable messages may cross an API boundary.
export class WalletProblem extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function wait(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function usableRpcPayload(payload: unknown) {
  if (Array.isArray(payload)) return true;
  return Boolean(payload && typeof payload === "object" && !("error" in payload));
}

async function rpc(body: unknown, isUsable: (payload: unknown) => boolean = usableRpcPayload, options: { attempts?: number; timeoutMs?: number; deadline?: number } = {}) {
  const attempts = options.attempts ?? 3;
  const timeoutMs = options.timeoutMs ?? 8_000;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    for (const url of RPC_URLS) {
      if (options.deadline && Date.now() >= options.deadline) throw new WalletProblem("The wallet provider took too long. Try Sync wallet again to continue from the last saved transaction.", 504);
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          cache: "no-store",
          signal: AbortSignal.timeout(options.deadline ? Math.max(1, Math.min(timeoutMs, options.deadline - Date.now())) : timeoutMs),
        });
        if (!response.ok) continue;
        const payload = await response.json();
        if (!isUsable(payload)) continue;
        return payload;
      } catch {
        // Try the next configured provider, then retry with backoff.
      }
    }
    if (attempt < attempts - 1) await wait(350 * (2 ** attempt));
  }
  throw new WalletProblem("Solana activity is temporarily unavailable. Wait a minute and try again. Your saved trades are unchanged.", 503);
}

async function indexedSignatureWindow(address: string, cursor: string | null): Promise<SignatureWindow | null> {
  if (!HELIUS_RPC_URL) return null;
  try {
    const response = await fetch(HELIUS_RPC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransactionsForAddress",
        params: [address, {
          transactionDetails: "signatures",
          limit: SYNC_BATCH_LIMIT + 1,
          sortOrder: "asc",
          filters: {
            status: "succeeded",
            ...(cursor ? { signature: { gt: cursor } } : {}),
            tokenAccounts: "all",
          },
        }],
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const payload = await response.json() as { result?: { data?: SignatureRow[] }; error?: unknown };
    if (payload.error || !Array.isArray(payload.result?.data)) return null;
    const rows = payload.result.data.filter((row): row is SignatureRow & { signature: string } => Boolean(row?.signature) && !row.err);
    if (rows.length !== payload.result.data.length || new Set(rows.map(row => row.signature)).size !== rows.length) return null;
    const ordered = rows.slice(0, SYNC_BATCH_LIMIT).map((row) => ({ signature: row.signature, blockTime: row.blockTime }));
    return {
      ordered,
      windowEnd: ordered.at(-1)?.signature ?? null,
      failedTransactions: 0,
      hasMore: rows.length > SYNC_BATCH_LIMIT,
    };
  } catch {
    // Fall back to standard Solana RPC. Its page limit still refuses to skip a large backlog.
    return null;
  }
}

async function fetchTransactions(signatures: SignatureWindow["ordered"], owner: string) {
  const transactions = new Map<number, NonNullable<ReturnType<typeof readWalletReceipt>>>();
  const requests = signatures.map((item, index) => ({ jsonrpc: "2.0", id: index + 10, method: "getTransaction", params: [item.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }] }));
  const deadline = Date.now() + TRANSACTION_FETCH_DEADLINE_MS;

  // Small paced batches stay below provider burst limits. Null batch entries are
  // retried individually so a partial provider response never advances the cursor.
  for (let offset = 0; offset < requests.length; offset += TRANSACTION_BATCH_SIZE) {
    if (Date.now() >= deadline) break;
    const batch = requests.slice(offset, offset + TRANSACTION_BATCH_SIZE);
    try {
      const results = await rpc(batch, Array.isArray, { attempts: 2, timeoutMs: 4_000, deadline }) as Array<{ id?: number; result?: unknown }>;
      for (const result of results) {
        if (typeof result.id !== "number" || !batch.some(request => request.id === result.id)) continue;
        const receipt = readWalletReceipt(result.result, signatures[result.id - 10], owner);
        if (receipt) transactions.set(result.id, receipt);
      }
    } catch {
      // The unresolved signatures below receive targeted retries.
    }
    if (offset + TRANSACTION_BATCH_SIZE < requests.length) await wait(TRANSACTION_BATCH_DELAY_MS);
  }

  const unresolved = requests.filter((request) => !transactions.has(request.id));
  for (const request of unresolved) {
    if (Date.now() >= deadline) break;
    try {
      await rpc(request, (candidate) => {
        if (!candidate || typeof candidate !== "object" || !("result" in candidate)) return false;
        const receipt = readWalletReceipt(candidate.result, signatures[request.id - 10], owner);
        if (!receipt) return false;
        transactions.set(request.id, receipt);
        return true;
      }, { attempts: 2, timeoutMs: 4_000, deadline });
    } catch {
      // Report any still-unresolved signature without advancing the sync cursor.
    }
    await wait(TRANSACTION_RETRY_DELAY_MS);
  }

  return transactions;
}

async function assertLikelyWalletAddress(address: string, hasReceipts = false) {
  const payload = await rpc({ jsonrpc: "2.0", id: 2, method: "getAccountInfo", params: [address, { encoding: "jsonParsed" }] }) as { result?: { value?: { executable?: boolean; owner?: string } | null } };
  const account = payload.result?.value;
  if (account === undefined) throw new WalletProblem("The Solana provider did not return account details. Try again shortly.", 503);
  if (account === null) {
    if (hasReceipts) return;
    // A drained wallet can have no current account but still have receipts.
    const history = await rpc({
      jsonrpc: "2.0", id: 3, method: "getSignaturesForAddress", params: [address, { limit: 1 }],
    }) as { result?: SignatureRow[] };
    if (!Array.isArray(history.result)) throw new WalletProblem("Wallet history is unavailable. Try again shortly.", 503);
    if (!history.result.length) {
      throw new WalletProblem("We couldn’t find this wallet or any activity on Solana. Check the public address. A new wallet may not appear until its first transaction.", 404);
    }
    return;
  }
  if (account.executable) throw new WalletProblem("This address belongs to an on-chain program, not a personal Solana wallet.");
  if (account.owner && account.owner !== SYSTEM_PROGRAM_ID) {
    const kind = TOKEN_PROGRAM_IDS.has(account.owner) ? "token mint or token account" : "program-owned account";
    throw new WalletProblem(`This address is a ${kind}, not a personal Solana wallet. Link the public address shown in your wallet app instead.`);
  }
}

async function successfulSignatures(address: string, cursor: string | null, mode: "incremental" | "rescan") {
  const incrementalWithCursor = Boolean(cursor) && mode === "incremental";
  if (mode === "incremental") {
    const indexed = await indexedSignatureWindow(address, cursor);
    if (indexed) return indexed;
  }
  const rows: SignatureRow[] = [];
  const seen = new Set<string>();
  let before: string | undefined;
  let successfulSeen = 0;
  let pageLimitHit = false;

  // Active wallets can have a full page of failed attempts, so keep paging. An incremental sync
  // pages until it reaches the saved cursor so the batch can be taken oldest-first without gaps.
  // A new link starts at the oldest available receipt. Only repair uses the recent window.
  for (let page = 0; page < SIGNATURE_PAGE_LIMIT; page += 1) {
    const options: Record<string, unknown> = { limit: 100 };
    if (incrementalWithCursor && cursor) options.until = cursor;
    if (before) options.before = before;
    const payload = await rpc({ jsonrpc: "2.0", id: 1, method: "getSignaturesForAddress", params: [address, options] }) as { result?: SignatureRow[] };
    if (!Array.isArray(payload.result)) throw new WalletProblem("Missing wallet history. The sync cursor was not advanced.", 502);
    const pageRows = payload.result;
    for (const row of pageRows) {
      if (!row?.signature || seen.has(row.signature)) throw new WalletProblem("Incomplete wallet history. The sync cursor was not advanced.", 502);
      seen.add(row.signature);
      rows.push(row);
      if (!row.err) successfulSeen += 1;
    }
    if (pageRows.length < 100) break;
    if (mode === "rescan" && successfulSeen >= SYNC_BATCH_LIMIT) break;
    before = pageRows.at(-1)?.signature;
    if (!before) break;
    if (page === SIGNATURE_PAGE_LIMIT - 1) pageLimitHit = true;
    else await wait(SIGNATURE_PAGE_DELAY_MS);
  }

  if (mode === "incremental" && pageLimitHit) {
    throw new WalletProblem("More than 3,000 new wallet transactions are waiting. The sync stopped without advancing its cursor so older activity is not skipped. Try Import by signature under Advanced to check a specific buy and sell.", 502);
  }

  return planSignatureWindow(rows, { oldestFirst: mode === "incremental" });
}

// Sample only the hour preceding each execution. Sparse or unavailable history stays blank.
async function enrichHistoricalCaps(events: ParsedEvent[]) {
  const groups = new Map<string, ParsedEvent[]>();
  for (const event of events) {
    if (!SOLANA_ADDRESS_PATTERN.test(event.mint) || !["buy", "sell"].includes(event.direction)) continue;
    const hour = Math.floor(Date.parse(event.block_time) / 3_600_000);
    const key = event.mint + ":" + hour;
    const group = groups.get(key);
    if (group) group.push(event);
    else if (groups.size < 4) groups.set(key, [event]);
  }
  await Promise.all([...groups.values()].map(async group => {
    const first = group[0];
    const hour = Math.floor(Date.parse(first.block_time) / 3_600_000) * 3600;
    try {
      const response = await fetch(`https://api.coingecko.com/api/v3/coins/solana/contract/${first.mint}/market_chart/range?vs_currency=usd&from=${hour - 3600}&to=${hour + 3600}`, { signal: AbortSignal.timeout(2200) });
      if (!response.ok) return;
      const { market_caps: samples } = await response.json();
      if (!Array.isArray(samples)) return;
      for (const event of group) {
        const time = Date.parse(event.block_time);
        const match = samples.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && p[0] <= time && time - p[0] <= 3_600_000 && Number.isFinite(p[1]) && p[1] > 0).sort((a,b) => b[0]-a[0])[0];
        if (match) event.raw = { ...(event.raw as Record<string, Json>), executionMarketCapUsd: match[1], marketCapSampleAt: match[0], marketCapSource: "CoinGecko" };
      }
    } catch { /* Market data is optional; a missing quote must not block a sync. */ }
  }));
}

async function tokenSnapshots(mints: string[]) {
  const unique = [...new Set(mints)].filter((mint) => SOLANA_ADDRESS_PATTERN.test(mint)).slice(0, 30);
  const snapshots = new Map<string, TokenSnapshot>();
  if (!unique.length) return snapshots;
  try {
    const response = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${unique.join(",")}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return snapshots;
    const pairs = await response.json() as Array<{ baseToken?: { address?: string; name?: string; symbol?: string }; marketCap?: number; fdv?: number; liquidity?: { usd?: number } }>;
    const liquidityByMint = new Map<string, number>();
    for (const pair of Array.isArray(pairs) ? pairs : []) {
      const mint = pair.baseToken?.address;
      if (!mint || !unique.includes(mint)) continue;
      const liquidity = Number(pair.liquidity?.usd) || 0;
      if (snapshots.has(mint) && liquidity <= (liquidityByMint.get(mint) || 0)) continue;
      const marketCap = Number(pair.marketCap ?? NaN);
      snapshots.set(mint, {
        name: pair.baseToken?.name?.trim() || "Solana token",
        symbol: pair.baseToken?.symbol?.trim() || mint.slice(0, 5),
        marketCapUsd: Number.isFinite(marketCap) && marketCap >= 0 ? marketCap : null,
      });
      liquidityByMint.set(mint, liquidity);
    }
  } catch {
    // Token metadata is optional; transaction detection must still succeed.
  }
  return snapshots;
}

export async function listWalletLinks(userId: string) {
  const { data, error } = await admin().from("wallet_links").select("id,address,label,last_synced_signature,last_synced_at,verified_at,created_at,updated_at").eq("user_id", userId).order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function createWalletLink(userId: string, address: string, label: string) {
  const cleanAddress = address.trim();
  const cleanLabel = label.trim().slice(0, 80) || "Solana wallet";
  if (!SOLANA_ADDRESS_PATTERN.test(cleanAddress) || bs58.decode(cleanAddress).length !== 32) {
    throw new WalletProblem("That isn’t a valid Solana address. Copy the full public wallet address from your wallet app.");
  }
  await assertLikelyWalletAddress(cleanAddress);
  const { data, error } = await admin().from("wallet_links").upsert({ user_id: userId, address: cleanAddress, label: cleanLabel, updated_at: new Date().toISOString() }, { onConflict: "user_id,address" }).select("id,address,label,last_synced_signature,last_synced_at,verified_at,created_at,updated_at").single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteWalletLink(userId: string, id: string) {
  const { error } = await admin().from("wallet_links").delete().eq("user_id", userId).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function listWalletEvents(userId: string, links = listWalletLinks(userId)) {
  // Give each wallet its own window so a busy wallet cannot displace another wallet's history.
  const pages = await Promise.all((await links).map(async link => {
    const { data, error } = await admin().from("wallet_events")
      .select("id,wallet_link_id,signature,event_index,block_time,mint,direction,sol_change,token_change,fee_sol,status,source,raw,created_at,wallet_links(label,address)")
      .eq("user_id", userId).eq("wallet_link_id", link.id).in("status", ["needs_review", "ignored"])
      // A newly imported historical receipt belongs in the inbox even on a busy wallet.
      .order("created_at", { ascending: false }).order("block_time", { ascending: false }).order("id").limit(501);
    if (error) throw new Error(error.message);
    return data ?? [];
  }));
  return { events: pages.flatMap(page => page.slice(0, 500)), limitedHistory: pages.some(page => page.length > 500) };
}

export async function setWalletEventStatus(userId: string, ids: string[], status: "imported" | "ignored" | "needs_review") {
  const uniqueIds = [...new Set(ids)];
  for (let offset = 0; offset < uniqueIds.length; offset += 100) {
    const update = admin().from("wallet_events").update({ status, updated_at: new Date().toISOString() })
      .eq("user_id", userId).in("id", uniqueIds.slice(offset, offset + 100));
    const { error } = await (status === "imported" ? update : update.neq("status", "imported"));
    if (error) throw new WalletProblem("Review inbox could not be updated. Retry to finish.", 502);
  }
}

async function ownedLink(userId: string, linkId: string): Promise<WalletLinkRow> {
  const { data, error } = await admin().from("wallet_links").select("*").eq("user_id", userId).eq("id", linkId).single();
  if (error && error.code !== "PGRST116") throw error;
  if (!data) throw new WalletProblem("The wallet is no longer linked. Refresh Wallets and link its public address again.", 404);
  return data as WalletLinkRow;
}

export async function syncWalletLink(userId: string, linkId: string, mode: "incremental" | "rescan" = "incremental", requested?: string[]) {
  const link = await ownedLink(userId, linkId);
  await assertLikelyWalletAddress(link.address, Boolean(requested?.length || link.last_synced_signature));
  const cursor = link.last_synced_signature;
  const window: SignatureWindow = requested
    ? { ordered: requested.map(signature => ({ signature })), windowEnd: null, failedTransactions: 0, hasMore: false }
    : await successfulSignatures(link.address, cursor, mode);
  const { failedTransactions } = window;
  const signatures = window.ordered;
  const byId = await fetchTransactions(signatures, link.address);

  // Keep the contiguous prefix the provider returned. Everything before the first missing
  // transaction is saved and the cursor stops there, so the next update retries the gap.
  const firstMissing = signatures.findIndex((_, index) => !byId.has(index + 10));
  const usableCount = firstMissing === -1 ? signatures.length : firstMissing;
  if (requested && firstMissing !== -1) throw new WalletProblem("Each receipt must match a successful, dated transaction involving this wallet. No transactions were imported.");
  if (firstMissing === 0) throw new WalletProblem("The provider did not return the transactions. Nothing was saved and the sync cursor was not advanced. Try again shortly.", 502);
  const usable = signatures.slice(0, usableCount);
  const incomplete = usableCount < signatures.length;
  const events: ParsedEvent[] = [];
  let swapTransactions = 0;
  let transferTransactions = 0;
  let unclassifiedTransactions = 0;

  usable.forEach((signature: { signature: string; blockTime?: number }, signatureIndex: number) => {
    const receipt = byId.get(signatureIndex + 10);
    if (!receipt) throw new WalletProblem("Missing receipt. The sync cursor was not advanced.", 502);
    const { before, after, solChange, feeSol, evidence, costs, tradedTokens, blockTime, slot, usedWrappedSol } = receipt;
    const { effectiveSolChange } = costs;
    let transactionHasSwap = false;
    let transactionHasTransfer = false;
    tradedTokens.forEach((token, eventIndex) => {
      const { direction } = token;
      transactionHasSwap ||= direction === "buy" || direction === "sell";
      transactionHasTransfer ||= direction === "transfer";
      events.push({ signature: signature.signature, event_index: eventIndex, block_time: blockTime, mint: token.mint, direction, sol_change: direction === "buy" || direction === "sell" ? effectiveSolChange : solChange, token_change: token.change, fee_sol: direction === "buy" || direction === "sell" ? costs.feeSol : feeSol, source: "rpc", raw: { measuredQuote: costs.measuredQuote, rentPaid: costs.rentPaid, rentReturned: costs.rentReturned, tipSol: costs.tipSol, unknownOutgoing: costs.unknownOutgoing, classification: direction, balanceBefore: before.get(token.mint) ?? 0, balanceAfter: after.get(token.mint) ?? 0, slot, usedWrappedSol } });
    });
    if (transactionHasSwap) swapTransactions += 1;
    else if (transactionHasTransfer || (evidence === "native-transfer" && !tradedTokens.length)) transferTransactions += 1;
    else {
      unclassifiedTransactions += 1;
      events.push({ signature: signature.signature, event_index: 9999, block_time: blockTime, mint: "", direction: "unknown", sol_change: solChange, token_change: 0, fee_sol: feeSol, source: "rpc", raw: { classification: "unclassified", reason: tradedTokens.length > 1
        ? "Multiple tokens changed. A single SOL price cannot be assigned safely."
        : !tradedTokens.length ? "No non-SOL token balance changed."
        : evidence !== "swap" ? "Swap program or instruction unrecognized." : "SOL amount or trade direction unclear." } });
    }
  });

  await enrichHistoricalCaps(events);
  const snapshots = await tokenSnapshots(events.map((event) => event.mint));
  for (const event of events) {
    const token = snapshots.get(event.mint);
    if (token) event.raw = { ...(event.raw as Record<string, Json | undefined>), token, marketCapSnapshotAt: new Date().toISOString() };
  }

  const signaturesInBatch = [...new Set(events.map((event) => event.signature))];
  type ExistingEvent = { signature: string; event_index: number; status: string; direction: string };
  const existing: ExistingEvent[] = [];
  for (let offset = 0; offset < signaturesInBatch.length; offset += 25) {
    const { data, error } = await admin().from("wallet_events").select("signature,event_index,status,direction").eq("wallet_link_id", link.id).in("signature", signaturesInBatch.slice(offset, offset + 25));
    if (error) throw new Error(error.message);
    existing.push(...((data || []) as ExistingEvent[]));
  }
  const eventKey = (signature: string, index: number) => `${signature}:${index}`;
  const existingKeys = new Set(existing.map((row) => eventKey(row.signature, row.event_index)));
  const importedSignatures = new Set(existing.filter((row) => row.status === "imported").map((row) => row.signature));
  const newEvents = events.filter((event) => !importedSignatures.has(event.signature) && !existingKeys.has(eventKey(event.signature, event.event_index))).length;

  // Rows already in the journal are never touched. Every other row is refreshed, so a rescan
  // can reclassify earlier "unknown" activity. The payload omits `status` on purpose: an upsert
  // only updates the columns it sends, so a dismissed or pending decision is preserved.
  const now = new Date().toISOString();
  const rows = events.filter((event) => !importedSignatures.has(event.signature)).map((event) => ({ ...event, user_id: userId, wallet_link_id: link.id, updated_at: now }));
  if (rows.length) {
    const { error } = await admin().from("wallet_events").upsert(rows, { onConflict: "wallet_link_id,signature,event_index", defaultToNull: false });
    if (error) throw new Error(error.message);
  }

  // A transaction that is now understood no longer needs its "unknown" placeholder row.
  const classifiedSignatures = new Set(events.filter((event) => event.direction !== "unknown").map((event) => event.signature));
  const staleUnknown = existing.filter((row) => row.direction === "unknown" && row.event_index === 9999 && row.status !== "imported" && classifiedSignatures.has(row.signature)).map((row) => row.signature);
  if (staleUnknown.length) {
    const { error } = await admin().from("wallet_events").delete().eq("wallet_link_id", link.id).eq("event_index", 9999).eq("direction", "unknown").neq("status", "imported").in("signature", staleUnknown);
    if (error) throw new Error(error.message);
  }

  const nextCursor = requested ? cursor : nextSyncCursor({ previousCursor: cursor, mode, window, usableCount });
  if (!requested) {
    // A repair or a slower tab must never overwrite a newer sync cursor.
    const update = admin().from("wallet_links").update({
      ...(mode === "incremental" ? { last_synced_signature: nextCursor } : {}),
      last_synced_at: now, updated_at: now,
    }).eq("user_id", userId).eq("id", link.id);
    if (mode === "incremental") {
      if (cursor === null) update.is("last_synced_signature", null);
      else update.eq("last_synced_signature", cursor);
    }
    const { data: updated, error: updateError } = await update.select("id").maybeSingle();
    if (updateError) throw new Error(updateError.message);
    if (!updated) throw new WalletProblem("The linked wallet changed during sync. Refresh its activity to continue.", 502);
  }
  return {
    checkedTransactions: usable.length,
    firstCheckedAt: usable.find(row => row.blockTime)?.blockTime ?? null,
    lastCheckedAt: [...usable].reverse().find(row => row.blockTime)?.blockTime ?? null,
    failedTransactions,
    swapTransactions,
    transferTransactions,
    unclassifiedTransactions,
    detectedEvents: events.filter((event) => event.direction === "buy" || event.direction === "sell").length,
    newEvents,
    hasMore: window.hasMore || incomplete,
    incomplete,
    skippedOlder: false,
    incremental: mode === "incremental" && Boolean(cursor),
    rescan: mode === "rescan",
    cursor: nextCursor,
  };
}

export async function createVerificationChallenge(userId: string, linkId: string) {
  const link = await ownedLink(userId, linkId);
  const nonce = randomBytes(24).toString("base64url");
  const expires = new Date(Date.now() + 10 * 60_000);
  const challenge = `Memecoin Journal wallet verification\nAddress: ${link.address}\nNonce: ${nonce}\nExpires: ${expires.toISOString()}`;
  const { error } = await admin().from("wallet_links").update({ verification_nonce: challenge, verification_expires_at: expires.toISOString(), updated_at: new Date().toISOString() }).eq("user_id", userId).eq("id", link.id);
  if (error) throw new Error(error.message);
  return { address: link.address, challenge };
}

export async function confirmWalletOwnership(userId: string, linkId: string, signature: string) {
  const { data, error } = await admin().from("wallet_links").select("address,verification_nonce,verification_expires_at").eq("user_id", userId).eq("id", linkId).single();
  if (error || !data?.verification_nonce || !data.verification_expires_at) throw new WalletProblem("Request a fresh verification challenge.");
  if (Date.parse(data.verification_expires_at) < Date.now()) throw new WalletProblem("The verification challenge expired.");
  let verified = false;
  try {
    verified = nacl.sign.detached.verify(new TextEncoder().encode(data.verification_nonce), bs58.decode(signature), bs58.decode(data.address));
  } catch {
    verified = false;
  }
  if (!verified) throw new WalletProblem("The wallet signature could not be verified.");
  const now = new Date().toISOString();
  const { data: consumed, error: updateError } = await admin().from("wallet_links")
    .update({ verified_at: now, verification_nonce: null, verification_expires_at: null, updated_at: now })
    .eq("user_id", userId).eq("id", linkId).eq("verification_nonce", data.verification_nonce)
    .gt("verification_expires_at", now).select("id").maybeSingle();
  if (updateError || !consumed) throw new WalletProblem("Request a fresh verification challenge.");
}

export async function ingestWebhookEvents(input: WebhookEvent[]) {
  let stored = 0;
  for (const event of input) {
    const { data: links, error } = await admin().from("wallet_links").select("id,user_id").eq("address", event.address);
    if (error) throw new Error(error.message);
    for (const link of links || []) {
      const direction = ["buy", "sell", "transfer", "unknown"].includes(event.direction) ? event.direction : "unknown";
      const { count, error: insertError } = await admin().from("wallet_events").upsert({ user_id: link.user_id, wallet_link_id: link.id, signature: event.signature, event_index: Number.isInteger(event.eventIndex) ? event.eventIndex : 0, block_time: new Date(event.blockTime).toISOString(), mint: event.mint, direction, sol_change: Number(event.solChange) || 0, token_change: Number(event.tokenChange) || 0, fee_sol: Math.max(0, Number(event.feeSol) || 0), source: "webhook", raw: typeof event.executionMarketCapUsd === "number" && Number.isFinite(event.executionMarketCapUsd) && event.executionMarketCapUsd > 0 ? { executionMarketCapUsd: event.executionMarketCapUsd } : {} }, { onConflict: "wallet_link_id,signature,event_index", ignoreDuplicates: true, count: "exact" });
      if (insertError) throw new Error(insertError.message);
      stored += count ?? 0;
    }
  }
  return stored;
}
