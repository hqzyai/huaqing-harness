/** Normalize scoped gateway metadata into per-model context and output limits. */
export function modelCatalog(listing, details, fallbackMaxTokens = 4096) {
  if (!Number.isSafeInteger(fallbackMaxTokens) || fallbackMaxTokens < 1) {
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
    const output = minimum([entry.max_output_tokens, ...deployments.map(row => row.max_output_tokens ?? row.max_tokens)]);
    const context = minimum([entry.max_input_tokens, ...deployments.map(row => row.max_input_tokens)]);
    return [{ id: entry.id, name: entry.id, maxTokens: output ?? fallbackMaxTokens,
      ...(context === undefined ? {} : { contextWindow: context }) }];
  });
}

/** Discover only models visible to this instance, using its own scoped key. */
export async function discoverModels(base, key, fallbackMaxTokens, request = fetch) {
  const options = () => ({ headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
  const response = await request(`${base}/models`, options());
  if (!response.ok) throw new Error(`AgentOS model discovery failed (${response.status})`);
  const listing = await response.json();
  let details;
  try {
    const info = await request(`${base.replace(/\/v1$/, '')}/model/info`, options());
    if (info.ok) details = await info.json();
    else console.warn(`AgentOS model limits unavailable (${info.status}); using known limits or the configured fallback`);
  } catch {
    console.warn('AgentOS model limits unavailable; using known limits or the configured fallback');
  }
  const models = modelCatalog(listing, details, fallbackMaxTokens);
  if (!models.length) throw new Error('No models available to this AgentOS virtual key');
  return models;
}
