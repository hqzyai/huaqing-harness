/**
 * Workspace picker plugin, node half. The browser half ships via
 * exports["./client"], discovered through the package.json dsh.client
 * declaration. The Host behavior is this plugin's configuration: its volatile
 * fields are the live values the browser receives through its synced Config.
 */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { WorkspaceNavigationConfig } from './types.ts'

/** Live Workspace navigation preferences; the browser receives them through its synced Config. */
export type Config = WorkspaceNavigationConfig

/** Live Workspace navigation preferences projected to the browser. */
export const Config = z.object({
  recentViewLimit: z.natural().default(10).volatile(),
  defaultGroupBy: z.union(['workspace', 'workspace-tree', 'flat', 'date']).default('workspace').volatile(),
})

/**
 * Publish the Workspace navigation configuration to the browser.
 * @param _ctx - Host context supplied by the Loader.
 * @param _config - Validated preferences that Client Modules syncs to the browser.
 */
export function apply(_ctx: Context, _config: Config): void {}
