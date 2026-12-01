import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Ban, Check, RotateCcw, Trash2, Upload } from 'lucide-react'
import { useSettingsStore } from '../../core/store/SettingStore'
import { LuminaSlider } from '../../components/atoms/LuminaSlider'
import { APP_BACKDROP_STUDIO_EVENT } from './AppBackdrop'
import {
  APP_BACKDROP_PRESETS,
  BACKDROP_LIMITS,
  DEFAULT_APP_BACKDROP_SETTINGS,
  compressBackdropImageFile,
  normalizeBackdropSettings,
  type AppBackdropSettings
} from './utils/backdropConfig'
import './css/backdrop.css'

export interface BackdropControlsProps {
  /** Compact layout for the ActivityBar popover; full layout for Settings. */
  compact?: boolean
  /** When true, picking a preset does not force-enable permanent app backdrop if currently off. */
  preserveEnabledState?: boolean
}

type SliderField = 'padding' | 'borderRadius' | 'blur' | 'dim'

interface SliderDraft {
  padding: number
  borderRadius: number
  blur: number
  dim: number
}

function applyBackdropCssVar(field: SliderField, value: number): void {
  if (typeof document === 'undefined') return
  const stage = document.querySelector('.lumina-backdrop-stage') as HTMLElement | null
  if (!stage) return
  if (field === 'padding') {
    stage.style.setProperty('--lumina-backdrop-padding', `${value}px`)
  } else if (field === 'borderRadius') {
    stage.style.setProperty('--lumina-backdrop-radius', `${value}px`)
  } else if (field === 'blur') {
    stage.style.setProperty('--lumina-backdrop-blur', `${value}px`)
    const img = stage.querySelector('.lumina-backdrop-bg-img') as HTMLElement | null
    if (img) {
      img.style.filter = value > 0 ? `blur(${value}px)` : ''
    }
  } else if (field === 'dim') {
    stage.style.setProperty('--lumina-backdrop-dim', String(value / 100))
  }
}

export const BackdropControls: React.FC<BackdropControlsProps> = ({
  compact = false,
  preserveEnabledState = false
}) => {
  const rawBackdrop = useSettingsStore((state) => state.settings?.appBackdrop)
  const updateSetting = useSettingsStore((state) => state.updateSetting)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const config = normalizeBackdropSettings(rawBackdrop)

  const [draft, setDraft] = useState<SliderDraft>({
    padding: config.padding,
    borderRadius: config.borderRadius,
    blur: config.blur,
    dim: config.dim
  })
  const draftRef = useRef<SliderDraft>(draft)
  draftRef.current = draft

  useEffect(() => {
    setDraft({
      padding: config.padding,
      borderRadius: config.borderRadius,
      blur: config.blur,
      dim: config.dim
    })
  }, [config.padding, config.borderRadius, config.blur, config.dim])

  useEffect(() => {
    return () => {
      if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current)
      }
      if (commitTimerRef.current !== null) {
        clearTimeout(commitTimerRef.current)
      }
    }
  }, [])

  const patchConfig = useCallback(
    (patch: Partial<AppBackdropSettings>) => {
      const latest = normalizeBackdropSettings(useSettingsStore.getState().settings?.appBackdrop)
      updateSetting('appBackdrop', { ...latest, ...patch })
    },
    [updateSetting]
  )

  const commitDraft = useCallback(() => {
    if (commitTimerRef.current !== null) {
      clearTimeout(commitTimerRef.current)
      commitTimerRef.current = null
    }
    patchConfig({ ...draftRef.current })
  }, [patchConfig])

  const handleSliderInput = useCallback(
    (field: SliderField, nextValue: number) => {
      if (!Number.isFinite(nextValue)) return
      setDraft((prev) => {
        const updated = { ...prev, [field]: nextValue }
        draftRef.current = updated
        return updated
      })

      // Apply live CSS var on the stage directly in RAF so dragging never triggers store/IPC jank
      if (typeof requestAnimationFrame === 'function') {
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null
          applyBackdropCssVar(field, nextValue)
        })
      } else {
        applyBackdropCssVar(field, nextValue)
      }

      // Debounced fallback commit (covers keyboard arrows & programmatic changes)
      if (commitTimerRef.current !== null) clearTimeout(commitTimerRef.current)
      commitTimerRef.current = setTimeout(() => {
        commitTimerRef.current = null
        patchConfig({ ...draftRef.current })
      }, 160)
    },
    [patchConfig]
  )

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const dataUrl = await compressBackdropImageFile(file)
      patchConfig({
        ...(preserveEnabledState ? {} : { enabled: true }),
        customImage: dataUrl
      })
    } catch {
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: { message: 'Could not load backdrop image.', type: 'error' }
        })
      )
    }
  }

  return (
    <div className={`backdrop-settings-controls${compact ? ' is-compact' : ''}`}>
      <div>
        {!compact && (
          <div className="row-label" style={{ marginBottom: '8px', fontSize: '12px' }}>
            Wallpaper Preset ({APP_BACKDROP_PRESETS.length})
          </div>
        )}
        <div
          className={`backdrop-preset-grid${compact ? ' is-compact' : ''}`}
          role="radiogroup"
          aria-label="App backdrop presets"
        >
          <button
            type="button"
            className={`backdrop-preset-tile backdrop-none-tile${!config.enabled ? ' is-selected' : ''}`}
            onClick={() => {
              if (commitTimerRef.current !== null) {
                clearTimeout(commitTimerRef.current)
                commitTimerRef.current = null
              }
              window.dispatchEvent(
                new CustomEvent(APP_BACKDROP_STUDIO_EVENT, { detail: { mode: null } })
              )
              patchConfig({ enabled: false })
            }}
            title="None (Solid App)"
            aria-label="None"
            aria-checked={!config.enabled}
            role="radio"
          >
            <Ban size={15} />
          </button>

          {APP_BACKDROP_PRESETS.map((preset) => {
            const isSelected =
              config.enabled && !config.customImage && config.presetId === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                className={`backdrop-preset-tile${isSelected ? ' is-selected' : ''}`}
                onClick={() =>
                  patchConfig({
                    ...(preserveEnabledState ? {} : { enabled: true }),
                    presetId: preset.id,
                    customImage: null
                  })
                }
                title={preset.label}
                aria-label={preset.label}
                aria-checked={isSelected}
                role="radio"
              >
                <img src={preset.value} alt={preset.label} />
                {isSelected && (
                  <span className="backdrop-preset-check" aria-hidden="true">
                    <Check size={10} strokeWidth={3} />
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <div className="backdrop-upload-row">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        <button
          type="button"
          className="backdrop-action-btn"
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload size={12} />
          <span>{config.customImage ? 'Change Image' : 'Custom Image'}</span>
        </button>

        {config.customImage && (
          <button
            type="button"
            className="backdrop-action-btn is-danger"
            onClick={() => patchConfig({ customImage: null })}
          >
            <Trash2 size={12} />
            <span>Remove</span>
          </button>
        )}

        <button
          type="button"
          className="backdrop-action-btn"
          onClick={() =>
            updateSetting('appBackdrop', {
              ...DEFAULT_APP_BACKDROP_SETTINGS,
              enabled: preserveEnabledState ? config.enabled : true
            })
          }
        >
          <RotateCcw size={12} />
          <span>Reset</span>
        </button>
      </div>

      {compact ? (
        <div className="backdrop-compact-sliders">
          <label className="backdrop-compact-slider-row">
            <span>Padding</span>
            <LuminaSlider
              min={BACKDROP_LIMITS.padding.min}
              max={BACKDROP_LIMITS.padding.max}
              step={BACKDROP_LIMITS.padding.step}
              value={draft.padding}
              onChange={(e) => handleSliderInput('padding', parseInt(e.target.value, 10))}
              onPointerUp={commitDraft}
              onMouseUp={commitDraft}
              onBlur={commitDraft}
              aria-label="Frame padding"
            />
            <span className="backdrop-compact-slider-val">{draft.padding}px</span>
          </label>

          <label className="backdrop-compact-slider-row">
            <span>Radius</span>
            <LuminaSlider
              min={BACKDROP_LIMITS.borderRadius.min}
              max={BACKDROP_LIMITS.borderRadius.max}
              step={BACKDROP_LIMITS.borderRadius.step}
              value={draft.borderRadius}
              onChange={(e) => handleSliderInput('borderRadius', parseInt(e.target.value, 10))}
              onPointerUp={commitDraft}
              onMouseUp={commitDraft}
              onBlur={commitDraft}
              aria-label="Corner radius"
            />
            <span className="backdrop-compact-slider-val">{draft.borderRadius}px</span>
          </label>

          <label className="backdrop-compact-slider-row">
            <span>Blur</span>
            <LuminaSlider
              min={BACKDROP_LIMITS.blur.min}
              max={BACKDROP_LIMITS.blur.max}
              step={BACKDROP_LIMITS.blur.step}
              value={draft.blur}
              onChange={(e) => handleSliderInput('blur', parseInt(e.target.value, 10))}
              onPointerUp={commitDraft}
              onMouseUp={commitDraft}
              onBlur={commitDraft}
              aria-label="Wallpaper blur"
            />
            <span className="backdrop-compact-slider-val">{draft.blur}px</span>
          </label>

          <label className="backdrop-compact-slider-row">
            <span>Dim</span>
            <LuminaSlider
              min={BACKDROP_LIMITS.dim.min}
              max={BACKDROP_LIMITS.dim.max}
              step={BACKDROP_LIMITS.dim.step}
              value={draft.dim}
              onChange={(e) => handleSliderInput('dim', parseInt(e.target.value, 10))}
              onPointerUp={commitDraft}
              onMouseUp={commitDraft}
              onBlur={commitDraft}
              aria-label="Wallpaper dim"
            />
            <span className="backdrop-compact-slider-val">{draft.dim}%</span>
          </label>
        </div>
      ) : (
        <>
          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">Frame Padding</div>
              <div className="row-hint">Outer wallpaper margin around the Lumina window.</div>
            </div>
            <div className="range-wrap">
              <LuminaSlider
                min={BACKDROP_LIMITS.padding.min}
                max={BACKDROP_LIMITS.padding.max}
                step={BACKDROP_LIMITS.padding.step}
                value={draft.padding}
                onChange={(e) => handleSliderInput('padding', parseInt(e.target.value, 10))}
                onPointerUp={commitDraft}
                onMouseUp={commitDraft}
                onBlur={commitDraft}
                aria-label="Frame padding"
              />
              <span>{draft.padding}px</span>
            </div>
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">Corner Radius</div>
              <div className="row-hint">Roundness of the floating app frame.</div>
            </div>
            <div className="range-wrap">
              <LuminaSlider
                min={BACKDROP_LIMITS.borderRadius.min}
                max={BACKDROP_LIMITS.borderRadius.max}
                step={BACKDROP_LIMITS.borderRadius.step}
                value={draft.borderRadius}
                onChange={(e) => handleSliderInput('borderRadius', parseInt(e.target.value, 10))}
                onPointerUp={commitDraft}
                onMouseUp={commitDraft}
                onBlur={commitDraft}
                aria-label="Corner radius"
              />
              <span>{draft.borderRadius}px</span>
            </div>
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">Wallpaper Blur</div>
              <div className="row-hint">Soften the outer wallpaper behind the frame.</div>
            </div>
            <div className="range-wrap">
              <LuminaSlider
                min={BACKDROP_LIMITS.blur.min}
                max={BACKDROP_LIMITS.blur.max}
                step={BACKDROP_LIMITS.blur.step}
                value={draft.blur}
                onChange={(e) => handleSliderInput('blur', parseInt(e.target.value, 10))}
                onPointerUp={commitDraft}
                onMouseUp={commitDraft}
                onBlur={commitDraft}
                aria-label="Wallpaper blur"
              />
              <span>{draft.blur}px</span>
            </div>
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">Wallpaper Dim</div>
              <div className="row-hint">Darken bright wallpapers to keep focus on your workspace.</div>
            </div>
            <div className="range-wrap">
              <LuminaSlider
                min={BACKDROP_LIMITS.dim.min}
                max={BACKDROP_LIMITS.dim.max}
                step={BACKDROP_LIMITS.dim.step}
                value={draft.dim}
                onChange={(e) => handleSliderInput('dim', parseInt(e.target.value, 10))}
                onPointerUp={commitDraft}
                onMouseUp={commitDraft}
                onBlur={commitDraft}
                aria-label="Wallpaper dim"
              />
              <span>{draft.dim}%</span>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default React.memo(BackdropControls)
