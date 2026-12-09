/** Load the PDF renderer only after a PDF body is mounted. */
import { lazy, Suspense, type ReactNode } from 'react'
import { LoadingIndicator } from '../LoadingIndicator.tsx'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { PdfBodyProps } from './pdf.tsx'

const LoadedPdfBody = lazy(async () => ({ default: (await import('./pdf.tsx')).PdfBody }))

/**
 * Suspend while the package-local PDF chunk arrives.
 * @param props - PDF body props supplied by the document slot.
 * @returns the deferred PDF renderer.
 */
export function LazyPdfBody(props: PdfBodyProps): ReactNode {
  const loading = <LoadingIndicator label={props.t('loading')} />
  return <Suspense fallback={loading}>
    <LoadedPdfBody {...props} loading={loading} />
  </Suspense>
}

const LoadedInlinePdf = lazy(async () => ({ default: (await import('./pdf.tsx')).InlinePdf }))

/**
 * Defer the PDF worker and page renderer until the inline factory opens a file.
 * @param props - the authorized bytes and inherited PDF locale.
 * @returns the deferred inline PDF preview.
 */
export function LazyInlinePdf({ data, t }: FactoryComponentPropsOf<'document.pdf.inline'>): ReactNode {
  const loading = <LoadingIndicator label={t('loading')} />
  return <Suspense fallback={loading}>
    <LoadedInlinePdf data={data} t={t} loading={loading} />
  </Suspense>
}
