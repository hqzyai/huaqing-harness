// @vitest-environment jsdom
/** Browser registration follows the owner grant and preserves published-file names. */
import { Context } from '@deepseek-ai/cordis'
import type { ArtifactListItem } from '@deepseek-ai/dsh-client-ui-artifacts/types'
import { brandString } from '@deepseek-ai/dsh-brand'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { StaticRemoteAccess } from '@deepseek-ai/dsh-client-test-runtime'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { cleanup, render } from '@testing-library/react'
import { createElement, type ComponentType } from 'react'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import type { ArtifactPanelInjected } from '../src/client/ArtifactListPage.tsx'
import { apply, inject } from '../src/client/index.ts'

vi.mock('@deepseek-ai/dsh-client-ui-artifacts/remote', () => ({ default: { package: '@deepseek-ai/dsh-client-ui-artifacts', methods: {} } }))

const item: ArtifactListItem = {
  name: 'report.txt',
  bytes: 3,
  publishedAt: 0,
  receipt: {
    sessionId: brandString<ArtifactListItem['receipt']['sessionId']>('session'),
    eventSeq: 3 as ArtifactListItem['receipt']['eventSeq'],
    fileIndex: 0,
  },
}

async function browser(allowed: boolean) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SlotRegistry).await()
  ctx.slots.register({
    name: 'root',
    children: { main: { kind: 'keyed', scope: 'root' }, 'sidebar.panellist': { kind: 'list', scope: 'root' } },
  }, ({ renderSlot }) => <>
    {renderSlot('sidebar.panellist', { size: 24, active: true })}
    {renderSlot('main', {}, { entryKey: 'artifacts' })}
  </>)

  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  new StaticRemoteAccess(ctx, action => allowed && action === 'artifacts/list')

  const list = vi.fn()
  const remote = { list }
  const unmount = vi.fn(async () => {})
  const mount = vi.fn(async () => {
    ctx.provide('remote.artifacts', remote as never)
    return unmount
  })
  ctx.provide('remote', { $mount: mount, artifacts: remote } as never)
  const openLinkedSession = vi.fn()
  ctx.provide('uiWorkspace', { openLinkedSession } as never)
  const save = vi.fn<Context['fileActions']['save']>()
  ctx.provide('fileActions', { save } as never)
  const fiber = ctx.plugin({ inject, apply })
  await fiber.await()
  return { ctx, locale, list, mount, unmount, openLinkedSession, save, fiber }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('shows no navigation for a denied grant and releases its mounted Remote', async () => {
  const { ctx, mount, unmount, fiber } = await browser(false)
  expect(mount).toHaveBeenCalledTimes(1)
  expect(ctx.slots.entries('main')).toHaveLength(0)
  expect(ctx.slots.entries('sidebar.panellist')).toHaveLength(0)
  await fiber.dispose()
  expect(unmount).toHaveBeenCalledTimes(1)
})

it('binds the allowed catalog, source navigation, locale and original download', async () => {
  const { ctx, locale, list, openLinkedSession, save, fiber } = await browser(true)
  const main = ctx.slots.entries('main')[0]
  const nav = ctx.slots.entries('sidebar.panellist')[0]
  if (main === undefined || nav === undefined) throw new Error('Expected artifact navigation for the owner.')
  expect(main.options).toMatchObject({ key: 'artifacts' })
  expect(nav.options).toMatchObject({ id: 'artifacts' })
  const Icon = nav.component as ComponentType<{ size: number }>
  expect(render(createElement(Icon, { size: 20 })).container.querySelector('svg')).toBeTruthy()
  const { label } = nav.options as { label: () => string }
  expect(label()).toBe('Artifacts')

  const actions = main.inject?.() as (ArtifactPanelInjected & Record<string, unknown>) | undefined
  if (actions === undefined) throw new Error('Expected the catalog action bindings.')
  const signal = new AbortController().signal
  list.mockResolvedValueOnce({ ok: true, value: { items: [item] } }).mockResolvedValueOnce({ ok: false })
  await expect(actions.readPage({}, signal)).resolves.toEqual({ items: [item] })
  await expect(actions.readPage({}, signal)).resolves.toBeUndefined()
  expect(list).toHaveBeenCalledWith({ includeSourceTitles: true }, signal)
  actions.openSource(item.receipt.sessionId)
  expect(openLinkedSession).toHaveBeenCalledWith(item.receipt.sessionId)

  const listener = vi.fn()
  const unsubscribe = actions.hooks.language.subscribe(listener)
  locale.setLocale('zh')
  expect(listener).toHaveBeenCalled()
  expect(actions.hooks.language.getSnapshot()).toBe('zh')
  expect(label()).toBe('产物')
  unsubscribe()

  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('abc', {
    headers: { 'content-length': '3', 'content-type': 'application/octet-stream' },
  })))
  save.mockImplementation(async (file, disposition) => {
    expect(file.name).toBe(item.name)
    expect(disposition).toBe('download')
    expect(new URL(file.url).pathname).toBe('/api/artifacts.download')
    if (file.read === undefined) throw new Error('Expected an authorized read.')
    const blob = await file.read(signal)
    expect(blob.type).toBe('')
    expect(await blob.text()).toBe('abc')
    return { status: 'requested' }
  })
  await actions.download(item, signal)
  expect(save).toHaveBeenCalledTimes(1)

  await fiber.dispose()
  expect(ctx.slots.entries('main')).toHaveLength(0)
  expect(ctx.slots.entries('sidebar.panellist')).toHaveLength(0)
})
