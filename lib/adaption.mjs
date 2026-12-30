export const PROVIDER_ID = "adaption";
export const API_BASE_URL = "https://api.prod.adaptionlabs.ai/api/v1";
export const BALANCE_URL = `${API_BASE_URL}/datasets/invent`;
export const USAGE_TTL_OK_MS = 60_000;
export const USAGE_TTL_ERR_MS = 20_000;
export const REQUEST_TIMEOUT_MS = 10_000;

const estimateBody = JSON.stringify({
  domains: ["academic_education"],
  rows: 1,
  estimate: true,
});

export function formatCredits(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "0";
  return Number.isInteger(value)
    ? value.toLocaleString("en-US")
    : value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function isApiKeyAuth(auth) {
  return auth?.type === "api" && typeof auth.key === "string" && auth.key.trim().length > 0;
}

export function parseEstimatePayload(payload) {
  const credits = typeof payload?.available_credits === "number" && Number.isFinite(payload.available_credits)
    ? payload.available_credits
    : Number(payload?.available_credits);
  if (!Number.isFinite(credits) || credits < 0) return null;
  return credits;
}

export function buildUsageFromCredits(credits, key) {
  const text = `${formatCredits(credits)} credits`;
  return {
    kind: "balance",
    plan: "AdaPtion",
    balance: text,
    user: `API key …${key.slice(-4)}`,
    signIn: "kept",
    windows: [],
  };
}

export async function readCredits(apiKey, { fetchImpl = globalThis.fetch, signal } = {}) {
  if (typeof apiKey !== "string" || !apiKey) {
    return { ok: false, error: "AdaPtion API key is missing", signIn: "kept" };
  }
  if (typeof fetchImpl !== "function") {
    return { ok: false, error: "AdaPtion balance request unavailable (no fetch)" };
  }

  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  let response;
  try {
    response = await fetchImpl(BALANCE_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: estimateBody,
      redirect: "error",
      signal: combinedSignal,
    });
  } catch (err) {
    if (signal?.aborted) return { ok: false, aborted: true, error: "aborted" };
    const reason = err?.name === "TimeoutError" ? "timeout" : "network error";
    return { ok: false, error: `AdaPtion balance read failed (${reason})` };
  }

  if (!response?.ok) {
    const status = Number.isInteger(response?.status) ? response.status : 0;
    return {
      ok: false,
      ...(status === 401 ? { signIn: "expired" } : { signIn: "kept" }),
      error: `AdaPtion balance read failed (HTTP ${status})`,
    };
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, error: "AdaPtion returned invalid balance JSON" };
  }
  const credits = parseEstimatePayload(payload);
  if (credits === null) {
    return { ok: false, error: "AdaPtion reply did not include available_credits" };
  }
  return { ok: true, credits };
}

export function createUsageCache({ now = () => Date.now() } = {}) {
  const entries = new Map();
  const inflight = new Map();

  return {
    async read(key, opts = {}) {
      const id = key.slice(-8) + ":" + key.length;
      const hit = entries.get(id);
      if (hit && now() - hit.at < hit.ttl) return hit.value;

      if (!inflight.has(id)) {
        const p = (async () => {
          const result = await readCredits(key, opts);
          if (result.aborted) return { notRead: true, windows: [] };
          const value = result.ok
            ? buildUsageFromCredits(result.credits, key)
            : {
                error: result.error,
                ...(result.signIn ? { signIn: result.signIn } : {}),
                windows: [],
              };
          entries.set(id, {
            at: now(),
            ttl: result.ok ? USAGE_TTL_OK_MS : USAGE_TTL_ERR_MS,
            value,
          });
          return value;
        })().finally(() => inflight.delete(id));
        inflight.set(id, p);
      }
      return inflight.get(id);
    },
    clear() {
      entries.clear();
    },
  };
}

export function mergeModelList(existing, items) {
  const out = { ...(existing && typeof existing === "object" ? existing : {}) };
  if (!Array.isArray(items)) return out;
  for (const item of items) {
    if (!item || typeof item.id !== "string" || !item.id.trim()) continue;
    const id = item.id.trim();
    const prev = out[id] ?? {};
    out[id] = {
      tool_call: true,
      ...prev,
      id,
      name: item.display_name || prev.name || id,
      limit: {
        context: Number(item.max_input_tokens) || prev.limit?.context || 0,
        output: Number(item.max_output_tokens) || prev.limit?.output || 0,
      },
    };
  }
  return out;
}

export async function listModels(provider, auth, fetchImpl = globalThis.fetch) {
  const existing = provider?.models && typeof provider.models === "object" ? provider.models : {};
  if (!isApiKeyAuth(auth) || typeof fetchImpl !== "function") return existing;

  try {
    const res = await fetchImpl(`${API_BASE_URL}/models`, {
      headers: { authorization: `Bearer ${auth.key.trim()}`, accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return existing;
    const data = await res.json();
    const merged = mergeModelList(existing, data?.data);
    return Object.keys(merged).length ? merged : existing;
  } catch {
    return existing;
  }
}
