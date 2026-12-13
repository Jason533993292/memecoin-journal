import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import clock, { coveredThisSlot, dispatch, slotStart } from "../ops/service-monitor/clock.mjs";

const start = Date.parse("2026-12-13T00:17:00Z");
const period = 30 * 60_000;
const workflow = readFileSync(new URL("../.github/workflows/service-monitor.yml", import.meta.url), "utf8");
const config = JSON.parse(readFileSync(new URL("../ops/service-monitor/wrangler.jsonc", import.meta.url), "utf8"));

test("the Worker runtime accepts the clock's redirect rejection policy", () => {
  // Node supports redirect: "error" natively. Older Workers reject the request before sending it.
  const flags: string[] = config.compatibility_flags ?? [];
  assert.ok(config.compatibility_date >= "2026-12-22" || flags.includes("fetch_redirect_error"));
  assert.ok(!flags.includes("no_fetch_redirect_error"));
});

test("48 UTC windows a day, including the previous day and the seven-minute fallback", () => {
  assert.deepEqual(config.triggers.crons, ["17,47 * * * *"]);
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.equal(clock.fetch, undefined);
  assert.match(workflow, /cron: "24,54 \* \* \* \*"/);
  for (let i = 0; i < 48; i++) {
    const time = start + i * period;
    assert.equal(slotStart(time - 1), time - period);
    assert.equal(slotStart(time), time);
    assert.equal(slotStart(time + 7 * 60_000), time);
    assert.equal(slotStart(time + period - 1), time);
  }
});

test("skip only an already successful check on the same revision in this window", async () => {
  const context = { repo: { owner: "owner", repo: "repo" }, sha: "abc", runId: 7 };
  const prior = { id: 1, head_branch: "main", head_sha: "abc", conclusion: "success", created_at: new Date(start).toISOString() };
  const runs: (typeof prior)[] = [];
  const github = { rest: { actions: { listWorkflowRuns: async (params: Record<string, string>) => {
    assert.equal(params.branch, "main");
    assert.equal(params.workflow_id, "service-monitor.yml");
    return { data: { workflow_runs: runs } };
  } } } };
  const now = start + 7 * 60_000;
  assert.equal(await coveredThisSlot(github, context, now), false);
  runs.push({ ...prior, id: 7 }, { ...prior, head_branch: "dev" }, { ...prior, head_sha: "old" },
    { ...prior, conclusion: "failure" }, { ...prior, created_at: new Date(start - 1).toISOString() });
  assert.equal(await coveredThisSlot(github, context, now), false);
  runs.push(prior);
  assert.equal(await coveredThisSlot(github, context, now), true);
  assert.equal(await coveredThisSlot(github, context, now + period), false);
});

test("retry transient clock failures, only dispatch the main service monitor", async () => {
  const delays: number[] = [];
  let requests = 0;
  await dispatch("fixture", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.github.com/repos/Jason533993292/memecoin-journal/actions/workflows/service-monitor.yml/dispatches");
    assert.equal(init.redirect, "error");
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(String(init.body)), { ref: "main", inputs: { clock: "true" } });
    if (++requests === 1) throw new Error("offline");
    return new Response(null, { status: requests === 2 ? 429 : 204 });
  }, async (ms: number) => { delays.push(ms); });
  assert.deepEqual(delays, [5000, 20000]);
  assert.equal(requests, 3);
});

test("do not retry bad credentials, leak error bodies or replay obsolete ticks", async () => {
  await clock.scheduled({ scheduledTime: 0 }, {});
  await assert.rejects(dispatch(" "), /Missing MONITOR_DISPATCH_TOKEN/);
  let calls = 0;
  await assert.rejects(dispatch("fixture", async () => {
    calls++;
    return new Response("sensitive provider message", { status: 401 });
  }, async () => {}), { message: "Monitor dispatch failed: 401" });
  assert.equal(calls, 1);
  await assert.rejects(dispatch("fixture", async () => {
    calls++;
    return new Response(null, { status: 503 });
  }, async () => {}), /failed: 503/);
  assert.equal(calls, 4);
});
