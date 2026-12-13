// A timer only. Health and backup credentials stay in the GitHub workflow.
const endpoint = "https://api.github.com/repos/Jason533993292/memecoin-journal/actions/workflows/service-monitor.yml/dispatches";
const interval = 30 * 60_000;
const offset = 17 * 60_000;

export function slotStart(now) {
  return Math.floor((now - offset) / interval) * interval + offset;
}

// Called by the serialized workflow, after any previous check has finished.
// Query by creation time so a delayed check never suppresses a newer slot.
export async function coveredThisSlot(github, context, now = Date.now()) {
  const { data } = await github.rest.actions.listWorkflowRuns({
    ...context.repo,
    workflow_id: "service-monitor.yml",
    branch: "main",
    status: "success",
    created: ">=" + new Date(slotStart(now)).toISOString(),
    per_page: 10,
  });
  return data.workflow_runs.some(run =>
    run.id !== context.runId && run.head_sha === context.sha &&
    run.head_branch === "main" && run.conclusion === "success" &&
    Date.parse(run.created_at) >= slotStart(now) && Date.parse(run.created_at) <= now
  );
}

export async function dispatch(token, request = fetch, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  if (!token?.trim()) throw new Error("Missing MONITOR_DISPATCH_TOKEN");
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await request(endpoint, {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: "Bearer " + token,
          "User-Agent": "memecoin-journal-monitor",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: "main", inputs: { clock: "true" } }),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // The request may already have arrived. The workflow coalesces retries.
    }
    if (response?.ok) return;
    if (attempt === 2 || (response && response.status < 500 && response.status !== 429)) {
      throw new Error("Monitor dispatch failed: " + (response?.status ?? "network error"));
    }
    await wait(attempt === 0 ? 5_000 : 20_000);
  }
}

const clock = {
  async scheduled(controller, env) {
    if (controller.scheduledTime < slotStart(Date.now())) return;
    await dispatch(env.MONITOR_DISPATCH_TOKEN);
  },
};

export default clock;
