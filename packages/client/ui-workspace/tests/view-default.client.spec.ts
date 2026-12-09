// @vitest-environment jsdom
/** The deployment grouping starts a new browser view and respects saved preferences. */
import { beforeEach, expect, it } from 'vitest'
import { createWorkspaceViewStore } from '../src/client/stores.ts'

beforeEach(() => { localStorage.clear() })

it('has no saved grouping on a fresh browser', () => {
  const view = createWorkspaceViewStore().create()
  expect(view.getSnapshot().groupBy).toBeUndefined()
  expect(view.getSnapshot().orderBy).toBe('updated')
  expect(localStorage.getItem('dsh.workspace.view.v5')).toBeNull()
})

it('restores the saved view after the default changes', () => {
  const view = createWorkspaceViewStore().create()
  view.actions.setGroupBy('flat')
  view.actions.setOrderBy('manual', { alpha: ['two', 'one'] })
  const restored = createWorkspaceViewStore().create()
  expect(restored.getSnapshot()).toMatchObject({
    groupBy: 'flat',
    orderBy: 'manual',
    sessionOrderByAccount: { alpha: ['two', 'one'] },
  })
})
