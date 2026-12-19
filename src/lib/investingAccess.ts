import { createHash } from "node:crypto";

// Server routes only. Keep the address out of JS chunks and the public source.
// The digest only reduces accidental disclosure. Firebase verifies identity.
const ownerDigest = "afd547d5d23810d9ae19ec896e35d3e328df7405bac9a932ff5ad5b86e97dfba";

export function canUseInvesting(email: unknown, verified: unknown): boolean {
  return (
    verified === true &&
    typeof email === "string" &&
    createHash("sha256").update(email.toLowerCase(), "utf8").digest("hex") === ownerDigest
  );
}

export function previewOwner(
  token: { uid: string; email?: string; email_verified?: boolean },
  account: { uid: string; email?: string; emailVerified: boolean; disabled: boolean },
) {
  return (
    !!token.uid &&
    token.uid === account.uid &&
    account.disabled === false &&
    canUseInvesting(token.email, token.email_verified) &&
    canUseInvesting(account.email, account.emailVerified)
  );
}
