/** Host and Client configuration for the model selection presentation. */
import type { Volatile } from '@deepseek-ai/cordis'

/** Settings validated by the Host and synced to the browser. */
export interface ModelSelectionConfig {
  /** Choose between the standard picker and a read-only display for a single assigned model. */
  presentation: Volatile<'standard' | 'model-only'>
}
