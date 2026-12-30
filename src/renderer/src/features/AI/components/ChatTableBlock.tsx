import React, { useCallback, useRef, useState } from 'react'
import { Check, Copy, FilePlus2 } from 'lucide-react'

function escapeMarkdownCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim()
}

export function tableElementToMarkdown(table: HTMLTableElement): string {
  const headerCells = Array.from(table.querySelectorAll('thead tr th, thead tr td')).map((cell) =>
    escapeMarkdownCell((cell as HTMLElement).innerText || cell.textContent || '')
  )

  const bodyRows = Array.from(table.querySelectorAll('tbody tr')).map((row) =>
    Array.from(row.querySelectorAll('td, th')).map((cell) =>
      escapeMarkdownCell((cell as HTMLElement).innerText || cell.textContent || '')
    )
  )

  const fallbackRows =
    headerCells.length === 0 && bodyRows.length === 0
      ? Array.from(table.querySelectorAll('tr')).map((row) =>
          Array.from(row.querySelectorAll('th, td')).map((cell) =>
            escapeMarkdownCell((cell as HTMLElement).innerText || cell.textContent || '')
          )
        )
      : []

  const effectiveHeaders = headerCells.length > 0 ? headerCells : fallbackRows[0] || []
  const effectiveBody = headerCells.length > 0 ? bodyRows : fallbackRows.slice(1)
  const colCount = Math.max(
    effectiveHeaders.length,
    ...effectiveBody.map((r) => r.length),
    0
  )
  if (colCount === 0) return ''

  const padRow = (cells: string[]) => {
    const out = cells.slice(0, colCount)
    while (out.length < colCount) out.push('')
    return `| ${out.join(' | ')} |`
  }

  const sepRow = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`
  return [padRow(effectiveHeaders), sepRow, ...effectiveBody.map(padRow)].join('\n')
}

export const ChatTableBlock: React.FC<{ children?: React.ReactNode }> = React.memo(({ children }) => {
  const tableRef = useRef<HTMLTableElement | null>(null)
  const [inserted, setInserted] = useState(false)
  const [copied, setCopied] = useState(false)

  const getMarkdown = useCallback(() => {
    if (!tableRef.current) return ''
    return tableElementToMarkdown(tableRef.current)
  }, [])

  const handleInsert = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      const markdown = getMarkdown()
      if (!markdown) return
      window.dispatchEvent(
        new CustomEvent('lumina-insert-markdown', {
          detail: { markdown }
        })
      )
      setInserted(true)
      setTimeout(() => setInserted(false), 1600)
    },
    [getMarkdown]
  )

  const handleCopy = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      const markdown = getMarkdown()
      if (!markdown) return
      navigator.clipboard?.writeText(markdown)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    },
    [getMarkdown]
  )

  return (
    <div className="chat-table-card">
      <div className="chat-table-toolbar">
        <button
          type="button"
          className={`chat-table-action-btn${inserted ? ' is-done' : ''}`}
          onClick={handleInsert}
          title="Insert table at cursor in Editor"
          aria-label="Insert table into Editor"
        >
          {inserted ? <Check size={11} /> : <FilePlus2 size={11} />}
          <span>{inserted ? 'Inserted' : 'Insert'}</span>
        </button>
        <button
          type="button"
          className={`chat-table-action-btn${copied ? ' is-done' : ''}`}
          onClick={handleCopy}
          title="Copy Markdown table"
          aria-label="Copy Markdown table"
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <div className="table-wrapper chat-table-wrapper">
        <table ref={tableRef}>{children}</table>
      </div>
    </div>
  )
})

ChatTableBlock.displayName = 'ChatTableBlock'

export default ChatTableBlock
