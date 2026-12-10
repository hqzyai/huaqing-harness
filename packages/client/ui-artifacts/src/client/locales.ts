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
  noMatches: 'No artifacts match these filters',
  refresh: 'Refresh',
  searchLabel: 'Search artifacts',
  searchPlaceholder: 'File or conversation',
  search: 'Search',
  clearSearch: 'Clear search',
  filterByType: 'File type',
  filterByDate: 'Published',
  allTypes: 'All types',
  allDates: 'Any time',
  last7Days: 'Last 7 days',
  last30Days: 'Last 30 days',
  document: 'Documents',
  spreadsheet: 'Spreadsheets',
  presentation: 'Presentations',
  image: 'Images',
  other: 'Other files',
  unavailable: 'Could not load artifacts.',
  retry: 'Retry',
  loadMore: 'Load more',
  openSource: 'Open source conversation',
  openNamedSource: 'Open source conversation for {name}',
  sourceTitle: 'From {title}',
  openTitledSource: 'Open {title}, source conversation for {name}',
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
  noMatches: '没有符合筛选条件的产物',
  refresh: '刷新',
  searchLabel: '搜索产物',
  searchPlaceholder: '文件名或来源会话',
  search: '搜索',
  clearSearch: '清除搜索',
  filterByType: '文件类型',
  filterByDate: '发布时间',
  allTypes: '所有类型',
  allDates: '不限时间',
  last7Days: '最近 7 天',
  last30Days: '最近 30 天',
  document: '文档',
  spreadsheet: '表格',
  presentation: '演示文稿',
  image: '图片',
  other: '其他文件',
  unavailable: '暂时无法加载产物',
  retry: '重试',
  loadMore: '加载更多',
  openSource: '打开来源会话',
  openNamedSource: '打开「{name}」的来源会话',
  sourceTitle: '来源会话 · {title}',
  openTitledSource: '打开「{name}」的来源会话「{title}」',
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
