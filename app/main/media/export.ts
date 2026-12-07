import { spawn } from 'child_process'
import { join, parse } from 'path'
import { createReadStream, createWriteStream } from 'fs'
import { cpus, freemem, tmpdir } from 'os'
import { rename, unlink, mkdir, mkdtemp, rm, stat, statfs, writeFile } from 'fs/promises'
import { app } from 'electron'
import { ffmpegPath } from './ffmpeg'
import { cancelJob, runFfmpeg } from './jobRunner'
import { detectProxyEncodePaths } from './hwAccel'
import { pathExists } from './cache'
import { probeMedia } from './probe'
import {
  activeExportClips,
  buildExportFilterGraph,
  computeExportDurationSeconds,
  planExportWindows,
  sliceClipsToWindow,
  videoDecodeBytes,
  EXPORT_MAX_INPUTS_PER_RUN,
  EXPORT_MAX_WINDOW_SECONDS,
  EXPORT_RUN_DECODE_BYTES,
  EXPORT_BITRATE_CRF,
  resolveOutputDimensions,
  EXPORT_CODEC_ENCODER,
  type ExportOptions,
  type ExportCodec,
  type ResolvedExportClip
} from '@shared/export'
import type { ProjectSequence } from '@shared/project'
import { buildAssSubtitles, type ExportOverlay } from '@shared/videoOverlay'
import { buildAssTexts } from '@shared/plainText'

/** The Khmer subtitle font (OFL), shipped as an extraResource -- see
 * electron-builder.yml; read from the checkout's resources/ in dev. */
function subtitleFontsDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'fonts') : join(__dirname, '../../resources/fonts')
}

export class ExportError extends Error {
  readonly kind: 'no-content' | 'codec-unavailable' | 'ffmpeg-failed' | 'canceled' | 'io' | 'unknown'
  constructor(kind: ExportError['kind'], message: string) {
    super(message)
    this.name = 'ExportError'
    this.kind = kind
  }
}

export interface ExportMediaInfo {
  originalPath: string
}

let cachedAvailableEncoders: Set<string> | null = null

/** Runs `ffmpeg -encoders` once and caches which of the codecs this app
 * offers are actually built into the bundled binary -- verified, not
 * assumed (a static ffmpeg build's included encoders vary by version). */
export function checkEncoderAvailability(): Promise<Set<string>> {
  if (cachedAvailableEncoders) return Promise.resolve(cachedAvailableEncoders)
  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-encoders'])
    let out = ''
    proc.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
    proc.on('close', () => {
      const found = new Set<string>()
      for (const name of Object.values(EXPORT_CODEC_ENCODER)) {
        if (out.includes(name)) found.add(name)
      }
      cachedAvailableEncoders = found
      resolve(found)
    })
    proc.on('error', () => resolve(new Set()))
  })
}

export async function getAvailableCodecs(): Promise<ExportCodec[]> {
  const encoders = await checkEncoderAvailability()
  return (Object.keys(EXPORT_CODEC_ENCODER) as ExportCodec[]).filter((codec) => encoders.has(EXPORT_CODEC_ENCODER[codec]))
}

function resolveClips(sequence: ProjectSequence, mediaById: Record<string, ExportMediaInfo>): { videoClips: ResolvedExportClip[]; audioClips: ResolvedExportClip[] } {
  const { videoClips, audioClips, tracksById } = activeExportClips(sequence)
  const resolve = (clips: typeof videoClips): ResolvedExportClip[] =>
    clips
      .filter((clip) => !!mediaById[clip.mediaId])
      .map((clip) => ({ clip, sourcePath: mediaById[clip.mediaId].originalPath, trackOrder: tracksById[clip.trackId]?.order ?? 0 }))
  return { videoClips: resolve(videoClips), audioClips: resolve(audioClips) }
}

export interface RunExportParams {
  requestId: string
  sequence: ProjectSequence
  mediaById: Record<string, ExportMediaInfo>
  aspectRatio: '16:9' | '9:16' | '1:1'
  options: ExportOptions
  /** Subtitles to burn in and boxes to blur (AI Dubber's "on video"). */
  overlay?: ExportOverlay
  /** `message`: what is happening when it is not the picture being made
   * (joining, finishing the file, saving it to the export folder). */
  onProgress?: (percent: number, message?: string) => void
}

export async function runExport(params: RunExportParams): Promise<{ outputPath: string }> {
  const { requestId, sequence, mediaById, aspectRatio, options, overlay, onProgress } = params
  const { videoClips, audioClips } = resolveClips(sequence, mediaById)
  // Add Text's texts are burned in (the other graphics are not exported
  // yet); a text past the last clip makes the video that long.
  const sceneEndTimes = (overlay?.texts ?? []).map((text) => text.end)
  const durationSeconds = computeExportDurationSeconds(sequence.clips, sceneEndTimes)
  if (durationSeconds <= 0 || (videoClips.length === 0 && audioClips.length === 0)) {
    throw new ExportError('no-content', 'Nothing on the Timeline to export.')
  }

  const wantVideo = options.includeVideo && videoClips.length > 0
  if (wantVideo) {
    const available = await checkEncoderAvailability()
    if (!available.has(EXPORT_CODEC_ENCODER[options.codec])) {
      throw new ExportError('codec-unavailable', `The ${options.codec.toUpperCase()} encoder is not available in this build of ffmpeg.`)
    }
  }

  const dimensions = resolveOutputDimensions(options.resolution, aspectRatio)
  await mkdir(options.outputDir, { recursive: true }).catch(() => {})

  const ext = wantVideo ? 'mp4' : options.audioFormat === 'mp3' ? 'mp3' : 'm4a'
  const safeName = (options.name.trim() || 'export').replace(/[<>:"/\\|?*]/g, '_')
  const finalPath = await uniqueOutputPath(options.outputDir, safeName, ext)
  // The file is made on this computer's own disk (Temp) when the export
  // folder is on another drive, then moved over with its own progress: made
  // straight onto a slow USB drive, the joining and the +faststart pass
  // (which reads and writes the whole file again) sat at 100% for minutes
  // with nothing to show (a 2.5 GB 20-minute 2K export on F:).
  const workDir = (await workOnLocalDisk(options.outputDir, durationSeconds)) ? await mkdtemp(join(tmpdir(), 'cae-export-')) : null
  const tmpPath = join(workDir ?? options.outputDir, `.${requestId}.tmp.${ext}`)
  /** Share of the bar the saving takes at the end (none when made in place). */
  const saveShare = workDir ? 4 : 0
  const finishing = (): void => onProgress?.(100 - saveShare, 'Finishing the file…')

  let assPath: string | undefined
  if (wantVideo && overlay?.subtitles && overlay.subtitles.lines.length > 0) {
    assPath = join(tmpdir(), `cae-subtitles-${requestId.replace(/[^\w-]/g, '_')}.ass`)
    await writeFile(assPath, buildAssSubtitles(overlay.subtitles.lines, overlay.subtitles.style, dimensions), 'utf-8')
  }
  let textAssPath: string | undefined
  if (wantVideo && overlay?.texts && overlay.texts.length > 0) {
    textAssPath = join(tmpdir(), `cae-texts-${requestId.replace(/[^\w-]/g, '_')}.ass`)
    await writeFile(textAssPath, buildAssTexts(overlay.texts, dimensions), 'utf-8')
  }
  // Timeline > Cover: the MP4's cover art (its thumbnail before it plays).
  const coverPath = wantVideo && overlay?.coverPath && (await pathExists(overlay.coverPath)) ? overlay.coverPath : undefined
  const filterOverlay =
    overlay && (assPath || textAssPath || overlay.blur) ? { blur: overlay.blur, assPath, textAssPath, fontsDir: assPath || textAssPath ? subtitleFontsDir() : undefined } : undefined
  if (buildExportFilterGraph(videoClips, audioClips, durationSeconds, dimensions, options.frameRate, options, tmpPath, filterOverlay).isEmpty) {
    throw new ExportError('no-content', 'Nothing on the Timeline to export.')
  }

  // The GPU's encoder when this computer has one (app/main/media/hwAccel.ts),
  // and on NVIDIA the GPU's decoder too. Whatever fails on this project is
  // dropped for the rest of it: GPU decoding first (a file NVDEC cannot
  // read), then the GPU encoder.
  let gpuCodecArgs = wantVideo ? await gpuVideoCodecArgs(options) : null
  let gpuDecode = !!gpuCodecArgs && gpuCodecArgs[1].endsWith('_nvenc') && (await detectProxyEncodePaths()).includes('nvenc-gpu')
  // Returns the encoder that made the file (pieces are joined as they are,
  // so they must all come from the same one).
  const runOnce = async (jobArgs: (codec: string[] | undefined, gpuDecode: boolean) => string[], seconds: number, report: (percent: number) => void, jobId = requestId): Promise<string> => {
    const passOn = (err: unknown): boolean => err instanceof Error && (err.name === 'CanceledError' || err.name === 'TimeoutError')
    const firstLine = (err: unknown): string => (err instanceof Error ? err.message.split('\n')[0] : String(err))
    if (gpuCodecArgs && gpuDecode) {
      try {
        await runFfmpeg(jobId, jobArgs(gpuCodecArgs, true), { onProgress: report, totalDurationSeconds: seconds })
        return gpuCodecArgs[1]
      } catch (err) {
        if (passOn(err)) throw err
        console.warn(`[export] GPU decoding failed, decoding on the CPU: ${firstLine(err)}`)
        gpuDecode = false
      }
    }
    if (gpuCodecArgs) {
      try {
        await runFfmpeg(jobId, jobArgs(gpuCodecArgs, false), { onProgress: report, totalDurationSeconds: seconds })
        return gpuCodecArgs[1]
      } catch (err) {
        if (passOn(err)) throw err
        console.warn(`[export] GPU encoder failed, using the CPU encoder: ${firstLine(err)}`)
        gpuCodecArgs = null
      }
    }
    await runFfmpeg(jobId, jobArgs(undefined, false), { onProgress: report, totalDurationSeconds: seconds })
    return 'cpu'
  }
  const currentEncoder = (): string => gpuCodecArgs?.[1] ?? 'cpu'

  // Windows of the Timeline, one ffmpeg run each (shared/export.ts's
  // planExportWindows): few clips per run, so a long, many-clip project
  // neither overflows the Windows command line nor decodes its film from
  // the start for every clip. One window when everything fits.
  // What each video clip holds while it decodes, from its file's size (each
  // file measured once): a 4K film cut into many short clips is split into
  // shorter windows than a 720p one.
  const decodeBytesOf = new Map<string, number>()
  for (const path of new Set(videoClips.filter((rc) => rc.clip.type === 'video').map((rc) => rc.sourcePath))) {
    const meta = await probeMedia(path).catch(() => null)
    decodeBytesOf.set(path, videoDecodeBytes(meta?.width, meta?.height))
  }
  const windowClips = [
    ...videoClips.map((rc) => ({ startTime: rc.clip.startTime, duration: rc.clip.duration, fadeIn: rc.clip.pictureFadeIn, fadeOut: rc.clip.pictureFadeOut, isAudio: false, decodeBytes: decodeBytesOf.get(rc.sourcePath) ?? 0 })),
    ...(options.includeAudio ? audioClips : []).map((rc) => ({ startTime: rc.clip.startTime, duration: rc.clip.duration, fadeIn: rc.clip.fadeIn, fadeOut: rc.clip.fadeOut, isAudio: true, decodeBytes: 0 }))
  ]
  const windows = planExportWindows(windowClips, durationSeconds, options.frameRate, EXPORT_MAX_INPUTS_PER_RUN, EXPORT_MAX_WINDOW_SECONDS, EXPORT_RUN_DECODE_BYTES)
  // The most any one window holds while decoding (at least the ~1.6 GB of
  // encoder and frames every run takes).
  const heaviestWindow = Math.max(
    1.6 * 1024 ** 3,
    ...windows.map((w) => windowClips.filter((c) => c.startTime < w.end && c.startTime + c.duration > w.start).reduce((sum, c) => sum + (c.decodeBytes ?? 0), 0) + 1.6 * 1024 ** 3)
  )
  const pieceDir = windows.length > 1 ? (workDir ?? (await mkdtemp(join(tmpdir(), 'cae-export-')))) : null
  try {
    if (!pieceDir) {
      await runOnce(
        (codec, onGpu) => buildExportFilterGraph(videoClips, audioClips, durationSeconds, dimensions, options.frameRate, options, tmpPath, filterOverlay, { seekInputs: true, videoCodecArgs: codec, gpuDecode: onGpu }).args,
        durationSeconds,
        (percent) => onProgress?.(percent * ((coverPath ? 97 : 100) - saveShare) / 100)
      )
      // The cover goes in by copying the streams into a new file -- the
      // picture is not encoded again.
      if (coverPath) {
        const withCover = join(workDir ?? options.outputDir, `.${requestId}.cover.tmp.${ext}`)
        try {
          onProgress?.(97 - saveShare, 'Adding the cover…')
          await runFfmpeg(`${requestId}:cover`, ['-y', '-i', tmpPath, ...coverArtArgs(coverPath, 1), '-c', 'copy', ...coverArtCodecArgs(), '-movflags', '+faststart', withCover], { onSecondPass: finishing })
          await rename(withCover, tmpPath)
        } catch (err) {
          // A cover that will not go in never costs the export itself.
          await removeLeftover(withCover)
          if (err instanceof Error && err.name === 'CanceledError') throw err
          console.warn(`[export] cover art not added: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`)
        }
      }
    } else {
      // MOV pieces: exact per-frame times (MKV rounds them to whole
      // milliseconds, and 1/30 s frames then collided at every join).
      const pieces = windows.map((_, i) => join(pieceDir, `piece_${String(i).padStart(4, '0')}.mov`))
      const pieceDone = windows.map(() => 0)
      const report = (): void => onProgress?.(Math.min(94 - saveShare, (pieceDone.reduce((a, b) => a + b, 0) / durationSeconds) * (94 - saveShare)))
      // Several pieces at once: the GPU encodes a few streams side by side;
      // a CPU with cores to spare takes two; a small one, one at a time.
      // Never more pieces than free memory holds, counting what the
      // heaviest piece decodes (a 4K film: far more than the ~1.6 GB of a
      // plain one) -- a small or busy machine runs one at a time.
      const byMemory = Math.max(1, Math.floor((freemem() * 0.7) / heaviestWindow))
      const parallel = Math.min(byMemory, gpuCodecArgs ? Math.min(4, Math.max(2, Math.floor(cpus().length / 4))) : cpus().length > 8 ? 2 : 1)
      const madeBy: string[] = windows.map(() => '')
      let queue = windows.map((_, i) => i)
      let failure: unknown = null
      const worker = async (): Promise<void> => {
        while (queue.length > 0 && !failure) {
          const i = queue.shift()!
          const window = windows[i]
          const length = window.end - window.start
          const pieceVideo = sliceClipsToWindow(videoClips, window)
          const pieceAudio = sliceClipsToWindow(audioClips, window)
          madeBy[i] = await runOnce(
            (codec, onGpu) =>
              buildExportFilterGraph(pieceVideo, pieceAudio, length, dimensions, options.frameRate, options, pieces[i], filterOverlay, {
                seekInputs: true,
                videoCodecArgs: codec,
                gpuDecode: onGpu,
                forceVideo: wantVideo,
                timeOffset: window.start,
                silentBed: true,
                pcmAudio: true,
                // Always capped: an HEVC decoder's default (a thread per core)
                // held ~3 GB for one piece -- most of an 8 GB machine.
                decoderThreads: parallel > 1 ? 2 : 4
              }).args,
            length,
            (percent) => {
              pieceDone[i] = (percent / 100) * length
              report()
            },
            `${requestId}:${i}`
          )
          pieceDone[i] = length
          report()
        }
      }
      // One piece failing stops the rest: no new pieces, the running ones
      // stopped -- and none left writing into the folder removed below.
      const runAll = async (): Promise<void> => {
        await Promise.all(
          Array.from({ length: Math.min(parallel, queue.length) }, () =>
            worker().catch((err) => {
              if (!failure) failure = err
              cancelJob(requestId)
            })
          )
        )
        if (failure) throw failure
      }
      await runAll()
      // A GPU encoder that gave up partway made the earlier pieces in another
      // encoding than the later ones; joined as they are, the video would
      // break at the first change. Those are made again, the same way.
      for (let pass = 0; pass < 2 && madeBy.some((by) => by !== currentEncoder()); pass++) {
        queue = madeBy.flatMap((by, i) => (by !== currentEncoder() ? [i] : []))
        for (const i of queue) pieceDone[i] = 0
        await runAll()
      }
      // Joined end to end without re-encoding the picture; the sound is
      // encoded once, here, so there is no gap at any join.
      const listPath = join(pieceDir, 'pieces.txt')
      await writeFile(listPath, pieces.map((piece) => `file '${piece.replace(/'/g, "'\\''")}'`).join('\n'), 'utf-8')
      const audioArgs = options.includeAudio ? ['-c:a', options.audioFormat === 'mp3' && !wantVideo ? 'libmp3lame' : 'aac', '-b:a', '192k'] : ['-an']
      // The cover joins here too, as the file's cover art (no extra pass).
      const cover = coverPath ? coverArtArgs(coverPath, 1) : []
      await runFfmpeg(requestId, ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, ...(cover.length ? cover : ['-map', '0']), ...(wantVideo ? ['-c:v', 'copy'] : ['-vn']), ...audioArgs, ...(cover.length ? coverArtCodecArgs() : []), ...(wantVideo ? ['-movflags', '+faststart'] : []), '-progress', 'pipe:1', '-nostats', tmpPath], {
        onProgress: (percent) => onProgress?.(94 - saveShare + percent * 0.06, 'Joining the pieces…'),
        onSecondPass: finishing,
        totalDurationSeconds: durationSeconds
      })
    }
    await moveIntoPlace(tmpPath, finalPath, (fraction) => onProgress?.(100 - saveShare + fraction * saveShare, `Saving to ${parse(options.outputDir).root || options.outputDir}… ${Math.round(fraction * 100)}%`))
    return { outputPath: finalPath }
  } catch (err) {
    await removeLeftover(tmpPath)
    if (err instanceof Error && err.name === 'CanceledError') throw new ExportError('canceled', 'Export canceled')
    throw failedExport(err)
  } finally {
    if (assPath) await unlink(assPath).catch(() => {})
    if (textAssPath) await unlink(textAssPath).catch(() => {})
    if (pieceDir) await rm(pieceDir, { recursive: true, force: true }).catch(() => {})
    if (workDir && workDir !== pieceDir) await rm(workDir, { recursive: true, force: true }).catch(() => {})
  }
}

/** The video encoder arguments for this computer's GPU, at the quality the
 * chosen preset asks for -- null when there is no usable GPU encoder for the
 * codec (the CPU encoder then runs as before). */
async function gpuVideoCodecArgs(options: ExportOptions): Promise<string[] | null> {
  const paths = await detectProxyEncodePaths()
  const quality = options.bitratePreset === 'custom' ? null : String(EXPORT_BITRATE_CRF[options.bitratePreset])
  const rate = options.bitratePreset === 'custom' && options.customBitrateKbps ? ['-b:v', `${options.customBitrateKbps}k`] : null
  const family = options.codec === 'h264' ? 'h264' : options.codec === 'hevc' ? 'hevc' : null
  if (!family) return null
  // The encoder's quickest setting, as CapCut does: p1 encoded a minute of
  // 2K 60 fps in 4.6 s where p4 took 8.1 s, for 16% more bytes and a
  // picture all but identical (SSIM 0.994). "Higher" keeps the slower,
  // tighter p5.
  const fast = options.bitratePreset !== 'higher'
  if (paths.includes('nvenc')) return ['-c:v', `${family}_nvenc`, '-preset', fast ? 'p1' : 'p5', ...(rate ?? ['-rc', 'vbr', '-cq', quality ?? '23', '-b:v', '0'])]
  if (paths.includes('qsv')) return ['-c:v', `${family}_qsv`, '-preset', fast ? 'veryfast' : 'medium', ...(rate ?? ['-global_quality', quality ?? '23'])]
  if (paths.includes('amf')) return ['-c:v', `${family}_amf`, '-quality', fast ? 'speed' : 'balanced', ...(rate ?? ['-rc', 'cqp', '-qp_i', quality ?? '23', '-qp_p', quality ?? '23'])]
  return null
}

/** Input and stream maps that add `coverPath` (input number `index`) as a
 * second video stream after everything in input 0. */
function coverArtArgs(coverPath: string, index: number): string[] {
  return ['-i', coverPath, '-map', '0', '-map', `${index}:v:0`]
}

/** The cover stream as a JPEG marked as the file's attached picture (MP4
 * cover art), at most 1280 px wide. */
function coverArtCodecArgs(): string[] {
  return ['-c:v:1', 'mjpeg', '-q:v:1', '3', '-filter:v:1', "scale='min(1280,iw)':-2", '-disposition:v:1', 'attached_pic']
}

/** Second-pass palette-based GIF from an already-exported (or about to be
 * re-exported at GIF-appropriate settings) video -- reuses whatever
 * composite exists rather than a separate compositing pipeline. */
export async function exportGif(requestId: string, sourceVideoPath: string, outputDir: string, name: string, onProgress?: (percent: number) => void): Promise<{ outputPath: string }> {
  const safeName = (name.trim() || 'export').replace(/[<>:"/\\|?*]/g, '_')
  const finalPath = await uniqueOutputPath(outputDir, safeName, 'gif')
  const tmpPath = join(outputDir, `.${requestId}.gif.tmp.gif`)
  try {
    await runFfmpeg(requestId, [
      '-y',
      '-i',
      sourceVideoPath,
      // The video itself, never its cover art.
      '-map',
      '0:v:0',
      '-vf',
      'fps=15,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse',
      '-progress',
      'pipe:1',
      '-nostats',
      tmpPath
    ], { onProgress })
    await rename(tmpPath, finalPath)
    return { outputPath: finalPath }
  } catch (err) {
    await removeLeftover(tmpPath)
    if (err instanceof Error && err.name === 'CanceledError') throw new ExportError('canceled', 'Export canceled')
    throw failedExport(err)
  }
}

/** The error to show for a failed run: a full disk said in plain words
 * (the pieces of a long export wait in the temp folder until joined). */
function failedExport(err: unknown): ExportError {
  const message = err instanceof Error ? err.message : String(err)
  if (/No space left on device|ENOSPC|There is not enough space/i.test(message)) {
    return new ExportError('io', `Not enough free disk space. A long export needs room for about twice the video's size (drive ${tmpdir().slice(0, 2)} and the export folder's drive). Free some space and export again.`)
  }
  return new ExportError('ffmpeg-failed', message)
}

/** Deletes a failed export's partial file. Windows keeps a just-killed
 * ffmpeg's file locked for a moment, and a single try then left a broken
 * multi-GB file (no sound, no end) in the user's folder. */
async function removeLeftover(path: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      await unlink(path)
      return
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
}

/** Whether to make the file in Temp and move it afterwards: only when the
 * export folder is on another drive, and Temp's drive has room for the file
 * (counted generously -- some exports come out 3x the estimate) with 2 GB to
 * spare. Otherwise it is made in the export folder, as before. */
async function workOnLocalDisk(outputDir: string, durationSeconds: number): Promise<boolean> {
  const temp = tmpdir()
  if (parse(temp).root.toLowerCase() === parse(outputDir).root.toLowerCase()) return false
  try {
    const { bavail, bsize } = await statfs(temp)
    const roomBytes = Number(bavail) * Number(bsize)
    // 25 Mbps for the whole length: above any export this app makes at 2K.
    return roomBytes > (durationSeconds * 25_000_000) / 8 + 2 * 1024 ** 3
  } catch {
    return false
  }
}

/** The finished file into the export folder: renamed when it is already on
 * that drive, else copied over (under a hidden name, renamed once complete,
 * so the folder never shows a half file) with progress. */
async function moveIntoPlace(from: string, to: string, onFraction: (fraction: number) => void): Promise<void> {
  try {
    await rename(from, to)
    return
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err
  }
  const total = (await stat(from)).size || 1
  const partial = join(parse(to).dir, `.${parse(to).name}.saving${parse(to).ext}`)
  let done = 0
  let lastReport = 0
  onFraction(0)
  try {
    await new Promise<void>((resolve, reject) => {
      const input = createReadStream(from, { highWaterMark: 8 * 1024 * 1024 })
      const output = createWriteStream(partial)
      input.on('data', (chunk) => {
        done += chunk.length
        const now = Date.now()
        if (now - lastReport > 250) {
          lastReport = now
          onFraction(Math.min(1, done / total))
        }
      })
      input.on('error', reject)
      output.on('error', reject)
      output.on('finish', resolve)
      input.pipe(output)
    })
    await rename(partial, to)
  } catch (err) {
    await removeLeftover(partial)
    throw err
  }
  onFraction(1)
  await unlink(from).catch(() => undefined)
}

async function uniqueOutputPath(dir: string, baseName: string, ext: string): Promise<string> {
  let candidate = join(dir, `${baseName}.${ext}`)
  let n = 1
  while (await pathExists(candidate)) {
    candidate = join(dir, `${baseName} (${n}).${ext}`)
    n++
  }
  return candidate
}
