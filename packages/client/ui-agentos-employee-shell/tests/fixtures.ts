/** The employee Dashboard's v1 personal-center response. */
export const profile = {
  contract_version: 1,
  user: { id: 'employee-1', display_name: 'Lin Chen', email: 'lin@example.test' },
  organization: null,
  department: { id: 'team-1', name: 'Finance', path: '/Finance' },
  role: 'member',
  budget: {
    currency: 'CNY',
    period: '2026-12',
    used_budget: 27.5,
    monthly_budget: 120,
    remaining_budget: 92.5,
    usage_ratio: 0.229166,
    reset_at: '2026-12-31T16:00:00+00:00',
  },
}
