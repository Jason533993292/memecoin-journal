import { setTimeout as delay } from "node:timers/promises";

// A cold start or a short provider outage should not page the maintainer.
// Persistent failures still fail the job, including a 200 serving stale data.
export async function verifySolPrice(baseUrl, name, request = fetch, wait = delay) {
  let failure;
  for (let attempt = 1; attempt <= 3; attempt++) {
    let response;
    try {
      response = await request(`${baseUrl}/api/sol-price`, {
        cache: "no-store", signal: AbortSignal.timeout(15_000),
        headers: { "x-request-id": `monitor-price-${name}-${Date.now()}` },
      });
    } catch {
      failure = "request timed out or failed";
    }
    if (response?.ok) {
      const body = await response.json().catch(() => null);
      if (!Number.isFinite(body?.price) || body.price <= 0 ||
          !["live", "cached", "stale"].includes(body.status)) {
        throw new Error(`${name} SOL price returned an invalid quote.`);
      }
      if (body.status !== "stale") return body.status;
      failure = "stale quote";
    } else if (response) {
      failure = `HTTP ${response.status}`;
      if (response.status < 500 && ![408, 429].includes(response.status)) break;
    }
    if (attempt < 3) {
      console.warn(`${name} SOL price: ${failure}. Retrying (${attempt}/2).`);
      await wait(2_000 * attempt);
    }
  }
  throw new Error(`${name} SOL price failed: ${failure}.`);
}
