import { getFirebaseAdmin, verifyFirebaseUser } from "@/lib/firebase-admin";
import { canUseInvesting, previewOwner } from "@/lib/investingAccess";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";

const reply = (data: unknown, status: number) => Response.json(data, {
  status, headers: { "Cache-Control": "private, no-store", Vary: "Authorization" },
});

export async function GET(request: Request) {
  const token = await verifyFirebaseUser(request).catch(() => null);
  if (!token) return reply({}, 401);
  if (!canUseInvesting(token.email, token.email_verified)) return reply({}, 403);
  try {
    const current = await getFirebaseAdmin().auth.getUser(token.uid);
    if (!previewOwner(token, current)) return reply({}, 403);
    const { data, error } = await getSupabaseAdminClient().rpc("private_usage_counts", {
      excluded_ids: [token.uid, ...(process.env.USAGE_EXCLUDED_UIDS ?? "").split(/[\s,]+/)],
    });
    if (error || !data) return reply({}, 503);
    if (typeof data !== "object" || Array.isArray(data)) return reply({}, 503);
    const guests = await getSupabaseAdminClient().rpc("private_guest_counts");
    return reply({ ...data, visitors: guests.error ? null : guests.data }, 200);
  } catch {
    return reply({}, 503);
  }
}
