import React, { useRef, useState } from 'react'
import {
  Music,
  Plus,
  Repeat,
  Scissors,
  Sparkles,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { formatDuration } from './utils/recorderTypes'
import {
  createMusicTrackConfig,
  getMusicSliceDuration,
  probeAudioDuration,
  type MusicTrackConfig
} from './utils/audioMixer'

export interface LuminaMusicControlsProps {
  track: MusicTrackConfig | null
  videoClipSec: number
  onChange: (next: MusicTrackConfig | null) => void
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

export const LuminaMusicControls: React.FC<LuminaMusicControlsProps> = ({
  track,
  videoClipSec,
  onChange
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const trimTrackRef = useRef<HTMLDivElement | null>(null)
  const dragModeRef = useRef<'start' | 'end' | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)

  const loadAudioFile = async (file: File) => {
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|m4a|ogg|aac|flac|webm)$/i.test(file.name)) {
      return
    }
    if (track?.url?.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(track.url)
      } catch {
        // Ignore revoke errors
      }
    }
    const url = URL.createObjectURL(file)
    const durationSec = await probeAudioDuration(url)
    const next = createMusicTrackConfig(url, file.name, durationSec, videoClipSec)
    onChange(next)
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    void loadAudioFile(file)
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void loadAudioFile(file)
  }

  const handleRemove = () => {
    if (track?.url?.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(track.url)
      } catch {
        // Ignore revoke errors
      }
    }
    onChange(null)
  }

  const applyTrimDrag = (clientX: number) => {
    const mode = dragModeRef.current
    const el = trimTrackRef.current
    if (!mode || !el || !track || track.durationSec <= 0) return
    const rect = el.getBoundingClientRect()
    const pct = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1)
    const sec = pct * track.durationSec
    const minSlice = Math.min(0.5, track.durationSec)
    if (mode === 'start') {
      onChange({ ...track, startSec: clamp(sec, 0, Math.max(0, track.endSec - minSlice)) })
    } else {
      onChange({ ...track, endSec: clamp(sec, Math.min(track.durationSec, track.startSec + minSlice), track.durationSec) })
    }
  }

  const handleFitVideo = () => {
    if (!track) return
    const targetLen = Math.max(0.5, Math.min(videoClipSec, track.durationSec - track.startSec))
    onChange({
      ...track,
      endSec: clamp(track.startSec + targetLen, track.startSec + 0.5, track.durationSec),
      loop: track.durationSec < videoClipSec - 0.5
    })
  }

  if (!track) {
    return (
      <div
        className={`lumina-music-empty${isDragOver ? ' is-drag-over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setIsDragOver(true)
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
          onChange={handleFileChange}
          style={{ display: 'none' }}
          aria-hidden="true"
        />
        <button
          type="button"
          className="lumina-music-add-btn"
          onClick={() => fileInputRef.current?.click()}
          data-lumina-tooltip="Add background music or sound effect (MP3, WAV, M4A, OGG)"
          aria-label="Add music or sound"
        >
          <Plus size={12} />
          <Music size={12} />
          <span>Add music or sound</span>
        </button>
      </div>
    )
  }

  const sliceSec = getMusicSliceDuration(track)
  const isShortForVideo = sliceSec < videoClipSec - 0.5
  const startPct = track.durationSec > 0 ? (track.startSec / track.durationSec) * 100 : 0
  const endPct = track.durationSec > 0 ? (track.endSec / track.durationSec) * 100 : 100
  const hasFades = track.fadeInSec > 0.05 || track.fadeOutSec > 0.05
  const maxOffset = Math.max(0, Math.floor(videoClipSec - 0.5))

  return (
    <div
      className={`lumina-music-box${isDragOver ? ' is-drag-over' : ''}`}
      data-testid="lumina-music-controls"
      onDragOver={(e) => {
        e.preventDefault()
        setIsDragOver(true)
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
        onChange={handleFileChange}
        style={{ display: 'none' }}
        aria-hidden="true"
      />

      <div className="lumina-music-head">
        <button
          type="button"
          className="lumina-music-file-btn"
          onClick={() => fileInputRef.current?.click()}
          data-lumina-tooltip="Click to replace music track"
        >
          <Music size={12} />
          <span className="lumina-music-name">{track.name}</span>
        </button>
        <div className="lumina-music-head-right">
          <span className="lumina-music-badge">
            {isShortForVideo && track.loop ? 'Auto-Loop' : formatDuration(sliceSec * 1000)}
          </span>
          <button
            type="button"
            className="lumina-recorder-icon-btn"
            style={{ width: 20, height: 20 }}
            onClick={handleRemove}
            aria-label="Remove music track"
            data-lumina-tooltip="Remove music"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {/* Sound Cut / Trim Scrubber */}
      <div className="lumina-music-trim-row">
        <div className="lumina-shorts-label-row">
          <span className="lumina-shorts-micro-hint">
            <Scissors size={9} style={{ marginRight: 4, verticalAlign: -1 }} />
            Cut · {formatDuration(track.startSec * 1000)} – {formatDuration(track.endSec * 1000)}
          </span>
          <button
            type="button"
            className="lumina-shorts-snap-btn"
            onClick={handleFitVideo}
            data-lumina-tooltip="Trim audio slice to match video length"
          >
            Fit Video
          </button>
        </div>
        <div
          ref={trimTrackRef}
          className="lumina-music-trim-track"
          onPointerMove={(e) => applyTrimDrag(e.clientX)}
          onPointerUp={() => {
            dragModeRef.current = null
          }}
          onPointerCancel={() => {
            dragModeRef.current = null
          }}
        >
          <div
            className="lumina-music-trim-range"
            style={{ left: `${startPct}%`, width: `${Math.max(3, endPct - startPct)}%` }}
          />
          <button
            type="button"
            className="lumina-shorts-trim-handle"
            style={{ left: `${startPct}%` }}
            aria-label="Cut music start"
            onPointerDown={(e) => {
              e.stopPropagation()
              e.currentTarget.setPointerCapture(e.pointerId)
              dragModeRef.current = 'start'
            }}
          />
          <button
            type="button"
            className="lumina-shorts-trim-handle"
            style={{ left: `${endPct}%` }}
            aria-label="Cut music end"
            onPointerDown={(e) => {
              e.stopPropagation()
              e.currentTarget.setPointerCapture(e.pointerId)
              dragModeRef.current = 'end'
            }}
          />
        </div>
      </div>

      {/* Music Volume & Smart Toggles */}
      <div className="lumina-music-controls-row">
        <button
          type="button"
          className="lumina-recorder-icon-btn"
          style={{ width: 22, height: 22 }}
          onClick={() => onChange({ ...track, isMuted: !track.isMuted })}
          aria-label={track.isMuted ? 'Unmute music' : 'Mute music'}
          data-lumina-tooltip={track.isMuted ? 'Unmute music' : 'Mute music'}
        >
          {track.isMuted || track.volumePct === 0 ? <VolumeX size={12} /> : <Volume2 size={12} />}
        </button>
        <input
          type="range"
          min={0}
          max={150}
          step={5}
          value={track.isMuted ? 0 : track.volumePct}
          onChange={(e) => {
            const next = parseInt(e.target.value, 10)
            onChange({ ...track, volumePct: next, isMuted: next === 0 })
          }}
          aria-label="Music volume"
          className="lumina-music-slider"
        />
        <span className="lumina-review-vol-pct">{track.isMuted ? '0%' : `${track.volumePct}%`}</span>
      </div>

      <div className="lumina-music-chips">
        <button
          type="button"
          className={`lumina-shorts-audio-pill${track.loop ? ' is-active' : ''}`}
          onClick={() => onChange({ ...track, loop: !track.loop })}
          aria-pressed={track.loop}
          data-lumina-tooltip="Repeat short sounds automatically across the full video"
        >
          <Repeat size={10} />
          <span>Loop</span>
        </button>

        <button
          type="button"
          className={`lumina-shorts-audio-pill${hasFades ? ' is-active' : ''}`}
          onClick={() =>
            onChange({
              ...track,
              fadeInSec: hasFades ? 0 : 1.2,
              fadeOutSec: hasFades ? 0 : 1.8
            })
          }
          aria-pressed={hasFades}
          data-lumina-tooltip="Smooth fade-in and fade-out"
        >
          <span>Fade</span>
        </button>

        <button
          type="button"
          className={`lumina-shorts-audio-pill${track.duckUnderVoice ? ' is-active' : ''}`}
          onClick={() => onChange({ ...track, duckUnderVoice: !track.duckUnderVoice })}
          aria-pressed={track.duckUnderVoice}
          data-lumina-tooltip="Softly lower music volume under voice clarity"
        >
          <Sparkles size={10} />
          <span>Duck</span>
        </button>

        {maxOffset > 0 && (
          <label
            className="lumina-music-offset"
            data-lumina-tooltip="Delay when music starts in the video"
          >
            <span>At {formatDuration(track.videoOffsetSec * 1000)}</span>
            <input
              type="range"
              min={0}
              max={maxOffset}
              step={1}
              value={Math.min(track.videoOffsetSec, maxOffset)}
              onChange={(e) => onChange({ ...track, videoOffsetSec: parseInt(e.target.value, 10) })}
              aria-label="Music start offset"
            />
          </label>
        )}
      </div>
    </div>
  )
}
