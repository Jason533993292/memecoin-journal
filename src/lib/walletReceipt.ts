// A program invocation alone can be liquidity management. Require a swap instruction
// emitted while a known swap program is executing, including nested router calls.
const venues = new Set([
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C", // Raydium constant-product pools
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
]);

type Instruction = { program?: string; programId?: string; parsed?: { type?: string; info?: { source?: string; destination?: string; authority?: string; account?: string; newAccount?: string; owner?: string; wallet?: string; mint?: string; amount?: string; tokenAmount?: { amount?: string }; lamports?: number } } };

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

export function walletSwapCosts(owner: string, instructions: Instruction[], inner: Instruction[], networkFee: number, nativeChange: number, wrappedChange?: number, accounts?: ReceiptAccounts) {
  const legs = swapLegs(owner, [...instructions, ...inner], accounts);
  let tipLamports = 0;
  const unknownOutgoing: { destination: string; lamports: number }[] = [];
  for (const ix of [...instructions, ...inner]) {
    const info = ix.parsed?.info;
    if (ix.program !== "system" || ix.parsed?.type !== "transfer" || info?.source !== owner ||
        !info.destination || info.destination === owner || !Number.isSafeInteger(info.lamports) || !(info.lamports! > 0)) continue;
    if (legs.wrapped.has(info.destination)) continue;
    if (tipAccounts.has(info.destination)) tipLamports += info.lamports!;
    else unknownOutgoing.push({ destination: info.destination, lamports: info.lamports! });
  }
  const tipSol = tipLamports / 1e9;
  const feeSol = networkFee + tipSol;
  // Native balance deltas already include network fees and tips. WSOL deltas exclude both.
  const quote = legs.quote ? legs.quote / 1e9 : wrappedChange;
  const effectiveSolChange = quote === undefined ? nativeChange : quote - feeSol;
  return { measuredQuote: Boolean(legs.quote), rentPaid: legs.rentPaid, rentReturned: legs.rentReturned, tipSol, feeSol, effectiveSolChange, quoteChange: effectiveSolChange + feeSol, unknownOutgoing };
}
