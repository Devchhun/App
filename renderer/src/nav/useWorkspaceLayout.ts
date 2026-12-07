import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  DEFAULT_PANEL_SHARES,
  LEFT_PANEL_MIN,
  PLAYER_MIN,
  RIGHT_PANEL_MIN,
  clampLeftWidth,
  clampRightWidth,
  getPanelSharesStorageKey,
  panelWidthsFor,
  parseStoredPanelShares,
  serializePanelShares,
  shareOfWindow,
  type PanelSharesState,
  type PanelWidthsState
} from './workspaceLayout'

/** Grid track for the icon rail: the 72px rail itself plus the same 8px
 * breathing room on each side that the Player keeps from its neighbours
 * (.panel-preview's side margins), so the rail floats like every other
 * panel instead of touching the window edge and the Media panel. */
const ICON_RAIL_WIDTH = 88

function windowWidth(): number {
  return typeof window === 'undefined' ? 1920 : window.innerWidth
}

/** Templates/Properties panel widths as a UI preference: persisted to
 * localStorage (this machine's editor layout), deliberately NEVER written
 * into the project file or Undo history -- resizing a panel is not part of
 * the video being edited. Both panels stay open at all times; there is no
 * collapsed state.
 *
 * What is kept is each panel's share of the window (workspaceLayout.ts's
 * PanelSharesState); the pixel widths shown follow the window: a small
 * window narrows the panels while it is small, and maximized again they are
 * as wide as before. (Pixel widths were kept before, and a small window's
 * squeezed widths stuck after maximizing.) Settings saved that way (v2) are
 * not read: they mostly held such squeezed widths. */
export function useWorkspaceLayout(): {
  widths: PanelWidthsState
  setLeftWidth: (px: number) => void
  setRightWidth: (px: number) => void
  resetLeftWidth: () => void
  resetRightWidth: () => void
} {
  const [shares, setShares] = useState<PanelSharesState>(() => {
    try {
      return parseStoredPanelShares(typeof localStorage === 'undefined' ? null : localStorage.getItem(getPanelSharesStorageKey()))
    } catch {
      return DEFAULT_PANEL_SHARES
    }
  })
  const [width, setWidth] = useState(windowWidth)

  useEffect(() => {
    try {
      localStorage.setItem(getPanelSharesStorageKey(), serializePanelShares(shares))
    } catch {
      // Storage unavailable/full -- the in-memory shares still work for this session.
    }
  }, [shares])

  // The shown widths follow the window; the shares stay as chosen.
  useEffect(() => {
    const handleResize = (): void => setWidth(windowWidth())
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const widths = useMemo(() => panelWidthsFor(shares, width, ICON_RAIL_WIDTH), [shares, width])

  // A drag sets the share; never so wide that the Player would go under its minimum.
  const setLeftWidth = useCallback(
    (px: number) => {
      const w = windowWidth()
      const available = w - ICON_RAIL_WIDTH - PLAYER_MIN
      const shown = Math.min(clampLeftWidth(px), Math.max(LEFT_PANEL_MIN, available - widths.rightWidth))
      setShares((prev) => ({ ...prev, leftShare: shareOfWindow(shown, w, prev.leftShare) }))
    },
    [widths.rightWidth]
  )
  const setRightWidth = useCallback(
    (px: number) => {
      // The right edge stays pinned to the window. Dragging its LEFT divider
      // left grows only into the Player area and can never push the panel
      // itself or the workspace beyond the right side of the viewport.
      const w = windowWidth()
      const available = w - ICON_RAIL_WIDTH - PLAYER_MIN
      const shown = Math.min(clampRightWidth(px), Math.max(RIGHT_PANEL_MIN, available - widths.leftWidth))
      setShares((prev) => ({ ...prev, rightShare: shareOfWindow(shown, w, prev.rightShare) }))
    },
    [widths.leftWidth]
  )
  // Double-click: back to the share every new install starts with.
  const resetLeftWidth = useCallback(() => setShares((prev) => ({ ...prev, leftShare: DEFAULT_PANEL_SHARES.leftShare })), [])
  const resetRightWidth = useCallback(() => setShares((prev) => ({ ...prev, rightShare: DEFAULT_PANEL_SHARES.rightShare })), [])

  return { widths, setLeftWidth, setRightWidth, resetLeftWidth, resetRightWidth }
}

export { ICON_RAIL_WIDTH }
