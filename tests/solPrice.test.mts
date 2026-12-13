import assert from "node:assert/strict";
import test from "node:test";
import { fetchSolQuote } from "../src/lib/solPrice.ts";
import { verifySolPrice } from "../scripts/verify-sol-price.mjs";

test("SOL quote uses CoinGecko alone when available", async () => {
  const urls: string[] = [];
  const quote = await fetchSolQuote(async url => {
    urls.push(String(url));
    return Response.json({ solana: { usd: 61, usd_24h_change: -2 } });
  });
  assert.equal(quote?.price, 61);
  assert.equal(quote?.change24h, -2);
  assert.equal(urls.length, 1);
});

test("rate limits, broken responses and timeouts fall back to Coinbase SOL-USD", async () => {
  for (const fail of [() => new Response(null, { status: 429 }), () => Response.json({ solana: { usd: 0 } }),
    () => new Response("bad json"), () => { throw new Error("timeout"); }]) {
    const result = await fetchSolQuote(async url => {
      if (String(url).includes("coingecko")) return fail();
      assert.equal(String(url), "https://api.exchange.coinbase.com/products/SOL-USD/stats");
      return Response.json({ last: "75.00", open: "100.00" });
    });
    assert.equal(result?.price, 75);
    assert.equal(result?.change24h, -25);
  }
  assert.equal(await fetchSolQuote(async () => Response.json({ last: "0", open: "10" })), null);
});

test("monitor retries a transient staging 503 but never passes stale, invalid or persistently failed prices", async () => {
  const waits: number[] = [];
  const wait = async (millis: number) => { waits.push(millis); };
  const failed = () => new Response(null, { status: 503 });
  const healthy = () => Response.json({ price: 99, status: "cached" });
  assert.equal(await verifySolPrice("https://example.test", "staging", async () => waits.length ? healthy() : failed(), wait), "cached");
  assert.deepEqual(waits, [2000]);
  for (const request of [failed, () => Response.json({ price: 90, status: "stale" }), () => { throw new Error("offline"); }]) {
    waits.length = 0;
    await assert.rejects(verifySolPrice("https://example.test", "staging", request, wait), /staging SOL price failed/);
    assert.deepEqual(waits, [2000, 4000]);
  }
  waits.length = 0;
  await assert.rejects(verifySolPrice("https://example.test", "staging", () => Response.json({ price: -1, status: "live" }), wait), /invalid quote/);
  assert.deepEqual(waits, []);
});
