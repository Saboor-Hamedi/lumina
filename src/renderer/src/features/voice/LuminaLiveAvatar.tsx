/**
 * LuminaLiveAvatar.tsx - Compact, Zero-Blur Borderless Floating Voice Orb
 *
 * Lightweight 62px full-round liquid orb using pure CSS gradients and GPU-only
 * `transform`/`opacity` (zero `filter: blur`) so typing in the Editor stays 60fps.
 */

import React from 'react'
import type { LuminaLivePhase } from './LuminaLiveVoiceEngine'

export interface LuminaLiveAvatarProps {
  phase: LuminaLivePhase
  audioLevel: number
  isMuted: boolean
  speechDetected: boolean
}

const BAR_WEIGHTS = [0.5, 0.85, 1.0, 0.85, 0.5]

export const LuminaLiveAvatar: React.FC<LuminaLiveAvatarProps> = ({
  phase,
  audioLevel,
  isMuted,
  speechDetected
}) => {
  const isSpeaking = !isMuted && phase === 'speaking'
  const isThinking = !isMuted && (phase === 'thinking' || phase === 'transcribing')
  const isListening = !isMuted && phase === 'listening'

  const level = Math.max(0, Math.min(1, audioLevel))
  const reactiveEnergy = isSpeaking
    ? Math.min(1, 0.26 + level * 0.82)
    : isListening && speechDetected
      ? Math.min(0.88, 0.2 + level * 0.68)
      : isThinking
        ? 0.28
        : 0.06

  const orbScale = isMuted ? 0.94 : 1 + reactiveEnergy * (isSpeaking ? 0.08 : 0.04)
  const haloScale = isMuted ? 0.9 : 1.02 + reactiveEnergy * (isSpeaking ? 0.28 : 0.14)

  return (
    <div
      className={`lumina-orb-wrap phase-${phase} ${isMuted ? 'is-muted' : ''} ${speechDetected ? 'is-hearing' : ''}`}
      aria-hidden="true"
    >
      {/* Pure-gradient soft ambient halo (zero filter:blur for 60fps editor performance) */}
      <div
        className="lumina-orb-halo"
        style={{
          transform: `scale(${haloScale.toFixed(3)})`,
          opacity: isMuted ? 0.12 : Math.min(0.75, 0.24 + reactiveEnergy * 0.48)
        }}
      />

      {!isMuted && (isSpeaking || speechDetected) && <div className="lumina-orb-ripple" />}

      {/* Main compact 62px full-round liquid orb */}
      <div
        className="lumina-orb-sphere"
        style={{
          transform: `scale(${orbScale.toFixed(3)})`
        }}
      >
        <div className="lumina-orb-aurora" />
        <div className="lumina-orb-gloss" />

        <div className="lumina-orb-waves">
          {BAR_WEIGHTS.map((weight, idx) => {
            const heightPx = isMuted
              ? 3
              : isSpeaking
                ? Math.round(7 + reactiveEnergy * 18 * weight)
                : isThinking
                  ? Math.round(6 + (idx % 2 === 0 ? 4 : 9))
                  : isListening && speechDetected
                    ? Math.round(6 + reactiveEnergy * 14 * weight)
                    : Math.round(4 + weight * 4)

            return (
              <span
                key={idx}
                className="lumina-orb-bar"
                style={{
                  height: `${heightPx}px`,
                  animationDelay: `${idx * 90}ms`
                }}
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}
