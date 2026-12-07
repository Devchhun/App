import { describe, expect, it } from 'vitest'
import { MAX_GLOSSARY_ENTRIES, appendGlossaryText, applyGlossary, buildKhmerTermsPrompt, findLatinPhrases, glossaryPromptSection, isTargetSideEntry, parseGlossary, parseKhmerTerms } from './translationGlossary'
import { buildGeminiTranslatePrompt } from './geminiTranslate'

const USER_LIST = `Divine Sense = ថាមពលដ៍ទេវភាព
 Greed  = ថានឡាង
Wangyue = វ៉ាង យៀក
Wang Lin = វ៉ាងលីន
Dao = តាវ
Dao Intent = ចេតនាតាវ
ទេវបុរាណ = ព្រះបុរាណ
ប្រាសាទទេវអសនី = ប្រាសាទផ្គរលាន់`

describe('parseGlossary', () => {
  it('reads the list as typed, trimming stray spaces', () => {
    const entries = parseGlossary(USER_LIST)
    expect(entries).toHaveLength(8)
    expect(entries[1]).toEqual({ from: 'Greed', to: 'ថានឡាង' })
    expect(entries[2]).toEqual({ from: 'Wangyue', to: 'វ៉ាង យៀក' })
  })

  it('skips blanks, comments and lines without a separator; last duplicate wins', () => {
    const entries = parseGlossary('# names\n\nno separator here\nWang Lin = A\n// note\nwang lin => វ៉ាងលីន\nXu Mu\tស៊ូមូ')
    expect(entries).toEqual([
      { from: 'wang lin', to: 'វ៉ាងលីន' },
      { from: 'Xu Mu', to: 'ស៊ូមូ' }
    ])
  })

  it('tells source terms from Khmer words to replace', () => {
    const entries = parseGlossary(USER_LIST)
    expect(entries.filter(isTargetSideEntry).map((e) => e.from)).toEqual(['ទេវបុរាណ', 'ប្រាសាទទេវអសនី'])
  })
})

describe('applyGlossary', () => {
  const entries = parseGlossary(USER_LIST)

  it('replaces Khmer words the user does not want', () => {
    expect(applyGlossary('គាត់ជាទេវបុរាណ នៅប្រាសាទទេវអសនី', entries)).toBe('គាត់ជាព្រះបុរាណ នៅប្រាសាទផ្គរលាន់')
  })

  it('sees through zero-width spaces inside a Khmer word', () => {
    expect(applyGlossary('ទេវ​បុរាណ', entries)).toBe('ព្រះបុរាណ')
  })

  it('fixes source names left untranslated, longest first, whole words only', () => {
    expect(applyGlossary('wang  lin មាន Dao Intent និង Dao', entries)).toBe('វ៉ាងលីន មាន ចេតនាតាវ និង តាវ')
    expect(applyGlossary('Daoist', entries)).toBe('Daoist')
  })

  it('replaces a name written against Khmer letters with no space', () => {
    expect(applyGlossary('សត្វWangyueដេក', entries)).toBe('សត្វវ៉ាង យៀកដេក')
  })

  it('changes nothing more when run twice, even when a right side contains its left side', () => {
    const growing = parseGlossary('ទេវ = ទេវតា')
    const once = applyGlossary('ទេវ និង ទេវតា', growing)
    expect(once).toBe('ទេវតា និង ទេវតា')
    expect(applyGlossary(once, growing)).toBe(once)
  })

  it('returns the text untouched with no list', () => {
    expect(applyGlossary('Wang Lin', [])).toBe('Wang Lin')
  })
})

describe('the prompt', () => {
  it('lists the terms and the banned words, and is absent without a list', () => {
    const section = glossaryPromptSection(parseGlossary(USER_LIST), 'Khmer')
    expect(section).toContain('- Wang Lin  =>  វ៉ាងលីន')
    expect(section).toContain('WORDS NEVER TO USE in Khmer')
    expect(section).toContain('- ទេវបុរាណ  =>  ព្រះបុរាណ')
    expect(glossaryPromptSection([], 'Khmer')).toBe('')
    const batch = [{ segmentId: 's1', text: '王林来了' }]
    expect(buildGeminiTranslatePrompt(batch, 'Khmer', [], parseGlossary(USER_LIST))).toContain('NAMES AND TERMS')
    expect(buildGeminiTranslatePrompt(batch, 'Khmer', [])).not.toContain('NAMES AND TERMS')
  })
})

describe('English left in Khmer lines', () => {
  it('finds each run of English words once, most frequent first', () => {
    expect(findLatinPhrases(['សត្វ Wangyue ដេក', 'Yan Leizi និង Wangyue', 'គ្មាន'])).toEqual(['Wangyue', 'Yan Leizi'])
    expect(findLatinPhrases(["វ៉ាងលីន's ដាវ", 'សត្វWangyue'])).toEqual(['Wangyue'])
  })

  it('keeps only Khmer answers for items that were asked for', () => {
    const answer = JSON.stringify({ terms: [
      { english: 'yan leizi', khmer: 'យ៉ានឡេយហ្ស៊ី' },
      { english: 'Origin Soul', khmer: 'Origin ព្រលឹង' },
      { english: 'Not Asked', khmer: 'ក' }
    ] })
    expect(parseKhmerTerms(answer, ['Yan Leizi', 'Origin Soul'])).toEqual([{ from: 'Yan Leizi', to: 'យ៉ានឡេយហ្ស៊ី' }])
    expect(parseKhmerTerms('not json', ['Yan Leizi'])).toEqual([])
  })

  it('adds new entries at the end of the list text, which then reads them', () => {
    const text = appendGlossaryText('Wang Lin = វ៉ាងលីន\n', [{ from: 'Tu Si', to: 'ធូស៊ឺ' }], 'Added')
    expect(parseGlossary(text)).toEqual([
      { from: 'Wang Lin', to: 'វ៉ាងលីន' },
      { from: 'Tu Si', to: 'ធូស៊ឺ' }
    ])
  })

  it('the request names the items and the user list', () => {
    const prompt = buildKhmerTermsPrompt(['Tu Si'], [{ phrase: 'Tu Si', lines: ['ជួប Tu Si'] }], parseGlossary(USER_LIST))
    expect(prompt).toContain('- Tu Si')
    expect(prompt).toContain('- Wang Lin => វ៉ាងលីន')
  })
})

describe('the Translate prompt asks for no English in Khmer', () => {
  it('only for a non-Latin target', () => {
    const batch = [{ segmentId: 's1', text: 'hi' }]
    expect(buildGeminiTranslatePrompt(batch, 'Khmer', [])).toContain('Leave no English')
    expect(buildGeminiTranslatePrompt(batch, 'English', [])).not.toContain('Leave no English')
  })
})

describe('speed', () => {
  it('a 400-name list over a 3000-line series takes well under a second', () => {
    const list = parseGlossary(Array.from({ length: 400 }, (_, i) => `Name${i} Xyz = ឈ្មោះ${i}`).join('\n') + '\n' + USER_LIST)
    const lines = Array.from({ length: 3000 }, (_, i) => `សត្វWangyue ចាកចេញពីរាងកាយទេវបុរាណ Name${i % 400} Xyz ${i}`)
    const started = performance.now()
    const fixed = lines.map((line) => applyGlossary(line, list))
    expect(performance.now() - started).toBeLessThan(500)
    expect(fixed[7]).toBe('សត្វវ៉ាង យៀក ចាកចេញពីរាងកាយព្រះបុរាណ ឈ្មោះ7 7')
  })

  it("a list past the limit keeps its first lines (the user's own), dropping the newest", () => {
    const list = parseGlossary(USER_LIST + '\n' + Array.from({ length: MAX_GLOSSARY_ENTRIES }, (_, i) => `Extra${i} = ក${i}`).join('\n'))
    expect(list).toHaveLength(MAX_GLOSSARY_ENTRIES)
    expect(list[0]).toEqual({ from: 'Divine Sense', to: 'ថាមពលដ៍ទេវភាព' })
  })
})
