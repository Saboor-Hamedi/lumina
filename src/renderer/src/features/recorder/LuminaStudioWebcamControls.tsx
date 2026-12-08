import React from 'react'
import {
  WEBCAM_LOOK_PRESETS,
  getCornerCoordinates,
  type WebcamBorderStyle,
  type WebcamCorner,
  type WebcamLookPreset,
  type WebcamOverlayConfig,
  type WebcamShape
} from './utils/webcamOverlay'

export interface LuminaStudioWebcamControlsProps {
  config: WebcamOverlayConfig
  wasBakedLive: boolean
  onPatch: (patch: Partial<WebcamOverlayConfig>) => void
}

const SHAPE_OPTIONS: readonly { id: WebcamShape; label: string }[] = [
  { id: 'circle', label: 'Circle' },
  { id: 'rounded', label: 'Square' },
  { id: 'cinema', label: '16:9' },
  { id: 'fullscreen', label: 'Full' }
]

const CORNER_OPTIONS: readonly { id: WebcamCorner; label: string }[] = [
  { id: 'top-left', label: 'TL' },
  { id: 'top-right', label: 'TR' },
  { id: 'bottom-left', label: 'BL' },
  { id: 'bottom-right', label: 'BR' }
]

const BORDER_OPTIONS: readonly { id: WebcamBorderStyle; label: string }[] = [
  { id: 'glass', label: 'Glass' },
  { id: 'accent', label: 'Accent' },
  { id: 'minimal', label: 'Thin' },
  { id: 'none', label: 'None' }
]

export const LuminaStudioWebcamControls: React.FC<LuminaStudioWebcamControlsProps> = ({
  config,
  wasBakedLive,
  onPatch
}) => {
  return (
    <div className="lumina-shorts-section">
      <div className="lumina-shorts-label-row">
        <span className="lumina-shorts-label">Webcam Overlay</span>
        <button
          type="button"
          className={`lumina-shorts-preset-pill${config.enabled ? ' is-active' : ''}`}
          style={{ flex: 'none', padding: '0 10px', height: 22 }}
          onClick={() => onPatch({ enabled: !config.enabled })}
          aria-pressed={config.enabled}
        >
          {config.enabled ? 'On' : 'Off'}
        </button>
      </div>

      {wasBakedLive && !config.enabled && (
        <span className="lumina-shorts-micro-hint">
          Already recorded live on screen · Enable to override in Studio
        </span>
      )}

      {config.enabled && (
        <>
          <div
            className="lumina-shorts-preset-row"
            role="group"
            aria-label="Webcam shape"
            style={{ marginTop: 4 }}
          >
            {SHAPE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`lumina-shorts-preset-pill${config.shape === opt.id ? ' is-active' : ''}`}
                onClick={() => onPatch({ shape: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {config.shape !== 'fullscreen' && (
            <>
              <div className="lumina-shorts-label-row" style={{ marginTop: 6 }}>
                <span className="lumina-shorts-micro-hint">Size</span>
                <input
                  type="range"
                  min={0.12}
                  max={0.44}
                  step={0.01}
                  value={config.size}
                  onChange={(e) => onPatch({ size: parseFloat(e.target.value) })}
                  aria-label="Webcam size"
                  style={{ width: 112 }}
                />
                <span className="lumina-shorts-micro-hint">{Math.round(config.size * 100)}%</span>
              </div>

              <div
                className="lumina-shorts-preset-row"
                role="group"
                aria-label="Webcam corner"
                style={{ marginTop: 6 }}
              >
                {CORNER_OPTIONS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="lumina-shorts-preset-pill"
                    onClick={() => onPatch(getCornerCoordinates(c.id))}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div
                className="lumina-shorts-preset-row"
                role="group"
                aria-label="Webcam border style"
                style={{ marginTop: 6 }}
              >
                {BORDER_OPTIONS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`lumina-shorts-preset-pill${config.borderStyle === b.id ? ' is-active' : ''}`}
                    onClick={() => onPatch({ borderStyle: b.id })}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <div
            className="lumina-shorts-preset-row"
            role="group"
            aria-label="Webcam lighting preset"
            style={{ marginTop: 6 }}
          >
            {(['natural', 'low-light', 'studio-warm', 'cinema'] as readonly WebcamLookPreset[]).map(
              (preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`lumina-shorts-preset-pill${config.lookPreset === preset ? ' is-active' : ''}`}
                  onClick={() => {
                    const p = WEBCAM_LOOK_PRESETS[preset]
                    onPatch({
                      lookPreset: preset,
                      brightness: p.brightness,
                      contrast: p.contrast,
                      saturation: p.saturation
                    })
                  }}
                >
                  {WEBCAM_LOOK_PRESETS[preset].label}
                </button>
              )
            )}
          </div>

          <div className="lumina-shorts-label-row" style={{ marginTop: 6 }}>
            <span className="lumina-shorts-micro-hint">Light</span>
            <input
              type="range"
              min={0.85}
              max={1.7}
              step={0.05}
              value={config.brightness}
              onChange={(e) => onPatch({ brightness: parseFloat(e.target.value) })}
              aria-label="Webcam brightness"
              style={{ width: 112 }}
            />
            <span className="lumina-shorts-micro-hint">{Math.round(config.brightness * 100)}%</span>
          </div>

          <div className="lumina-shorts-preset-row cols-3" style={{ marginTop: 6 }}>
            <button
              type="button"
              className={`lumina-shorts-preset-pill${config.autoShrinkOnZoom ? ' is-active' : ''}`}
              onClick={() => onPatch({ autoShrinkOnZoom: !config.autoShrinkOnZoom })}
              title="Automatically shrink webcam during camera zoom-ins"
            >
              Auto-Shrink
            </button>
            <button
              type="button"
              className={`lumina-shorts-preset-pill${config.mirror ? ' is-active' : ''}`}
              onClick={() => onPatch({ mirror: !config.mirror })}
            >
              Mirror
            </button>
            <button
              type="button"
              className={`lumina-shorts-preset-pill${config.shadow ? ' is-active' : ''}`}
              onClick={() => onPatch({ shadow: !config.shadow })}
            >
              Shadow
            </button>
          </div>
        </>
      )}
    </div>
  )
}
