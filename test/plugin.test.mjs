import test from "node:test";
import assert from "node:assert/strict";
import {
  buildUsageFromCredits,
  createUsageCache,
  mergeModelList,
  parseEstimatePayload,
  readCredits,
} from "../lib/adaption.mjs";

const fakeOkFetch = async () => ({
  ok: true,
  status: 200,
  async json() {
    return { estimate: true, id: null, status: null, estimated_credits: 1, available_credits: 1249.931416 };
  },
});

test("parseEstimatePayload accepts numeric and numeric-string credits and rejects junk", () => {
  assert.equal(parseEstimatePayload({ available_credits: 12.5 }), 12.5);
  assert.equal(parseEstimatePayload({ available_credits: "30" }), 30);
  assert.equal(parseEstimatePayload({ available_credits: -1 }), null);
  assert.equal(parseEstimatePayload({}), null);
});

test("buildUsageFromCredits formats credits string and balance kind", () => {
  const u = buildUsageFromCredits(1249.931416, "pt_live_abcdef1234");
  assert.equal(u.kind, "balance");
  assert.equal(u.balance, "1,249.93 credits");
  assert.equal(u.user, "API key …1234");
  assert.equal(u.signIn, "kept");
  assert.equal(u.windows.length, 0);
});

test("readCredits posts estimate body without creating a dataset", async () => {
  let seenUrl, seenInit;
  const mock = async (url, init) => {
    seenUrl = url;
    seenInit = init;
    return fakeOkFetch();
  };
  const r = await readCredits("pt_live_test1234", { fetchImpl: mock });
  assert.equal(r.ok, true);
  assert.equal(r.credits, 1249.931416);
  assert.equal(seenUrl, "https://api.prod.adaptionlabs.ai/api/v1/datasets/invent");
  assert.equal(seenInit.method, "POST");
  const body = JSON.parse(seenInit.body);
  assert.equal(body.estimate, true);
  assert.ok(Array.isArray(body.domains));
  assert.equal(seenInit.headers.authorization, "Bearer pt_live_test1234");
});

test("readCredits maps 401 to signIn expired and network error to message", async () => {
  const r401 = await readCredits("k", { fetchImpl: async () => ({ ok: false, status: 401 }) });
  assert.equal(r401.ok, false);
  assert.equal(r401.signIn, "expired");

  const rErr = await readCredits("k", { fetchImpl: async () => { throw new Error("boom"); } });
  assert.equal(rErr.ok, false);
  assert.match(rErr.error, /network error/);
});

test("usage cache deduplicates concurrent calls and respects TTL", async () => {
  let calls = 0;
  let clock = 1000;
  const mock = async () => {
    calls += 1;
    return fakeOkFetch();
  };
  // exercise cache with global fetch override
  const origFetch = globalThis.fetch;
  globalThis.fetch = mock;
  try {
    const cache = createUsageCache({ now: () => clock });
    const [a, b] = await Promise.all([cache.read("pt_live_12345678"), cache.read("pt_live_12345678")]);
    assert.equal(calls, 1);
    assert.equal(a.balance, b.balance);
    clock += 30_000;
    await cache.read("pt_live_12345678");
    assert.equal(calls, 1);
    clock += 40_000;
    await cache.read("pt_live_12345678");
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("mergeModelList merges upstream models without dropping existing", () => {
  const m = mergeModelList({ "custom-model": { id: "custom-model", name: "Custom" } }, [
    { id: "glm-5.2", display_name: "GLM 5.2", max_input_tokens: 200000, max_output_tokens: 8192 },
  ]);
  assert.equal(m["glm-5.2"].name, "GLM 5.2");
  assert.equal(m["glm-5.2"].limit.context, 200000);
  assert.ok(m["custom-model"]);
});
