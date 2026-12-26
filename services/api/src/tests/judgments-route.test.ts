import assert from "node:assert/strict";
import { judgmentsRoutes } from "../hono/routes/judgments.js";
import type { AppDeps } from "../hono/app.js";

const sessionId = "a0000000-0000-4000-8000-000000000001";
const judgmentId = "b0000000-0000-4000-8000-000000000001";
const body = {
  session_id: sessionId,
  step: { step_id: "step-1", title: "Check", instruction: "Inspect" },
};

async function main() {
  const originalFetch = globalThis.fetch;
  const events: Array<{ sessionId: string; event: unknown }> = [];
  const app = judgmentsRoutes({
    sessions: {
      appendEvent: async (id: string, event: unknown) => {
        events.push({ sessionId: id, event });
      },
    },
  } as AppDeps);

  try {
    for (const [name, upstream, expectedStatus] of [
      ["matching", { judgment_id: judgmentId, session_id: sessionId, step_id: "step-1" }, 200],
      ["wrong session", { judgment_id: judgmentId, session_id: "a0000000-0000-4000-8000-000000000002", step_id: "step-1" }, 502],
      ["wrong step", { judgment_id: judgmentId, session_id: sessionId, step_id: "step-2" }, 502],
      ["invalid id", { judgment_id: "judgment-1", session_id: sessionId, step_id: "step-1" }, 502],
      ["missing id", { session_id: sessionId, step_id: "step-1" }, 502],
    ] as const) {
      globalThis.fetch = async () => Response.json(upstream);
      const response = await app.request("/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, expectedStatus, name);
    }
    assert.deepEqual(events, [{
      sessionId,
      event: {
        kind: "judgment_emitted",
        at: (events[0]?.event as { at: string }).at,
        step_id: "step-1",
        judgment_id: judgmentId,
      },
    }]);
    assert.ok(!Number.isNaN(Date.parse((events[0].event as { at: string }).at)));

    globalThis.fetch = async () => new Response("not json", { status: 200 });
    const malformed = await app.request("/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(malformed.status, 502);
    assert.equal(events.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log("[judgments-route] all checks passed");
}

main();
