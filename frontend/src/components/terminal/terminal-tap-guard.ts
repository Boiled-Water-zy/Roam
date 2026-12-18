// Touch tap and synthetic mouse guards for xterm terminals.
// On touch devices, tapping an interactive agent or full-screen/mouse-tracking TUI
// must only focus the terminal and never synthesize cursor-movement arrow keys.

export const SYNTHETIC_MOUSE_SUPPRESS_MS = 1000

export type TapCursorGuardInput = {
  source: 'touch' | 'mouse'
  coarse: boolean
  interactiveAgent: boolean
  altScreen: boolean
  mouseModeOn: boolean
  msSinceTouchEnd: number
}

export function shouldMoveCursorOnTap({
  source,
  coarse,
  interactiveAgent,
  altScreen,
  mouseModeOn,
  msSinceTouchEnd,
}: TapCursorGuardInput): boolean {
  const fullScreenOrAgent = interactiveAgent || altScreen || mouseModeOn
  if (source === 'touch') {
    return !fullScreenOrAgent
  }
  if (msSinceTouchEnd <= SYNTHETIC_MOUSE_SUPPRESS_MS) {
    return false
  }
  if (coarse && fullScreenOrAgent) {
    return false
  }
  return true
}

export function shouldSuppressSyntheticMouseDown(msSinceTouchEnd: number): boolean {
  return msSinceTouchEnd <= SYNTHETIC_MOUSE_SUPPRESS_MS
}
