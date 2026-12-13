import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { compareSnapshots, parseSnapshot } from "../scripts/restore-drill-compare.mjs";

test("restore comparison detects policy changes even when policy counts match", () => {
  const source = parseSnapshot("policy|public.trades.owner_only|hash-a\nrows|public.trades|4");
  const restored = parseSnapshot("policy|public.trades.owner_only|hash-b\nrows|public.trades|4");
  assert.equal(compareSnapshots(source, restored).failures.length, 1);
});

test("restore comparison detects exact grants and owners", () => {
  const source = parseSnapshot("grant|public.trades.authenticated.SELECT|a\ntable_owner|public.trades|postgres");
  const restored = parseSnapshot("grant|public.trades.authenticated.SELECT|b\ntable_owner|public.trades|other");
  assert.equal(compareSnapshots(source, restored).failures.length, 2);
});

test("older backup row counts are notes, not failures", () => {
  const result = compareSnapshots(parseSnapshot("rows|public.trades|8"), parseSnapshot("rows|public.trades|6"), parseSnapshot("rows|public.trades|6"));
  assert.deepEqual(result.failures, []);
  assert.equal(result.notes.length, 1);
});

test("duplicate snapshot keys are rejected", () => {
  assert.throws(() => parseSnapshot("rows|public.trades|1\nrows|public.trades|1"), /Duplicate/);
});

test("lost backup rows fail even if production grew", () => {
  const counts = (n: number) => parseSnapshot("rows|public.trades|" + n);
  assert.equal(compareSnapshots(counts(8), counts(5), counts(6)).failures.length, 1);
});

test("empty or corrupted manifests cannot pass by matching invalid counts", () => {
  const empty = parseSnapshot("");
  assert.ok(compareSnapshots(empty, empty, empty).failures.length);
  for (const count of ["", "-1", "3.5", "1e2", "9007199254740992"]) {
    const snapshot = parseSnapshot("rows|public.trades|" + count);
    assert.ok(compareSnapshots(snapshot, snapshot, snapshot).failures.length);
  }
});

test("matching data counts do not hide changed columns, indexes or constraints", () => {
  const metadata = (value: string) => parseSnapshot(["rows|public.trades|3",
    ...["column", "index", "constraint"].map(kind => kind + "|public.trades.id|" + value),
  ].join("\n"));
  assert.equal(compareSnapshots(metadata("a"), metadata("b")).failures.length, 3);
});

test("the restore drill keeps public COPY and identity state, skips managed data, and rejects truncated rows", () => {
  const filter = fileURLToPath(new URL("../scripts/restore-drill-data.awk", import.meta.url));
  const stream = (input: string) => execFileSync("awk", ["-f", filter], { input, encoding: "utf8" });
  const copy = 'COPY "public"."user_feedback" ("id") FROM stdin;\n42\n\\.\n';
  const sequence = "SELECT pg_catalog.setval('\"public\".\"user_feedback_id_seq\"', 42, true);\n";
  const managed = 'COPY "auth"."users" ("id") FROM stdin;\n99\n\\.\n';
  assert.equal(stream(managed + copy + sequence.replace("public", "auth") + sequence), copy + sequence);
  assert.throws(() => stream(copy.slice(0, -3)));
});
