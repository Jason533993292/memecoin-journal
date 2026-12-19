import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getFirebaseAdmin, readBoundedJson, verifyFirebaseUser } from "@/lib/firebase-admin";
import { canUseInvesting, previewOwner } from "@/lib/investingAccess";
import {
  emptyInvestingBook,
  investingLimit,
  parseInvestingBook,
  parseInvestingUpdate,
} from "@/lib/investing";
import type { Database, Json } from "@/lib/database.types";

const key = "preferences";
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");
const reply = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const conflict = () =>
  reply({ error: "Records changed in another tab. Reload the latest version before saving." }, 409);

function preferences(value: Json | undefined): Record<string, Json | undefined> {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

async function ownerId(request: Request) {
  try {
    const token = await verifyFirebaseUser(request);
    if (!token?.uid || !canUseInvesting(token.email, token.email_verified)) return null;
    const account = await getFirebaseAdmin().auth.getUser(token.uid);
    return previewOwner(token, account) ? token.uid : null;
  } catch {
    return null;
  }
}

// Scope each request to the same Firebase identity and row-level restrictions as
// the rest of the journal. Never cache a user token in a shared database client.
function database(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!url || !key || !token) throw new Error("Missing session configuration.");
  return createClient<Database>(url, key, {
    accessToken: async () => token,
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function GET(request: Request) {
  const uid = await ownerId(request);
  if (!uid) return reply({ error: "Not found." }, 404);
  try {
    const { data, error } = await database(request)
      .from("user_settings")
      .select("data,updated_at")
      .eq("user_id", uid)
      .eq("setting_key", key)
      .maybeSingle();
    if (error) throw error;
    const prefs = preferences(data?.data);
    const saved = prefs.cryptoInvestingPreview;
    return reply({
      book: saved === undefined ? emptyInvestingBook() : parseInvestingBook(saved),
      version: data?.updated_at ?? null,
      usedBytes: bytes(prefs),
    });
  } catch {
    return reply({ error: "Could not load investing records. No changes were made." }, 503);
  }
}

export async function PUT(request: Request) {
  const uid = await ownerId(request);
  if (!uid) return reply({ error: "Not found." }, 404);
  const parsed = await readBoundedJson(request, 500_000);
  if (!("data" in parsed) || !parsed.data || typeof parsed.data !== "object")
    return reply({ error: "Invalid request." }, 400);
  const input = parsed.data as { book?: unknown; version?: unknown; schema?: unknown };
  if (input.version !== null && typeof input.version !== "string")
    return reply({ error: "Reload before saving." }, 400);
  let book;
  try {
    book = parseInvestingUpdate(input.book);
  } catch (e) {
    return reply({ error: e instanceof Error ? e.message : "Invalid records." }, 400);
  }
  try {
    const db = database(request);
    const existing = await db
      .from("user_settings")
      .select("data,updated_at")
      .eq("user_id", uid)
      .eq("setting_key", key)
      .maybeSingle();
    if (existing.error) throw existing.error;
    if ((existing.data?.updated_at ?? null) !== input.version) return conflict();
    const prefs = preferences(existing.data?.data);
    const previous = preferences(prefs.cryptoInvestingPreview);
    // An open tab running the old editor silently drops new fields on save.
    if (
      input.schema !== 2 &&
      prefs.cryptoInvestingPreview &&
      (previous.swings ||
        previous.strategies ||
        previous.marks ||
        (Array.isArray(previous.transactions) &&
          previous.transactions.some((t) => typeof preferences(t).quantity === "string")))
    ) {
      return reply({ error: "Refresh this tab to use the current investing editor." }, 409);
    }
    const merged = { ...prefs, cryptoInvestingPreview: book as unknown as NonNullable<Json> };
    const usedBytes = bytes(merged);
    if (usedBytes > investingLimit) {
      return reply(
        {
          error: "Preview storage is full. Export your records, then shorten notes or remove unused entries.",
        },
        400,
      );
    }
    const previousTime = existing.data ? Date.parse(existing.data.updated_at) : 0;
    const updatedAt = new Date(Math.max(Date.now(), previousTime + 1)).toISOString();
    const row = { user_id: uid, setting_key: key, data: merged, updated_at: updatedAt };
    const result =
      input.version === null
        ? await db.from("user_settings").insert(row).select("updated_at")
        : await db
            .from("user_settings")
            .update(row)
            .eq("user_id", uid)
            .eq("setting_key", key)
            .eq("updated_at", input.version)
            .select("updated_at");
    if (result.error && result.error.code !== "23505") throw result.error;
    if (result.error || result.data?.length !== 1) return conflict();
    return reply({ version: result.data[0].updated_at, usedBytes });
  } catch {
    return reply({ error: "Investing records could not be saved. Check your connection and retry." }, 503);
  }
}
