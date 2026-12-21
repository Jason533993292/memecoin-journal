import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";
import * as receipts from "../src/lib/walletReceipt.ts";
import * as windows from "../src/lib/walletSyncWindow.ts";
import * as webhook from "../src/lib/walletWebhookInput.ts";
import { buildWalletPositions, walletNetSol, type WalletEventLike } from "../src/lib/walletPositions.ts";

const source = readFileSync(new URL("../src/lib/walletSyncServer.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function harness() {
  const link = { id: "linked", user_id: "owner", address: "test-wallet", last_synced_signature: null as string | null };
  const events = new Map<string, WalletEventLike>();
  const state = { noHistory:false, providerDown:false, broken: true, race: false, failWrite: false };
  // Exercise the real Supabase query builder. Only the transport is replaced.
  const db = createClient("https://fixture.invalid", "synthetic", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (target, options) => {
      const url = new URL(String(target));
      const body = options?.body ? JSON.parse(String(options.body)) : null;
      if (url.pathname.endsWith("/wallet_links")) {
        assert.equal(url.searchParams.get("user_id"), "eq.owner");
        assert.equal(url.searchParams.get("id"), "eq.linked");
        if (options?.method === "PATCH") {
          if (state.race) link.last_synced_signature = "other-tab";
          if ("last_synced_signature" in body && url.searchParams.get("last_synced_signature") !==
              (link.last_synced_signature ? "eq." + link.last_synced_signature : "is.null")) return Response.json([]);
          Object.assign(link, body);
          return Response.json([{ id: link.id }]);
        }
        return Response.json(link);
      }
      assert.ok(url.pathname.endsWith("/wallet_events"));
      if (options?.method === "POST") {
        assert.equal(url.searchParams.get("on_conflict"), "wallet_link_id,signature,event_index");
        if (state.failWrite) return Response.json({ message: "write failed" }, { status: 400 });
        for (const row of body) {
          const key = [row.wallet_link_id, row.signature, row.event_index].join(":");
          events.set(key, { ...row, id: key, status: events.get(key)?.status ?? "needs_review" });
        }
        return new Response(null, { status: 201 });
      }
      return Response.json([...events.values()]);
    } },
  });
  const reply = ({ id, params: [signature] }: { id: number; params: string[] }) => {
    const buy = signature === "entry";
    const tokens = [{ mint: "fixture", owner: link.address, uiTokenAmount: { uiAmount: 100 } }];
    return { id, result: {
      blockTime: buy ? 1766000000 : 1766000010,
      transaction: { signatures: [!buy && state.broken ? "wrong" : signature], message: { accountKeys: [link.address], instructions: [] } },
      meta: {
        err: null, fee: 5000, preBalances: [2000000000], postBalances: [buy ? 999995000 : 3199995000],
        preTokenBalances: buy ? [] : tokens, postTokenBalances: buy ? tokens : [],
        logMessages: ["Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 invoke [1]", "Program log: Instruction: Route"],
      },
    } };
  };
  const request = async (_: string, options: RequestInit) => {
    if (!options?.body) return Response.json([]);
    const msg = JSON.parse(String(options.body));
    if (Array.isArray(msg)) return Response.json(msg.map(reply).reverse());
    if(state.providerDown)return Response.json({}, {status:503});
    if (msg.method === "getAccountInfo") return Response.json({ result: { value: null } });
    if (msg.method === "getTransaction") return Response.json(reply(msg));
    assert.equal(msg.method, "getSignaturesForAddress");
    if(state.noHistory)return Response.json({result:[]});
    const until = msg.params[1].until;
    const history = until === "exit" ? [] : until === "entry" ? ["exit"] : ["exit", "entry"];
    return Response.json({ result: history.map(signature => ({ signature, err: null })) });
  };
  const imports: Record<string, unknown> = {
    "./walletReceipt": receipts, "./walletSyncWindow": windows, "./walletWebhookInput": webhook,
    "@/lib/supabase-admin": { getSupabaseAdminClient: () => db }, "node:crypto": {}, bs58: {}, tweetnacl: {},
  };
  const api = {} as { syncWalletLink: typeof import("../src/lib/walletSyncServer.ts").syncWalletLink };
  new Function("require", "exports", "process", "fetch", "setTimeout", compiled)(
    (name: string) => { assert.ok(name in imports); return imports[name]; },
    api, { env: { SOLANA_RPC_URL: "https://fixture.invalid" } }, request, (run: () => void) => run(),
  );
  return { link, state, events, sync: (mode: "incremental" | "rescan" = "incremental", ids?: string[]) =>
    api.syncWalletLink("owner", link.id, mode, ids) };
}

test("a mismatched receipt stops the cursor, retries in order and replays without duplicates", async () => {
  const { sync, state, link, events } = harness();
  await assert.rejects(sync("rescan", ["entry", "exit"]), /No transactions were imported/);
  assert.equal(events.size, 0);
  assert.equal((await sync()).incomplete, true);
  assert.equal(link.last_synced_signature, "entry");
  assert.equal(events.size, 1);
  state.broken = false;
  assert.equal((await sync()).cursor, "exit");
  assert.equal((await sync()).checkedTransactions, 0);
  assert.equal((await sync("rescan")).newEvents, 0);
  assert.equal((await sync("rescan", ["entry", "exit"])).newEvents, 0);
  assert.equal(events.size, 2);
  const positions = buildWalletPositions([...events.values()]);
  assert.equal(positions.length, 1);
  assert.equal(positions[0].status, "closed");
  assert.equal(walletNetSol(positions[0]), 0.19999);
});

test("a failed write or stale second tab cannot overwrite the saved sync cursor", async () => {
  const { sync, state, link } = harness();
  state.broken = false;
  state.failWrite = true;
  await assert.rejects(sync(), /write failed/);
  assert.equal(link.last_synced_signature, null);
  state.failWrite = false;
  state.race = true;
  await assert.rejects(sync(), /changed during sync/);
  assert.equal(link.last_synced_signature, "other-tab");
  await sync("rescan");
  assert.equal(link.last_synced_signature, "other-tab");
});

test("missing wallet, drained wallet and provider failure give distinct results",async()=>{
  const {sync,state,link}=harness();
  state.noHistory=true;
  await assert.rejects(sync(), {status:404,message:/couldn’t find this wallet/});
  state.providerDown=true;
  await assert.rejects(sync(), (error:Error & {status?:number})=>Boolean(error.status && error.status>=500));
  assert.equal(link.last_synced_signature,null);
  state.noHistory=false;
  state.providerDown=false;
  state.broken=false;
  assert.equal((await sync()).checkedTransactions,2);
});
