/** Build a standalone profile overlay using only the instance-scoped gateway. */
export function gatewayProfile(models, base, preferred, liveCatalog) {
  return [
  { id: 'ui-settings-models', config: { credentialOnboarding: false } },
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
