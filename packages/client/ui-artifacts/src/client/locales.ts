/** Labels for the published artifact list. */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

/** Locale namespace shared by the panel and its navigation entry. */
export const namespace = 'artifactList'

/** English catalog labels. */
export const en = {
  title: 'Artifacts',
  list: 'Published artifacts',
  loading: 'Loading artifacts',
  empty: 'No published artifacts yet',
  unavailable: 'Could not load artifacts.',
  retry: 'Retry',
  loadMore: 'Load more',
  openSource: 'Open source conversation',
  openNamedSource: 'Open source conversation for {name}',
  readingFile: 'Reading the published version',
  download: 'Download',
  downloadNamed: 'Download {name}',
  downloadFailed: 'Could not download the published version.',
  preview: 'Preview',
  previewNamed: 'Preview {name}',
  previewFailed: 'Could not preview the published version.',
  closePreview: 'Close preview',
}

/** Simplified Chinese catalog labels. */
export const zh: Record<keyof typeof en, string> = {
  title: '产物',
  list: '已发布产物',
  loading: '正在加载产物',
  empty: '暂无已发布产物',
  unavailable: '暂时无法加载产物',
  retry: '重试',
  loadMore: '加载更多',
  openSource: '打开来源会话',
  openNamedSource: '打开「{name}」的来源会话',
  readingFile: '正在读取已发布版本',
  download: '下载',
  downloadNamed: '下载「{name}」',
  downloadFailed: '暂时无法下载已发布版本',
  preview: '预览',
  previewNamed: '预览「{name}」',
  previewFailed: '暂时无法预览已发布版本',
  closePreview: '关闭预览',
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Published artifact navigation and list copy. */
    artifactList: keyof typeof en
  }
}
