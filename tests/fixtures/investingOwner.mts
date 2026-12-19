import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import ts from "typescript";
import type * as Access from "../../src/lib/investingAccess.ts";

// Exercise the real decision logic with a synthetic allowlist. No owner email,
// credentials or production identity data are required for these tests.
export const owner = "owner@example.invalid";
const fixtureDigest = createHash("sha256").update(owner).digest("hex");
const source = readFileSync(new URL("../../src/lib/investingAccess.ts", import.meta.url), "utf8").replace(
  /const ownerDigest = "[a-f0-9]{64}"/,
  'const ownerDigest = "' + fixtureDigest + '"',
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
export const access = {} as typeof Access;
new Function("require", "exports", compiled)((name: string) => {
  if (name === "node:crypto") return { createHash };
  throw new Error("Unexpected dependency");
}, access);
