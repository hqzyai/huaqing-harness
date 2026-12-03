// @vitest-environment jsdom
/** Huaqing branding uses the web profile's actual Loader and slot composition. */
import { expect } from 'vitest'
import { createClientTest, webApp } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/index.ts'

const it = createClientTest({ roster: webApp.closure([
  '@deepseek-ai/dsh-client-ui-brand-official',
  '@deepseek-ai/dsh-client-ui-conversation',
  '@deepseek-ai/dsh-client-ui-sidebar',
  '@deepseek-ai/dsh-client-ui-settings-models',
]) }, { mount: true })

it('renders the Huaqing name and mark in the assembled web client', async ({ start }) => {
  const client = await start()
  expect(client.container!.textContent).toContain('Huaqing Harness')
  expect(client.container!.querySelector('img[src^="data:image/svg+xml;base64,"]')).not.toBeNull()
  expect(client.ctx.slots.entries('conversation.hero.frame')).toHaveLength(0)
  expect(client.ctx.slots.entries('settings.onboarding').some(entry => entry.options.id === 'welcome-notice')).toBe(false)
})
