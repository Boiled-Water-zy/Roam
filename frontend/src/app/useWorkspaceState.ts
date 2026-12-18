import { message } from 'antd'
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { nativeSessionId } from '../components/sessions/session-record'
import { api } from '../api'
import { currentNodeId } from '../components/cluster/node-url'
import { loadTabs, forgetTabs } from '../components/terminal/term-tabs-store'
import { useI18n } from '../i18n'
import { getHashParams, readTermTokens, setHashParams } from '../route-hash'
import { useWorkspaceStateStore } from '../view-state'
import { pollWhileVisible } from '../visible-poll'
import { createWorkspaceState, type LocalSelection } from './workspace-tabs-state'
import type { SessionDirectory } from './useSessionDirectory'

const SELECTION_STORAGE_PREFIX = 'roami.workspace.selection:'

function readSessionSelection(key: string): LocalSelection | null {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return {
      active: typeof parsed.active === 'string' ? parsed.active : '',
      activeFile: typeof parsed.activeFile === 'string' ? parsed.activeFile : '',
    }
  } catch {
    return null
  }
}

function writeSessionSelection(key: string, selection: LocalSelection) {
  try {
    sessionStorage.setItem(key, JSON.stringify(selection))
  } catch { /* Keep the in-memory scoped selection. */ }
}

export function useWorkspaceState(nodeId: string | null, directory: SessionDirectory) {
  const { t } = useI18n()
  const directoryRef = useRef(directory)
  directoryRef.current = directory
  const workspaceStore = useWorkspaceStateStore()
  const selectionScope = useMemo(
    () => workspaceStore.node(nodeId).child('page', 'workspace-selection'),
    [workspaceStore, nodeId],
  )
  const store = useMemo(() => {
    const storageKey = SELECTION_STORAGE_PREFIX + JSON.stringify(nodeId ?? null)
    return createWorkspaceState(async (...args) => {
      if (currentNodeId() !== nodeId) throw new Error('WORKSPACE_NODE_CHANGED')
      const response = await api(...args)
      if (currentNodeId() !== nodeId) throw new Error('WORKSPACE_NODE_CHANGED')
      return response
    }, () => {
      const legacy = loadTabs(nodeId)
      const url = readTermTokens()
      const ids = directoryRef.current.sessIds
      const terms = (url.terms.length ? url.terms : legacy.terms).map(id => ids?.byName[id] || id).filter(id => !!ids?.byId[id] || (nativeSessionId(id) && !directoryRef.current.nativeSessionsLoaded))
      const selected = url.active || legacy.active
      return { ...legacy, terms, active: ids?.byName[selected] || selected }
    }, () => {
      forgetTabs(nodeId)
      const params = Object.fromEntries(getHashParams())
      delete params.terms; delete params.active
      setHashParams(params)
    }, {
      read: () => {
        const scoped = selectionScope.get<LocalSelection>('current')
        if (scoped) return scoped
        const persisted = readSessionSelection(storageKey)
        if (persisted) selectionScope.set('current', persisted, 'view')
        return persisted
      },
      write: (selection) => {
        selectionScope.set('current', selection, 'view')
        writeSessionSelection(storageKey, selection)
      },
    })
  }, [nodeId, selectionScope])
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)
  useEffect(() => {
    if (!directory.sessListLoaded) return
    const poll = pollWhileVisible(signal => store.refresh(signal), 5000)
    return poll.stop
  }, [store, directory.sessListLoaded])
  useEffect(() => { if (snapshot.error) void message.error(t('workspace.syncFailed')) }, [snapshot.error, t])
  return { ...snapshot, update: store.update, clearUnavailable: store.clearUnavailable }
}
