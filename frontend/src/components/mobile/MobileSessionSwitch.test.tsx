// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MobileSessionSwitch } from './MobileSessionSwitch'

const native = vi.hoisted(() => ({ value: [] as any[] }))
const overview = vi.hoisted(() => ({
  value: [
    { name: 'recent', label: 'Recent session', running: false, waiting: false },
    { name: 'desktop', label: 'Desktop session', running: false, waiting: false },
  ] as any[],
}))
vi.mock('../sessions/native-session-list', () => ({ useNativeSessionList: () => native }))
vi.mock('../../i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('../../session-overview', () => ({ useSessionOverview: () => overview }))
afterEach(() => {
  cleanup()
  native.value = []
  overview.value = [
    { name: 'recent', label: 'Recent session', running: false, waiting: false },
    { name: 'desktop', label: 'Desktop session', running: false, waiting: false },
  ]
})

it('shows every shared open session in order, including the current one, without duplicating recent sessions', () => {
  render(<MobileSessionSwitch open active="phone" terms={['desktop', 'phone']} onClose={vi.fn()} onPick={vi.fn()} onAll={vi.fn()} />)
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getAllByRole('button').map(button => button.textContent)).toEqual(['', 'Desktop sessionmobile.st.idle', 'phoneworkspace.current', 'Recent sessionmobile.st.idle', 'project.allSessions'])
  expect(dialog.getByRole('button', { name: /phone/ }).classList.contains('active')).toBe(true)
})


it('mixes Roami and Codex sessions in the same switcher rows and preserves their handles', async () => {
  native.value = [{ nativeSessionId: 'native-one', taskId: 'task-one', title: 'Roami chat', taskState: 'waiting_user', lastActivity: 50 }]
  const pick = vi.fn()
  render(<MobileSessionSwitch open active="roami:native-one" terms={['desktop', 'roami:native-one']} onClose={vi.fn()} onPick={pick} onAll={vi.fn()} />)
  const row = screen.getByRole('button', { name: /Roami chat/ })
  expect(row.className).toBe(screen.getByRole('button', { name: /Desktop session/ }).className + ' active')
  expect(screen.getAllByText('Roami chat')).toHaveLength(1)
})

it('invokes onPick synchronously on tap without deferring behind popstate or timers', () => {
  const events: string[] = []
  const pick = vi.fn((name: string) => events.push(`pick:${name}`))
  const close = vi.fn(() => events.push('close'))
  render(<MobileSessionSwitch open active="phone" terms={['desktop', 'phone']} onClose={close} onPick={pick} onAll={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: /Desktop session/ }))
  expect(pick).toHaveBeenCalledTimes(1)
  expect(pick).toHaveBeenCalledWith('desktop')
  expect(events).toEqual(['pick:desktop', 'close'])
})

it('disambiguates duplicate session labels in the same project using branch or short session id', () => {
  overview.value = [
    { name: '2026-1218-1000-aaaa', label: 'Roami', project: 'Roam', running: false, waiting: false, lastActivity: 20 },
    { name: '2026-1218-1001-bbbb', label: 'Roami', project: 'Roam', running: false, waiting: false, lastActivity: 10 },
  ]
  render(<MobileSessionSwitch open active="2026-1218-1000-aaaa" terms={['2026-1218-1000-aaaa', '2026-1218-1001-bbbb']} onClose={vi.fn()} onPick={vi.fn()} onAll={vi.fn()} />)
  expect(screen.getByText(/1000-aaaa/)).toBeTruthy()
  expect(screen.getByText(/1001-bbbb/)).toBeTruthy()
})
