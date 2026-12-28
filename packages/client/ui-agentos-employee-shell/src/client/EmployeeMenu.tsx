/** Employee identity and account actions at the foot of the sidebar. */
import { createRef, useCallback, useId, useMemo, useRef, useState } from 'react'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  IconChevronDownOutlineRegular, IconClockOutlineRegular, IconKeyboardOutlineRegular,
  IconSettingsOutlineRegular, IconUserOutlineRegular, MarqueeText, Menu, useHoverMarquee,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { EmployeeCenterInjected } from './EmployeeCenter.tsx'
import { useEmployeeProfile } from './use-employee-profile.ts'
import css from './EmployeeMenu.module.css'

type MenuInjected = {
  load: EmployeeCenterInjected['load']
  hooks: EmployeeCenterInjected['hooks'] & { shortcut: ObservableSnapshot<ShortcutCatalogEntry | undefined> }
  openShortcuts(): void
  signOut(): Promise<void>
}

/**
 * Render the signed-in employee's identity, monthly usage, and available actions.
 * @param props - sidebar layout, employee profile, navigation, and A-side sign-out.
 * @returns the account launcher and its keyboard-accessible menu.
 */
export function EmployeeMenu({ wide, openSettings, openShortcuts, signOut, useLanguage, useShortcut, load, t }:
  Pick<PropsRuntime<'settings.launcher'>, 'wide' | 'openSettings'> & InjectFace<MenuInjected> & PropsLocale<'agentos.employeeCenter'>) {
  const { state, retry } = useEmployeeProfile(load)
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [failed, setFailed] = useState(false)
  const pending = useRef(false)
  const language = useLanguage(value => value)
  const shortcut = useShortcut(row => row)
  const profile = state.status === 'ready' ? state.profile : undefined
  const name = profile?.user.display_name.trim() || profile?.user.email || t('menu')
  const departmentId = useId()
  const departmentName = wide ? profile?.department?.name : undefined
  // A new name needs a fresh measurement even when the menu stays open during a profile refresh.
  const department = useMemo(() => ({ name: departmentName, ref: createRef<HTMLSpanElement>() }), [departmentName])
  const [keyboardFocus, setKeyboardFocus] = useState(false)
  const marquee = useHoverMarquee(department.ref, { hold: keyboardFocus || open, revealSmallOverflow: true })
  const budget = profile?.budget
  const amount = new Intl.NumberFormat(language, { style: 'currency', currency: 'CNY' })
  const close = useCallback(() => { setOpen(false) }, [])
  const select = useCallback(async (id: string) => {
    setOpen(false)
    if (id === 'retry') { retry(); return }
    if (id === 'shortcuts') { openShortcuts(); return }
    if (id === 'settings' || id === 'usage') { openSettings('agentos-personal-center'); return }
    if (id !== 'logout' || pending.current) return
    pending.current = true
    setSigningOut(true)
    setFailed(false)
    try { await signOut() }
    catch (_error) { setFailed(true) }
    finally { pending.current = false; setSigningOut(false) }
  }, [openSettings, openShortcuts, retry, signOut])
  const handleSelect = useCallback((id: string) => { void select(id) }, [select])
  return <div className={css.root}>
    {failed && <span role="alert" className={css.error}>{t('logoutError')}</span>}
    <Menu open={open} side="top" align="start" portal autoFocus minWidthFromAnchor={wide}
      className={css.anchor} onClose={close} onSelect={handleSelect}
      anchor={<button type="button" className={css.trigger} data-wide={wide}
        aria-label={profile ? t('menu') + ' · ' + name : t('menu')} aria-expanded={open} aria-haspopup="menu"
        aria-describedby={department.name ? departmentId : undefined}
        {...marquee}
        onFocus={(event) => { setKeyboardFocus(event.currentTarget.matches(':focus-visible')) }}
        onBlur={() => { setKeyboardFocus(false) }}
        onClick={() => {
          if (!open && state.status !== 'loading') retry()
          setOpen(!open)
        }}>
        <span className={css.avatar} aria-hidden="true">{profile ? Array.from(name)[0] : <IconUserOutlineRegular size={16} />}</span>
        {wide && <>
          <span className={css.identity}>
            <strong>{name}</strong>
            {department.name && <MarqueeText key={department.name} id={departmentId} ref={department.ref} className={css.department}>
              {department.name}
            </MarqueeText>}
          </span>
          <IconChevronDownOutlineRegular size={14} />
        </>}
      </button>}
      items={[
        ...(budget ? [{ id: 'usage', icon: <IconClockOutlineRegular size={16} />, label: t('usage', {
          used: amount.format(budget.used_budget), limit: budget.monthly_budget === null ? t('unlimited') : amount.format(budget.monthly_budget),
        }) }] : []),
        ...(state.status === 'unavailable' ? [{ id: 'retry', label: t('retry') }] : []),
        { id: 'settings', label: t('settings'), icon: <IconSettingsOutlineRegular size={16} /> },
        ...(shortcut ? [{ id: 'shortcuts', label: t('shortcuts'), icon: <IconKeyboardOutlineRegular size={16} />,
          ...(shortcut.keys.length ? { shortcut: { keys: shortcut.keys, aria: shortcut.aria } } : {}) }] : []),
        { type: 'separator', id: 'account-divider' },
        { id: 'logout', label: t('logout'), disabled: signingOut },
      ]} />
  </div>
}
