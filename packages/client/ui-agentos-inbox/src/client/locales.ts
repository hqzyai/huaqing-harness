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
