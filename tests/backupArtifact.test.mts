import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Operational script has no declaration file.
import { logicalBackupTimestamp } from "../scripts/backup-artifact.mjs";

const now = Date.parse("2026-12-02T12:00:00Z");
const run = { id: 12, head_branch: "main", conclusion: "success", run_started_at: "2026-12-02T03:00:00Z", updated_at: "2026-12-02T11:00:00Z" };
const artifact = { name: "production-database-backup-12", expired: false, size_in_bytes: 500, expires_at: "2027-01-01T00:00:00Z" };
test("requires a successful main backup with an available nonempty artifact", () => {
  assert.equal(logicalBackupTimestamp(run, [artifact], now), Date.parse(run.run_started_at));
  for (const artifacts of [[], [{ ...artifact, expired: true }], [{ ...artifact, size_in_bytes: 0 }], [{ ...artifact, expires_at: "2026-12-01" }], [{ ...artifact, name: "unrelated" }]]) {
    assert.equal(logicalBackupTimestamp(run, artifacts, now), null);
  }
  assert.equal(logicalBackupTimestamp({ ...run, head_branch: "test" }, [artifact], now), null);
  assert.equal(logicalBackupTimestamp({ ...run, conclusion: "failure" }, [artifact], now), null);
});
test("workflow metadata updates do not make an old backup fresh", () => {
  const started = "2026-11-20T03:00:00Z";
  assert.equal(logicalBackupTimestamp({ ...run, run_started_at: started }, [artifact], now), Date.parse(started));
  assert.equal(logicalBackupTimestamp({ ...run, run_started_at: "invalid" }, [artifact], now), null);
});
