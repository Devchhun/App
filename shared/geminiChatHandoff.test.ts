import { describe, expect, it } from 'vitest'
import { CHAT_PART_LINES, chatPrompt, partCount, partLines, readChatAnswer, translatedCount, translatedSrt, withTranslations, workspaceFromSrt } from './geminiChatHandoff'

const srt = (count: number): string =>
  Array.from({ length: count }, (_, i) => `${i + 1}\n00:00:${String(i % 60).padStart(2, '0')},000 --> 00:00:${String(i % 60).padStart(2, '0')},900\n第${i + 1}句`).join('\n\n')

describe('Gemini Chat handoff', () => {
  it('splits the subtitles into parts and writes a prompt with the app rules', () => {
    const ws = workspaceFromSrt('ep1', srt(95))!
    expect(ws.lines).toHaveLength(95)
    expect(partCount(ws)).toBe(3)
    expect(partLines(ws, 2)).toHaveLength(95 - 2 * CHAT_PART_LINES)
    const prompt = chatPrompt(ws, partLines(ws, 0))
    expect(prompt).toContain('L1\t第1句')
    expect(prompt).toContain(`L${CHAT_PART_LINES}\t第${CHAT_PART_LINES}句`)
    expect(prompt).toContain('natural spoken Khmer')
    expect(prompt).toContain('L1<TAB>translation')
  })

  it('reads an answer copied from the page: a code block, a table, a list', () => {
    const ws = workspaceFromSrt('ep1', srt(5))!
    const lines = partLines(ws, 0)
    const answer = '```\nL1\tសួស្តី\nL2: អ្នកទៅណា?\n| L3 | ខ្ញុំមិនដឹង |\n- **L4** — ទៅ!\nL4\tរួចហើយ\nL9\tលើស\n```'
    const read = readChatAnswer(answer, lines)
    expect([...read.found.entries()]).toEqual([[0, 'សួស្តី'], [1, 'អ្នកទៅណា?'], [2, 'ខ្ញុំមិនដឹង'], [3, 'ទៅ!']])
    expect(read.missing.map((l) => l.index)).toEqual([4])
  })

  it('also reads the JSON answer form', () => {
    const ws = workspaceFromSrt('ep1', srt(2))!
    const read = readChatAnswer('{"translations":[{"key":"L1","text":"មួយ"},{"key":"L2","text":"ពីរ"}]}', partLines(ws, 0))
    expect(read.missing).toHaveLength(0)
  })

  it('a missing line asked again alone lands on its own line', () => {
    const ws = workspaceFromSrt('ep1', srt(5))!
    const again = [ws.lines[4]]
    expect(chatPrompt(ws, again)).toContain('L1\t第5句')
    const read = readChatAnswer('L1\tប្រាំ', again)
    expect([...read.found.entries()]).toEqual([[4, 'ប្រាំ']])
  })

  it('keeps numbering, times and count in the translated SRT', () => {
    let ws = workspaceFromSrt('ep1', srt(3))!
    ws = withTranslations(ws, new Map([[0, 'មួយ'], [2, 'បី']]))
    expect(translatedCount(ws)).toBe(2)
    const out = translatedSrt(ws)
    expect(out).toContain('1\n00:00:00,000 --> 00:00:00,900\nមួយ')
    expect(out).toContain('2\n00:00:01,000 --> 00:00:01,900\n第2句')
    expect(out).toContain('3\n00:00:02,000 --> 00:00:02,900\nបី')
  })

  it('an empty file gives no workspace', () => {
    expect(workspaceFromSrt('x', '')).toBeNull()
  })
})
