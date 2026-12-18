// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Term, { type TermHandle } from './Terminal'

const mocks = vi.hoisted(() => {
  class FakeTerminal {
    cols = 80
    rows = 24
    options: Record<string, unknown> = { fontSize: 13, screenReaderMode: false }
    buffer = { active: { type: 'normal' as 'normal' | 'alternate', viewportY: 0, baseY: 0, getLine: () => null } }
    textarea = document.createElement('textarea')
    element: HTMLElement | null = null
    focus = vi.fn(() => { this.textarea.focus() })
    blur = vi.fn(() => { this.textarea.blur() })
    dispose = vi.fn()
    refresh = vi.fn()
    clearTextureAtlas = vi.fn()
    scrollToBottom = vi.fn()
    scrollLines = vi.fn()
    scrollToLine = vi.fn()
    clearSelection = vi.fn()
    select = vi.fn()
    selectAll = vi.fn()
    hasSelection = () => false
    getSelection = () => ''
    write = vi.fn((_data: unknown, cb?: () => void) => { cb?.() })
    onDataHandlers: Array<(data: string) => void> = []
    keyHandler: ((e: KeyboardEvent) => boolean) | null = null
    _core = {
      _compositionHelper: {
        isComposing: false,
        _isSendingComposition: false,
        _compositionPosition: { start: 0, end: 0 },
        compositionstart() {},
        compositionend() {},
        keydown() { return true },
        _handleAnyTextareaChanges() {},
        updateCompositionElements() {},
        _finalizeComposition() {},
      },
      _syncTextArea() {},
      _inputEvent() { return false },
      _keyPressHandled: false,
      _unprocessedDeadKey: false,
      coreService: { triggerDataEvent: (data: string) => { this.emitData(data) } },
      cancel() {},
      _renderService: { dimensions: { css: { cell: { width: 10, height: 20 } } } },
    }

    constructor() {
      state.terminals.push(this)
    }
    loadAddon() {}
    open(container: HTMLElement) {
      this.element = container
      const screen = document.createElement('div')
      screen.className = 'xterm-screen'
      screen.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 480, width: 800, height: 480, x: 0, y: 0, toJSON: () => ({}) })
      container.appendChild(screen)
      container.appendChild(this.textarea)
    }
    onData(cb: (data: string) => void) {
      this.onDataHandlers.push(cb)
      return { dispose: () => { this.onDataHandlers = this.onDataHandlers.filter(fn => fn !== cb) } }
    }
    onSelectionChange() { return { dispose() {} } }
    attachCustomKeyEventHandler(fn: (e: KeyboardEvent) => boolean) { this.keyHandler = fn }
    emitData(data: string) {
      for (const fn of [...this.onDataHandlers]) fn(data)
    }
  }
  const state = {
    layout: { size: 'compact' as 'compact' | 'large', pointer: 'coarse' as 'coarse' | 'fine', phone: true, desktop: false, coarse: true, keyboard: 0 },
    terminals: [] as FakeTerminal[],
    sockets: [] as Array<{ url: string; sent: Array<string | Uint8Array>; close: ReturnType<typeof vi.fn> }>,
    FakeTerminal,
  }
  return state
})

class FakeWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  readyState = FakeWebSocket.OPEN
  binaryType = 'blob'
  sent: Array<string | Uint8Array> = []
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string | ArrayBuffer }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  close = vi.fn(() => { this.readyState = FakeWebSocket.CLOSED })
  constructor(public url: string) {
    mocks.sockets.push(this)
  }
  send(data: string | Uint8Array) {
    this.sent.push(data)
  }
}

vi.mock('@xterm/xterm', () => ({ Terminal: mocks.FakeTerminal }))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    proposeDimensions() { return { cols: 80, rows: 24 } }
    fit() {}
  },
}))
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class { onContextLoss() {} dispose() {} } }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }))
vi.mock('../../layout', () => ({ useLayout: () => mocks.layout }))
vi.mock('../../i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))
vi.mock('../cluster/node-url', () => ({ nodeWs: (p: string) => `ws://test${p}` }))
vi.mock('./terminal-renderer', () => ({
  createTerminalRenderer: () => ({ setActive: vi.fn(), warm: vi.fn(), rebuild: vi.fn(), dispose: vi.fn() }),
  disposeTerminalWebgl: vi.fn(),
  sharedTerminalRendererPool: { setLimit: vi.fn() },
}))

function mountHostGeometry(container: HTMLElement) {
  const host = container.querySelector('.tt-terminal-host') as HTMLElement
  Object.defineProperty(host, 'offsetParent', { configurable: true, get: () => document.body })
  Object.defineProperty(host, 'clientWidth', { configurable: true, get: () => 800 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, get: () => 480 })
  window.dispatchEvent(new Event('resize'))
  return host
}

function makeTouchEvent(type: 'touchstart' | 'touchend', x: number, y: number) {
  const ev = new Event(type, { bubbles: true, cancelable: true }) as unknown as TouchEvent
  const touch = { clientX: x, clientY: y } as Touch
  Object.defineProperty(ev, 'touches', { value: type === 'touchstart' ? [touch] : [] })
  Object.defineProperty(ev, 'changedTouches', { value: [touch] })
  return ev
}

beforeEach(() => {
  vi.useFakeTimers()
  mocks.terminals = []
  mocks.sockets = []
  mocks.layout = { size: 'compact', pointer: 'coarse', phone: true, desktop: false, coarse: true, keyboard: 0 }
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { load: () => Promise.resolve([]), ready: Promise.resolve() },
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Terminal mobile input safety and reconnect', () => {
  it('focuses without emitting move-cursor or synthetic mouse control messages on mobile tap for interactive agents', () => {
    const { container } = render(<Term name="sess-codex" paneId="p-1" fontSize={13} active viewportActive interactiveAgent />)
    const host = mountHostGeometry(container)
    act(() => { vi.advanceTimersByTime(300) })

    const ws = mocks.sockets[0]
    const term = mocks.terminals[0]
    expect(ws).toBeDefined()
    ws.sent = []

    host.dispatchEvent(makeTouchEvent('touchstart', 50, 40))
    host.dispatchEvent(makeTouchEvent('touchend', 50, 40))
    // Synthetic mouse events emitted by mobile browsers after touchend
    host.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 50, clientY: 40, bubbles: true }))
    host.dispatchEvent(new MouseEvent('mouseup', { button: 0, clientX: 50, clientY: 40, bubbles: true }))

    expect(term.focus).toHaveBeenCalledTimes(1)
    expect(ws.sent).toEqual([])

    // Explicit typed text + Enter still reaches the active session unchanged.
    term.emitData('hello\r')
    expect(ws.sent).toEqual(['hello\r'])
  })

  it('preserves safe cursor move on mobile tap for a normal shell', () => {
    const { container } = render(<Term name="sess-shell" paneId="p-1" fontSize={13} active viewportActive interactiveAgent={false} />)
    const host = mountHostGeometry(container)
    act(() => { vi.advanceTimersByTime(300) })

    const ws = mocks.sockets[0]
    ws.sent = []

    host.dispatchEvent(makeTouchEvent('touchstart', 55, 45))
    host.dispatchEvent(makeTouchEvent('touchend', 55, 45))

    expect(ws.sent).toEqual([JSON.stringify({ type: 'move-cursor', col: 5, row: 2 })])
  })

  it('blurs and blocks onData, Shift+Enter, delayed paste, auto query replies, and imperative send when inactive', () => {
    const onPaste = vi.fn()
    const ref = createRef<TermHandle>()
    const { container, rerender } = render(
      <Term ref={ref} name="sess-a" paneId="p-a" fontSize={13} active viewportActive onPaste={onPaste} />,
    )
    mountHostGeometry(container)
    act(() => { vi.advanceTimersByTime(300) })

    const ws = mocks.sockets[0]
    const term = mocks.terminals[0]
    ws.sent = []

    // Auto query replies from xterm never forward over WS.
    term.emitData('\x1b[?62;c')
    expect(ws.sent).toEqual([])

    // Schedule a Ctrl+V paste, then switch the terminal to background before the 250ms timer fires.
    term.keyHandler?.(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }))
    term.textarea.value = 'stale-ime-text'

    rerender(<Term ref={ref} name="sess-a" paneId="p-a" fontSize={13} active={false} viewportActive={false} onPaste={onPaste} />)

    expect(term.blur).toHaveBeenCalled()
    expect(term.textarea.value).toBe('')

    act(() => { vi.advanceTimersByTime(300) })
    expect(onPaste).not.toHaveBeenCalled()

    // Delayed IME/Enter/Shift+Enter/imperative send on inactive tab are all dropped.
    term.emitData('late-ime\r')
    expect(term.keyHandler?.(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }))).toBe(false)
    ref.current?.send('late-button\r')
    expect(ws.sent).toEqual([])
  })

  it('clears wsRef on cleanup so reconnect() opens a new WebSocket', () => {
    const ref = createRef<TermHandle>()
    const { container } = render(<Term ref={ref} name="sess-r" paneId="p-r" fontSize={13} active viewportActive />)
    mountHostGeometry(container)
    act(() => { vi.advanceTimersByTime(300) })

    expect(mocks.sockets).toHaveLength(1)
    const firstSocket = mocks.sockets[0]

    act(() => { ref.current?.reconnect() })
    mountHostGeometry(container)
    act(() => { vi.advanceTimersByTime(300) })

    expect(firstSocket.close).toHaveBeenCalled()
    expect(mocks.sockets).toHaveLength(2)
    expect(mocks.sockets[1].url).toContain('/term/sess-r')
  })
})
