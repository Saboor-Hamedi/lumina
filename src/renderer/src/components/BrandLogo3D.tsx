import React, { useCallback, useState } from 'react'
import brandLogoSrc from '../assets/logo.png'
import './brandLogo3D.css'

export interface BrandLogo3DProps {
  size?: number
  variant?: 'loader' | 'titlebar'
  animated?: boolean
  interactive?: boolean
  alt?: string
  className?: string
  onClick?: (e: React.MouseEvent<HTMLSpanElement>) => void
}

/**
 * Shared HTML markup builder so imperative DOM loaders (`screenLoader.ts`)
 * render the exact same rotating logo without duplicating CSS or structure.
 */
export function getBrandLogo3DMarkup(src = brandLogoSrc, size = 104): string {
  return `
    <span class="brinsharp-logo-3d brinsharp-logo-3d--loader" data-brand-logo-3d style="width:${size}px;height:${size}px">
      <span class="brinsharp-logo-3d-spinner">
        <img src="${src}" width="${size}" height="${size}" alt="" aria-hidden="true" decoding="async" draggable="false" class="brinsharp-logo-3d-img" />
      </span>
    </span>
  `
}

/**
 * Attaches smooth additive click-to-spin interaction on an imperative `.brinsharp-logo-3d` node.
 */
export function bindBrandLogo3DClick(root: ParentNode): void {
  const el = root.querySelector<HTMLElement>('[data-brand-logo-3d]')
  if (!el || el.dataset.logoClickBound === '1') return
  el.dataset.logoClickBound = '1'
  let extraDeg = 0
  el.addEventListener('click', (e) => {
    if (e.altKey) return
    e.stopPropagation()
    if (document.documentElement.getAttribute('data-logo-motion') === 'off') return
    extraDeg += 360
    el.style.transform = `rotate(${extraDeg}deg)`
  })
}

export const BrandLogo3D: React.FC<BrandLogo3DProps> = React.memo(
  ({
    size = 104,
    variant = 'loader',
    animated = true,
    interactive = variant === 'loader',
    alt = 'Brinsharp',
    className = '',
    onClick
  }) => {
    const [extraDeg, setExtraDeg] = useState(0)

    const handleClick = useCallback(
      (e: React.MouseEvent<HTMLSpanElement>) => {
        if (interactive && !e.altKey && animated) {
          e.stopPropagation()
          setExtraDeg((prev) => prev + 360)
        }
        onClick?.(e)
      },
      [interactive, animated, onClick]
    )

    return (
      <span
        data-brand-logo-3d
        className={`brinsharp-logo-3d brinsharp-logo-3d--${variant}${animated ? '' : ' is-static'}${className ? ` ${className}` : ''}`}
        style={{
          width: size,
          height: size,
          transform: extraDeg ? `rotate(${extraDeg}deg)` : undefined
        }}
        onClick={interactive || onClick ? handleClick : undefined}
      >
        <span className="brinsharp-logo-3d-spinner">
          <img
            src={brandLogoSrc}
            width={size}
            height={size}
            alt={alt}
            decoding="async"
            draggable={false}
            className="brinsharp-logo-3d-img"
          />
        </span>
      </span>
    )
  }
)

BrandLogo3D.displayName = 'BrandLogo3D'

export default BrandLogo3D
