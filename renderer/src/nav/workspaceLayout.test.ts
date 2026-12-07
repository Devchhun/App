import { describe, it, expect } from 'vitest'
import {
  clampLeftWidth,
  clampRightWidth,
  defaultPanelWidthsForWindow,
  fitPanelWidthsToWindow,
  parseStoredPanelWidths,
  serializePanelWidths,
  buildWorkspaceGridColumns,
  computeSplitterOffsets,
  SPLITTER_HIT_WIDTH,
  DEFAULT_PANEL_WIDTHS,
  LEFT_PANEL_MIN,
  LEFT_PANEL_MAX,
  LEFT_PANEL_DEFAULT,
  RIGHT_PANEL_MIN,
  RIGHT_PANEL_MAX,
  RIGHT_PANEL_DEFAULT,
  PLAYER_MIN,
  type PanelWidthsState,
  DEFAULT_PANEL_SHARES,
  panelWidthsFor,
  parseStoredPanelShares,
  serializePanelShares,
  shareOfWindow
} from './workspaceLayout'

describe('1. clampLeftWidth / clampRightWidth', () => {
  it('clamps to the documented panel width limits', () => {
    expect(clampLeftWidth(100)).toBe(LEFT_PANEL_MIN)
    expect(clampLeftWidth(9999)).toBe(LEFT_PANEL_MAX)
    expect(clampLeftWidth(480)).toBe(480)
    expect(clampRightWidth(100)).toBe(RIGHT_PANEL_MIN)
    expect(clampRightWidth(9999)).toBe(RIGHT_PANEL_MAX)
    expect(clampRightWidth(410)).toBe(410)
  })

  it('falls back to the default for non-finite input', () => {
    expect(clampLeftWidth(NaN)).toBe(LEFT_PANEL_DEFAULT)
    expect(clampRightWidth(Infinity)).toBe(RIGHT_PANEL_DEFAULT)
  })

  it('the Templates panel default is wider than the Properties panel default (redistributed from the Preview column, not the reverse)', () => {
    expect(LEFT_PANEL_DEFAULT).toBeGreaterThan(400)
    expect(RIGHT_PANEL_DEFAULT).toBeGreaterThan(350)
  })
})

describe('defaultPanelWidthsForWindow (regression: a fixed pixel default gave a 3440/3840px monitor the exact same side-panel width as a laptop, so 100% of the extra room went to the Player column alone)', () => {
  it('scales up on a wider window, not just the fixed old default', () => {
    const typical = defaultPanelWidthsForWindow(1920)
    const wide = defaultPanelWidthsForWindow(3440)
    expect(wide.leftWidth).toBeGreaterThan(typical.leftWidth)
    expect(wide.rightWidth).toBeGreaterThan(typical.rightWidth)
  })

  it('never exceeds each panel\'s own MAX even on a very large monitor', () => {
    const huge = defaultPanelWidthsForWindow(5120)
    expect(huge.leftWidth).toBe(LEFT_PANEL_MAX)
    expect(huge.rightWidth).toBe(RIGHT_PANEL_MAX)
  })

  it('never drops below each panel\'s own MIN on a small window', () => {
    const small = defaultPanelWidthsForWindow(1000)
    expect(small.leftWidth).toBe(LEFT_PANEL_MIN)
    expect(small.rightWidth).toBe(RIGHT_PANEL_MIN)
  })

  it('falls back to the plain fixed defaults for non-finite/invalid window widths', () => {
    expect(defaultPanelWidthsForWindow(NaN)).toEqual(DEFAULT_PANEL_WIDTHS)
    expect(defaultPanelWidthsForWindow(0)).toEqual(DEFAULT_PANEL_WIDTHS)
    expect(defaultPanelWidthsForWindow(-100)).toEqual(DEFAULT_PANEL_WIDTHS)
  })

  it('the left panel is still wider than the right at every window size', () => {
    for (const width of [1000, 1920, 2560, 3440, 3840]) {
      const result = defaultPanelWidthsForWindow(width)
      expect(result.leftWidth).toBeGreaterThan(result.rightWidth)
    }
  })
})

describe('1. fitPanelWidthsToWindow', () => {
  it('leaves widths untouched when there is plenty of room', () => {
    const widths: PanelWidthsState = { leftWidth: 460, rightWidth: 400 }
    expect(fitPanelWidthsToWindow(widths, 2560, 72)).toEqual(widths)
  })

  it('shrinks side panels (never below their own minimum) so the Player keeps its minimum width, when the window is wide enough for that to be possible', () => {
    const widths: PanelWidthsState = { leftWidth: LEFT_PANEL_MAX, rightWidth: RIGHT_PANEL_MAX }
    const narrow = fitPanelWidthsToWindow(widths, 1600, 72)
    expect(narrow.leftWidth).toBeLessThan(LEFT_PANEL_MAX)
    expect(narrow.rightWidth).toBeLessThan(RIGHT_PANEL_MAX)
    expect(narrow.leftWidth).toBeGreaterThanOrEqual(LEFT_PANEL_MIN)
    expect(narrow.rightWidth).toBeGreaterThanOrEqual(RIGHT_PANEL_MIN)
    const totalUsed = 72 + narrow.leftWidth + narrow.rightWidth
    expect(1600 - totalUsed).toBeGreaterThanOrEqual(PLAYER_MIN - 20) // small rounding/splitter-track slack
  })

  it('never shrinks a panel below its own minimum even when the window is too narrow to also guarantee the Player minimum (an infeasible combination -- the Player yields instead)', () => {
    const widths: PanelWidthsState = { leftWidth: LEFT_PANEL_MAX, rightWidth: RIGHT_PANEL_MAX }
    const veryNarrow = fitPanelWidthsToWindow(widths, 1000, 72)
    expect(veryNarrow.leftWidth).toBeGreaterThanOrEqual(LEFT_PANEL_MIN)
    expect(veryNarrow.rightWidth).toBeGreaterThanOrEqual(RIGHT_PANEL_MIN)
  })
})

describe('2. parseStoredPanelWidths / serializePanelWidths (persisted splitter widths)', () => {
  it('round-trips a valid stored value exactly', () => {
    const widths: PanelWidthsState = { leftWidth: 470, rightWidth: 390 }
    expect(parseStoredPanelWidths(serializePanelWidths(widths))).toEqual(widths)
  })

  it('falls back to defaults for missing/corrupt storage', () => {
    expect(parseStoredPanelWidths(null)).toEqual(DEFAULT_PANEL_WIDTHS)
    expect(parseStoredPanelWidths('not json')).toEqual(DEFAULT_PANEL_WIDTHS)
    expect(parseStoredPanelWidths('{}')).toEqual(DEFAULT_PANEL_WIDTHS)
  })

  it('clamps an out-of-range stored width instead of trusting it verbatim', () => {
    const parsed = parseStoredPanelWidths(JSON.stringify({ leftWidth: 9999, rightWidth: -50 }))
    expect(parsed.leftWidth).toBe(LEFT_PANEL_MAX)
    expect(parsed.rightWidth).toBe(RIGHT_PANEL_MIN)
  })

  it('recovers individual fields independently from a partially-corrupt object', () => {
    const parsed = parseStoredPanelWidths(JSON.stringify({ leftWidth: 480 }))
    expect(parsed.leftWidth).toBe(480)
    expect(parsed.rightWidth).toBe(RIGHT_PANEL_DEFAULT)
  })
})

describe('buildWorkspaceGridColumns', () => {
  it('produces four tracks (icon rail, left, Player, right) -- no separate splitter tracks, so panels sit flush with zero gap', () => {
    const columns = buildWorkspaceGridColumns(DEFAULT_PANEL_WIDTHS, 72)
    expect(columns).toBe(`72px ${LEFT_PANEL_DEFAULT}px minmax(${PLAYER_MIN}px, 1fr) ${RIGHT_PANEL_DEFAULT}px`)
  })

  it('the Templates (left) column is wider than the Properties (right) column by default', () => {
    expect(LEFT_PANEL_DEFAULT).toBeGreaterThan(RIGHT_PANEL_DEFAULT)
  })
})

describe('computeSplitterOffsets', () => {
  it('positions the left splitter at the icon-rail + Templates-panel boundary', () => {
    const { leftSplitterLeft } = computeSplitterOffsets(DEFAULT_PANEL_WIDTHS, 72)
    expect(leftSplitterLeft).toBe(72 + LEFT_PANEL_DEFAULT)
  })

  it('positions the right splitter at the Properties-panel width, measured from the right edge', () => {
    const { rightSplitterRight } = computeSplitterOffsets(DEFAULT_PANEL_WIDTHS, 72)
    expect(rightSplitterRight).toBe(RIGHT_PANEL_DEFAULT)
  })

  it('the splitter overlay is a fixed, small hit width -- it does not grow/shrink the layout', () => {
    expect(SPLITTER_HIT_WIDTH).toBeLessThanOrEqual(6)
    expect(SPLITTER_HIT_WIDTH).toBeGreaterThanOrEqual(3)
  })

  it('clamps offsets the same way buildWorkspaceGridColumns does, staying consistent with an out-of-range stored width', () => {
    const { leftSplitterLeft } = computeSplitterOffsets({ leftWidth: 9999, rightWidth: -50 }, 72)
    expect(leftSplitterLeft).toBe(72 + LEFT_PANEL_MAX)
  })
})

describe('panel shares (regression: maximizing after a small window left both side panels squeezed and the Player full of black)', () => {
  const rail = 88
  it('a small window narrows the panels only while it is small: maximized again they are as wide as before', () => {
    const shares = DEFAULT_PANEL_SHARES
    const big = panelWidthsFor(shares, 2560, rail)
    const small = panelWidthsFor(shares, 1450, rail)
    expect(small.leftWidth).toBeLessThan(big.leftWidth)
    expect(small.rightWidth).toBeLessThan(big.rightWidth)
    // The shares never change on resize: the same shares give the same big widths back.
    expect(panelWidthsFor(shares, 2560, rail)).toEqual(big)
    expect(big.leftWidth).toBeCloseTo(2560 * 0.24, 0)
    expect(big.rightWidth).toBeCloseTo(2560 * 0.21, 0)
  })
  it('keeps the Player at its minimum in a small window', () => {
    const w = panelWidthsFor(DEFAULT_PANEL_SHARES, 1366, rail)
    expect(1366 - rail - w.leftWidth - w.rightWidth).toBeGreaterThanOrEqual(PLAYER_MIN - 1)
  })
  it('a width dragged to is kept as its share of the window', () => {
    const share = shareOfWindow(640, 2560, 0.24)
    expect(share).toBeCloseTo(0.25, 5)
    expect(panelWidthsFor({ leftShare: share, rightShare: 0.21 }, 2560, rail).leftWidth).toBeCloseTo(640, 0)
  })
  it('reads stored shares, with each odd or missing one falling back to its default', () => {
    expect(parseStoredPanelShares(serializePanelShares({ leftShare: 0.3, rightShare: 0.2 }))).toEqual({ leftShare: 0.3, rightShare: 0.2 })
    expect(parseStoredPanelShares('{"leftShare": 5}')).toEqual(DEFAULT_PANEL_SHARES)
    expect(parseStoredPanelShares('not json')).toEqual(DEFAULT_PANEL_SHARES)
    expect(parseStoredPanelShares(null)).toEqual(DEFAULT_PANEL_SHARES)
  })
})
