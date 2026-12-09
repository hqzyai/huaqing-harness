/**
 * Model selection plugin, node half. Pure UI plugin: the empty apply exists
 * so the plugin appears in the host cordis.yml / Loader; the browser half
 * ships via exports["./client"], discovered through the package.json
 * dsh.client declaration.
 */

import z from '@deepseek-ai/schemastery'
import type { ModelSelectionConfig } from './types.ts'

/** Validated model selection presentation configuration. */
export type Config = ModelSelectionConfig

/** Presentation policy synced to the Client. */
export const Config = z.object({
  presentation: z.union(['standard', 'model-only']).default('standard').volatile(),
})

/** Register the browser plugin. */
export function apply(): void {}
