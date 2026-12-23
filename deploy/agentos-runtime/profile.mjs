const GATEWAY_KEY_REF = 'OPENAI_API_KEY';

/** Build a standalone profile overlay using only the instance-scoped gateway. */
export function gatewayProfile(models, base, preferred, liveCatalog) {
  return [
  { id: 'session-query-sqlite', config: { path: ':memory:', openAt: 'first-search' } },
  { id: 'ui-workspace', config: { defaultGroupBy: 'date' } },
  { id: 'ui-model-selection', config: { presentation: 'model-only' } },
  { id: 'ui-settings-models', disabled: true },
  { id: 'ui-settings-account', disabled: true },
  { id: 'ui-account-notifications', disabled: true },
  { id: 'ui-settings-session-log', disabled: true },
  { id: 'session-log-deepseek', disabled: true },
  { id: 'deepseek-account', disabled: true },
  { id: 'llm-deepseek', disabled: true },
  { id: 'llm-deepseek-account', disabled: true },
  { id: 'credentials', config: { readOnlyEnvironmentRefs: [GATEWAY_KEY_REF] } },
  liveCatalog && !models.length ? { id: 'agent-default-model', disabled: true } : { id: 'agent-default-model', config: {
    provider: 'agentos',
    model: models.some(model => model.id === preferred) ? preferred : (models[0]?.id ?? ''),
  } },
  { id: 'llm-pi-ai', disabled: false, config: { providers: liveCatalog ? {} : {
    agentos: gatewayProvider(models, base),
  } } },
  ...(liveCatalog ? [{ insert: [{
    id: 'agentos-live-catalog',
    name: new URL('./live-catalog.mjs', import.meta.url).href,
    config: { ...liveCatalog, models, base, preferred },
  }] }] : []),
];
}

/**
 * Enable employee features on the BFF-proxied instance Web mount.
 * @param environment Instance environment supplied by the BFF.
 * @returns The overlay for an identified BFF instance, or no rows for a standalone runtime.
 */
export function employeeProfileRows(environment) {
  const publicUrl = environment.AGENTOS_HARNESS_PUBLIC_URL;
  const instanceId = environment.AGENTOS_AGENT_INSTANCE_ID;
  if (!publicUrl || !instanceId) return [];
  const url = new URL(publicUrl);
  const instanceWebPath = `/agent-instances/${encodeURIComponent(instanceId)}/web/`;
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || url.search || url.hash || !url.pathname.endsWith(instanceWebPath)) {
    throw new Error('The AgentOS public URL must point to the configured instance Web mount');
  }
  return [
    { insert: [{ id: 'agentos-reply-language', name: new URL('./reply-language.mjs', import.meta.url).href }] },
    { id: 'ui-agentos-employee-shell', disabled: false },
    { id: 'ui-artifacts', disabled: false },
    { id: 'ui-agentos-inbox', disabled: false },
  ];
}

/**
 * Validate the combined workspace file bytes that one employee present call may seal.
 * @param value Deployment override in decimal bytes.
 * @returns The limit, defaulting to 16 MiB.
 */
export function presentSnapshotByteLimit(value) {
  const bytes = value === undefined ? 16 * 1024 * 1024 : Number(value);
  const max = 64 * 1024 * 1024;
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > max
    || (value !== undefined && !/^[0-9]+$/.test(value))) {
    throw new Error(`AGENTOS_HARNESS_PRESENT_MAX_TOTAL_BYTES must be a decimal integer from 1 to ${max}`);
  }
  return bytes;
}

/** Build the provider configuration for the currently scoped chat catalog. */
export function gatewayProvider(models, base) {
  return {
    displayName: 'AgentOS', api: 'openai-completions',
    apiKeyEnv: GATEWAY_KEY_REF, baseURL: base,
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
