/** Real SDK notification recovery with a controlled HTTP transport. */
import { Context } from '@deepseek-ai/cordis'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as McpClient from '../src/index.ts'
import { expect, it, onTestFinished, vi } from 'vitest'
import { notificationFetch } from '../src/notification-stream.ts'
import { RECONNECT_DEFAULTS } from '../src/connection.ts'

const policy = { ...RECONNECT_DEFAULTS, initialDelayMs: 5, maxDelayMs: 20 }

it('refreshes a stale list after more than two failed GETs and receives subsequent notifications', async () => {
  const ctx = new Context()
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    streams.at(-1)?.close()
    vi.unstubAllGlobals()
  })
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  let gets = 0
  let catalog = ['wiki']
  vi.stubGlobal('fetch', async (_url: string | URL, init?: RequestInit) => {
    if (init?.method === 'GET') {
      gets++
      if (gets === 2) throw new TypeError('fetch failed')
      if (gets === 3 || gets === 4) return new Response('', { status: 502 })
      return new Response(new ReadableStream<Uint8Array>({ start(controller) { streams.push(controller) } }),
        { headers: { 'content-type': 'text/event-stream' } })
    }
    if (typeof init?.body !== 'string') throw new Error('Expected JSON request')
    const { method, id, params } = JSON.parse(init.body) as {
      method: string
      id?: number
      params: { protocolVersion: string }
    }
    if (id === undefined) return new Response(null, { status: 202 })
    const result = method === 'initialize'
      ? { protocolVersion: params.protocolVersion, capabilities: { tools: { listChanged: true } }, serverInfo: { name: 's', version: '1' } }
      : { tools: catalog.map(name => ({ name, inputSchema: { type: 'object' } })) }
    return Response.json({ jsonrpc: '2.0', id, result })
  })
  await ctx.plugin(McpClient, McpClient.Config({
    transport: 'streamable-http', serverName: 'demo', url: 'https://fixture.invalid/mcp',
    failOnStartupError: true, reconnect: policy,
  }))
  expect(ctx.tools.get('mcp__demo__wiki')).toBeDefined()
  catalog = []
  streams[0]!.close()
  await vi.waitFor(() => { expect(ctx.tools.get('mcp__demo__wiki')).toBeUndefined() }, { timeout: 4000 })
  expect(gets).toBe(5)
  catalog = ['oa']
  streams[1]!.enqueue(new TextEncoder().encode('event: message\ndata: {"jsonrpc":"2.0","method":"notifications/tools/list_changed"}\n\n'))
  await vi.waitFor(() => { expect(ctx.tools.get('mcp__demo__oa')).toBeDefined() })
})

it('passes through unsupported streams, auth failures and tool POSTs without replay', async () => {
  const lifetime = new AbortController()
  const request = vi.fn(async () => new Response(null, { status: 502 }))
  const fetch = notificationFetch(request, policy, lifetime.signal, vi.fn(), vi.fn())
  for (const status of [401, 403, 405]) {
    request.mockResolvedValueOnce(new Response(null, { status }))
    expect((await fetch('url', { method: 'GET' })).status).toBe(status)
  }
  expect((await fetch('url', { method: 'POST' })).status).toBe(502)
  expect(request).toHaveBeenCalledTimes(4)
})

it('cancels pending stream retries on disposal', async () => {
  const lifetime = new AbortController()
  const request = vi.fn(async () => new Response(null, { status: 503 }))
  const fetch = notificationFetch(request, policy, lifetime.signal, () => { lifetime.abort() }, vi.fn())
  await expect(fetch('url', { method: 'GET' })).rejects.toMatchObject({ name: 'AbortError' })
  expect(request).toHaveBeenCalledTimes(1)
})
