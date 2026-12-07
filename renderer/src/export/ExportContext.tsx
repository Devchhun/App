import type { ExportOverlay } from '@shared/videoOverlay'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ProjectSequence } from '@shared/project'
import type { ExportOptions, ExportProgress, ExportCapabilities } from '@shared/export'
import { DEFAULT_EXPORT_OPTIONS } from '@shared/export'

export type ExportPhase = 'form' | 'exporting' | 'success' | 'error' | 'canceled'

interface ExportContextValue {
  isOpen: boolean
  openDialog: () => void
  closeDialog: () => void

  capabilities: ExportCapabilities | null
  options: ExportOptions
  setOptions: (patch: Partial<ExportOptions>) => void
  pickOutputDir: () => Promise<void>

  phase: ExportPhase
  progress: ExportProgress | null
  startExport: (sequence: ProjectSequence, mediaById: Record<string, { originalPath: string }>, aspectRatio: '16:9' | '9:16' | '1:1', overlay?: ExportOverlay) => void
  cancelExport: () => void
  resetToForm: () => void
}

const ExportContext = createContext<ExportContextValue | null>(null)

export function ExportProvider({ children }: { children: ReactNode }): JSX.Element {
  const [isOpen, setIsOpen] = useState(false)
  const [capabilities, setCapabilities] = useState<ExportCapabilities | null>(null)
  const [options, setOptionsState] = useState<ExportOptions>(DEFAULT_EXPORT_OPTIONS)
  const [phase, setPhase] = useState<ExportPhase>('form')
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const currentRequestId = useRef<string | null>(null)

  const setOptions = useCallback((patch: Partial<ExportOptions>) => {
    setOptionsState((prev) => ({ ...prev, ...patch }))
  }, [])

  const openDialog = useCallback(() => {
    setIsOpen(true)
    setPhase('form')
    setProgress(null)
    void window.api.export.getCapabilities().then((caps) => {
      setCapabilities(caps)
      setOptionsState((prev) => {
        let next = prev
        if (caps.availableCodecs.length > 0 && !caps.availableCodecs.includes(prev.codec)) next = { ...next, codec: caps.availableCodecs[0] }
        if (!prev.outputDir && caps.defaultOutputDir) next = { ...next, outputDir: caps.defaultOutputDir }
        return next
      })
    })
  }, [])

  const closeDialog = useCallback(() => {
    setIsOpen(false)
  }, [])

  const resetToForm = useCallback(() => {
    setPhase('form')
    setProgress(null)
    currentRequestId.current = null
  }, [])

  const pickOutputDir = useCallback(async () => {
    const result = await window.api.export.pickOutputDir()
    if (!result.canceled && result.path) setOptionsState((prev) => ({ ...prev, outputDir: result.path! }))
  }, [])

  /** A progress or the ending of the export shown. Once it has ended, later
   * messages of it change nothing (the ending arrives twice: as a message
   * and as the answer to the start). */
  const ended = useRef<string | null>(null)
  const apply = useCallback((p: ExportProgress) => {
    if (currentRequestId.current !== p.requestId || ended.current === p.requestId) return
    setProgress(p)
    if (p.status === 'exporting') return
    ended.current = p.requestId
    setPhase(p.status)
  }, [])

  useEffect(() => window.api.export.onProgress(apply), [apply])

  const startExport = useCallback(
    (sequence: ProjectSequence, mediaById: Record<string, { originalPath: string }>, aspectRatio: '16:9' | '9:16' | '1:1', overlay?: ExportOverlay) => {
      const requestId = crypto.randomUUID()
      currentRequestId.current = requestId
      setPhase('exporting')
      setProgress({ requestId, percent: 0, status: 'exporting' })
      void window.api.export
        .startExport(requestId, sequence, mediaById, aspectRatio, options, overlay)
        .then((outcome) => {
          if (outcome) apply(outcome)
        })
        .catch((err: unknown) => apply({ requestId, percent: 0, status: 'error', message: err instanceof Error ? err.message : String(err) }))
    },
    [options, apply]
  )

  // Cancel always gets the dialog back: when nothing answers within a few
  // seconds (the export already over, its ending lost), it is shown as
  // canceled -- never a dialog that cannot be closed.
  const cancelExport = useCallback(() => {
    const requestId = currentRequestId.current
    if (!requestId) return
    void window.api.export.cancelExport(requestId)
    window.setTimeout(() => apply({ requestId, percent: 0, status: 'canceled', message: 'Export canceled' }), 4000)
  }, [apply])

  const value = useMemo<ExportContextValue>(
    () => ({
      isOpen,
      openDialog,
      closeDialog,
      capabilities,
      options,
      setOptions,
      pickOutputDir,
      phase,
      progress,
      startExport,
      cancelExport,
      resetToForm
    }),
    [isOpen, openDialog, closeDialog, capabilities, options, setOptions, pickOutputDir, phase, progress, startExport, cancelExport, resetToForm]
  )

  return <ExportContext.Provider value={value}>{children}</ExportContext.Provider>
}

export function useExport(): ExportContextValue {
  const ctx = useContext(ExportContext)
  if (!ctx) throw new Error('useExport must be used within ExportProvider')
  return ctx
}
