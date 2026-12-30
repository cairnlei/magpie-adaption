import {
  API_BASE_URL,
  PROVIDER_ID,
  createUsageCache,
  isApiKeyAuth,
  listModels,
} from "./lib/adaption.mjs";

const FALLBACK_MODELS = {
  "deepseek-v4.1-flash-1017": {
    name: "DeepSeek V4.1 Flash 1017",
    tool_call: true,
    limit: { context: 1048576, output: 65536 },
  },
};

const cache = createUsageCache();

export default async function AdaptionProviderPlugin(input = {}) {
  const icon = typeof input?.magpie?.icon === "string" ? input.magpie.icon : undefined;
  return {
    config: async (cfg) => {
      cfg.provider ??= {};
      const existing = cfg.provider[PROVIDER_ID] ?? {};
      cfg.provider[PROVIDER_ID] = {
        npm: "@ai-sdk/openai-compatible",
        name: "AdaPtion",
        ...existing,
        api: existing.api ?? API_BASE_URL,
        options: {
          baseURL: API_BASE_URL,
          ...(existing.options ?? {}),
        },
        models: {
          ...FALLBACK_MODELS,
          ...(existing.models ?? {}),
        },
      };
    },

    auth: {
      provider: PROVIDER_ID,
      ...(icon ? { icon } : {}),
      methods: [
        {
          type: "api",
          label: "AdaPtion API key",
          placeholder: "pt_live_…",
        },
      ],

      async loader(getAuth) {
        const auth = await getAuth();
        if (!isApiKeyAuth(auth)) return {};
        const key = auth.key.trim();
        return {
          baseURL: API_BASE_URL,
          apiKey: key,
          headers: { Authorization: `Bearer ${key}` },
        };
      },

      async usage(getAuth, _provider, opts = {}) {
        let auth;
        try {
          auth = await getAuth();
        } catch {
          return { error: "AdaPtion API key unavailable", signIn: "kept", windows: [] };
        }
        if (!isApiKeyAuth(auth)) {
          return { error: "AdaPtion API key missing — sign in with your pt_live_… key", signIn: "kept", windows: [] };
        }
        return cache.read(auth.key.trim(), { signal: opts?.signal });
      },
    },

    provider: {
      id: PROVIDER_ID,
      async models(provider, { auth } = {}) {
        return listModels(provider, auth);
      },
    },
  };
}
