import React from 'react'
import './LuminaSlider.css'

export interface LuminaSliderProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  min: number | string
  max: number | string
  value: number | string
  orientation?: 'horizontal' | 'vertical'
  /** Optional custom CSS background for the track (e.g., hue spectrum). */
  trackBackground?: string
}

export const LuminaSlider: React.FC<LuminaSliderProps> = ({
  min,
  max,
  value,
  orientation = 'horizontal',
  className = '',
  style,
  trackBackground,
  disabled,
  ...rest
}) => {
  const numMin = Number(min)
  const numMax = Number(max)
  const numVal = Number(value)
  const span = numMax - numMin
  const pct =
    Number.isFinite(span) && span > 0 && Number.isFinite(numVal)
      ? Math.max(0, Math.min(100, ((numVal - numMin) / span) * 100))
      : 0

  const isVertical = orientation === 'vertical'

  return (
    <div
      className={`lumina-slider-root lumina-slider--${orientation}${disabled ? ' is-disabled' : ''}${className ? ` ${className}` : ''}`}
      style={style}
    >
      <div
        className="lumina-slider-track"
        aria-hidden="true"
        style={trackBackground ? { background: trackBackground } : undefined}
      >
        <div
          className="lumina-slider-fill"
          style={isVertical ? { height: `${pct}%` } : { width: `${pct}%` }}
        />
      </div>
      <div
        className="lumina-slider-thumb"
        aria-hidden="true"
        style={isVertical ? { bottom: `${pct}%` } : { left: `${pct}%` }}
      />
      <input
        {...rest}
        type="range"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        className="lumina-slider-native"
      />
    </div>
  )
}

export default LuminaSlider
