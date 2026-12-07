import { app, dialog, shell, type BrowserWindow } from 'electron'
import { copyFile, mkdir } from 'fs/promises'
import { existsSync } from 'fs'
import { extname, join } from 'path'
import { MANGA_THUMBNAIL_COUNT, thumbnailFilter, thumbnailOrder, type MangaHighlight, type MangaThumbnailResult } from '@shared/mangaRecap'
import { runFfmpeg } from '../media/jobRunner'

/** A file name without the characters Windows refuses. */
function safeName(text: string): string {
  return text.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

/** The strongest pictures of a manga video for its thumbnail: the user
 * picks a folder; each picture is copied there whole, and a ready 1280x720
 * thumbnail is made of them side by side (the strongest in the middle). */
export async function saveMangaThumbnail(owner: BrowserWindow | null, highlights: MangaHighlight[], title: string): Promise<MangaThumbnailResult> {
  const picks = highlights.filter((h) => typeof h?.path === 'string' && existsSync(h.path)).slice(0, MANGA_THUMBNAIL_COUNT)
  if (picks.length === 0) return { ok: false, error: 'The pictures are no longer on this PC. Make the video again to pick new ones.' }
  const options = { title: 'Save the thumbnail pictures in…', defaultPath: app.getPath('pictures'), properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'> }
  const chosen = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
  if (chosen.canceled || !chosen.filePaths[0]) return { ok: false, error: 'Canceled', canceled: true }
  const name = safeName(title) || 'Manga'
  const folder = join(chosen.filePaths[0], `${name} - thumbnail`)
  await mkdir(folder, { recursive: true })
  const files: string[] = []
  for (const [i, pick] of picks.entries()) {
    const out = join(folder, `${name} - ${i + 1}${extname(pick.path) || '.png'}`)
    await copyFile(pick.path, out)
    files.push(out)
  }
  const thumbnail = join(folder, `${name} - thumbnail.jpg`)
  const order = thumbnailOrder(picks)
  await runFfmpeg(`manga-thumbnail-${Date.now()}`, ['-y', '-v', 'error', ...order.flatMap((p) => ['-i', p.path]), '-filter_complex', thumbnailFilter(order), '-frames:v', '1', '-q:v', '2', thumbnail])
  files.push(thumbnail)
  shell.showItemInFolder(thumbnail)
  return { ok: true, folder, files }
}
