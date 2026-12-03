import { NextResponse } from "next/server";
import { readBoundedJson, verifyFirebaseUser } from "@/lib/firebase-admin";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";
import { canUseInvesting, emptyInvestingBook, parseInvestingBook } from "@/lib/investing";
import type { Json } from "@/lib/database.types";

const key = "preferences";
function preferences(value: Json | undefined): Record<string, Json | undefined> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
export async function GET(request: Request) {
  const user = await verifyFirebaseUser(request).catch(() => null);
  if (!user || !canUseInvesting(user.email, user.email_verified)) return NextResponse.json({error: "Not found."}, {status:404});
  try {
    const { data, error } = await getSupabaseAdminClient().from("user_settings").select("data,updated_at").eq("user_id",user.uid).eq("setting_key",key).maybeSingle();
    if (error) throw error;
    const saved = preferences(data?.data).cryptoInvestingPreview;
    return NextResponse.json({book: saved ? parseInvestingBook(saved) : emptyInvestingBook(), version: data?.updated_at ?? null}, {headers:{"Cache-Control":"no-store"}});
  } catch { return NextResponse.json({error:"Investing records could not be loaded."},{status:503}); }
}
export async function PUT(request: Request) {
  const user = await verifyFirebaseUser(request).catch(() => null);
  if (!user || !canUseInvesting(user.email,user.email_verified)) return NextResponse.json({error:"Not found."},{status:404});
  const parsed = await readBoundedJson(request,500_000);
  if (!('data' in parsed) || !parsed.data || typeof parsed.data !== 'object') return NextResponse.json({error:"Invalid request."},{status:400});
  const input = parsed.data as {book?:unknown;version?:unknown};
  if (input.version !== null && typeof input.version !== 'string') return NextResponse.json({error:"Reload before saving."},{status:400});
  let book;
  try { book = parseInvestingBook(input.book); } catch (e) { return NextResponse.json({error:e instanceof Error ? e.message : "Invalid records."},{status:400}); }
  try {
    const db = getSupabaseAdminClient();
    const existing = await db.from('user_settings').select('data,updated_at').eq('user_id',user.uid).eq('setting_key',key).maybeSingle();
    if (existing.error) throw existing.error;
    if ((existing.data?.updated_at ?? null) !== input.version) return NextResponse.json({error:'Records changed. Reload before saving.'},{status:409});
    const merged = {...preferences(existing.data?.data),cryptoInvestingPreview:book as unknown as NonNullable<Json>};
    if (Buffer.byteLength(JSON.stringify(merged),'utf8') > 45_000) return NextResponse.json({error:'Private preview storage is full. Export your records before continuing.'},{status:400});
    // Always advance the version, even when two edits share a clock tick.
    const previousTime = existing.data ? Date.parse(existing.data.updated_at) : 0;
    const updatedAt = new Date(Math.max(Date.now(), previousTime + 1)).toISOString();
    const row = {user_id:user.uid,setting_key:key,data:merged,updated_at:updatedAt};
    const result = input.version === null
      ? await db.from('user_settings').insert(row).select('updated_at')
      : await db.from('user_settings').update(row).eq('user_id',user.uid).eq('setting_key',key).eq('updated_at',input.version).select('updated_at');
    if (result.error || result.data?.length !== 1) return NextResponse.json({error:"Records changed in another tab. Reload before saving."},{status:409});
    return NextResponse.json({version:result.data[0].updated_at},{headers:{"Cache-Control":"no-store"}});
  } catch { return NextResponse.json({error:"Investing records could not be saved."},{status:503}); }
}
