import { describe, expect, it, vi } from 'vitest'
import { applyWorkspaceChange, createWorkspaceState, type LocalSelection, type WorkspaceChange, type WorkspaceState } from './workspace-tabs-state'

const empty = (): WorkspaceState => ({ revision: 0, terms: [], active: '', files: [], activeFile: '' })
function backend(initial = empty()) {
  let server = initial
  const request = vi.fn(async (method: string, _path: string, body?: unknown) => {
    if (method === 'PATCH') {
      const patch = body as { seed?: WorkspaceState; changes: WorkspaceChange[] }
      if (!server.revision && patch.seed) server = { ...patch.seed, revision: 0 }
      for (const change of patch.changes) server = applyWorkspaceChange(server, change)
      server = { ...server, revision: server.revision + 1 }
    }
    return { data: structuredClone(server) }
  })
  return { request, state: () => server }
}

function memorySelection() {
  let stored: LocalSelection | null = null
  return {
    read: () => stored,
    write: (selection: LocalSelection) => { stored = selection },
  }
}

describe('workspace synchronization', () => {
  it('removes session files opened by another client and clears unavailable local active without auto-jumping', async () => {
    const remote = backend({ ...empty(), revision: 1, terms: ['one', 'two'], active: 'one' })
    const desktop = createWorkspaceState(remote.request, empty, vi.fn(), memorySelection())
    const phone = createWorkspaceState(remote.request, empty, vi.fn(), memorySelection())
    await Promise.all([desktop.refresh(), phone.refresh()])
    phone.update(state => ({ ...state, files: [
      { path: '/repo/one.md', task: '/repo', session: 'one', mode: 'preview', preview: false },
      { path: '/repo/two.md', task: '/repo', session: 'two', mode: 'preview', preview: false },
    ], activeFile: '/repo/one.md' }))
    await phone.refresh()
    desktop.update(state => ({ ...state, terms: ['two'] }))
    await desktop.refresh()
    await phone.refresh()
    expect(remote.state().files.map(file => file.path)).toEqual(['/repo/two.md'])
    expect(phone.getSnapshot().state.activeFile).toBe('')
    expect(phone.getSnapshot().state.active).toBe('')
    expect(phone.getSnapshot().unavailableActive).toBe('one')
  })

  it('merges shared open tabs while isolating per-window active selection across polling', async () => {
    const remote = backend({ ...empty(), revision: 1, terms: ['base'], active: 'base' })
    const desktop = createWorkspaceState(remote.request, empty, vi.fn(), memorySelection())
    const phone = createWorkspaceState(remote.request, empty, vi.fn(), memorySelection())
    await Promise.all([desktop.refresh(), phone.refresh()])

    desktop.update(state => ({ ...state, terms: [...state.terms, 'desktop'], active: 'desktop' }))
    phone.update(state => ({ ...state, terms: [...state.terms, 'phone'], active: 'phone' }))
    await Promise.all([desktop.refresh(), phone.refresh()])
    expect(remote.state().terms).toEqual(['base', 'desktop', 'phone'])

    // Each window keeps its own selected session even after polling sees another window's updates.
    await desktop.refresh()
    await phone.refresh()
    expect(desktop.getSnapshot().state.active).toBe('desktop')
    expect(phone.getSnapshot().state.active).toBe('phone')

    // Removing an unrelated tab does not hijack either window's active session.
    phone.update(state => ({ ...state, terms: state.terms.filter(id => id !== 'base') }))
    await phone.refresh()
    await desktop.refresh()
    expect(desktop.getSnapshot().state.terms).toEqual(['desktop', 'phone'])
    expect(desktop.getSnapshot().state.active).toBe('desktop')
    expect(phone.getSnapshot().state.active).toBe('phone')

    // A brand-new window seeds its initial selection from the server.
    const fresh = createWorkspaceState(remote.request, empty, vi.fn(), memorySelection())
    await fresh.refresh()
    expect(fresh.getSnapshot().state.terms).toEqual(['desktop', 'phone'])
    expect(fresh.getSnapshot().state.active).toBe('phone')
  })

  it('restores a window selection from its own storage without affecting another window', async () => {
    const remote = backend({ ...empty(), revision: 1, terms: ['alpha', 'beta'], active: 'alpha' })
    const phoneStorage = memorySelection()
    const phone = createWorkspaceState(remote.request, empty, vi.fn(), phoneStorage)
    await phone.refresh()
    phone.update(state => ({ ...state, active: 'beta' }))
    expect(phone.getSnapshot().state.active).toBe('beta')

    // Simulated reload of the phone window restores beta even though server.active is still alpha.
    const reloadedPhone = createWorkspaceState(remote.request, empty, vi.fn(), phoneStorage)
    await reloadedPhone.refresh()
    expect(reloadedPhone.getSnapshot().state.active).toBe('beta')
  })

  it('preserves optimistic edits across failure and retries without dropping remote tabs', async () => {
    const remote = backend({ ...empty(), revision: 1, terms: ['remote'], active: 'remote' })
    const store = createWorkspaceState(remote.request, empty, vi.fn(), memorySelection())
    await store.refresh()
    remote.request.mockRejectedValueOnce(new Error('offline'))
    store.update(state => ({ ...state, terms: [...state.terms, 'local'], active: 'local' }))
    await expect(store.refresh()).rejects.toThrow('offline')
    expect(store.getSnapshot().state.terms).toEqual(['remote', 'local'])
    expect(store.getSnapshot().error).toBe(true)
    await store.refresh()
    expect(remote.state().terms).toEqual(['remote', 'local'])
    expect(store.getSnapshot().error).toBe(false)
  })

  it('does not revive closed tabs from old browser state and keeps stable snapshot references', async () => {
    const remote = backend({ ...empty(), revision: 7 })
    const seed = vi.fn(() => ({ ...empty(), terms: ['obsolete'], active: 'obsolete' }))
    const store = createWorkspaceState(remote.request, seed, vi.fn(), memorySelection())
    await store.refresh()
    const snapshot = store.getSnapshot()
    await store.refresh()
    expect(store.getSnapshot()).toBe(snapshot)
    expect(seed).not.toHaveBeenCalled()
    expect(remote.request).not.toHaveBeenCalledWith('PATCH', expect.anything(), expect.anything())
  })
})
