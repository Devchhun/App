import { tmpdir } from 'os'
import { join } from 'path'
import { readdir, rm } from 'fs/promises'

/** Deletes the piece folders (cae-export-*, see export.ts's runExport) that
 * exports cut short left in Temp. Only called at start, before any export
 * can be running; a folder that cannot be removed is left for next time. */
export async function removeLeftoverExportPieces(): Promise<void> {
  const dir = tmpdir()
  const names = await readdir(dir).catch(() => [] as string[])
  for (const name of names) {
    if (!/^cae-export-[A-Za-z0-9]{6}$/.test(name)) continue
    await rm(join(dir, name), { recursive: true, force: true }).catch(() => undefined)
  }
}
