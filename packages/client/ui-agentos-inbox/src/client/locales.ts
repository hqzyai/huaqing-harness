/** Browser copy for the employee Runtime's notifications. */

/** Namespace for employee notifications. */
export const namespace = 'employeeInbox'

/** English notifications and recovery controls. */
export const en = {
  title: 'Notifications',
  summary: 'File publications and automation updates in this workspace.',
  list: 'Workspace notifications',
  empty: 'No notifications yet.',
  loading: 'Loading notifications',
  artifact: 'Published file',
  task: 'Task delivery',
  scheduled: 'Scheduled run',
  manual: 'Manual run',
  source: 'Triggered run',
  unread: 'Unread',
  unreadCount: '{count} unread',
  read: 'Read',
  markRead: 'Mark as read',
  markAllRead: 'Mark all as read',
  markAllFailed: 'Could not mark all notifications as read.',
  markFailed: 'Could not mark this notification as read.',
  openSource: 'Open source conversation',
  openSchedule: 'View run records',
  missingTarget: 'Not delivered. The target conversation no longer exists.',
  'outcome.lookup': 'Check run outcome',
  'outcome.loading': 'Reading the saved outcome',
  'outcome.unavailable': 'Could not read the saved outcome. Try again.',
  'outcome.unknown': 'No saved outcome is available for this delivery.',
  'outcome.completed': 'The conversation turn completed.',
  'outcome.aborted': 'The conversation turn was stopped.',
  'outcome.interrupted': 'The conversation turn was interrupted.',
  'outcome.blocked': 'The conversation turn was blocked.',
  'outcome.max-tokens': 'The conversation turn reached its output limit.',
  'outcome.error': 'The conversation turn failed.',
  'outcome.quota': 'The conversation turn failed because the model request quota was exhausted.',
  'outcome.rate-limit': 'The conversation turn failed because the model was rate limited.',
  'outcome.credentials': 'The conversation turn failed because the model credentials or permissions were unavailable.',
  'outcome.model-unavailable': 'The conversation turn failed because the model was unavailable.',
  'outcome.context-window': 'The conversation turn failed because it exceeded the model context limit.',
  loadMore: 'Load more',
  loadFailed: 'Could not load notifications.',
  retry: 'Retry',
  liveFailed: 'Live updates are unavailable.',
  retryLive: 'Reconnect live updates',
}

/** Simplified Chinese notifications and recovery controls. */
export const zh: Record<keyof typeof en, string> = {
  title: '消息',
  summary: '查看当前工作区的文件发布和自动化消息。',
  list: '工作区消息',
  empty: '暂无消息',
  loading: '正在加载消息',
  artifact: '文件已发布',
  task: '任务已投递',
  scheduled: '定时运行',
  manual: '手动运行',
  source: '触发运行',
  unread: '未读',
  unreadCount: '{count} 条未读消息',
  read: '已读',
  markRead: '标为已读',
  markAllRead: '全部已读',
  markAllFailed: '暂时无法将全部消息标为已读',
  markFailed: '暂时无法将这条消息标为已读',
  openSource: '打开来源会话',
  openSchedule: '查看运行记录',
  missingTarget: '未投递，目标会话已不存在',
  'outcome.lookup': '查看执行结果',
  'outcome.loading': '正在读取已保存的结果',
  'outcome.unavailable': '暂时无法读取已保存的结果，请重试',
  'outcome.unknown': '这次投递暂无已保存的执行结果',
  'outcome.completed': '会话轮次已完成',
  'outcome.aborted': '会话轮次已停止',
  'outcome.interrupted': '会话轮次已中断',
  'outcome.blocked': '会话轮次受阻',
  'outcome.max-tokens': '会话轮次已达到输出上限',
  'outcome.error': '会话轮次执行失败',
  'outcome.quota': '模型请求额度已耗尽，会话轮次执行失败',
  'outcome.rate-limit': '模型请求被限流，会话轮次执行失败',
  'outcome.credentials': '模型凭据或权限不可用，会话轮次执行失败',
  'outcome.model-unavailable': '模型不可用，会话轮次执行失败',
  'outcome.context-window': '超过模型上下文限制，会话轮次执行失败',
  loadMore: '加载更多',
  loadFailed: '暂时无法加载消息',
  retry: '重试',
  liveFailed: '暂时无法实时更新消息',
  retryLive: '重新连接实时更新',
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Workspace notification copy. */
    employeeInbox: keyof typeof en
  }
}
