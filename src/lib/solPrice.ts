export type SolQuote = { price: number; change24h: number; timestamp: number };

// The route coalesces requests and caches the result. Fetch uncached data here
// so an upstream failure cannot turn an old price into a new "live" quote.
export async function fetchSolQuote(fetcher: typeof fetch = fetch): Promise<SolQuote | null> {
  const request = async (url: string) => {
    const response = await fetcher(url, {
      headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(3_000),
    });
    return response.ok ? response.json() : null;
  };
  try {
    const data = await request("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true");
    const price = data?.solana?.usd;
    const change = data?.solana?.usd_24h_change;
    if (Number.isFinite(price) && price > 0) {
      return { price, change24h: Number.isFinite(change) ? change : 0, timestamp: Date.now() };
    }
  } catch { /* Try the independent SOL-USD market. */ }

  try {
    const data = await request("https://api.exchange.coinbase.com/products/SOL-USD/stats");
    // Coinbase Exchange returns decimal strings, including the 24-hour open.
    const price = typeof data?.last === "string" ? Number(data.last) : NaN;
    const open = typeof data?.open === "string" ? Number(data.open) : NaN;
    const change24h = (price / open - 1) * 100;
    if (Number.isFinite(price) && price > 0 && open > 0 && Number.isFinite(open) && Number.isFinite(change24h)) {
      return { price, change24h, timestamp: Date.now() };
    }
  } catch { /* The caller can still serve a clearly marked, recent stale quote. */ }
  return null;
}
