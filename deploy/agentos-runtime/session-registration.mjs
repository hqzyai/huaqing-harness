import { setTimeout as delay } from 'node:timers/promises';

export const name = 'agentos-session-registration';
export const inject = { sessionTitle: { required: false } };

/**
 * Register completed sessions and title revisions with the instance-scoped BFF.
 * @param ctx The runtime plugin context.
 * @param config Request timeout and retry budgets. Omitting them uses the runtime defaults.
 */
export function apply(ctx, { requestTimeoutMs = 5000, maxAttempts = 3, retryDelayMs = 250 } = {}) {
  let endpoint;
  let token;
  try {
    endpoint = new URL(process.env.DSH_OBSERVE_RUNTIME_EVENT_URL);
    token = JSON.parse(process.env.DSH_OBSERVE_RUNTIME_EVENT_HEADERS ?? '{}')['X-AgentOS-Internal-Token'];
  } catch (error) {
    // Parser error messages can contain fragments of the instance credential.
    throw new Error('AgentOS session registration endpoint or runtime event headers are invalid');
  }
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password
    || typeof token !== 'string' || !token.trim()) {
    throw new Error('AgentOS session registration requires an HTTP endpoint and an instance token');
  }
  if (![requestTimeoutMs, maxAttempts, retryDelayMs].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('AgentOS session registration requires positive integer request and retry settings');
  }
  const logger = ctx.logger(name);

  async function send(payload) {
    let failure;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-AgentOS-Internal-Token': token },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(requestTimeoutMs),
          redirect: 'manual',
        });
        await response.body?.cancel();
        if (response.ok) return;
        failure = `HTTP ${response.status}`;
        if (response.status !== 429 && response.status < 500) break;
      } catch (error) {
        failure = error instanceof Error ? error.name : 'network error';
      }
      if (attempt < maxAttempts) await delay(retryDelayMs);
    }
    logger.warn(`AgentOS could not register ${payload.event_type} (${failure}). The next completed turn will retry session registration.`);
  }

  ctx.effect(() => {
    const pending = new Set();
    const off = ctx.on('session/event', (session, event) => {
      if (event.type !== 'turn/end' && event.type !== 'session/title') return;
      const title = event.type === 'session/title'
        ? { title: event.data.title, eventSeq: event.seq }
        : ctx.get('sessionTitle')?.get(session);
      const request = send({
        source: 'harness',
        session_id: session.id,
        occurred_at: new Date(event.time).toISOString(),
        ...(title
          ? { event_type: 'session_title', session_title: title.title, title_revision: title.eventSeq }
          : { event_type: 'session_started' }),
      });
      pending.add(request);
      void request.then(() => pending.delete(request), () => {
        pending.delete(request);
        logger.warn('AgentOS session registration failed unexpectedly');
      });
    });
    return async () => {
      off();
      await Promise.all(pending);
    };
  });
}
