/** Download the sealed version from its conversation card. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type {} from '@deepseek-ai/dsh-client-ui-deliverables/client'
import { Button, IconDownloadOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ArtifactPanelInjected } from './ArtifactListPage.tsx'
import type { namespace } from './locales.ts'

/**
 * Render the authorized download alongside preview and native file actions.
 * @param props - delivery coordinates, verified download callback, and localized labels.
 * @returns the file action or null for a delivery without sealed bytes.
 */
export function DeliveryDownload({
  sessionId, publication, download, t,
}: Pick<PropsRuntime<'deliverables.file.actions'>, 'sessionId' | 'publication'>
  & Pick<ArtifactPanelInjected, 'download'> & PropsLocale<typeof namespace>) {
  const active = useRef<AbortController | undefined>(undefined)
  const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle')
  useEffect(() => () => active.current?.abort(), [])
  const save = useCallback(async () => {
    if (!publication || active.current) return
    const request = new AbortController()
    active.current = request
    setStatus('pending')
    const { name, bytes, eventSeq, fileIndex } = publication
    try {
      await download({ name, bytes, receipt: { sessionId, eventSeq, fileIndex } }, request.signal)
      if (!request.signal.aborted) setStatus('idle')
    } catch (_error) {
      if (!request.signal.aborted) setStatus('failed')
    } finally {
      active.current = undefined
    }
  }, [download, publication, sessionId])
  const handleDownload = useCallback(() => { void save() }, [save])
  if (!publication) return null
  const failed = status === 'failed'
  const label = t('downloadNamed', { name: publication.name })
  return <Tooltip label={failed ? t('downloadFailed') : label} side="top" portal>
    <Button size="sm" aria-label={label} disabled={status === 'pending'} onClick={handleDownload}
      icon={<IconDownloadOutlineRegular size={16} />}>
      {failed && <span role="alert">{t('retry')}</span>}
    </Button>
  </Tooltip>
}
