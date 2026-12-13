// A program invocation alone can be liquidity management. Require a swap instruction
// emitted while a known swap program is executing, including nested router calls.
const pumpProgram = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const venues = new Set([
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C", // Raydium constant-product pools
  pumpProgram, "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
]);

type InstructionGroup = { index: number; instructions: Instruction[] };
type Instruction = { stackHeight?: number | null; program?: string; programId?: string; parsed?: { type?: string; info?: { source?: string; destination?: string; authority?: string; account?: string; newAccount?: string; owner?: string; wallet?: string; mint?: string; amount?: string; tokenAmount?: { amount?: string }; lamports?: number } } };

export function receiptEvidence(logs: string[], instructions: Instruction[], owner: string) {
  const stack: string[] = [];
  for (const line of logs) {
    const invoke = /^Program (\w+) invoke \[(\d+)\]$/.exec(line);
    if (invoke) {
      stack.length = Number(invoke[2]) - 1;
      stack.push(invoke[1]);
    } else if (/^Program \w+ (?:success|failed:)/.test(line)) {
      stack.pop();
    } else if (venues.has(stack.at(-1) ?? "") && /^Program log: Instruction: (?:Buy|Sell|Swap|Route|SharedAccountsRoute|ExactOutRoute|SharedAccountsExactOutRoute)\w*$/.test(line)) {
      return "swap";
    }
  }
  const plain = instructions.every(ix => ["system", "spl-token", "spl-token-2022", "spl-associated-token-account", "spl-memo"].includes(ix.program ?? "") || ix.programId === "ComputeBudget111111111111111111111111111111");
  const transfer = instructions.some(ix => ix.parsed?.type === "transfer" || ix.parsed?.type === "transferChecked");
  const nativeTransfer = instructions.some(ix => ix.program === "system" && ix.parsed?.type === "transfer" && [ix.parsed.info?.source, ix.parsed.info?.destination].includes(owner));
  return plain && transfer ? (nativeTransfer ? "native-transfer" : "token-transfer") : "unknown";
}

// Exact recipients from Jito getTipAccounts and Astralane's published Iris tip list.
const tipAccounts = new Set([
  "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5",
  "DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh",
  "DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL",
  "ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49",
  "3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT",
  "Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY",
  "HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe",
  "ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt",
  "astraubkDw81n4LuutzSQ8uzHCv4BhPVhfvTcYv8SKC", "astraEJ2fEj8Xmy6KLG7B3VfbKfsHXhHrNdCQx7iGJK",
]);

const wrappedMint = "So11111111111111111111111111111111111111112";
type ReceiptBalance = { accountIndex?: number; mint?: string; owner?: string; uiTokenAmount?: { amount?: string } };
type ReceiptAccounts = {
  keys: string[]; before?: ReceiptBalance[]; after?: ReceiptBalance[];
  preBalances?: number[];
};

function swapLegs(owner: string, instructions: Instruction[], accounts?: ReceiptAccounts) {
  const wrapped = new Set<string>();
  const owned = new Set<string>();
  for (const balance of [...accounts?.before ?? [], ...accounts?.after ?? []]) {
    const key = accounts?.keys[balance.accountIndex ?? -1];
    if (key && balance.owner === owner) {
      owned.add(key);
      if (balance.mint === wrappedMint) wrapped.add(key);
    }
  }
  for (const ix of instructions) {
    const info = ix.parsed?.info;
    if (ix.program === "spl-associated-token-account" && info?.wallet === owner && info.account) {
      owned.add(info.account);
      if (info.mint === wrappedMint) wrapped.add(info.account);
    }
  }
  let quote = 0, rentPaid = 0, rentReturned = 0;
  for (const ix of instructions) {
    const info = ix.parsed?.info;
    if (!info) continue;
    if (ix.program === "system" && ix.parsed?.type === "createAccount" && info.source === owner && owned.has(info.newAccount ?? "")) {
      rentPaid += info.lamports ?? 0;
    }
    if (ix.program !== "spl-token" && ix.program !== "spl-token-2022") continue;
    if (ix.parsed?.type === "closeAccount" && info.destination === owner && owned.has(info.account ?? "")) {
      const account = info.account;
      const idx = accounts?.keys.indexOf(account ?? "") ?? -1;
      const created = instructions.find(i => i.program === "system" && i.parsed?.type === "createAccount" && i.parsed.info?.newAccount === account);
      const prior = accounts?.before?.find(b => b.accountIndex === idx);
      const wrappedPrincipal = prior?.mint === wrappedMint ? Number(prior.uiTokenAmount?.amount ?? 0) : 0;
      rentReturned += created?.parsed?.info?.lamports ?? Math.max(0, (accounts?.preBalances?.[idx] ?? 0) - wrappedPrincipal);
    }
    if (ix.parsed?.type !== "transfer" && ix.parsed?.type !== "transferChecked") continue;
    const sign = Number(wrapped.has(info.destination ?? "")) - Number(wrapped.has(info.source ?? ""));
    if (sign && (!info.mint || info.mint === wrappedMint)) {
      const amount = Number(info.tokenAmount?.amount ?? info.amount);
      if (Number.isSafeInteger(amount) && amount > 0) quote += sign * amount;
    }
  }
  return { wrapped, quote, rentPaid, rentReturned };
}

// Only pair direct transfers from the same Pump invocation. An unrelated payment
// elsewhere in the transaction can even have the same recipient as the curve.
function nativePurchase(owner: string, instructions: Instruction[], groups: InstructionGroup[], accounts?: ReceiptAccounts) {
  const pumps = groups.filter(group => instructions[group.index]?.programId === pumpProgram);
  if (!accounts || pumps.length !== 1) return;
  const direct = pumps[0].instructions.filter(ix => ix.stackHeight === 2);
  const receipts = direct.filter(ix => {
    const info = ix.parsed?.info;
    return (ix.program === "spl-token" || ix.program === "spl-token-2022") &&
      ix.parsed?.type === "transferChecked" && info?.mint && info.mint !== wrappedMint &&
      Number(info.tokenAmount?.amount) > 0 && info.destination &&
      accounts.after?.some(balance => balance.owner === owner && balance.mint === info.mint &&
        accounts.keys[balance.accountIndex ?? -1] === info.destination);
  });
  const curve = receipts[0]?.parsed?.info?.authority;
  if (receipts.length !== 1 || !curve || curve === owner || tipAccounts.has(curve)) return;
  // Split payments inside the venue may include protocol fees. Do not silently
  // exclude any part of the price by choosing just one of them.
  const payments = pumps[0].instructions.filter(ix => ix.program === "system" &&
    ix.parsed?.type === "transfer" && ix.parsed.info?.source === owner);
  const [payment] = payments;
  if (payments.length !== 1 || payment.stackHeight !== 2 || payment.parsed?.info?.destination !== curve) return;
  const amount = payment.parsed.info.lamports;
  if (amount && Number.isSafeInteger(amount) && amount > 0) return { instruction: payment, amount };
}

export function walletSwapCosts(owner: string, instructions: Instruction[], groups: InstructionGroup[], networkFee: number, nativeChange: number, wrappedChange?: number, accounts?: ReceiptAccounts) {
  const all = [...instructions, ...groups.flatMap(group => group.instructions)];
  const legs = swapLegs(owner, all, accounts);
  const purchase = legs.quote || wrappedChange !== undefined ? undefined : nativePurchase(owner, instructions, groups, accounts);
  let tipLamports = 0;
  const unknownOutgoing: { destination: string; lamports: number }[] = [];
  for (const ix of all) {
    if (ix === purchase?.instruction) continue;
    const info = ix.parsed?.info;
    if (ix.program !== "system" || ix.parsed?.type !== "transfer" || info?.source !== owner ||
        !info.destination || info.destination === owner || !Number.isSafeInteger(info.lamports) || !(info.lamports! > 0)) continue;
    if (legs.wrapped.has(info.destination)) continue;
    if (tipAccounts.has(info.destination)) tipLamports += info.lamports!;
    else unknownOutgoing.push({ destination: info.destination, lamports: info.lamports! });
  }
  const tipSol = tipLamports / 1e9;
  const feeLamports = Math.round(networkFee * 1e9) + tipLamports;
  // Measured fills exclude side payments. Balance estimates already include fees
  // and tips, but token-account deposits and refunds are not part of the trade.
  const measured = legs.quote || (purchase ? -purchase.amount : undefined);
  const quoteLamports = measured ?? (wrappedChange !== undefined
    ? Math.round(wrappedChange * 1e9)
    : Math.round(nativeChange * 1e9) + legs.rentPaid - legs.rentReturned + feeLamports);
  return {
    measuredQuote: measured !== undefined, rentPaid: legs.rentPaid, rentReturned: legs.rentReturned,
    tipSol, feeSol: feeLamports / 1e9, effectiveSolChange: (quoteLamports - feeLamports) / 1e9,
    quoteChange: quoteLamports / 1e9, unknownOutgoing,
  };
}

type WalletBalance = ReceiptBalance & {
  uiTokenAmount?: { decimals?: number; uiAmount?: number | null; uiAmountString?: string };
};
type WalletTransaction = {
  blockTime?: number;
  slot?: number;
  meta?: {
    err?: unknown; innerInstructions?: InstructionGroup[]; logMessages?: string[]; fee?: number;
    preBalances?: number[]; postBalances?: number[];
    preTokenBalances?: WalletBalance[]; postTokenBalances?: WalletBalance[];
  };
  transaction?: { signatures?: string[]; message?: { instructions?: Instruction[]; accountKeys?: Array<string | { pubkey?: string }> } };
};

function ownedBalances(items: WalletBalance[], owner: string) {
  const balances = new Map<string, number>();
  for (const item of items) {
    if (!item || typeof item !== "object") return;
    if (item.owner !== owner) continue;
    const token = item.uiTokenAmount;
    if (!item.mint || !token) return;
    const value = token.uiAmountString ?? token.uiAmount;
    const amount = typeof value === "number" || (typeof value === "string" && /^\d+(\.\d+)?$/.test(value))
      ? Number(value)
      : token.amount && /^\d+$/.test(token.amount) && token.decimals != null &&
        Number.isInteger(token.decimals) && token.decimals >= 0 && token.decimals <= 255
        ? Number(token.amount) / 10 ** token.decimals : NaN;
    if (!Number.isFinite(amount) || amount < 0) return;
    balances.set(item.mint, (balances.get(item.mint) ?? 0) + amount);
  }
  return balances;
}

// JSON-RPC response IDs only correlate requests. The receipt itself must match
// before a batch can count it as checked or advance over it.
export function readWalletReceipt(
  value: unknown, expected: { signature: string; blockTime?: number }, owner: string,
) {
  const tx = value as WalletTransaction | null;
  const meta = tx?.meta;
  const message = tx?.transaction?.message;
  const timestamp = tx?.blockTime ?? expected.blockTime;
  if (!meta || meta.err !== null || !Array.isArray(tx.transaction?.signatures) || tx.transaction.signatures[0] !== expected.signature ||
      !timestamp || timestamp <= 0 || !Number.isSafeInteger(timestamp) || !Number.isFinite(new Date(timestamp * 1000).getTime()) ||
      !Array.isArray(message?.accountKeys) || !Array.isArray(message.instructions) ||
      !Array.isArray(meta.preBalances) || !Array.isArray(meta.postBalances) ||
      meta.preBalances.length !== message.accountKeys.length || meta.postBalances.length !== message.accountKeys.length ||
      !Array.isArray(meta.preTokenBalances) || !Array.isArray(meta.postTokenBalances) ||
      typeof meta.fee !== "number" || !Number.isSafeInteger(meta.fee) || meta.fee < 0) return;
  const keys = message.accountKeys.map(key => typeof key === "string" ? key : key?.pubkey ?? "");
  if (keys.some(key => !key)) return;
  const index = keys.indexOf(owner);
  const before = ownedBalances(meta.preTokenBalances, owner);
  const after = ownedBalances(meta.postTokenBalances, owner);
  // A transfer can involve the wallet only through its token account.
  if (!before || !after || (index < 0 && !before.size && !after.size)) return;
  if (index >= 0 && ![meta.preBalances[index], meta.postBalances[index]].every(n => Number.isSafeInteger(n) && n >= 0)) return;
  const solChange = index < 0 ? 0 : (meta.postBalances[index] - meta.preBalances[index]) / 1e9;
  const feeSol = index === 0 ? meta.fee / 1e9 : 0;
  const evidence = receiptEvidence(meta.logMessages ?? [], message.instructions, owner);
  const changes = [...new Set([...before.keys(), ...after.keys()])]
    .map(mint => ({ mint, change: (after.get(mint) ?? 0) - (before.get(mint) ?? 0) }))
    .filter(token => token.change !== 0);
  const wrappedSolChange = changes.find(token => token.mint === wrappedMint)?.change;
  const costs = walletSwapCosts(owner, message.instructions, meta.innerInstructions ?? [], feeSol, solChange, wrappedSolChange,
    { keys, before: meta.preTokenBalances, after: meta.postTokenBalances, preBalances: meta.preBalances });
  const tokens = changes.filter(token => token.mint !== wrappedMint);
  const tradedTokens = tokens.map(({ mint, change }) => {
    const direction = evidence.endsWith("-transfer") ? "transfer"
      : evidence !== "swap" || tokens.length !== 1 || index < 0 ? "unknown"
      : change > 0 && costs.quoteChange < 0 ? "buy" : change < 0 && costs.quoteChange > 0 ? "sell" : "unknown";
    return { mint, change, direction } as const;
  });
  return { before, after, blockTime: new Date(timestamp * 1000).toISOString(), slot: tx.slot ?? 0,
    solChange, feeSol, evidence, costs, tradedTokens, usedWrappedSol: wrappedSolChange !== undefined };
}
