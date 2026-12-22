import { createHash } from "node:crypto";
import { allowPriceRequest } from "@/lib/publicRateLimit";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";

export async function POST(request: Request) {
  const reply = (status: number) => new Response(null, { status });
  const headers = request.headers;
  if (headers.get("sec-fetch-site") !== "same-origin" || headers.get("dnt") === "1" ||
      headers.get("sec-gpc") === "1" || headers.get("x-visit-consent") !== "allow") return reply(403);
  const id = headers.get("x-visit-id") ?? "";
  const mode = headers.get("x-visit-mode");
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)
      || (mode !== "guest" && mode !== "public")) return reply(400);
  const client = headers.get("x-real-ip") || headers.get("x-forwarded-for")?.split(",")[0] || "unknown";
  if (!allowPriceRequest("visit:" + client, { maxRequests: 30 }) ||
      !allowPriceRequest("visit:global-limit", { maxRequests: 120 })) return reply(429);
  try {
    const { error } = await getSupabaseAdminClient().rpc("note_guest_visit", {
      browser_hash_id: createHash("sha256").update(id).digest("hex"),
      in_guest: mode === "guest",
    });
    return reply(error ? 503 : 204);
  } catch { return reply(503); }
}
