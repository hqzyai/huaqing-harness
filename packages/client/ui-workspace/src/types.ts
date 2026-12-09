/** Workspace navigation configuration shared by the Host and Client faces; types only. */
import type { Volatile } from '@deepseek-ai/cordis'

/** Session-list grouping mode, including chronological sections across Workspaces. */
export type SessionGroupBy = 'workspace' | 'workspace-tree' | 'flat' | 'date'

/** Live Workspace navigation preferences; the browser receives every field through its synced Config. */
export interface WorkspaceNavigationConfig {
  /** Recently viewed Sessions needing no attention kept loaded besides the main-view Session. */
  recentViewLimit: Volatile<number>
  /** Initial grouping for a browser with no saved viewing state. @default 'workspace' */
  defaultGroupBy: Volatile<SessionGroupBy>
}
