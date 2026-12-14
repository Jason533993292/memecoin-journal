import assert from "node:assert/strict";
import test from "node:test";
import { readSignInIntent, rememberRedirect, setSignInIntent } from "../src/lib/signInIntent.ts";

test("sign-in resumes only the chosen UI action and never stores feedback text", () => {
  const saved = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  };
  Object.defineProperty(globalThis, "window", { value: { sessionStorage }, configurable: true });
  try {
    setSignInIntent({ feature: "feedback", feedback: { category: "bug", message: "unsent text" } });
    assert.equal(readSignInIntent()?.feedback?.message, "unsent text");
    assert.equal(saved.size, 0);
    rememberRedirect();
    const [[key, json]] = [...saved];
    assert.deepEqual(Object.keys(JSON.parse(json)).sort(), ["at", "feature"]);
    setSignInIntent(null);
    assert.equal(readSignInIntent(), null);
    const at = Date.now();
    saved.set(key, JSON.stringify({ feature: "wallet-sync", at }));
    assert.deepEqual(readSignInIntent(), { feature: "wallet-sync" });
    setSignInIntent(null);
    assert.equal(saved.size, 0);
    for (const feature of ["https://example.com", "constructor", "__proto__", "investing", "delete-account"]) {
      saved.set(key, JSON.stringify({ feature, at }));
      assert.equal(readSignInIntent(), null);
    }
    for (const invalid of ["{", "null", '{"feature":"trade"}', JSON.stringify({ feature: "trade", at: at - 900001 })]) {
      saved.set(key, invalid);
      assert.equal(readSignInIntent(), null);
    }
    setSignInIntent({ feature: "rules" });
    setSignInIntent(null);
    assert.equal(readSignInIntent(), null);
  } finally {
    setSignInIntent(null);
    Reflect.deleteProperty(globalThis, "window");
  }
});
