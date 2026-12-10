import assert from "node:assert/strict";
import test from "node:test";
import { receiptEvidence, walletSwapCosts } from "../src/lib/walletReceipt.ts";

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
  const result = walletSwapCosts("owner", [payment("other", 100)], [
    payment("96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5", 1200000),
  ], 0.000005, -0.5012051);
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
  const buy = walletSwapCosts("owner", [ata, funding, other], [create, transfer("wrapped", "pool", "90000000"), close], 0.000221298, -0.092888648);
  assert.equal(buy.quoteChange, -0.09);
  assert.deepEqual(buy.unknownOutgoing, [{ destination: "third-party", lamports: 900000 }]);
  assert.equal(buy.rentPaid, 754475);
  assert.equal(buy.rentReturned, 754475);
  const tip = { program: "system", parsed: { type: "transfer", info: {source: "owner", destination: "astraEJ2fEj8Xmy6KLG7B3VfbKfsHXhHrNdCQx7iGJK", lamports: 1000000} } };
  const sell = walletSwapCosts("owner", [ata, tip], [transfer("pool", "wrapped", "14890629"), close], 0.000157482, 0.014338716);
  assert.equal(sell.quoteChange, 0.014890629);
  assert.equal(Math.round((buy.effectiveSolChange + sell.effectiveSolChange) * 1e9), -76488151);
});
