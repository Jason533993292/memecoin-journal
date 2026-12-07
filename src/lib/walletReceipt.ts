// A program invocation alone can be liquidity management. Require a swap instruction
// emitted while a known swap program is executing, including nested router calls.
const venues = new Set([
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C", // Raydium constant-product pools
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
]);

type Instruction = { program?: string; programId?: string; parsed?: { type?: string; info?: { source?: string; destination?: string; authority?: string; lamports?: number } } };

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
  "astraubkDw81n4LuutzSQ8uzHCv4BhPVhfvTcYv8SKC",
]);

export function walletSwapCosts(owner: string, instructions: Instruction[], inner: Instruction[], networkFee: number, nativeChange: number, wrappedChange?: number) {
  let tipLamports = 0;
  const unknownOutgoing: { destination: string; lamports: number }[] = [];
  for (const ix of [...instructions, ...inner]) {
    const info = ix.parsed?.info;
    if (ix.program !== "system" || ix.parsed?.type !== "transfer" || info?.source !== owner ||
        !info.destination || info.destination === owner || !Number.isSafeInteger(info.lamports) || !(info.lamports! > 0)) continue;
    if (tipAccounts.has(info.destination)) tipLamports += info.lamports!;
    else unknownOutgoing.push({ destination: info.destination, lamports: info.lamports! });
  }
  const tipSol = tipLamports / 1e9;
  const feeSol = networkFee + tipSol;
  // Native balance deltas already include network fees and tips. WSOL deltas exclude both.
  const effectiveSolChange = wrappedChange === undefined ? nativeChange : wrappedChange - feeSol;
  return { tipSol, feeSol, effectiveSolChange, quoteChange: effectiveSolChange + feeSol, unknownOutgoing };
}
