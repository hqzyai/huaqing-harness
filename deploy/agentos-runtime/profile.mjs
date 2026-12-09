/** Build a standalone profile overlay using only the instance-scoped gateway. */
export function gatewayProfile(models, base, preferred, liveCatalog) {
  return [
  { id: 'session-query-sqlite', config: { path: ':memory:', openAt: 'first-search' } },
  { id: 'ui-model-selection', config: { presentation: 'model-only' } },
  { id: 'ui-settings-models', disabled: true },
  { id: 'ui-settings-account', disabled: true },
  { id: 'ui-account-notifications', disabled: true },
  { id: 'ui-settings-session-log', disabled: true },
  { id: 'session-log-deepseek', disabled: true },
  { id: 'deepseek-account', disabled: true },
  { id: 'llm-deepseek', disabled: true },
  { id: 'llm-deepseek-account', disabled: true },
  { id: 'agent-default-model', config: {
    provider: 'agentos',
    model: models.some(model => model.id === preferred) ? preferred : (models[0]?.id ?? ''),
  } },
  { id: 'llm-pi-ai', disabled: false, config: { providers: liveCatalog ? {} : {
    agentos: gatewayProvider(models, base),
  } } },
  ...(liveCatalog ? [{ insert: [{
    id: 'agentos-live-catalog',
    name: new URL('./live-catalog.mjs', import.meta.url).href,
    config: { ...liveCatalog, models, base },
  }] }] : []),
];
}

/** Build the provider configuration for the currently scoped chat catalog. */
export function gatewayProvider(models, base) {
  return {
    displayName: 'AgentOS', api: 'openai-completions',
    apiKeyEnv: 'OPENAI_API_KEY', baseURL: base,
    models,
    retryPolicy: { mode: 'normal', maxRetries: 1 },
    compat: { supportsStore: false, supportsDeveloperRole: false, maxTokensField: 'max_tokens' },
  };
}

/**
 * Load ownership registration when the BFF configures a runtime event endpoint.
 * @param environment Instance environment supplied by the BFF.
 * @returns The session registration overlay, or no rows for unconfigured runtimes.
 */
export function sessionRegistrationRows(environment) {
  if (!environment.DSH_OBSERVE_RUNTIME_EVENT_URL) return [];
  return [{ insert: [{
    id: 'agentos-session-registration',
    name: new URL('./session-registration.mjs', import.meta.url).href,
  }] }];
}
