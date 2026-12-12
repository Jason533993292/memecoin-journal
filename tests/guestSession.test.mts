import test from "node:test";
import assert from "node:assert/strict";
import { clearGuestTrades, GUEST_TRADES_KEY, readGuestTrades, writeGuestTrades } from "../src/lib/guestSession.ts";

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

const trade = {
  id: "guest-1", ca: "mint", name: "Demo", symbol: "DEMO", wallet: "Paper", result: "Win" as const,
  boughtSol: 1, pnlSol: 0.25, mistakes: [], createdAt: Date.now(),
};

test("guest trades stay in the provided tab-scoped storage and can be cleared", () => {
  const storage = new MemoryStorage() as unknown as Storage;
  assert.equal(writeGuestTrades([trade], storage), true);
  assert.deepEqual(readGuestTrades(storage), [trade]);
  clearGuestTrades(storage);
  assert.equal(storage.getItem(GUEST_TRADES_KEY), null);
});

test("guest storage rejects corrupt entries instead of importing them", () => {
  const storage = new MemoryStorage() as unknown as Storage;
  storage.setItem(GUEST_TRADES_KEY, JSON.stringify([{ id: "bad", name: "Missing financial fields" }, trade]));
  assert.deepEqual(readGuestTrades(storage), [trade]);
});

test("the 201st guest trade is refused without losing the oldest trade", async () => {
  const { writeTransientGuestTrades, readTransientGuestTrades, clearTransientGuestTrades } = await import("../src/lib/guestSession.ts");
  const batch = Array.from({ length: 200 }, (_, i) => ({ ...trade, id: String(i) }));
  assert.ok(writeTransientGuestTrades(batch));
  assert.equal(writeTransientGuestTrades([trade, ...batch]), false);
  assert.deepEqual(readTransientGuestTrades(), batch);
  clearTransientGuestTrades();
});
