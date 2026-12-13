import { NextResponse } from "next/server";
import { allowPriceRequest } from "@/lib/publicRateLimit";
import { fetchSolQuote, type SolQuote } from "@/lib/solPrice";

let cachedPrice: SolQuote | null = null;
let pendingPriceRequest: Promise<PriceResult> | null = null;
const CACHE_DURATION_MS = 60 * 1000; // 1 minute cache
const MAX_STALE_AGE_MS = 5 * CACHE_DURATION_MS;
type PriceResult = { value: SolQuote; status: "live" | "stale" } | { error: string };

function clientIdentifier(request: Request) {
  return request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
}

const responseHeaders = {
  "Cache-Control": "no-store",
};

async function fetchFreshPrice(): Promise<PriceResult> {
  const quote = await fetchSolQuote();
  if (quote) return { status: "live", value: quote };
  if (cachedPrice && Date.now() - cachedPrice.timestamp <= MAX_STALE_AGE_MS) {
    return { status: "stale", value: cachedPrice };
  }
  return { error: "Live SOL price is temporarily unavailable." };
}

export async function GET(request: Request) {
  const now = Date.now();

  if (!allowPriceRequest(clientIdentifier(request), { now })) {
    return NextResponse.json(
      { error: "Too many price requests. Please wait a moment and retry." },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } }
    );
  }

  if (cachedPrice && now - cachedPrice.timestamp < CACHE_DURATION_MS) {
    return NextResponse.json(
      { ...cachedPrice, status: "cached", ageMs: now - cachedPrice.timestamp },
      { headers: responseHeaders }
    );
  }

  pendingPriceRequest ??= fetchFreshPrice().finally(() => {
    pendingPriceRequest = null;
  });
  const result = await pendingPriceRequest;
  if ("value" in result) {
    cachedPrice = result.value;
    return NextResponse.json(
      { ...result.value, status: result.status, ageMs: Math.max(0, Date.now() - result.value.timestamp) },
      { headers: responseHeaders }
    );
  }

  return NextResponse.json(
    { error: result.error },
    { status: 503, headers: { "Cache-Control": "no-store" } }
  );
}
