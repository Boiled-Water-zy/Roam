import { describe, expect, it } from 'vitest'
import {
  SYNTHETIC_MOUSE_SUPPRESS_MS,
  shouldMoveCursorOnTap,
  shouldSuppressSyntheticMouseDown,
} from './terminal-tap-guard'

describe('terminal tap cursor guard', () => {
  it('blocks touch tap move-cursor for interactive agents, alternate screen, and mouse-mode TUIs', () => {
    expect(shouldMoveCursorOnTap({
      source: 'touch',
      coarse: true,
      interactiveAgent: true,
      altScreen: false,
      mouseModeOn: false,
      msSinceTouchEnd: 0,
    })).toBe(false)

    expect(shouldMoveCursorOnTap({
      source: 'touch',
      coarse: true,
      interactiveAgent: false,
      altScreen: true,
      mouseModeOn: false,
      msSinceTouchEnd: 0,
    })).toBe(false)

    expect(shouldMoveCursorOnTap({
      source: 'touch',
      coarse: true,
      interactiveAgent: false,
      altScreen: false,
      mouseModeOn: true,
      msSinceTouchEnd: 0,
    })).toBe(false)
  })

  it('preserves touch tap move-cursor in a normal shell', () => {
    expect(shouldMoveCursorOnTap({
      source: 'touch',
      coarse: true,
      interactiveAgent: false,
      altScreen: false,
      mouseModeOn: false,
      msSinceTouchEnd: 0,
    })).toBe(true)
  })

  it('suppresses synthetic mouse events after touch and coarse delayed mouseup on interactive TUIs', () => {
    expect(shouldSuppressSyntheticMouseDown(250)).toBe(true)
    expect(shouldSuppressSyntheticMouseDown(SYNTHETIC_MOUSE_SUPPRESS_MS)).toBe(true)
    expect(shouldSuppressSyntheticMouseDown(SYNTHETIC_MOUSE_SUPPRESS_MS + 1)).toBe(false)

    expect(shouldMoveCursorOnTap({
      source: 'mouse',
      coarse: true,
      interactiveAgent: false,
      altScreen: false,
      mouseModeOn: false,
      msSinceTouchEnd: 800,
    })).toBe(false)

    expect(shouldMoveCursorOnTap({
      source: 'mouse',
      coarse: true,
      interactiveAgent: true,
      altScreen: false,
      mouseModeOn: false,
      msSinceTouchEnd: 5000,
    })).toBe(false)
  })

  it('preserves desktop fine-pointer mouse click move-cursor', () => {
    expect(shouldMoveCursorOnTap({
      source: 'mouse',
      coarse: false,
      interactiveAgent: true,
      altScreen: true,
      mouseModeOn: false,
      msSinceTouchEnd: 5000,
    })).toBe(true)
  })
})
