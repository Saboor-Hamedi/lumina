import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ACTIVITY_BAR_LAYOUT,
  moveActivityItemInLayout,
  normalizeActivityBarLayout,
  normalizeHiddenActivityItems,
  swapActivityItemsInLayout,
  toggleHiddenActivityItem
} from '../../../../../src/renderer/src/features/Navigation/activityBarStore'

describe('activityBarStore layout helpers', () => {
  it('normalizes empty or corrupt persisted layouts back to defaults without losing items', () => {
    const normalized = normalizeActivityBarLayout(null)
    expect(normalized).toEqual(DEFAULT_ACTIVITY_BAR_LAYOUT)

    const partial = normalizeActivityBarLayout({
      'left-top': ['browser', 'browser', 'invalid-id'],
      'right-top': ['explorer']
    })
    expect(partial['left-top'][0]).toBe('browser')
    expect(partial['right-top'][0]).toBe('explorer')
    // No duplicates & all default items preserved
    const all = [
      ...partial['left-top'],
      ...partial['left-bottom'],
      ...partial['right-top'],
      ...partial['right-bottom']
    ]
    expect(new Set(all).size).toBe(all.length)
    expect(all.length).toBe(
      DEFAULT_ACTIVITY_BAR_LAYOUT['left-top'].length +
        DEFAULT_ACTIVITY_BAR_LAYOUT['left-bottom'].length +
        DEFAULT_ACTIVITY_BAR_LAYOUT['right-top'].length +
        DEFAULT_ACTIVITY_BAR_LAYOUT['right-bottom'].length
    )
  })

  it('moves an icon from Left ActivityBar to Right ActivityBar cleanly', () => {
    const next = moveActivityItemInLayout(DEFAULT_ACTIVITY_BAR_LAYOUT, 'browser', 'right-top', 1)
    expect(next['left-top']).not.toContain('browser')
    expect(next['right-top'][1]).toBe('browser')
  })

  it('moves an icon from Right ActivityBar to Left ActivityBar cleanly', () => {
    const next = moveActivityItemInLayout(DEFAULT_ACTIVITY_BAR_LAYOUT, 'graph', 'left-top', 0)
    expect(next['right-top']).not.toContain('graph')
    expect(next['left-top'][0]).toBe('graph')
  })

  it('reorders an icon within the same zone accurately', () => {
    const down = moveActivityItemInLayout(DEFAULT_ACTIVITY_BAR_LAYOUT, 'explorer', 'left-top', 3)
    expect(down['left-top'].indexOf('explorer')).toBe(2)

    const up = moveActivityItemInLayout(DEFAULT_ACTIVITY_BAR_LAYOUT, 'recorder', 'left-top', 0)
    expect(up['left-top'][0]).toBe('recorder')
  })

  it('swaps two icons directly in-place within the same rail and across Left ↔ Right', () => {
    const explorerIdx = DEFAULT_ACTIVITY_BAR_LAYOUT['left-top'].indexOf('explorer')
    const browserIdx = DEFAULT_ACTIVITY_BAR_LAYOUT['left-top'].indexOf('browser')
    const graphIdx = DEFAULT_ACTIVITY_BAR_LAYOUT['right-top'].indexOf('graph')

    const sameRail = swapActivityItemsInLayout(DEFAULT_ACTIVITY_BAR_LAYOUT, 'explorer', 'browser')
    expect(sameRail['left-top'][explorerIdx]).toBe('browser')
    expect(sameRail['left-top'][browserIdx]).toBe('explorer')

    const crossRail = swapActivityItemsInLayout(DEFAULT_ACTIVITY_BAR_LAYOUT, 'browser', 'graph')
    expect(crossRail['left-top'][browserIdx]).toBe('graph')
    expect(crossRail['right-top'][graphIdx]).toBe('browser')
  })

  it('toggles and normalizes hidden activity bar items cleanly', () => {
    const hidden = toggleHiddenActivityItem([], 'recorder')
    expect(hidden).toEqual(['recorder'])
    expect(toggleHiddenActivityItem(hidden, 'recorder')).toEqual([])

    const normalized = normalizeHiddenActivityItems(['recorder', 'recorder', 'not-a-real-item', 'mail'])
    expect(normalized).toEqual(['recorder', 'mail'])
  })
})
