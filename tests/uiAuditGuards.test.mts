import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : name.endsWith(".tsx") ? [path] : [];
  });
}

type Found = { internalAnchors: string[]; unlabeledIconButtons: string[]; unlabeledAuthInputs: string[] };

function scan(): Found {
  const found: Found = { internalAnchors: [], unlabeledIconButtons: [], unlabeledAuthInputs: [] };
  for (const file of files("src")) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const where = (node: ts.Node) => `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
    const visit = (node: ts.Node) => {
      const open = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
      if (open) {
        const tag = open.tagName.getText();
        const attrs = new Map(open.attributes.properties.filter(ts.isJsxAttribute).map((attr) => [attr.name.getText(), attr.initializer?.getText() ?? ""]));
        const spread = open.attributes.properties.some(ts.isJsxSpreadAttribute);
        // A plain <a href="/page"> reloads the whole app and leaves the user with no way back.
        if (tag === "a" && /^"\/(?!\/)/.test(attrs.get("href") ?? "")) found.internalAnchors.push(where(open));
        if (tag === "button" && !spread && ts.isJsxElement(node)) {
          const content = node.children.map((child) => ts.isJsxText(child) ? child.getText().trim() : ts.isJsxExpression(child) ? "{}" : ts.isJsxElement(child) ? `<${child.openingElement.tagName.getText()}>` : ts.isJsxSelfClosingElement(child) ? `<${child.tagName.getText()}>` : "").join("");
          const iconOnly = /^(<[A-Z][A-Za-z0-9]*>|<svg>)+$/.test(content);
          if (iconOnly && !attrs.has("aria-label") && !attrs.has("title") && !attrs.has("aria-labelledby")) found.unlabeledIconButtons.push(where(open));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}
const found = scan();

test("no internal link reloads the whole app (use next/link or an in-app panel)", () => {
  assert.deepEqual(found.internalAnchors, []);
});

test("every icon-only button has an accessible name", () => {
  assert.deepEqual(found.unlabeledIconButtons, []);
});

test("the privacy notice link opens the in-app legal panel", () => {
  const source = readFileSync("src/components/PrivacyAnalytics.tsx", "utf8");
  assert.match(source, /import LegalModal from/);
  assert.match(source, /<LegalModal kind=\{legal\}/);
  assert.match(source, /onClick=\{\(\) => setLegal\("privacy"\)\}/);
  assert.match(source, /legal !== null \? null/, "the banner must hide while the panel is open so it cannot cover it");
});

test("legal pages hide app links when embedded and open external links in a new tab", () => {
  for (const page of ["src/app/privacy/page.tsx", "src/app/terms/page.tsx"]) {
    const source = readFileSync(page, "utf8");
    assert.match(source, /embedded === "1"/, page);
    assert.match(source, /\{!embedded && <nav/, page);
    for (const tag of source.match(/<a [^>]*href="https?:[^>]*>/g) ?? []) assert.match(tag, /target="_blank"/, `${page}: ${tag}`);
  }
});

test("the wallet header uses a fixed-size icon box with a wallet icon", () => {
  const source = readFileSync("src/components/WalletSyncPanel.tsx", "utf8");
  assert.doesNotMatch(source, /WalletCards/);
  assert.equal((source.match(/inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700"\s*>\s*<Wallet size=\{18\}/g) ?? []).length, 2);
});

test("sign-in labels are tied to their inputs", () => {
  const auth = readFileSync("src/components/AuthModal.tsx", "utf8");
  assert.match(auth, /htmlFor="auth-email"/); assert.match(auth, /id="auth-email"/);
  assert.match(auth, /htmlFor="auth-password"/); assert.match(auth, /id="auth-password"/);
});
