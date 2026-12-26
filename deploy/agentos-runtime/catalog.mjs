/** A null fallback delegates undeclared output limits to the managed gateway. */
export function modelCatalog(listing, details, fallbackMaxTokens = 4096, visionModels = []) {
  if (fallbackMaxTokens !== null && (!Number.isSafeInteger(fallbackMaxTokens) || fallbackMaxTokens < 1)) {
    throw new Error('AGENTOS_HARNESS_MAX_OUTPUT_TOKENS must be a positive integer');
  }
  const positive = value => Number.isSafeInteger(value) && value > 0;
  const limits = values => values.filter(positive);
  const minimum = values => { const known = limits(values); return known.length ? Math.min(...known) : undefined; };
  const seen = new Set();
  return (Array.isArray(listing?.data) ? listing.data : []).flatMap(entry => {
    if (!entry || typeof entry.id !== 'string' || !entry.id || seen.has(entry.id)) return [];
    seen.add(entry.id);
    const deployments = (Array.isArray(details?.data) ? details.data : [])
      .filter(row => row?.model_name === entry.id).map(row => row.model_info || {});
    const modes = [entry.mode, ...deployments.map(row => row.mode)]
      .filter(mode => typeof mode === 'string' && mode.length > 0);
    if (modes.length === 0 || modes.some(mode => mode !== 'chat')) return [];
    const output = minimum([entry.max_output_tokens, ...deployments.map(row => row.max_output_tokens ?? row.max_tokens)]);
    const context = minimum([entry.max_input_tokens, ...deployments.map(row => row.max_input_tokens)]);
    // A model group may route to any deployment. An explicit refusal wins over a group default.
    const refused = entry.supports_vision === false || deployments.some(row => row.supports_vision === false);
    const vision = !refused && (visionModels.includes(entry.id) || entry.supports_vision === true
      || (deployments.length > 0 && deployments.every(row => row.supports_vision === true)));
    const displayName = [entry.display_name, ...deployments.map(row => row.agentos_model_group_display_name)]
      .find(value => typeof value === 'string' && value.trim());
    const maxTokens = output ?? fallbackMaxTokens;
    return [{ id: entry.id, name: displayName?.trim() ?? entry.id,
      ...(maxTokens === null ? {} : { maxTokens }),
      ...(vision ? { input: ['text', 'image'] } : {}),
      ...(context === undefined ? {} : { contextWindow: context }) }];
  });
}

/** Only a running provider can reuse models when the scoped key runs out of budget. */
export class CatalogQuotaError extends Error {
  constructor(listing) {
    super('AgentOS model catalog quota exhausted. Restore the gateway budget and retry.');
    this.name = 'CatalogQuotaError';
    // A successful listing still revokes absent or explicitly non-chat routes.
    this.visible = listing && new Set(listing.data
      .filter(row => row?.id && (!row.mode || row.mode === 'chat')).map(row => row.id));
  }
}

/** A 429 alone also covers transient throttling. Never log the gateway body or key. */
async function quotaDenied(response) {
  if (response.status !== 429 && response.status !== 402) return false;
  let body;
  try {
    body = await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
  const quotaCodes = ['budget_exceeded', 'insufficient_quota', 'quota_exceeded'];
  return quotaCodes.includes(body?.error?.type) || quotaCodes.includes(body?.error?.code);
}

/** Discover only models visible to this instance, using its own scoped key. */
export async function discoverModels(base, key, fallbackMaxTokens, request = fetch, signal, visionModels) {
  const options = () => {
    const timeout = AbortSignal.timeout(15000);
    return {
      headers: { Authorization: `Bearer ${key}` },
      signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    };
  };
  const response = await request(`${base}/models`, options());
  if (!response.ok) {
    if (await quotaDenied(response)) throw new CatalogQuotaError();
    throw new Error(`AgentOS model discovery failed (${response.status})`);
  }
  const listing = await response.json();
  if (!Array.isArray(listing?.data)) throw new Error('Invalid AgentOS model listing');
  signal?.throwIfAborted();
  if (listing.data.length === 0) return modelCatalog(listing, undefined, fallbackMaxTokens, visionModels);
  const needsModes = listing.data.some(row =>
    typeof row?.id === 'string' && row.id.length > 0 && (typeof row.mode !== 'string' || row.mode.length === 0)
  );
  let details;
  try {
    const info = await request(`${base.replace(/\/v1$/, '')}/model/info`, options());
    if (info.ok) details = await info.json();
    else if (needsModes && await quotaDenied(info)) throw new CatalogQuotaError(listing);
    else console.warn(`AgentOS model limits unavailable (${info.status}); using known limits or the configured fallback`);
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof CatalogQuotaError) throw error;
    console.warn('AgentOS model limits unavailable; using known limits or the configured fallback');
  }
  signal?.throwIfAborted();
  if (needsModes && !Array.isArray(details?.data)) {
    throw new Error('AgentOS model modes unavailable');
  }
  return modelCatalog(listing, details, fallbackMaxTokens, visionModels);
}

/** Start offline only for an explicit budget refusal. All other boot checks stay mandatory. */
export async function initialModels(...args) {
  try {
    const models = await discoverModels(...args);
    if (!models.length) throw new Error('No conversation models available to this AgentOS virtual key');
    return models;
  } catch (error) {
    if (!(error instanceof CatalogQuotaError)) throw error;
    console.warn('AgentOS catalog quota exhausted at startup. Waiting for a scoped catalog refresh.');
    return [];
  }
}
