/**
 * Project Structure Standard: features/AI/components/LuminaChatMath.tsx
 * Renders block and inline KaTeX formulas inside Lumina AI chat responses.
 */

import React, { useEffect, useMemo, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import {
  getLoadedKatex,
  loadChatKatex,
  renderKatexToString
} from '../utils/chatKatex'
import '../css/chatKatex.css'

function useKatexReady(): boolean {
  const [ready, setReady] = useState(() => Boolean(getLoadedKatex()))
  useEffect(() => {
    if (ready) return
    let active = true
    void loadChatKatex().then(() => {
      if (active) setReady(true)
    })
    return () => {
      active = false
    }
  }, [ready])
  return ready
}

export const ChatMathBlock: React.FC<{ latex: string }> = React.memo(({ latex }) => {
  const ready = useKatexReady()
  const [copied, setCopied] = useState(false)

  const html = useMemo(() => {
    if (!ready) return null
    return renderKatexToString(latex, true)
  }, [latex, ready])

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation()
    void navigator.clipboard?.writeText(latex.trim())
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1200)
  }

  return (
    <div className="chat-katex-block">
      {html ? (
        <div
          className="chat-katex-content"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <code className="chat-katex-fallback">{latex}</code>
      )}
      <button
        type="button"
        className="chat-katex-copy-btn"
        onClick={handleCopy}
        aria-label={copied ? 'Copied LaTeX' : 'Copy LaTeX'}
        data-lumina-tooltip={copied ? 'Copied' : 'Copy LaTeX'}
      >
        {copied ? <Check size={12} /> : <Copy size={12} />}
      </button>
    </div>
  )
})
ChatMathBlock.displayName = 'ChatMathBlock'

export const ChatMathInline: React.FC<{ latex: string }> = React.memo(({ latex }) => {
  const ready = useKatexReady()

  const html = useMemo(() => {
    if (!ready) return null
    return renderKatexToString(latex, false)
  }, [latex, ready])

  if (!html) {
    return <span className="chat-katex-inline">{latex}</span>
  }

  return (
    <span
      className="chat-katex-inline"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
})
ChatMathInline.displayName = 'ChatMathInline'
