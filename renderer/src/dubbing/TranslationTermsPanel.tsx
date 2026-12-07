import { useEffect, useRef, useState } from 'react'
import { parseGlossary } from '@shared/translationGlossary'
import type { FinishKhmerResult } from './finishKhmerLines'

const EXAMPLE = 'Wang Lin = វ៉ាងលីន\nDao Intent = ចេតនាតាវ\nទេវបុរាណ = ព្រះបុរាណ'

/** Terms: the user's own names-and-terms list for Translate, one per line
 * ("Wang Lin = វ៉ាងលីន"). Saved for this computer as it is typed; every
 * Translate puts it in the prompt and makes the result follow it. "Fix
 * lines" applies it to the lines already here, and has Gemini write any
 * English still left in Khmer (finishKhmerLines.ts). */
export function TranslationTermsPanel({ onClose, onFixLines }: { onClose: () => void; onFixLines: () => Promise<FinishKhmerResult | null> }): JSX.Element {
  const [text, setText] = useState<string | null>(null)
  const [fixing, setFixing] = useState(false)
  const [status, setStatus] = useState<string>('')
  const saveTimer = useRef<number | null>(null)
  const pending = useRef<string | null>(null)
  const api = window.api.translation

  useEffect(() => {
    let alive = true
    void (api.getGlossary?.() ?? Promise.resolve(''))
      .then((saved) => {
        if (alive) setText(saved)
      })
      .catch(() => alive && setText(''))
    return () => {
      alive = false
    }
  }, [api])

  const save = async (value: string): Promise<void> => {
    pending.current = null
    try {
      const count = await api.setGlossary(value)
      setStatus(`Saved · ${count} term${count === 1 ? '' : 's'}`)
    } catch {
      setStatus('Could not save the list -- restart the app and try again.')
    }
  }

  const flush = async (): Promise<void> => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
    saveTimer.current = null
    if (pending.current !== null) await save(pending.current)
  }

  // Unsaved typing is saved on close too.
  useEffect(
    () => () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
      if (pending.current !== null) void api.setGlossary(pending.current).catch(() => undefined)
    },
    [api]
  )

  const onChange = (value: string): void => {
    setText(value)
    pending.current = value
    setStatus('Saving…')
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void flush(), 700)
  }

  const fixLines = async (): Promise<void> => {
    await flush()
    setFixing(true)
    setStatus('Fixing… (English left in the lines goes to Gemini for its Khmer)')
    try {
      const result = await onFixLines()
      if (!result) return setStatus('No subtitles to fix.')
      // Gemini's Khmer for the English was added to the list: show it.
      if (result.added.length > 0) setText(await api.getGlossary())
      const changed = result.fixes.size
      const parts = [changed ? `${changed} line${changed === 1 ? '' : 's'} fixed -- press Generate Dubbing to make their voices again.` : 'Every line already follows the list.']
      if (result.added.length) parts.push(`${result.added.length} new term${result.added.length === 1 ? '' : 's'} added at the end of the list.`)
      if (result.leftover.length) parts.push(`English still left: ${result.leftover.slice(0, 8).join(', ')}${result.error ? ` (${result.error})` : ''} -- add them to the list and press Fix lines again.`)
      setStatus(parts.join(' '))
    } catch (error) {
      setStatus(`Could not fix the lines: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setFixing(false)
    }
  }

  const count = parseGlossary(text ?? '').length

  return (
    <div className="subtitle-overlay-panel translation-terms-panel" role="dialog" aria-label="Names and terms for Translate">
      {/* Fix lines sits in the header: the panel's own height is capped and
          its scrollbar hidden, so a button below the list was cut off. */}
      <div className="subtitle-overlay-panel-header">
        <span>Terms</span>
        <span className="translation-terms-head-actions">
          <button className="subtitle-overlay-button subtitle-overlay-button-primary" title="Apply the list to the lines already here: unwanted Khmer words replaced, names written your way; English still left goes to Gemini for its Khmer and is added to the list" onClick={() => void fixLines()} disabled={text === null || fixing}>
            {fixing ? 'Fixing…' : 'Fix lines'}
          </button>
          <button className="subtitle-overlay-panel-close" title="Close" onClick={onClose}>
            ×
          </button>
        </span>
      </div>
      <div className="translation-terms-status">{status || `${count} term${count === 1 ? '' : 's'}`}</div>
      <div className="subtitle-overlay-hint">
        One per line: <b>name = Khmer</b>. Translate always writes them this way, whatever language the SRT is in. A Khmer word on the left (ទេវបុរាណ = ព្រះបុរាណ) is never used: it is replaced by the right side. Fix lines also writes any English left in the lines in Khmer (Gemini), and adds those words here.
      </div>
      <textarea
        className="translation-terms-text"
        value={text ?? ''}
        placeholder={text === null ? 'Loading…' : EXAMPLE}
        disabled={text === null}
        spellCheck={false}
        rows={8}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => void flush()}
      />
    </div>
  )
}
