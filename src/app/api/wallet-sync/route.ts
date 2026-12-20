import { NextResponse } from "next/server";
import { consumeUserRateLimits, readBoundedJson, verifyFirebaseUser } from "@/lib/firebase-admin";
import { WalletProblem, listWalletEvents, syncWalletLink } from "@/lib/walletSyncServer";

import { getSupabaseAdminClient } from "@/lib/supabase-admin";

export const maxDuration = 60;

export async function POST(request: Request) {
  let user;
  try { user = await verifyFirebaseUser(request); } catch { user = null; }
  if (!user) return NextResponse.json({ error: "Sign in again to sync this wallet." }, { status: 401 });
  const parsed = await readBoundedJson(request, 500);
  const linkId = "data" in parsed && parsed.data && typeof parsed.data === "object" && !Array.isArray(parsed.data) && "linkId" in parsed.data && typeof parsed.data.linkId === "string" ? parsed.data.linkId : "";
  const mode = "data" in parsed && parsed.data && typeof parsed.data === "object" && !Array.isArray(parsed.data) && "mode" in parsed.data && parsed.data.mode === "rescan" ? "rescan" : "incremental";
  const rawSignatures = "data" in parsed && parsed.data && typeof parsed.data === "object" && "signatures" in parsed.data
    ? parsed.data.signatures : undefined;
  let signatures: string[] | undefined;
  if (rawSignatures !== undefined) {
    if (!Array.isArray(rawSignatures) || rawSignatures.length < 1 || rawSignatures.length > 4 ||
        !rawSignatures.every(value => typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(value))) {
      return NextResponse.json({ error: "Enter one to four Solana transaction signatures." }, { status: 400 });
    }
    signatures = [...new Set<string>(rawSignatures)];
  }
  if (!/^[0-9a-f-]{36}$/i.test(linkId)) return NextResponse.json({ error: "Invalid linked wallet." }, { status: 400 });
  try {
    const allowed = await consumeUserRateLimits(user.uid, "wallet-sync", [{ key: "minute", limit: 5, durationMs: 60_000 }, { key: "day", limit: 100, durationMs: 86_400_000 }]);
    if (!allowed) return NextResponse.json({ error: "The wallet sync limit was reached. Wait a minute before retrying. If you have reached 100 syncs today, try again tomorrow." }, { status: 429 });
    const client = getSupabaseAdminClient();
    const lease = crypto.randomUUID();
    const { data: claimed, error } = await client.from("wallet_links")
      .update({ sync_lease: lease, sync_lease_until: new Date(Date.now() + 120_000).toISOString() })
      .eq("id", linkId).eq("user_id", user.uid).or(`sync_lease_until.is.null,sync_lease_until.lt.${new Date().toISOString()}`)
      .select("id").maybeSingle();
    if (error) throw new Error("Could not start wallet sync.");
    if (!claimed) {
      const current = await client.from("wallet_links").select("id").eq("id", linkId).eq("user_id", user.uid).maybeSingle();
      if (current.error) throw current.error;
      if (!current.data) return NextResponse.json({ error: "We couldn’t find this linked wallet. Refresh Wallets, then link it again if needed." }, { status: 404 });
      return NextResponse.json({ error: "This wallet is already syncing. Wait for the current sync to finish before retrying." }, { status: 409 });
    }
    try {
      let result;
      try {
        result = await syncWalletLink(user.uid, linkId, mode, signatures);
      } catch (error) {
        await client.rpc("record_wallet_sync", { p_failed: true, p_unsupported: 0 });
        throw error;
      }
      await client.rpc("record_wallet_sync", { p_failed: !!result.incomplete, p_unsupported: result.unclassifiedTransactions });
      const events = await listWalletEvents(user.uid);
      return NextResponse.json({ result, ...events }, { headers: { "Cache-Control": "no-store" } });
    } finally {
      await client.from("wallet_links").update({ sync_lease: null, sync_lease_until: null }).eq("id",linkId).eq("user_id",user.uid).eq("sync_lease",lease);
    }
  } catch (error) {
    if (error instanceof WalletProblem) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "We couldn’t finish loading wallet activity. Reload Wallets and retry Sync wallet. Previously saved trades will not be added again." }, { status: 502 });
  }
}
