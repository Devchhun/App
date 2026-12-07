import { describe, expect, it } from 'vitest'
import { foreignWords, khmerNumberWords, latinWords, speakableKhmer } from './khmerSpeech'

describe('khmerNumberWords', () => {
  it('writes numbers the way they are said', () => {
    expect(khmerNumberWords(0)).toBe('សូន្យ')
    expect(khmerNumberWords(7)).toBe('ប្រាំពីរ')
    expect(khmerNumberWords(10)).toBe('ដប់')
    expect(khmerNumberWords(15)).toBe('ដប់ប្រាំ')
    expect(khmerNumberWords(99)).toBe('កៅសិបប្រាំបួន')
    expect(khmerNumberWords(100)).toBe('មួយរយ')
    expect(khmerNumberWords(125)).toBe('មួយរយម្ភៃប្រាំ')
    expect(khmerNumberWords(1000)).toBe('មួយពាន់')
    expect(khmerNumberWords(25000)).toBe('ពីរម៉ឺនប្រាំពាន់')
    expect(khmerNumberWords(300000)).toBe('បីសែន')
    expect(khmerNumberWords(1500000)).toBe('មួយលានប្រាំសែន')
  })
})

describe('speakableKhmer', () => {
  it('writes digits and signs out as words', () => {
    expect(speakableKhmer('គាត់ឡើងដល់កម្រិត 99 ហើយ')).toBe('គាត់ឡើងដល់កម្រិត កៅសិបប្រាំបួន ហើយ')
    expect(speakableKhmer('ថាមពលកើន 50%')).toBe('ថាមពលកើន ហាសិបភាគរយ')
    expect(speakableKhmer('ខ្លាំងជាង 10x')).toBe('ខ្លាំងជាង ដប់ ដង')
    expect(speakableKhmer('ខូចខាត 2x3')).toBe('ខូចខាត ពីរ ដង បី')
    expect(speakableKhmer('ប្រាក់ 1,000 រៀល')).toBe('ប្រាក់ មួយពាន់ រៀល')
    expect(speakableKhmer('ថ្ងៃទី ៣')).toBe('ថ្ងៃទី បី')
    expect(speakableKhmer('ទម្ងន់ 3.5 គីឡូ')).toBe('ទម្ងន់ បីចុចប្រាំ គីឡូ')
    expect(speakableKhmer('គាត់ស្រែក "ទេ!"...')).toBe('គាត់ស្រែក ទេ!')
  })
  it('leaves Khmer, «» and ។ alone', () => {
    expect(speakableKhmer('សាច់រឿង «អ្នកដែលមិនអាចស្លាប់» ។')).toBe('សាច់រឿង «អ្នកដែលមិនអាចស្លាប់» ។')
  })
})

describe('foreignWords', () => {
  it('finds Latin and other scripts mixed into Khmer, not Khmer itself', () => {
    expect(foreignWords('ពួកគេមិនដឹងថាទទួលបានพรสวรรค์ប្រភេទណា')).toEqual(['พรสวรรค์'])
    expect(foreignWords('សំឡេងអူអរ')).toEqual(['ူ'])
    expect(foreignWords('ភាពអਜេតនា')).toEqual(['ਜ'])
    expect(foreignWords('គាត់បើក System ថ្មី')).toEqual(['System'])
    expect(foreignWords('សួស្ដីបងប្អូន «រឿងថ្មី» តោះ!')).toEqual([])
  })
})

describe('latinWords', () => {
  it('finds the English left in a line', () => {
    expect(latinWords('គាត់បើក System ឃើញ Level ថ្មី')).toEqual(['System', 'Level'])
    expect(latinWords('ខ្មែរសុទ្ធ')).toEqual([])
  })
})
