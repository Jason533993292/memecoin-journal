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
