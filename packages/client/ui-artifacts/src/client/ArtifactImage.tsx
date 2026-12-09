/** Display a sealed raster image without navigating to the file URL. */
import { useCallback, useEffect, useState, type SyntheticEvent } from 'react'
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { namespace } from './locales.ts'
import css from './ArtifactListPage.module.css'

/**
 * Render a preview of one verified image and release its URL when the preview closes.
 * @param props - immutable image bytes, the published filename, and preview labels.
 * @returns a passive image or localized read status.
 */
export function ArtifactImage({ file, name, t }: PropsLocale<typeof namespace> & { file: Blob; name: string }) {
  const [source, setSource] = useState<{ file: Blob; url: string }>()
  const [failed, setFailed] = useState<string>()
  useEffect(() => {
    const url = URL.createObjectURL(file)
    setSource({ file, url })
    return () => { URL.revokeObjectURL(url) }
  }, [file])
  const reportError = useCallback((event: SyntheticEvent<HTMLImageElement>) => {
    setFailed(event.currentTarget.src)
  }, [])

  if (source?.file !== file) return <div className={css.status} role="status" aria-label={t('readingFile')}>
    <StateDot state="ongoing" />
  </div>
  if (failed === source.url) return <p className={css.fileError} role="alert">{t('previewFailed')}</p>
  return <img className={css.previewImage} src={source.url} alt={t('previewNamed', { name })}
    onError={reportError} decoding="async" referrerPolicy="no-referrer" />
}
