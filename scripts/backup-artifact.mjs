// Inspect metadata only: never download backup contents.
export function logicalBackupTimestamp(run, artifacts, now = Date.now()) {
  if (run.head_branch !== "main" || run.conclusion !== "success") return null;
  const timestamp = Date.parse(run.run_started_at || run.created_at);
  if (!Number.isFinite(timestamp) || timestamp > now) return null;
  const available = artifacts.some((artifact) =>
    artifact.name === `production-database-backup-${run.id}` &&
    artifact.expired === false && artifact.size_in_bytes > 0 &&
    Date.parse(artifact.expires_at) > now
  );
  return available ? timestamp : null;
}
