import { app } from 'electron'
import { join } from 'path'
import { copyFile, readFile, rename, writeFile } from 'fs/promises'
import { parseGlossary, type GlossaryEntry } from '@shared/translationGlossary'

// The user's names-and-terms list for Translate, kept as the text they
// typed in userData/translation-glossary.txt. A machine-wide list rather
// than part of a project: the names of a series stay the same from one
// episode's project to the next.
//
// This PC hard-resets several times a day and a file being written can come
// back zero-filled, so every save goes to a temporary file that then
// replaces the real one, and the previous list is kept as .bak.

function glossaryPath(): string {
  return join(app.getPath('userData'), 'translation-glossary.txt')
}

function looksDamaged(text: string): boolean {
  return text.includes('\u0000')
}

export async function readGlossaryText(): Promise<string> {
  for (const path of [glossaryPath(), `${glossaryPath()}.bak`]) {
    try {
      const text = await readFile(path, 'utf8')
      if (!looksDamaged(text)) return text
    } catch {
      // missing: try the backup, else no list
    }
  }
  return ''
}

export async function readGlossary(): Promise<GlossaryEntry[]> {
  return parseGlossary(await readGlossaryText())
}

/** Saves run one after another: two at once (the panel's own save and Fix
 * lines adding terms) would share the .tmp file and one would fail. */
let saving: Promise<unknown> = Promise.resolve()

/** Saves the list as typed; returns how many entries it holds. */
export function writeGlossaryText(text: string): Promise<number> {
  const run = saving.then(() => writeNow(text))
  saving = run.catch(() => undefined)
  return run
}

async function writeNow(text: string): Promise<number> {
  const path = glossaryPath()
  const clean = String(text ?? '').replace(/\u0000/g, '')
  try {
    const previous = await readFile(path, 'utf8')
    if (previous.trim() && !looksDamaged(previous)) await copyFile(path, `${path}.bak`)
  } catch {
    // nothing saved yet
  }
  const temporary = `${path}.tmp`
  await writeFile(temporary, clean, 'utf8')
  await rename(temporary, path)
  return parseGlossary(clean).length
}
