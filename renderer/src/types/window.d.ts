// The renderer's view of the preload bridge (app/preload/index.ts).
// Mirrors that file's `api` object exactly -- when the preload gains a
// method, add it here too so the renderer can call it.
import type { FfmpegAvailability, MediaItem, MediaProgressUpdate, WaveformData } from '@shared/media'
import type { DeviceInfo, GpuVerificationResult, ModelStatus, ModelDownloadProgress, TranscriptionProgressUpdate, TranscriptionLanguage, WhisperModelSize, ScriptAlignmentSegment, TranscriptWord, TranscriptSegment, CorrectionDictionaryEntry, CorrectionCategory, DetectSpeakersRequest, DetectSpeakersResult, DetectSpeakersProgress } from '@shared/transcription'
import type { ProjectFile, MediaSource, ProjectSequence, ProjectSummary } from '@shared/project'
import type { AiSuggestion, CloudRequestPreview, GenerateSuggestionsResult, GenerateSuggestionsError, ScriptTransformMode } from '@shared/suggestions'
import type { LocalAiHealth, LocalModelInfo, ModelPullProgress, GenerateScenePlanResult, LocalAiError, ScenePlanGenerationOptions } from '@shared/localAi'
import type { GenerateNarrativeGraphResult, StoryAnalysisError } from '@shared/story'
import type { ExportOptions, ExportProgress, ExportCapabilities } from '@shared/export'
import type { UpdaterStatus } from '@shared/updater'
import type { LicenseStatus, ActivateLicenseResult } from '@shared/license'
import type { AnimationIpcResult, AnimationProgress, AnimationRequest } from '@shared/aiAnimation'
import type { CrashReport } from '@shared/crash'
import type { DetectSpeakerResult, NarrationOptimizationSettings } from '@shared/narration'
import type { RefitClipAudioResult, PrepareReferenceClipResult, VoxCpmDevice } from '@shared/dubbing'
import type { ValidateVoxCpmInstallResult, VoiceSpacePreviewRequest, DubbingGenerationRequest, DubbingGenerationProgressEvent, AnalyzePerformanceLine, AnalyzePerformanceResult } from '@shared/dubbing'
import type { RemoveVocalsResult, SpeechRange, VocalRemovalProgress } from '@shared/vocalRemoval'
import type { ReframeAnalyzeResult, ReframeProgress } from '@shared/reframe'
import type { TranslateSubtitlesResult, TranslationError } from '@shared/translation'
import type { RegenerateNarrationSceneRequest, StoryLibrary, StoryOutlineIpcResult, StoryOutlineRequest, StoryScriptRequest, VideoStoryNarrationIpcResult, VideoStoryNarrationProgress, VideoStoryNarrationRequest, VideoStoryNarrationScene } from '@shared/videoStoryNarration'
interface StartTranscriptionParams {
  mediaId: string
  originalPath: string
  modelId: WhisperModelSize
  language: TranscriptionLanguage
}
interface CorrectionEntryUpdates {
  original?: string
  correction?: string
  category?: CorrectionCategory
  language?: 'km' | 'en' | 'mixed'
  enabled?: boolean
}
type IpcResult<T> = {
  ok: true
  data: T
} | {
  ok: false
  error: GenerateSuggestionsError
}
type TranslationIpcResult<T> = {
  ok: true
  data: T
} | {
  ok: false
  error: TranslationError
}
type LocalAiIpcResult<T> = {
  ok: true
  data: T
} | {
  ok: false
  error: LocalAiError
}
type StoryIpcResult<T> = {
  ok: true
  data: T
} | {
  ok: false
  error: StoryAnalysisError
}
interface ProvisionProgress {
  stage: 'checking-python' | 'creating-venv' | 'installing-dependencies' | 'ready' | 'error'
  message?: string
  percent: number
}

export {}

declare global {
  interface Window {
    api: {
      getAppVersion: () => Promise<string>
      media: {
        pickFiles: () => Promise<string[]>
        /** A URL for an imported still image's own file (see MEDIA_IPC.imageUrl). */
        imageUrl: (filePath: string) => Promise<string | null>
        /** Remove Background on a still image (see MEDIA_IPC.removeBackground). */
        removeBackground: (jobId: string, imagePath: string) => Promise<import('@shared/media').RemoveBackgroundResult>
        cancelRemoveBackground: (jobId: string) => Promise<boolean>
        onRemoveBackgroundProgress: (callback: (progress: import('@shared/media').RemoveBackgroundProgress) => void) => () => void
        importPaths: (paths: string[]) => Promise<void>
        cancelJob: (mediaId: string) => Promise<boolean>
        retryJob: (mediaId: string) => Promise<void>
        getFfmpegStatus: () => Promise<FfmpegAvailability>
        rehydrate: (sources: MediaSource[]) => Promise<MediaItem[]>
        pickCoverImage: () => Promise<string | null>
        listLogoTemplates: () => Promise<import('@shared/media').LogoTemplate[]>
        addLogoTemplate: () => Promise<import('@shared/media').LogoTemplate | null>
        removeLogoTemplate: (id: string) => Promise<void>
        saveGeneratedFile: (fileName: string, data: Uint8Array) => Promise<string>
        saveStillFrame: (dirPath: string, fileName: string, data: Uint8Array) => Promise<string>
        getDefaultStillDir: () => Promise<string>
        saveClipAudio: (request: import('@shared/media').SaveClipAudioRequest) => Promise<string | null>
        ensureWaveform: (mediaId: string, originalPath: string) => Promise<WaveformData | null>
        onProgress: (callback: (update: MediaProgressUpdate) => void) => (() => void)
        getPathForFile: (file: File) => string
      }
      transcription: {
        getDeviceInfo: () => Promise<DeviceInfo>
        retryGpuDetection: () => Promise<DeviceInfo>
        verifyGpu: () => Promise<GpuVerificationResult>
        listModels: () => Promise<ModelStatus[]>
        downloadModel: (modelId: WhisperModelSize) => Promise<void>
        cancelModelDownload: () => Promise<void>
        onModelDownloadProgress: (callback: (p: ModelDownloadProgress) => void) => (() => void)
        start: (params: StartTranscriptionParams) => Promise<void>
        pause: () => Promise<void>
        resume: () => Promise<void>
        cancel: () => Promise<void>
        retry: (mediaId: string) => Promise<void>
        onProgress: (callback: (update: TranscriptionProgressUpdate) => void) => (() => void)
        alignScript: (scriptText: string, words: TranscriptWord[]) => Promise<ScriptAlignmentSegment[]>
        getCorrectionDictionary: () => Promise<CorrectionDictionaryEntry[]>
        addCorrectionEntry: (original: string, correction: string, category: CorrectionCategory, language: "km" | "en" | "mixed") => Promise<CorrectionDictionaryEntry>
        updateCorrectionEntry: (id: string, updates: CorrectionEntryUpdates) => Promise<CorrectionDictionaryEntry | null>
        removeCorrectionEntry: (id: string) => Promise<void>
        exportCorrectionDictionaryToFile: () => Promise<{
          canceled: boolean
          filePath?: string
        }>
        importCorrectionDictionaryFromFile: (mode: "merge" | "replace") => Promise<{
          canceled: boolean
          entries?: CorrectionDictionaryEntry[]
        }>
        importSrtFile: (options?: { multiple?: boolean }) => Promise<{
          canceled: boolean
          fileName?: string
          srtText?: string
          files?: { fileName: string; srtText: string }[]
        }>
        detectSpeakers: (request: DetectSpeakersRequest) => Promise<DetectSpeakersResult>
        cancelDetectSpeakers: (jobId: string) => Promise<boolean>
        onDetectSpeakersProgress: (callback: (progress: DetectSpeakersProgress) => void) => (() => void)
        onWorkerStatus: (callback: (p: ProvisionProgress) => void) => (() => void)
      }
      project: {
        getOrCreateStartup: () => Promise<ProjectFile>
        save: (project: ProjectFile) => Promise<string>
        list: () => Promise<ProjectSummary[]>
        listTrash: () => Promise<ProjectSummary[]>
        create: (name: string) => Promise<ProjectSummary>
        open: (id: string) => Promise<void>
        rename: (id: string, name: string) => Promise<void>
        trash: (id: string) => Promise<void>
        restore: (id: string) => Promise<void>
        deleteForever: (id: string) => Promise<void>
      }
      ai: {
        hasApiKey: () => Promise<boolean>
        setApiKey: (key: string) => Promise<void>
        clearApiKey: () => Promise<void>
        previewCloudRequest: (segments: TranscriptSegment[]) => Promise<CloudRequestPreview>
        generateSuggestions: (requestId: string, mediaId: string, segments: TranscriptSegment[], forceRegenerate: boolean) => Promise<IpcResult<GenerateSuggestionsResult>>
        cancelRequest: (requestId: string) => Promise<boolean>
        regenerateSuggestion: (requestId: string, mediaId: string, segment: TranscriptSegment) => Promise<IpcResult<AiSuggestion | null>>
        simplifySuggestion: (requestId: string, text: string) => Promise<IpcResult<string>>
        transformScript: (requestId: string, text: string, mode: ScriptTransformMode) => Promise<IpcResult<string>>
      }
      localAi: {
        getHealth: () => Promise<LocalAiHealth>
        listModels: () => Promise<LocalAiIpcResult<LocalModelInfo[]>>
        pullModel: (requestId: string, model: string) => Promise<void>
        retryPull: (requestId: string, model: string) => Promise<void>
        cancelPull: (requestId: string) => Promise<boolean>
        unloadModel: (model: string) => Promise<void>
        onPullProgress: (callback: (p: ModelPullProgress) => void) => (() => void)
        generateScenePlan: (requestId: string, mediaId: string, segments: TranscriptSegment[], mediaDurationSeconds: number, model: string, options?: ScenePlanGenerationOptions) => Promise<LocalAiIpcResult<GenerateScenePlanResult>>
        cancelGenerate: (requestId: string) => Promise<boolean>
      }
      story: {
        previewAnalysis: (segments: TranscriptSegment[]) => Promise<CloudRequestPreview>
        analyzeStory: (requestId: string, mediaId: string, segments: TranscriptSegment[], mediaDurationSeconds: number, creativity: number) => Promise<StoryIpcResult<GenerateNarrativeGraphResult>>
        cancelAnalysis: (requestId: string) => Promise<boolean>
      }
      export: {
        pickOutputDir: () => Promise<{
          canceled: boolean
          path?: string
        }>
        getCapabilities: () => Promise<ExportCapabilities>
        startExport: (requestId: string, sequence: ProjectSequence, mediaById: Record<string, {
          originalPath: string
        }>, aspectRatio: "16:9" | "9:16" | "1:1", options: ExportOptions, overlay?: import('@shared/videoOverlay').ExportOverlay) => Promise<ExportProgress>
        cancelExport: (requestId: string) => Promise<boolean>
        openOutput: (outputPath: string) => Promise<boolean>
        writeTextFile: (dir: string, name: string, extension: string, content: string) => Promise<{ ok: true; path: string } | { ok: false; error: string }>
        onProgress: (callback: (p: ExportProgress) => void) => (() => void)
      }
      windowControls: {
        minimize: () => Promise<void>
        maximizeToggle: () => Promise<void>
        close: () => Promise<void>
        isMaximized: () => Promise<boolean>
        setMode: (mode: 'home' | 'editor') => Promise<void>
        openRouterWindow: (box: import('@shared/window').RouterWindowBox | null, focus: boolean) => Promise<boolean>
        followRouterWindow: (dx: number, dy: number) => void
        dropRouterWindow: () => void
        stepRouterWindow: () => void
        prepareRouterWindow: (box: import('@shared/window').RouterWindowBox) => void
        discardRouterWindow: () => void
        closeRouterWindow: () => Promise<void>
        focusRouterWindow: () => Promise<boolean>
        onMaximizedChanged: (callback: (maximized: boolean) => void) => (() => void)
      }
      updater: {
        check: () => Promise<void>
        quitAndInstall: () => Promise<void>
        onStatus: (callback: (status: UpdaterStatus) => void) => (() => void)
      }
      narration: {
        detectSpeaker: (jobId: string, sourcePath: string, startTime: number, endTime: number) => Promise<DetectSpeakerResult>
        optimizeTake: (jobId: string, filePath: string, settings: NarrationOptimizationSettings) => Promise<{
          applied: boolean
        }>
      }
      dubbing: {
        /** AI Dubber's ORIGINAL "Generate Dubbing" placeholder step -- returns the
         * saved path of a new audio file (that subtitle's own original-audio
         * slice). Kept as an unused-by-default fallback for whenever VoxCPM2
         * isn't installed/validated -- see app/main/media/dubbingAudio.ts. */
        extractPlaceholderClip: (jobId: string, sourcePath: string, startTime: number, endTime: number) => Promise<string>
        /** Checks a VoxCPM2 portable install directory has every required
         * file/folder -- see app/main/media/voxcpmTts.ts's validateVoxCpmInstall. */
        validateInstall: (installDir: string) => Promise<ValidateVoxCpmInstallResult>
        detectInstalls: (knownPath?: string) => Promise<string[]>
        pickInstallFolder: () => Promise<string | null>
        /** AI Dubber's Add button: one dialog for video(s) and/or an .srt. */
        pickVideosAndSrt: () => Promise<{ videoPaths: string[]; srt: { fileName: string; srtText: string } | null; srts: { fileName: string; srtText: string }[] }>
        /** Echo/reverb score (0..1) of each line in the video's own audio -- inner-voice detection. */
        detectEchoLines: (args: { originalPath: string; lines: { id: string; startTime: number; endTime: number }[] }) => Promise<{ id: string; score: number }[]>
        /** Playable URL for a generated audio file (the voice test). */
        audioUrl: (filePath: string) => Promise<string | null>
        /** A voice's kept sound with the echo or the distance on it. */
        previewVoiceSpace: (request: VoiceSpacePreviewRequest) => Promise<{ ok: true; url: string } | { ok: false; error: string }>
        renderAudioEffect: (jobId: string, inputPath: string, start: number, end: number, filter: string) => Promise<{ ok: true; outputPath: string } | { ok: false; error: string }>
        detectBurnedSubtitles: (videoPath: string, lineMiddles: number[]) => Promise<{ x: number; y: number; w: number; h: number; score: number } | null>
        /** Series mode: folder picker, then one `<video name>.srt` per episode. */
        saveEpisodeSrts: (files: { fileName: string; srtText: string }[]) => Promise<{ folder: string; written: number } | null>
        /** Runs real VoxCPM2 generation over every voice group in `request`,
         * sequentially. Resolves once every group has been attempted per-line
         * results stream separately via `onGenerationProgress` as they complete
         * (see that channel's own doc comment in shared/dubbing.ts for why). */
        generateBatch: (request: DubbingGenerationRequest) => Promise<void>
        cancelGeneration: (batchId?: string) => Promise<boolean>
        analyzePerformance: (jobId: string, lines: AnalyzePerformanceLine[]) => Promise<AnalyzePerformanceResult>
        stitchAudio: (inputPaths: string[], gapSeconds: number, level?: boolean) => Promise<{
          ok: true
          outputPath: string
        } | {
          ok: false
          error: string
        }>
        refitClipAudio: (jobId: string, sourcePath: string, speed: number) => Promise<RefitClipAudioResult>
        prepareReferenceClip: (jobId: string, sourcePath: string, installDir?: string, level?: boolean) => Promise<PrepareReferenceClipResult>
        onGenerationProgress: (callback: (event: DubbingGenerationProgressEvent) => void) => (() => void)
        /** The Cast window's scan (shared/cast.ts). */
        scanCast: (request: import('@shared/cast').CastScanRequest) => Promise<{ ok: true; result: import('@shared/cast').CastScanResult } | { ok: false; error: string; canceled?: boolean }>
        cancelCast: (jobId: string) => Promise<boolean>
        detectGenders: (request: { jobId: string; lines: import('@shared/cast').CastScanLine[] }) => Promise<{ ok: true; genders: Record<string, { gender: import('@shared/transcription').SpeakerGender; confidence: number }> } | { ok: false; error: string }>
        onCastProgress: (callback: (progress: import('@shared/cast').CastScanProgress) => void) => (() => void)
      }
      kiri: {
        hasKey: () => Promise<boolean>
        setKey: (key: string) => Promise<void>
        clearKey: () => Promise<void>
        listVoices: () => Promise<import('@shared/kiriTts').KiriListResult>
        cloneVoice: (name: string, sourcePath?: string, options?: import('@shared/kiriTts').KiriCloneOptions) => Promise<import('@shared/kiriTts').KiriCloneResult>
        pickCloneSource: () => Promise<import('@shared/kiriTts').KiriCloneSource>
        voiceSample: (voice: string) => Promise<{ ok: true; url: string } | { ok: false; error: string }>
      }
      geminiChat: {
        list: () => Promise<import('@shared/geminiChat').GeminiChatAccount[]>
        add: (name: string) => Promise<import('@shared/geminiChat').GeminiChatAccount[]>
        rename: (id: string, name: string) => Promise<import('@shared/geminiChat').GeminiChatAccount[]>
        remove: (id: string) => Promise<import('@shared/geminiChat').GeminiChatAccount[]>
        open: (id: string) => Promise<import('@shared/geminiChat').GeminiChatAccount[]>
        openInBrowser: () => Promise<void>
        copyText: (text: string) => Promise<void>
        pasteText: () => Promise<string>
      }
      videoStoryNarration: {
        hasApiKey: () => Promise<boolean>
        setApiKey: (key: string) => Promise<number>
        clearApiKey: () => Promise<void>
        checkApiKeys: () => Promise<{ mask: string; state: 'ok' | 'refused' | 'unknown'; note: string }[]>
        routerStatus: () => Promise<import('@shared/geminiKeyPool').GeminiRouterSnapshot>
        testRouterKeys: () => Promise<import('@shared/geminiKeyPool').GeminiRouterSnapshot>
        analyze: (request: VideoStoryNarrationRequest) => Promise<VideoStoryNarrationIpcResult>
        buildOutline: (request: StoryOutlineRequest) => Promise<StoryOutlineIpcResult>
        writeScript: (request: StoryScriptRequest) => Promise<VideoStoryNarrationIpcResult>
        libraryGet: () => Promise<StoryLibrary>
        librarySave: (library: StoryLibrary) => Promise<StoryLibrary>
        regenerateScene: (request: RegenerateNarrationSceneRequest) => Promise<{ ok: true; data: VideoStoryNarrationScene } | { ok: false; error: string }>
        cancel: (jobId: string) => Promise<boolean>
        exportTxt: (scenes: VideoStoryNarrationScene[]) => Promise<string | null>
        exportSrt: (scenes: VideoStoryNarrationScene[]) => Promise<string | null>
        onProgress: (callback: (progress: VideoStoryNarrationProgress) => void) => (() => void)
      }
      aiAnimation: {
        generate: (request: AnimationRequest) => Promise<AnimationIpcResult>
        cancel: (jobId: string) => Promise<boolean>
        openFolder: (folder: string) => Promise<boolean>
        saveSrt: (srtPath: string) => Promise<string | null>
        onProgress: (callback: (progress: AnimationProgress) => void) => (() => void)
      }
      manga: {
        pickImages: () => Promise<string[]>
        thumbs: (paths: string[]) => Promise<string[]>
        saveThumbnail: (highlights: import('@shared/mangaRecap').MangaHighlight[], title: string) => Promise<import('@shared/mangaRecap').MangaThumbnailResult>
        episodes: (link: string) => Promise<import('@shared/mangaRecap').MangaEpisodesResult>
        getChapter: (jobId: string, pageUrl: string) => Promise<import('@shared/mangaRecap').MangaScenesResult>
        cutScenes: (jobId: string, paths: string[]) => Promise<import('@shared/mangaRecap').MangaScenesResult>
        backdrops: (jobId: string, paths: string[]) => Promise<string[]>
        generate: (request: import('@shared/mangaRecap').MangaRequest) => Promise<import('@shared/mangaRecap').MangaIpcResult>
        cancel: (jobId: string) => Promise<boolean>
        onProgress: (callback: (progress: import('@shared/mangaRecap').MangaProgress) => void) => (() => void)
      }
      aiEditing: {
        listProjects: () => Promise<import('@shared/aiEditing').AiEditResult<import('@shared/aiEditing').TrainingProjectSummary[]>>
        createProject: (name: string) => Promise<import('@shared/aiEditing').AiEditResult<import('@shared/aiEditing').TrainingProject>>
        getProject: (id: string) => Promise<import('@shared/aiEditing').AiEditResult<import('@shared/aiEditing').TrainingProject | null>>
        deleteProject: (id: string) => Promise<import('@shared/aiEditing').AiEditResult<true>>
        renameProject: (id: string, name: string) => Promise<import('@shared/aiEditing').AiEditResult<import('@shared/aiEditing').TrainingProject>>
        pickVideo: (title: string) => Promise<string | null>
        pickVideos: (title: string) => Promise<string[]>
        pickVideoFolder: (title: string) => Promise<string[]>
        addPair: (projectId: string, original: string, edited: string, options?: { name?: string; narrationAudioPath?: string; scriptPath?: string }) => Promise<import('@shared/aiEditing').AiEditResult<import('@shared/aiEditing').TrainingProject>>
        addPairs: (projectId: string, originals: string[], editeds: string[]) => Promise<import('@shared/aiEditing').AiEditResult<import('@shared/aiEditing').TrainingProject>>
        removePair: (projectId: string, pairId: string) => Promise<import('@shared/aiEditing').AiEditResult<import('@shared/aiEditing').TrainingProject>>
        analyzePair: (projectId: string, pairId: string) => Promise<import('@shared/aiEditing').AiEditResult<import('@shared/aiEditing').TrainingProject>>
        transcribeNarration: (projectId: string, pairId: string, modelId: string) => Promise<import('@shared/aiEditing').AiEditResult<import('@shared/aiEditing').TrainingProject>>
        autoEdit: (projectId: string, sourceVideoPath: string, narrationPath: string, modelId: string) => Promise<import('@shared/aiEditing').AiEditResult<import('@shared/autoEdit').AutoEditResult>>
        cancelAnalyze: (pairId: string) => Promise<boolean>
        onProgress: (callback: (progress: import('@shared/aiEditing').AiEditProgress) => void) => (() => void)
      }
      translation: {
        previewTranslation: (segments: TranscriptSegment[]) => Promise<CloudRequestPreview>
        translateSubtitles: (requestId: string, segments: TranscriptSegment[], targetLanguage: string) => Promise<TranslationIpcResult<TranslateSubtitlesResult>>
        cancelTranslation: (requestId: string) => Promise<boolean>
        /** The names-and-terms list for Translate, as typed. */
        getGlossary: () => Promise<string>
        /** Saves it; returns how many entries it holds. */
        setGlossary: (text: string) => Promise<number>
        /** The Khmer for English words left in Khmer lines (Gemini). */
        khmerTerms: (phrases: string[], examples: Array<{ phrase: string; lines: string[] }>) => Promise<TranslationIpcResult<Array<{ from: string; to: string }>>>
      }
      reframe: {
        analyze: (jobId: string, path: string) => Promise<ReframeAnalyzeResult>
        cancel: (jobId: string) => Promise<boolean>
        onProgress: (callback: (progress: ReframeProgress) => void) => (() => void)
      }
      vocalRemoval: {
        removeVocals: (jobId: string, sourcePath: string, installDir?: string, device?: VoxCpmDevice) => Promise<RemoveVocalsResult>
        removeVocalsAtLines: (jobId: string, sourcePath: string, ranges: SpeechRange[], installDir?: string, device?: VoxCpmDevice) => Promise<RemoveVocalsResult>
        cancel: (jobId: string) => Promise<boolean>
        onProgress: (callback: (progress: VocalRemovalProgress) => void) => (() => void)
      }
      license: {
        getStatus: () => Promise<LicenseStatus>
        activate: (key: string) => Promise<ActivateLicenseResult>
        deactivate: () => Promise<LicenseStatus>
        onStatusChanged: (callback: (status: LicenseStatus) => void) => (() => void)
      }
      reportCrash: (report: CrashReport) => Promise<void>
    }
  }
}
