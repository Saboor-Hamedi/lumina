/**
 * LuminaLiveAvatar.tsx - Smooth, Glitch-Free Speaking Avatar for Lumina Live
 *
 * Crisp SVG character face with stable eyes/head and a smoothly moving mouth
 * driven by `audioLevel` while speaking. Avoids conditional element swapping
 * on audio frames so the face never flickers or glitches.
 */

import React, { useEffect, useState } from 'react'
import type { LuminaLivePhase } from './LuminaLiveVoiceEngine'

export interface LuminaLiveAvatarProps {
  phase: LuminaLivePhase
  audioLevel: number
  isMuted: boolean
  speechDetected: boolean
}

export const LuminaLiveAvatar: React.FC<LuminaLiveAvatarProps> = ({
  phase,
  audioLevel,
  isMuted,
  speechDetected
}) => {
  const [isBlinking, setIsBlinking] = useState(false)

  // Gentle natural eye blink every ~3.8s while awake
  useEffect(() => {
    if (isMuted) {
      setIsBlinking(false)
      return
    }
    let blinkTimeout: number | null = null
    const interval = window.setInterval(() => {
      setIsBlinking(true)
      blinkTimeout = window.setTimeout(() => setIsBlinking(false), 120)
    }, 3800)

    return () => {
      window.clearInterval(interval)
      if (blinkTimeout) window.clearTimeout(blinkTimeout)
    }
  }, [isMuted])

  const isSpeaking = !isMuted && phase === 'speaking'
  const isThinking = !isMuted && (phase === 'thinking' || phase === 'transcribing')
  const isListening = !isMuted && phase === 'listening'

  const level = Math.max(0, Math.min(1, audioLevel))
  const openAmount = isSpeaking ? Math.min(1, 0.2 + level * 0.8) : 0

  // Smooth, steady mouth geometry (only vertical opening & width glide with audio)
  const mouthRx = 8 + openAmount * 4.5
  const mouthRy = 2.4 + openAmount * 7.8
  const eyeOffsetX = isThinking ? 1.8 : 0
  const eyeOffsetY = isThinking ? -1.4 : 0

  return (
    <div
      className={`lumina-live-avatar phase-${phase} ${isMuted ? 'is-muted' : ''} ${speechDetected ? 'is-hearing' : ''}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 128 128"
        width="104"
        height="104"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="lumina-live-avatar-svg"
      >
        {/* Outer steady reactive ring */}
        <circle
          cx="64"
          cy="64"
          r={isSpeaking ? 52 + openAmount * 2.5 : isListening && speechDetected ? 52 : 50}
          className="lumina-avatar-ring"
          strokeWidth={isSpeaking ? 2 : 1.4}
        />

        {/* Rock-steady head group (no jittery per-frame rotation) */}
        <g transform="translate(4, 4)">
          <circle cx="60" cy="60" r="44" className="lumina-avatar-head" />

          {/* Subtle top rim highlight */}
          <path
            d="M 34 34 A 38 38 0 0 1 86 34"
            className="lumina-avatar-rim"
            strokeWidth="1.5"
            strokeLinecap="round"
          />

          {/* Subtle cheek blush while speaking */}
          {isSpeaking && (
            <>
              <ellipse cx="35" cy="66" rx="6" ry="3.2" className="lumina-avatar-blush" />
              <ellipse cx="85" cy="66" rx="6" ry="3.2" className="lumina-avatar-blush" />
            </>
          )}

          {/* Steady eyebrows */}
          {!isMuted && (
            <>
              <path
                d={isThinking ? 'M 38 42 Q 44 39 50 42' : 'M 38 42 Q 44 40 50 42'}
                className="lumina-avatar-brow"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d={isThinking ? 'M 70 40 Q 76 37 82 41' : 'M 70 42 Q 76 40 82 42'}
                className="lumina-avatar-brow"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </>
          )}

          {/* Stable Eyes (never swapped on audio frames -> zero flicker) */}
          {isMuted ? (
            <>
              <path
                d="M38 53 Q44 58 50 53"
                className="lumina-avatar-stroke"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M70 53 Q76 58 82 53"
                className="lumina-avatar-stroke"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            </>
          ) : isBlinking ? (
            <>
              <line
                x1="39"
                y1="53"
                x2="50"
                y2="53"
                className="lumina-avatar-stroke"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <line
                x1="70"
                y1="53"
                x2="81"
                y2="53"
                className="lumina-avatar-stroke"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            </>
          ) : (
            <>
              <circle cx={44 + eyeOffsetX} cy={53 + eyeOffsetY} r="4.8" className="lumina-avatar-eye" />
              <circle cx={76 + eyeOffsetX} cy={53 + eyeOffsetY} r="4.8" className="lumina-avatar-eye" />
              <circle cx={42.4 + eyeOffsetX} cy={51.2 + eyeOffsetY} r="1.5" className="lumina-avatar-shine" />
              <circle cx={74.4 + eyeOffsetX} cy={51.2 + eyeOffsetY} r="1.5" className="lumina-avatar-shine" />
            </>
          )}

          {/* Smooth moving mouth */}
          {isSpeaking ? (
            <g>
              <ellipse
                cx="60"
                cy="74"
                rx={mouthRx}
                ry={mouthRy}
                className="lumina-avatar-mouth-open"
              />
              <ellipse
                cx="60"
                cy={74 + mouthRy * 0.35}
                rx={mouthRx * 0.52}
                ry={mouthRy * 0.32}
                className="lumina-avatar-tongue"
              />
            </g>
          ) : isMuted ? (
            <line
              x1="53"
              y1="74"
              x2="67"
              y2="74"
              className="lumina-avatar-stroke"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          ) : isThinking ? (
            <ellipse cx="60" cy="74" rx="4" ry="3" className="lumina-avatar-mouth-open" />
          ) : (
            <path
              d="M50 72 Q60 79 70 72"
              className="lumina-avatar-stroke"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          )}
        </g>
      </svg>
    </div>
  )
}
