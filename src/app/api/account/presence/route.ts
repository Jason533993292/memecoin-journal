import { consumeUserRateLimits, verifyFirebaseUser } from "@/lib/firebase-admin";
import { canUseInvesting } from "@/lib/investingAccess";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";
import { eligibleMember } from "@/lib/usageEligibility";

export async function POST(request: Request) {
  const token = await verifyFirebaseUser(request).catch(() => null);
  if (!token) return new Response(null, { status: 401 });
  const reply = () => new Response(null, { status: 204 });
  if (!eligibleMember(token.uid, token.email, token.email_verified === true,
      canUseInvesting(token.email, true), process.env.USAGE_EXCLUDED_UIDS ?? "")) return reply();
  const allowed = await consumeUserRateLimits(token.uid, "presence",
    [{ key: "minute", limit: 2, durationMs: 60_000 }]);
  if (allowed) {
    const { error } = await getSupabaseAdminClient().rpc("note_member_visit", {
      member_id: token.uid, visible: true,
    });
    if (error) return new Response(null, { status: 503 });
  }
  return reply();
}
