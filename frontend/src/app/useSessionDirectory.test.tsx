// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSessionDirectory } from './useSessionDirectory'

const snapshot = vi.hoisted(() => ({ value: [] as any[], closingNames: new Set<string>() }))
const nodeState = vi.hoisted(() => ({ current: null as string | null }))
const apiMock = vi.hoisted(() => vi.fn())
vi.mock('../session-overview', () => ({ useSessionOverview: () => snapshot }))
vi.mock('../components/sessions/native-session-list', () => ({ useNativeSessionList: () => ({ value: [], loaded: true }) }))
vi.mock('../components/cluster/node-url', () => ({
  currentNodeId: () => nodeState.current,
  useCurrentNodeId: () => nodeState.current,
}))
vi.mock('../api', () => ({ api: apiMock }))

beforeEach(() => {
  nodeState.current = null
  snapshot.value = []
  snapshot.closingNames = new Set()
  apiMock.mockReset().mockImplementation(async () => [
    { id: '$1', name: 'closing' },
    { id: '$2', name: 'remaining', last_activity: '1795161193', project_id: 'proj-db', dir: '/repo' },
  ])
})
afterEach(() => { cleanup() })

it('removes closing sessions from stale CLI lists and workspace identities', async () => {
  snapshot.closingNames = new Set()
  const view = renderHook(() => useSessionDirectory())
  await waitFor(() => expect(view.result.current.sessListLoaded).toBe(true))
  expect(view.result.current.sessList.map(session => session.name)).toEqual(['closing', 'remaining'])
  snapshot.closingNames = new Set(['closing'])
  view.rerender()
  expect(view.result.current.sessList.map(session => session.name)).toEqual(['remaining'])
  expect(view.result.current.sessIds).toEqual({ byId: { '$2': 'remaining' }, byName: { remaining: '$2' } })
})

it('reads timestamp and persisted project_id from /sessions and merges overview projectKey', async () => {
  snapshot.value = [
    { name: 'closing', label: 'Closing', projectKey: 'proj-overview', cwd: '/other', lastActivity: 1, dormant: false, running: false, waiting: false },
    { name: 'remaining', label: 'Remaining', agent: 'antigravity', projectKey: 'proj-db', cwd: '/repo', lastActivity: 1795161193, dormant: false, running: false, waiting: false },
    { name: 'creating', label: 'New', projectKey: 'proj-new', cwd: '/repo', lifecycle: 'preparing', lastActivity: 2, dormant: false, running: false, waiting: false },
  ]
  const { result } = renderHook(() => useSessionDirectory())
  await waitFor(() => expect(result.current.sessListLoaded).toBe(true))
  const byName = Object.fromEntries(result.current.sessList.map(s => [s.name, s]))
  expect(byName.remaining.lastActivity).toBe(1795161193)
  expect(byName.remaining.projectKey).toBe('proj-db')
  expect(byName.remaining.agent).toBe('antigravity')
  expect(byName.closing.projectKey).toBe('proj-overview')
  expect(byName.creating.projectKey).toBe('proj-new')
})

it('keeps replaced session IDs intact even while stale overview still lists the old dormant ID', async () => {
  const oldId = '2026-1218-0900-aaaa'
  const newId = '2026-1218-0905-bbbb'
  apiMock.mockResolvedValue([{ id: oldId, name: oldId }])
  snapshot.value = [{ name: oldId, label: 'Dormant', lastActivity: 1, dormant: true, running: false, waiting: false }]

  const { result } = renderHook(() => useSessionDirectory())
  await waitFor(() => expect(result.current.sessListLoaded).toBe(true))
  act(() => result.current.replaceId(oldId, newId))

  expect(result.current.sessIds?.byId[newId]).toBe(newId)
  expect(result.current.sessIds?.byId[oldId]).toBeUndefined()
})

it('drops stale /sessions responses from a previous node after switching nodes', async () => {
  let resolveOld!: (v: unknown) => void
  nodeState.current = 'node-a'
  apiMock.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
    .mockResolvedValueOnce([{ id: 'n-b', name: 'beta-on-b' }])

  const { result, rerender } = renderHook(() => useSessionDirectory())
  nodeState.current = 'node-b'
  rerender()

  await waitFor(() => expect(result.current.sessList.map(s => s.name)).toEqual(['beta-on-b']))
  await act(async () => { resolveOld([{ id: 'n-a', name: 'stale-on-a' }]) })
  expect(result.current.sessList.map(s => s.name)).toEqual(['beta-on-b'])
  expect(result.current.sessIds?.byId['n-a']).toBeUndefined()
})
