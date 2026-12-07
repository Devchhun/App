import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '.', isPackaged: false }, safeStorage: {} }))

import { batchPrompt, dropTextOnly, highlightsOf, spaceLinkPhrases, insertAfterOpening, linesByGroup, thinShare } from './mangaRecapService'

describe('linesByGroup', () => {
  it('matches passages to the groups asked for, by number, and keeps a skipped group silent', () => {
    const out = linesByGroup({ groups: [{ index: 12, lines: [' b ', ''], focus: [{ x: 0.2, y: 0.8 }] }, { index: 10, lines: ['a'], focus: [] }] }, 10, [3, 3, 1])
    expect(out.map((g) => g.lines)).toEqual([['a'], [], ['b']])
    expect(out[2].focus).toEqual([{ x: 0.2, y: 0.8 }])
    expect(out[1].focus).toHaveLength(3)
  })
})

describe('batchPrompt', () => {
  it('asks for one connected recap, a passage per group of three, opening and closing the episode', () => {
    const prompt = batchPrompt('km', '', '', 0, 13, 13, 3)
    expect(prompt).toContain('ONE story')
    expect(prompt).toContain('3 at a time')
    expect(prompt).toContain('opens the video')
    expect(prompt).toContain('ends the episode')
    expect(prompt).toContain('Khmer script')
  })
  it('keeps every passage on its own pictures: what is seen first, nothing told early, no wrong names', () => {
    const prompt = batchPrompt('km', '', '', 0, 38, 38, 1)
    expect(prompt).toContain('ITS OWN pictures')
    expect(prompt).toContain('"seen" first')
    expect(prompt).toContain('Never tell an event before its picture comes')
    expect(prompt).toContain('Name a character only when')
    expect(prompt).toContain('A picture with no one in it')
    expect(prompt).toContain('publisher')
    // Still printed pages, read from their words: no guessing, no padding.
    expect(prompt).toContain('NOT a video')
    expect(prompt).toContain('NO GUESSING')
    expect(prompt).toContain('every word written in it')
    expect(prompt).toContain('never padding')
    expect(prompt).not.toContain('Build the tension')
  })

  it('carries a long video from chapter to chapter without new openings or goodbyes', () => {
    const middle = batchPrompt('km', '', 'Ye Tian got the copy system.', 0, 30, 30, 1, { continues: true, more: true })
    expect(middle).toContain('follows straight on in the same video from the chapter before')
    expect(middle).toContain('end this one mid-story')
    expect(middle).toContain('cover of the comic again')
    expect(middle).not.toContain('opens the video')
    expect(middle).not.toContain('wants the next episode')
    expect(middle).not.toContain('NEW EPISODE')
    // A new episode of a series made before: a short reminder, then on.
    const next = batchPrompt('km', '', 'Mo woke up on Blue Star.', 0, 30, 30, 1, { previously: true })
    expect(next).toContain('NEW EPISODE')
    expect(next).toContain('adding nothing to it')
    expect(next).not.toContain('opens the video')
    expect(next).toContain('WHOLE story so far')
  })

  it('opens every new video with the channel opening, then the story or the episode before', () => {
    const first = batchPrompt('km', '', '', 0, 30, 30, 1, { seriesTitle: 'I Rely on My Invincibility' })
    expect(first).toContain('THE CHANNEL OPENING')
    expect(first).toContain('សួស្ដីបងប្អូនទាំងអស់គ្នា')
    expect(first).toContain('សាប់ស្ក្រាយ')
    expect(first).toContain('FIRST episode')
    expect(first).toContain('I Rely on My Invincibility')
    expect(first).not.toContain('ដោយរំលឹកទៅកាន់ភាគមុនបន្តិច')
    const next = batchPrompt('km', '', 'Mo woke up.', 0, 30, 30, 1, { previously: true })
    expect(next).toContain('ដោយរំលឹកទៅកាន់ភាគមុនបន្តិច')
    expect(next).toContain('NEW EPISODE')
    // Chapters later in the same video, and later batches, have no opening.
    expect(batchPrompt('km', '', 'x', 0, 30, 30, 1, { continues: true })).not.toContain('THE CHANNEL OPENING')
    expect(batchPrompt('km', '', 'x', 60, 30, 90, 1)).not.toContain('THE CHANNEL OPENING')
  })

  it('tells it the way Khmer recap channels do: their linking phrases, nicknames and a joke now and then', () => {
    const km = batchPrompt('km', '', '', 0, 30, 30, 1)
    expect(km).toContain('សាច់រឿងកាត់មកកាន់ពេលនេះវិញ')
    expect(km).toContain('នៅខណៈនោះក៏ស្រាប់តែ')
    expect(km).toContain('តាចាស់')
    expect(km).toContain('funny remark')
    expect(km).toContain('KHMER THE VOICE CAN READ')
    expect(km).toContain('ប្រព័ន្ធ')
    expect(batchPrompt('en', '', '', 0, 30, 30, 1)).not.toContain('សាច់រឿងកាត់មកកាន់ពេលនេះវិញ')
  })
})

describe('spaceLinkPhrases', () => {
  it('keeps a linking phrase only every few passages', () => {
    const g = (lines: string[], index: number) => ({ index, lines, focus: [] })
    const written = [
      g(['សាច់រឿងកាត់មកកាន់ពេលនេះវិញ តួប្រុសយើងឈរ។'], 0),
      g(['ងាកមកកាន់ពេលនេះវិញ គាត់រត់។', 'នៅខណៈនោះក៏ស្រាប់តែ បិសាចស្រែក។'], 1),
      g(['ស្របពេលនោះដែរ ភ្លើងឆេះ។'], 2),
      g([], 3), g([], 4), g([], 5),
      g(['នៅខណៈនោះ គាត់ញញឹម។'], 6)
    ]
    spaceLinkPhrases(written)
    expect(written.map((w) => w.lines)).toEqual([
      ['សាច់រឿងកាត់មកកាន់ពេលនេះវិញ តួប្រុសយើងឈរ។'],
      ['គាត់រត់។', 'បិសាចស្រែក។'],
      ['ភ្លើងឆេះ។'],
      [], [], [],
      ['នៅខណៈនោះ គាត់ញញឹម។']
    ])
  })
})

describe('highlightsOf', () => {
  it('turns the picks into pictures, leaving out words-only pictures and wrong numbers', () => {
    const groups = [['a.png'], ['b1.png', 'b2.png', 'b3.png'], ['c.png']]
    const written = [
      { index: 0, lines: [], focus: [{ x: 0.5, y: 0.5 }], textOnly: [true] },
      { index: 1, lines: ['x'], focus: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }, { x: 0.5, y: 0.6 }] },
      { index: 2, lines: ['y'], focus: [{ x: 0.9, y: 0.8 }] }
    ]
    const out = highlightsOf([{ index: 0, power: 10 }, { index: 1, picture: 2, power: 9, why: 'punch' }, { index: 2, power: 14 }, { index: 7, power: 8 }], groups, written)
    expect(out).toEqual([
      { path: 'b2.png', power: 9, why: 'punch', focusX: 0.3, focusY: 0.4 },
      { path: 'c.png', power: 10, why: '', focusX: 0.9, focusY: 0.8 }
    ])
  })
})

describe('insertAfterOpening', () => {
  const g = (lines: string[]) => ({ index: 0, lines, focus: [] })
  it('puts what the story is about right after the opening, even in a later group', () => {
    const written = [g([]), g(['សួស្ដីបងប្អូនទាំងអស់គ្នា ...', 'តែមុននឹង ...', 'តោះ យើងចូលមកកាន់សាច់រឿងរបស់យើងតែម្ដង។', 'សាច់រឿងចាប់ផ្ដើម']), g(['b'])]
    insertAfterOpening(written, ['រឿងនេះរៀបរាប់អំពី ...', 'តួឯក ...'], 'km')
    expect(written[1].lines).toEqual(['សួស្ដីបងប្អូនទាំងអស់គ្នា ...', 'តែមុននឹង ...', 'តោះ យើងចូលមកកាន់សាច់រឿងរបស់យើងតែម្ដង។', 'រឿងនេះរៀបរាប់អំពី ...', 'តួឯក ...', 'សាច់រឿងចាប់ផ្ដើម'])
  })
  it('opens the first passage with it when no opening is found', () => {
    const written = [g([]), g(['a'])]
    insertAfterOpening(written, ['x'], 'km')
    expect(written[1].lines).toEqual(['x', 'a'])
  })
})

describe('dropTextOnly', () => {
  const w = (index: number, lines: string[], textOnly: boolean[]) => ({ index, lines, focus: textOnly.map(() => ({ x: 0.5, y: 0.5 })), motion: textOnly.map(() => 'none' as const), textOnly })

  it('leaves out pictures that are only words, keeping their words with the picture before', () => {
    const out = dropTextOnly([['a'], ['b'], ['c']], [w(0, ['one'], [false]), w(1, ['words'], [true]), w(2, ['three'], [false])])
    expect(out.paths).toEqual([['a'], ['c']])
    expect(out.written.map((g) => g.lines)).toEqual([['one', 'words'], ['three']])
    expect(out.leftOut).toBe(1)
  })

  it('carries words at the very start to the first picture, and thins a group of three', () => {
    const out = dropTextOnly([['t'], ['a', 'b', 'c']], [w(0, ['title'], [true]), w(1, ['story'], [false, true, false])])
    expect(out.paths).toEqual([['a', 'c']])
    expect(out.written[0].lines).toEqual(['title', 'story'])
    expect(out.written[0].focus).toHaveLength(2)
    expect(out.leftOut).toBe(2)
  })
})

describe('thinShare', () => {
  it('counts shown pictures told in one short line, not pictures left out for being words', () => {
    const g = (lines: string[], textOnly = false) => ({ index: 0, lines, focus: [{ x: 0.5, y: 0.5 }], textOnly: [textOnly] })
    const full = 'ក'.repeat(90)
    expect(thinShare([g([full]), g(['ខ្លី']), g([], true), g([full])])).toBeCloseTo(1 / 3)
  })
})
