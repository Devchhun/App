import { useCallback, useEffect, useRef, useState } from 'react'
import { kiriVoiceOf } from '@shared/kiriTts'
import { ECHO_TAILS, FAR_DISTANCES, INNER_VOICE_ECHOES, WHISPER_STYLES, type EchoTail, type FarDistance, type InnerVoiceEcho, type WhisperStyle } from '@shared/innerVoice'
import { findSavedVoice, loadSavedVoices } from './savedVoices'
import { getVoxCpmSettingsStorageKey, parseStoredVoxCpmSettings, serializeVoxCpmSettings, type VoxCpmSettings } from './voxcpmSettings'

type VoiceSpace = Pick<VoxCpmSettings, 'echoStyle' | 'echoLevel' | 'echoTail' | 'farDistance' | 'whisperStyle'>

/** Told to every place showing the settings (the Options of the voice panel
 * stay mounted behind Detect Gender). */
const CHANGED_EVENT = 'cae-voice-space-changed'

function readSettings(): VoxCpmSettings {
  return parseStoredVoxCpmSettings(typeof localStorage === 'undefined' ? null : localStorage.getItem(getVoxCpmSettingsStorageKey()))
}

/** How a thought echoes and how far away a far voice is -- used by the next
 * Generate, for the lines it makes. */
export function useVoiceSpace(): { space: VoiceSpace; setSpace: (patch: Partial<VoiceSpace>) => void } {
  const [space, setSpaceState] = useState<VoiceSpace>(readSettings)
  useEffect(() => {
    const onChanged = (): void => setSpaceState(readSettings())
    window.addEventListener(CHANGED_EVENT, onChanged)
    return () => window.removeEventListener(CHANGED_EVENT, onChanged)
  }, [])
  const setSpace = useCallback((patch: Partial<VoiceSpace>) => {
    setSpaceState((prev) => ({ ...prev, ...patch }))
    try {
      localStorage.setItem(getVoxCpmSettingsStorageKey(), serializeVoxCpmSettings({ ...readSettings(), ...patch }))
      window.dispatchEvent(new Event(CHANGED_EVENT))
    } catch {
      // Storage unavailable -- the choice still shows for this session.
    }
  }, [])
  return { space, setSpace }
}

/** A voice's kept sound: a KiriTTS sample or a recording. */
function soundOf(voiceId: string): { kiriVoice?: string; path?: string } | null {
  const kiriVoice = kiriVoiceOf(voiceId)
  if (kiriVoice) return { kiriVoice }
  const path = findSavedVoice(loadSavedVoices(), voiceId)?.referenceAudioPath
  return path ? { path } : null
}

/** The Echo and distance settings. With voices given (Detect Gender: the
 * line's own first), the first that has a kept sound can be heard with them
 * on -- no line is generated. */
export function VoiceSpaceSettings({ voiceIds, onListen }: { voiceIds?: string[]; onListen?: () => void }): JSX.Element {
  const { space, setSpace } = useVoiceSpace()
  const [playing, setPlaying] = useState<'echo' | 'far' | 'whisper' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  /** Bumped by every listen and stop: an answer to an older one is dropped. */
  const tokenRef = useRef(0)
  const voiceId = voiceIds?.find((id) => soundOf(id) !== null)

  const stop = useCallback(() => {
    tokenRef.current++
    audioRef.current?.pause()
    setPlaying(null)
  }, [])
  // The line moved on: its voice is not the one being heard any more.
  useEffect(() => {
    stop()
    setError(null)
  }, [voiceId, stop])
  useEffect(() => () => {
    tokenRef.current++
    audioRef.current?.pause()
  }, [])

  const sound = voiceId ? soundOf(voiceId) : null
  const canListen = sound !== null

  const listen = async (what: 'echo' | 'far' | 'whisper'): Promise<void> => {
    if (playing === what) {
      stop()
      return
    }
    onListen?.()
    const token = ++tokenRef.current
    audioRef.current?.pause()
    setError(null)
    setPlaying(what)
    try {
      const result = await window.api.dubbing.previewVoiceSpace({
        ...sound,
        ...(what === 'echo' ? { echo: { style: space.echoStyle, level: space.echoLevel, tail: space.echoTail } } : what === 'far' ? { far: space.farDistance } : { whisper: space.whisperStyle })
      })
      if (tokenRef.current !== token) return
      if (!result.ok) throw new Error(result.error)
      const audio = new Audio(result.url)
      audioRef.current = audio
      audio.onended = () => {
        if (tokenRef.current === token) setPlaying(null)
      }
      await audio.play()
    } catch (err) {
      if (tokenRef.current !== token) return
      setPlaying(null)
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="voice-space">
      <label className="voice-space-row" title={INNER_VOICE_ECHOES.find((style) => style.id === space.echoStyle)?.hint}>
        <span>Echo style</span>
        <select value={space.echoStyle} onChange={(e) => setSpace({ echoStyle: e.target.value as InnerVoiceEcho })}>
          {INNER_VOICE_ECHOES.map((style) => (
            <option key={style.id} value={style.id} title={style.hint}>
              {style.label}
            </option>
          ))}
        </select>
      </label>
      <label className="voice-space-row" title="How loud the echo is under the voice. 50% is the usual amount; the voice itself stays as loud.">
        <span>Echo amount</span>
        <input type="range" min={0} max={100} step={5} value={space.echoLevel} onChange={(e) => setSpace({ echoLevel: Number(e.target.value) })} />
        <output>{space.echoLevel}%</output>
      </label>
      <label className="voice-space-row" title="How long the echo sounds on after the words (Cinema, Hall and Dream). Long makes each such line a little longer.">
        <span>Echo length</span>
        <select value={space.echoTail} onChange={(e) => setSpace({ echoTail: e.target.value as EchoTail })}>
          {ECHO_TAILS.map((tail) => (
            <option key={tail.id} value={tail.id}>
              {tail.label}
            </option>
          ))}
        </select>
      </label>
      <label className="voice-space-row" title={FAR_DISTANCES.find((distance) => distance.id === space.farDistance)?.hint}>
        <span>Far distance</span>
        <select value={space.farDistance} onChange={(e) => setSpace({ farDistance: e.target.value as FarDistance })}>
          {FAR_DISTANCES.map((distance) => (
            <option key={distance.id} value={distance.id} title={distance.hint}>
              {distance.label}
            </option>
          ))}
        </select>
      </label>
      <label className="voice-space-row" title={WHISPER_STYLES.find((style) => style.id === space.whisperStyle)?.hint}>
        <span>Whisper</span>
        <select value={space.whisperStyle} onChange={(e) => setSpace({ whisperStyle: e.target.value as WhisperStyle })}>
          {WHISPER_STYLES.map((style) => (
            <option key={style.id} value={style.id} title={style.hint}>
              {style.label}
            </option>
          ))}
        </select>
      </label>
      {voiceIds !== undefined && (
        <div className="voice-space-listen">
          <button disabled={!canListen} title={canListen ? undefined : 'Listening needs a KiriTTS or saved voice'} onClick={() => void listen('echo')}>
            {playing === 'echo' ? '■ Stop' : '▶ Listen: Echo'}
          </button>
          <button disabled={!canListen} title={canListen ? undefined : 'Listening needs a KiriTTS or saved voice'} onClick={() => void listen('far')}>
            {playing === 'far' ? '■ Stop' : '▶ Listen: Far'}
          </button>
          <button disabled={!canListen} title={canListen ? undefined : 'Listening needs a KiriTTS or saved voice'} onClick={() => void listen('whisper')}>
            {playing === 'whisper' ? '■ Stop' : '▶ Listen: Whisper'}
          </button>
        </div>
      )}
      {error && <div className="voice-space-error">{error}</div>}
    </div>
  )
}
