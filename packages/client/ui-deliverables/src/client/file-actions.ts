/** Native file-action contribution shared by delivery cards and change review. */
import type { PresentedPath } from './turn-deliverables.ts'
import type { PresentedOpenOutcome } from './present-open.ts'
import type { PresentedAction } from '../presented.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    /** Open one file through its authorized Session event coordinates. */
    'deliverables.file.actions': {
      kind: 'list'
      scope: 'session'
      owner: {
        /** Authenticated document-relative action route carrying Session event coordinates. */
        readonly actionUrl: string
        /** Sealed attachment metadata, available only on published delivery cards. */
        readonly publication?: NonNullable<PresentedPath['publication']>
        readonly available: boolean
        readonly pending: boolean
        /** Execute the selected native action, publish status on the owning file surface, and report what settled. */
        readonly onAction: (action: PresentedAction, application?: string) => Promise<PresentedOpenOutcome>
      }
    }
    /** The same file actions owned by a changed-file review tab. */
    'deliverables.review.file.actions': {
      kind: 'list'
      scope: 'session'
      owner: SlotMap['deliverables.file.actions']['owner']
    }
  }
}
