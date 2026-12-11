/** Employee greeting, Personal center labels, and recovery instructions. */

/** English employee shell copy. */
export const en = {
  menu: 'Employee menu',
  usage: 'Monthly usage {used} / {limit}',
  settings: 'Personal settings',
  shortcuts: 'Keyboard shortcuts',
  logout: 'Sign out',
  logoutError: 'Could not sign out. Open the employee menu to try again.',
  greeting: 'Hello, {name}',
  title: 'Personal center',
  identity: 'Employee profile',
  name: 'Name',
  email: 'Email',
  department: 'Department',
  unassigned: 'Unassigned',
  budget: 'Monthly budget',
  viewUsage: 'View usage',
  budgetApproaching: 'You’ve used at least 95% of your monthly budget.',
  budgetReached: 'You’ve reached your monthly budget limit. Contact your administrator if you need a higher limit.',
  period: 'Month',
  used: 'Used',
  limit: 'Limit',
  remaining: 'Remaining',
  reset: 'Reset time',
  unlimited: 'Unlimited',
  loading: 'Loading personal center',
  expired: 'Your workspace session has expired. Reopen the workspace from the AgentOS employee portal.',
  unavailable: 'The personal center is temporarily unavailable.',
  retry: 'Retry',
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Employee home and Personal center copy. */
    'agentos.employeeCenter': keyof typeof en
  }
}

/** Simplified Chinese employee shell copy. */
export const zh: Record<keyof typeof en, string> = {
  menu: '员工菜单',
  usage: '本月用量 {used} / {limit}',
  settings: '个人与设置',
  shortcuts: '快捷键速查',
  logout: '退出登录',
  logoutError: '退出失败，请重新打开员工菜单重试',
  greeting: '你好，{name}',
  title: '个人中心',
  identity: '员工资料',
  name: '姓名',
  email: '邮箱',
  department: '部门',
  unassigned: '未分配',
  budget: '月度预算',
  viewUsage: '查看用量',
  budgetApproaching: '本月预算已使用至少 95%',
  budgetReached: '本月预算已达上限。如需提高额度，请联系管理员',
  period: '账期',
  used: '已用',
  limit: '额度',
  remaining: '剩余',
  reset: '重置时间',
  unlimited: '无上限',
  loading: '正在加载个人中心',
  expired: '工作台会话已过期，请从 AgentOS 员工入口重新打开工作台',
  unavailable: '暂时无法加载个人中心',
  retry: '重试',
}
