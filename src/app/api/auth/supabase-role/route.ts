import { previewOwner } from "@/lib/investingAccess";
import { eligibleMember } from "@/lib/usageEligibility";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";
import { after, NextResponse } from "next/server";
import {
  FirebaseAdminConfigurationError,
  getFirebaseAdmin,
  verifyFirebaseUser,
} from "@/lib/firebase-admin";

/**
 * Firebase third-party auth bridge for Supabase. A caller can only attach the
 * required Postgres role to their own verified Firebase account.
 */
export async function POST(request: Request) {
  try {
    const decoded = await verifyFirebaseUser(request);
    if (!decoded) return NextResponse.json({ error: "Sign in again and retry." }, { status: 401 });

    const { auth } = getFirebaseAdmin();
    const user = await auth.getUser(decoded.uid);
    if (user.customClaims?.role !== "authenticated") {
      await auth.setCustomUserClaims(decoded.uid, {
        ...user.customClaims,
        role: "authenticated",
      });
    }
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    if (previewOwner(decoded, user)) {
      headers.set("X-Investing-Preview", "enabled");
    }
    // Never block authentication on optional reporting.
    if (!user.disabled && eligibleMember(user.uid, user.email, user.emailVerified,
        headers.has("X-Investing-Preview"), process.env.USAGE_EXCLUDED_UIDS ?? "")) {
      after(async () => {
        try {
          const { error } = await getSupabaseAdminClient().rpc("note_member_visit", {
            member_id: user.uid, visible: false,
          });
          if (error) console.warn("Account usage count unavailable");
        } catch { console.warn("Account usage count unavailable"); }
      });
    }
    return NextResponse.json({ updated: true }, { headers });
  } catch (error) {
    const status = error instanceof FirebaseAdminConfigurationError ? 503 : 401;
    return NextResponse.json(
      { error: status === 503 ? "Authentication bridge is not configured." : "Your sign-in has expired. Sign in again and retry." },
      { status },
    );
  }
}
