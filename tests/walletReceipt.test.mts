import assert from "node:assert/strict";
import test from "node:test";
import { buildWalletPositions, walletNetSol, type WalletEventLike } from "../src/lib/walletPositions.ts";
import { readWalletReceipt, receiptEvidence, walletSwapCosts } from "../src/lib/walletReceipt.ts";

const venue = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
test("a nested venue swap is recognized but an unknown program or liquidity instruction is not", () => {
  const logs = ["Program Router invoke [1]", `Program ${venue} invoke [2]`];
  assert.equal(receiptEvidence([...logs, "Program log: Instruction: Swap2"], [], "wallet"), "swap");
  assert.equal(receiptEvidence([...logs, "Program log: Instruction: AddLiquidity"], [], "wallet"), "unknown");
  assert.equal(receiptEvidence([...logs, `Program ${venue} success`, "Program log: Instruction: Swap2"], [], "wallet"), "unknown");
});
test("plain token and native transfers remain transfers even alongside a payment", () => {
  const token = {program:"spl-token", parsed:{type:"transferChecked"}};
  const payment = {program:"system", parsed:{type:"transfer",info:{source:"wallet"}}};
  assert.equal(receiptEvidence([], [token], "wallet"), "token-transfer");
  assert.equal(receiptEvidence([], [payment, token], "wallet"), "native-transfer");
  assert.equal(receiptEvidence([], [token, {programId:"unknown"}], "wallet"), "unknown");
});

test("Raydium CPMM swaps are recognized and deposits stay unsupported", () => {
  const invoke = "Program CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C invoke [1]";
  for (const instruction of ["SwapBaseInput", "SwapBaseOutput"]) {
    assert.equal(receiptEvidence([invoke, "Program log: Instruction: " + instruction], [], "wallet"), "swap");
  }
  assert.equal(receiptEvidence([invoke, "Program log: Instruction: Deposit"], [], "wallet"), "unknown");
});

test("native tips are counted once and unknown payments are identified for review", () => {
  const payment = (destination: string, lamports: number) => ({
    program: "system", parsed: { type: "transfer", info: { source: "owner", destination, lamports } },
  });
  const result = walletSwapCosts("owner", [payment("other", 100)], [{ index: 0, instructions: [
    payment("96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5", 1200000),
  ] }], 0.000005, -0.5012051);
  assert.equal(Math.round(result.quoteChange * 1e9), -500000100);
  assert.equal(Math.round(result.feeSol * 1e9), 1205000);
  assert.deepEqual(result.unknownOutgoing, [{ destination: "other", lamports: 100 }]);
});

test("isolates WSOL fills from funding, side payments and refundable rent", () => {
  const mint = "So11111111111111111111111111111111111111112";
  const ata = { program: "spl-associated-token-account", parsed: { type: "createIdempotent", info: {wallet: "owner", account: "wrapped", mint} } };
  const transfer = (source: string, destination: string, amount: string) => ({
    program: "spl-token", parsed: { type: "transferChecked", info: { source, destination, mint, tokenAmount: {amount} } },
  });
  const create = { program: "system", parsed: { type: "createAccount", info: {source: "owner", newAccount: "wrapped", lamports: 754475} } };
  const funding = { program: "system", parsed: { type: "transfer", info: {source: "owner", destination: "wrapped", lamports: 90000000} } };
  const other = { program: "system", parsed: { type: "transfer", info: {source: "owner", destination: "third-party", lamports: 900000} } };
  const close = { program: "spl-token", parsed: { type: "closeAccount", info: {account: "wrapped", destination: "owner"} } };
  const buy = walletSwapCosts("owner", [ata, funding, other], [{ index: 0, instructions: [create, transfer("wrapped", "pool", "90000000"), close] }], 0.000221298, -0.092888648);
  assert.equal(buy.quoteChange, -0.09);
  assert.deepEqual(buy.unknownOutgoing, [{ destination: "third-party", lamports: 900000 }]);
  assert.equal(buy.rentPaid, 754475);
  assert.equal(buy.rentReturned, 754475);
  const tip = { program: "system", parsed: { type: "transfer", info: {source: "owner", destination: "astraEJ2fEj8Xmy6KLG7B3VfbKfsHXhHrNdCQx7iGJK", lamports: 1000000} } };
  const sell = walletSwapCosts("owner", [ata, tip], [{ index: 0, instructions: [transfer("pool", "wrapped", "14890629"), close] }], 0.000157482, 0.014338716);
  assert.equal(sell.quoteChange, 0.014890629);
  assert.equal(Math.round((buy.effectiveSolChange + sell.effectiveSolChange) * 1e9), -76488151);
});

const pump = { programId: "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P" };
const tokenAccounts = { keys: ["owner", "tokens"], after: [{ accountIndex: 1, owner: "owner", mint: "coin" }] };
const received = {
  program: "spl-token", stackHeight: 2, parsed: { type: "transferChecked", info: {
    mint: "coin", authority: "curve", destination: "tokens", tokenAmount: { amount: "148518862774" },
  } },
};
const payment = (destination: string, lamports: number, stackHeight = 1) => ({
  program: "system", stackHeight, parsed: { type: "transfer", info: { source: "owner", destination, lamports } },
});
const principal = payment("curve", 50000000, 2);
const deposit = {
  program: "system", parsed: { type: "createAccount", info: { source: "owner", newAccount: "tokens", lamports: 767350 } },
};

test("a native Pump buy and wrapped sale isolate rent and both side payments across replays", () => {
  // Synthetic accounts with the exact lamport and token amounts from the reported round trip.
  const buy = walletSwapCosts("owner", [{}, pump, payment("other-a", 5000)], [
    { index: 0, instructions: [deposit] },
    { index: 1, instructions: [received, principal] },
  ], 0.0000425, -0.05081485, undefined, tokenAccounts);
  const mint = "So11111111111111111111111111111111111111112";
  const wrapped = { program: "spl-associated-token-account", parsed: { type: "createIdempotent", info: { wallet: "owner", account: "wrapped", mint } } };
  const sell = walletSwapCosts("owner", [wrapped, {}, payment("other-b", 5000),
    { program: "spl-token", parsed: { type: "closeAccount", info: { account: "wrapped", destination: "owner" } } },
  ], [
    { index: 0, instructions: [{ program: "system", parsed: { type: "createAccount", info: { source: "owner", newAccount: "wrapped", lamports: 754475 } } }] },
    { index: 1, instructions: [{ program: "spl-token", parsed: { type: "transferChecked", info: {
      source: "pool", destination: "wrapped", mint, tokenAmount: { amount: "108205033" },
    } } }] },
  ], 0.000034925, 0.108165108);
  const events: WalletEventLike[] = [buy, sell].map((costs, i) => ({
    id: String(i), wallet_link_id: "wallet", signature: "receipt-" + i, event_index: 0,
    block_time: new Date(i * 1000).toISOString(), mint: "coin", direction: i ? "sell" : "buy",
    sol_change: costs.effectiveSolChange, token_change: i ? -148518.862774 : 148518.862774,
    fee_sol: costs.feeSol, status: "needs_review", source: "rpc",
    raw: { ...costs, balanceBefore: i ? 148518.862774 : 0, balanceAfter: i ? 0 : 148518.862774 },
  }));
  const positions = buildWalletPositions([...events, ...events]);
  assert.equal(positions.length, 1);
  const [position] = positions;
  assert.equal(position.status, "closed");
  assert.equal(position.fills.length, 2);
  assert.equal(position.measuredQuotes, true);
  assert.equal(position.rentPaid - position.rentReturned, 767350);
  assert.deepEqual(position.unknownOutgoing.map(t => [t.destination, t.lamports]), [["other-a", 5000], ["other-b", 5000]]);
  assert.equal(Math.round(position.boughtSol * 1e9), 50000000);
  assert.equal(Math.round(position.soldSol * 1e9), 108205033);
  assert.equal(Math.round(position.feesSol * 1e9), 77425);
  assert.equal(walletNetSol(position), 0.058127608);
  assert.deepEqual(buildWalletPositions(events, new Set(position.signatures)), []);
});

test("only the exact curve payment is matched, even when a separate payment goes to that address", () => {
  const tip = payment("96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5", 100000);
  const buy = walletSwapCosts("owner", [pump, payment("curve", 5000), tip],
    [{ index: 0, instructions: [received, principal] }], 0.000005, -0.05011, undefined, tokenAccounts);
  assert.equal(buy.quoteChange, -0.05);
  assert.equal(buy.effectiveSolChange, -0.050105);
  assert.deepEqual(buy.unknownOutgoing, [{ destination: "curve", lamports: 5000 }]);
});

test("unrelated, ambiguous or nested transfers cannot prove a native purchase", () => {
  for (const instructions of [
    [received, principal, payment("curve", 5000, 2)],
    [received, principal, payment("protocol", 5000, 2)],
    [received, { ...principal, stackHeight: 3 }],
    [received, payment("unrelated", 50000000, 2)],
    [received],
  ]) {
    const costs = walletSwapCosts("owner", [pump, { programId: "other" }],
      [{ index: 0, instructions }, { index: 1, instructions: [received, principal] }],
      0.000005, -0.100005, undefined, tokenAccounts);
    assert.equal(costs.measuredQuote, false);
    assert.equal(costs.unknownOutgoing.length, instructions.length);
  }
});

test("balance estimates remove both deposits and refunds without counting fees twice", () => {
  const buy = walletSwapCosts("owner", [deposit], [], 0.000005, -0.05077235, undefined, tokenAccounts);
  assert.equal(buy.measuredQuote, false);
  assert.equal(buy.quoteChange, -0.05);
  const close = { program: "spl-token", parsed: { type: "closeAccount", info: { account: "tokens", destination: "owner" } } };
  const sell = walletSwapCosts("owner", [close], [], 0.000005, 0.10076235, undefined,
    { keys: tokenAccounts.keys, before: tokenAccounts.after, preBalances: [0, 767350] });
  assert.equal(sell.quoteChange, 0.1);
  assert.equal(sell.effectiveSolChange, 0.099995);
});

const expected = { signature: "verified-signature" };
const example = {
  blockTime: 1766000000,
  transaction: { signatures: [expected.signature], message: { accountKeys: [{ pubkey: "wallet" }, "token"], instructions: [] } },
  meta: {
    fee: 5000, err: null, preBalances: [1000000000, 0], postBalances: [899995000, 0],
    preTokenBalances: [],
    postTokenBalances: [{ mint: "a", owner: "wallet", accountIndex: 1, uiTokenAmount: { amount: "1", decimals: 9, uiAmount: null } }],
    logMessages: ["Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 invoke [1]", "Program log: Instruction: Route"],
  },
};

test("a successful RPC response is insufficient if this wallet's receipt is missing, mismatched or failed", () => {
  for (const bad of [null, {}, { ...example, blockTime: null }, ...[
    { err: { InstructionError: [1] } }, { fee: undefined }, { postBalances: [] },
    { preTokenBalances: undefined }, { postTokenBalances: [{ mint: "coin", owner: "wallet" }] },
    { preBalances: [1000000000] }, { postTokenBalances: [null] },
    { postTokenBalances: [{ mint: "coin", owner: "wallet", uiTokenAmount: { uiAmountString: " " } }] },
  ].map(patch => ({ ...example, meta: { ...example.meta, ...patch } }))]) {
    assert.equal(readWalletReceipt(bad, expected, "wallet"), undefined);
  }
  assert.equal(readWalletReceipt(example, { signature: "other-signature" }, "wallet"), undefined);
  assert.equal(readWalletReceipt(example, expected, "unrelated-wallet"), undefined);
});

test("receipt parsing retains the smallest token balance and never calls a multi-token route a single sale", () => {
  const receipt = readWalletReceipt(example, expected, "wallet")!;
  assert.equal(receipt.tradedTokens[0].change, 1e-9);
  assert.equal(receipt.tradedTokens[0].direction, "buy");
  assert.equal(receipt.costs.quoteChange, -0.1);
  assert.equal(receipt.feeSol, 0.000005);
  const twoTokens = { ...example.meta, preTokenBalances: [{ ...example.meta.postTokenBalances[0], mint: "b" }] };
  const ambiguous = readWalletReceipt({ ...example, meta: twoTokens }, expected, "wallet")!;
  assert.deepEqual(ambiguous.tradedTokens.map(t => t.direction), ["unknown", "unknown"]);
});

test("the wallet can be present only as token owner on a transfer and pays no network fee", () => {
  const message = { accountKeys: ["payer","token"], instructions: [{ program:"spl-token",parsed:{ type:"transferChecked" } }] };
  const tx = { ...example, transaction: { ...example.transaction, message }, meta: { ...example.meta, logMessages: [] } };
  const receipt = readWalletReceipt(tx, expected, "wallet")!;
  assert.equal(receipt.tradedTokens[0].direction, "transfer");
  assert.equal(receipt.feeSol, 0);
  assert.equal(receipt.solChange, 0);
});
