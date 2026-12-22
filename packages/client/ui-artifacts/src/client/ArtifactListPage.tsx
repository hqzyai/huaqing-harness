/** Render the employee Artifact catalog and link to its publishing Sessions. */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent, type SubmitEvent } from 'react'
import { Button, FileTypeIcon, IconArchiveOutlineRegular, IconSearchOutlineRegular, Input, StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@hqzyai/dsh-client-ui-sidebar-documentpreview/client'
import type { InjectFace, PropsLocale, PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots/client'
import { artifactKinds, MAX_ARTIFACT_SEARCH_LENGTH, type ArtifactKind, type ArtifactListItem, type ArtifactReceipt } from '../types.ts'
import type { namespace } from './locales.ts'
import { artifactRowKey, useArtifactList, type ReadArtifactPage } from './use-artifact-list.ts'
import { artifactPreviewKind, type ArtifactPreviewKind } from './published-file.ts'
import { ArtifactImage } from './ArtifactImage.tsx'
import css from './ArtifactListPage.module.css'

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000
type RecentDays = '' | '7' | '30'
type PreviewContent =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'pdf'; readonly data: Uint8Array<ArrayBuffer> }
  | { readonly kind: 'image'; readonly file: Blob }
type Preview = PreviewContent & {
  readonly key: string
  readonly name: string
  readonly trigger: HTMLButtonElement
}

async function previewContent(mode: ArtifactPreviewKind, file: Blob): Promise<PreviewContent> {
  switch (mode) {
    case 'text': return { kind: mode, text: await file.text() }
    case 'pdf': return { kind: mode, data: new Uint8Array(await file.arrayBuffer()) }
    default: return { kind: 'image', file: file.slice(0, file.size, mode) }
  }
}

function startOfWindow(days: RecentDays): number | undefined {
  if (days !== '') return Date.now() - (Number(days) * MILLISECONDS_PER_DAY)
}

/** Catalog actions and live locale supplied by the main panel registration. */
export interface ArtifactPanelInjected {
  /** Read a page of authorized published versions. */
  readonly readPage: ReadArtifactPage
  /** Open the Session that published a version. */
  readonly openSource: (sessionId: ArtifactReceipt['sessionId']) => void
  /** Request a browser download of the verified publication. */
  readonly download: (item: Pick<ArtifactListItem, 'receipt' | 'bytes' | 'name'>, signal: AbortSignal) => Promise<void>
  /** Read the same publication version or its derived PDF for the preview. */
  readonly readFile: (item: ArtifactListItem, signal: AbortSignal) => Promise<Blob>
  readonly hooks: {
    readonly language: {
      getSnapshot(): string
      subscribe(listener: () => void): () => void
    }
  }
}

/** Props read by the Artifact catalog panel. */
export type ArtifactPanelProps = PropsLocale<typeof namespace> & InjectFace<ArtifactPanelInjected> & PropsRenderFactories

/**
 * Render the paged published artifact catalog.
 * @param props - authorized read and navigation actions and locale.
 * @returns the catalog and its independently scrollable file preview.
 */
export function ArtifactPanel({ readPage, openSource, download, readFile, renderFactorySlot, useLanguage, t }: ArtifactPanelProps) {
  const titleId = useId()
  const titleHeading = useRef<HTMLHeadingElement>(null)
  const previewId = useId()
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | undefined>(undefined)
  const [kind, setKind] = useState<ArtifactKind | undefined>()
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState<string>()
  const [date, setDate] = useState<{ days: RecentDays; since: number | undefined }>({ days: '', since: undefined })
  const [fileBusy, setFileBusy] = useState(false)
  const [fileError, setFileError] = useState<'downloadFailed' | 'previewFailed' | undefined>()
  const [preview, setPreview] = useState<Preview>()
  useEffect(() => () => { active.current?.abort() }, [])
  useLayoutEffect(() => {
    if (preview !== undefined) {
      previewHeading.current?.focus()
      return
    }
    const trigger = returnFocus.current
    if (trigger === null) return
    returnFocus.current = null
    if (trigger.isConnected && !trigger.disabled) trigger.focus()
    else titleHeading.current?.focus()
  }, [preview])

  const openFile = useCallback(async (
    item: ArtifactListItem, mode: 'download' | ArtifactPreviewKind, trigger: HTMLButtonElement,
  ): Promise<void> => {
    if (active.current !== undefined) return
    const request = new AbortController()
    active.current = request
    setFileBusy(true)
    setFileError(undefined)
    try {
      if (mode === 'download') await download(item, request.signal)
      else {
        const file = await readFile(item, request.signal)
        const content = await previewContent(mode, file)
        request.signal.throwIfAborted()
        setPreview({ ...content, key: artifactRowKey(item), name: item.name, trigger })
      }
    } catch (_error: unknown) {
      if (!request.signal.aborted) setFileError(mode === 'download' ? 'downloadFailed' : 'previewFailed')
    } finally {
      active.current = undefined
      if (!request.signal.aborted) setFileBusy(false)
    }
  }, [download, readFile])
  const closePreview = useCallback(() => {
    returnFocus.current = preview?.trigger ?? null
    setPreview(undefined)
  }, [preview])

  const language = useLanguage(value => value)
  const { state, load } = useArtifactList(readPage, kind, date.since, query)
  const changeSearch = useCallback((event: ChangeEvent<HTMLInputElement>) => { setSearch(event.currentTarget.value) }, [])
  const submitSearch = useCallback((event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    setQuery(search.trim() || undefined)
  }, [search])
  const clearSearch = useCallback(() => {
    setSearch('')
    setQuery(undefined)
    searchInput.current?.focus()
  }, [])
  const chooseKind = useCallback((event: ChangeEvent<HTMLSelectElement>) => {
    setKind(artifactKinds.find(value => value === event.currentTarget.value))
  }, [])
  const chooseDate = useCallback((event: ChangeEvent<HTMLSelectElement>) => {
    const value = event.currentTarget.value
    const days = value === '7' || value === '30' ? value : ''
    setDate({ days, since: startOfWindow(days) })
  }, [])
  const refresh = useCallback(() => {
    const since = startOfWindow(date.days)
    if (since === date.since) void load()
    else setDate({ days: date.days, since })
  }, [date, load])
  const byteFormat = useMemo(() => new Intl.NumberFormat(language, {
    style: 'unit', unit: 'byte', unitDisplay: 'long',
  }), [language])
  const timeFormat = useMemo(() => new Intl.DateTimeFormat(language, {
    dateStyle: 'medium', timeStyle: 'short',
  }), [language])
  const { page } = state
  const loadPage = useCallback(() => { void load(page) }, [load, page])
  const hasItems = (page?.items.length ?? 0) > 0

  return (
    <section className={css.panel} aria-labelledby={titleId}>
      <div className={css.content}>
        <div className={css.heading}>
          <h1 id={titleId} ref={titleHeading} tabIndex={-1}>{t('title')}</h1>
          <Button size="sm" variant="outline" disabled={state.status === 'loading'} onClick={refresh}>{t('refresh')}</Button>
        </div>
        <div className={css.filters}>
          <form role="search" className={css.search} onSubmit={submitSearch}>
            <div className={css.searchInput}>
              <Input ref={searchInput} type="search" icon={<IconSearchOutlineRegular />} name="query" maxLength={MAX_ARTIFACT_SEARCH_LENGTH}
                aria-label={t('searchLabel')} placeholder={t('searchPlaceholder')} value={search} onChange={changeSearch} />
            </div>
            <Button size="sm" variant="outline" type="submit">{t('search')}</Button>
            {(search !== '' || query !== undefined) &&
              <Button size="sm" variant="outline" type="button" onClick={clearSearch}>{t('clearSearch')}</Button>}
          </form>
          <label>
            {t('filterByType')}
            <select value={kind ?? ''} onChange={chooseKind}>
              <option value="">{t('allTypes')}</option>
              {artifactKinds.map(value => <option key={value} value={value}>{t(value)}</option>)}
            </select>
          </label>
          <label>
            {t('filterByDate')}
            <select value={date.days} onChange={chooseDate}>
              <option value="">{t('allDates')}</option>
              <option value="7">{t('last7Days')}</option>
              <option value="30">{t('last30Days')}</option>
            </select>
          </label>
        </div>
        {fileBusy && <div className={css.status} role="status" aria-label={t('readingFile')}><StateDot state="ongoing" /></div>}
        {fileError !== undefined && <p className={css.fileError} role="alert">{t(fileError)}</p>}
        {hasItems && <ul className={css.list} aria-label={t('list')}>
          {page?.items.map(item => (
            <ArtifactRow key={artifactRowKey(item)} item={item} fileBusy={fileBusy} openFile={openFile}
              selected={preview?.key === artifactRowKey(item)}
              openSource={openSource} byteFormat={byteFormat} timeFormat={timeFormat} t={t} />
          ))}
        </ul>}
        {state.status === 'loading' && <div className={css.status} role="status" aria-label={t('loading')}>
          <StateDot state="ongoing" />
        </div>}
        {state.status === 'ready' && !hasItems && <div className={css.empty} role="status">
          <IconArchiveOutlineRegular size={24} />
          <p>{t(kind === undefined && date.days === '' && query === undefined ? 'empty' : 'noMatches')}</p>
        </div>}
        {state.status === 'failed' && <div className={css.retry}>
          <p role="alert">{t('unavailable')}</p>
          <Button variant="outline" size="sm" onClick={loadPage}>{t('retry')}</Button>
        </div>}
        {state.status === 'ready' && page?.nextBefore !== undefined &&
          <Button className={css.more} variant="outline" onClick={loadPage}>{t('loadMore')}</Button>}
      </div>
      {preview !== undefined && (
        <section key={preview.key} className={css.preview} aria-labelledby={previewId}>
          <header>
            <h2 id={previewId} ref={previewHeading} tabIndex={-1}>{preview.name}</h2>
            <Button size="sm" variant="outline" onClick={closePreview}>{t('closePreview')}</Button>
          </header>
          <div className={css.previewBody}>
            {preview.kind === 'text' && <pre>{preview.text}</pre>}
            {preview.kind === 'pdf' && renderFactorySlot('document.pdf.inline', { data: preview.data }, {
              fallback: <p className={css.fileError} role="alert">{t('previewFailed')}</p>,
            })}
            {preview.kind === 'image' && <ArtifactImage name={preview.name} file={preview.file} t={t} />}
          </div>
        </section>
      )}
    </section>
  )
}

function ArtifactRow({ item, selected, fileBusy, openFile, openSource, byteFormat, timeFormat, t }: {
  readonly item: ArtifactListItem
  readonly selected: boolean
  readonly fileBusy: boolean
  readonly openFile: (
    item: ArtifactListItem, mode: 'download' | ArtifactPreviewKind, trigger: HTMLButtonElement,
  ) => Promise<void>
  readonly openSource: ArtifactPanelInjected['openSource']
  readonly byteFormat: Intl.NumberFormat
  readonly timeFormat: Intl.DateTimeFormat
  readonly t: ArtifactPanelProps['t']
}) {
  const previewKind = artifactPreviewKind(item)
  const preview = useMemo(() => previewKind === undefined ? undefined : (event: MouseEvent<HTMLButtonElement>) => {
    void openFile(item, previewKind, event.currentTarget)
  }, [item, openFile, previewKind])
  const download = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    void openFile(item, 'download', event.currentTarget)
  }, [openFile, item])
  const source = useCallback(() => { openSource(item.receipt.sessionId) }, [openSource, item])
  const published = new Date(item.publishedAt)
  const { sourceTitle } = item
  const sourceLabel = sourceTitle === undefined ? t('openNamedSource', { name: item.name })
    : t('openTitledSource', { title: sourceTitle, name: item.name })
  return (
    <li className={css.row} data-previewed={selected || undefined}>
      <div className={css.file}>
        <FileTypeIcon path={item.name} size={28} />
        <div className={css.details}>
          <span className={css.name}>{item.name}</span>
          <div className={css.metadata}>
            <span>{byteFormat.format(item.bytes)}</span>
            <time dateTime={published.toISOString()}>{timeFormat.format(published)}</time>
          </div>
          <Button size="sm" variant="ghost" className={css.sourceButton}
            aria-label={sourceLabel} title={sourceTitle} onClick={source}>
            <span className={css.sourceText}>{sourceTitle === undefined ? t('openSource') : t('sourceTitle', { title: sourceTitle })}</span>
          </Button>
        </div>
      </div>
      <div className={css.actions}>
        {preview !== undefined && (
          <Button size="sm" variant="outline" disabled={fileBusy}
            aria-label={t('previewNamed', { name: item.name })} onClick={preview}>
            {t('preview')}
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={fileBusy}
          aria-label={t('downloadNamed', { name: item.name })} onClick={download}>
          {t('download')}
        </Button>
      </div>
    </li>
  )
}
