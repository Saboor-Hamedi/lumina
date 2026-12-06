import React, { useState, useCallback, useEffect, useRef } from 'react'
import { Eye, EyeOff, Copy, Check } from 'lucide-react'

export interface ApiKeyInputProps {
  value: string
  onChange: (next: string | null) => void
  placeholder: string
  ariaLabel: string
}

/**
 * Shared secret API key input used identically across DeepSeek, OpenRouter,
 * OpenAI, Anthropic, and Gemini settings sections.
 */
export const ApiKeyInput: React.FC<ApiKeyInputProps> = ({
  value,
  onChange,
  placeholder,
  ariaLabel
}) => {
  const [visible, setVisible] = useState(false)
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    },
    []
  )

  const handleCopy = useCallback(async () => {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopied(false), 1600)
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  }, [value])

  return (
    <div className="settings-secret-field">
      <div className="settings-secret-input-wrap">
        <input
          type={visible ? 'text' : 'password'}
          className="settings-secret-input"
          value={value}
          onChange={(e) => onChange(e.target.value.trim() || null)}
          placeholder={placeholder}
          aria-label={ariaLabel}
          spellCheck={false}
          autoComplete="off"
        />
        <div className="settings-secret-actions">
          {value && (
            <button
              type="button"
              className={`settings-secret-icon-btn${copied ? ' copied' : ''}`}
              onClick={handleCopy}
              title={copied ? 'Copied' : 'Copy API key'}
              aria-label="Copy API key"
            >
              {copied ? <Check size={13} strokeWidth={2.5} /> : <Copy size={13} />}
            </button>
          )}
          <button
            type="button"
            className="settings-secret-icon-btn"
            onClick={() => setVisible((v) => !v)}
            title={visible ? 'Hide API key' : 'Show API key'}
            aria-label={visible ? 'Hide API key' : 'Show API key'}
            aria-pressed={visible}
          >
            {visible ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        </div>
      </div>
    </div>
  )
}

export default ApiKeyInput
