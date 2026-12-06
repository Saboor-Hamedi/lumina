import React from 'react'
import { Brain, Check } from 'lucide-react'
import '../css/memoryBadge.css'

export interface MemoryBadgeProps {
  content?: string
  count?: number
}

export type MemoryBadgeKind = 'remove' | 'update' | 'save'

export const classifyMemoryBadgeKind = (content = ''): MemoryBadgeKind => {
  const lower = (content || '').toLowerCase()
  if (lower.includes('clear') || lower.includes('remov') || lower.includes('delet') || lower.includes('forgot')) {
    return 'remove'
  }
  if (lower.includes('update')) {
    return 'update'
  }
  return 'save'
}

/**
 * MemoryBadge component indicates whether user preference or profile facts
 * were committed, updated, or removed from local memory (batched cleanly for bulk operations).
 */
export const MemoryBadge: React.FC<MemoryBadgeProps> = React.memo(({ content = '', count = 1 }) => {
  const clean = (content || '').trim()
  const kind = classifyMemoryBadgeKind(clean)
  const batchCount = Math.max(1, count)

  let text: string
  if (kind === 'remove') {
    text = batchCount > 1 ? `Removed ${batchCount} items from memory` : 'Removed from memory'
  } else if (kind === 'update') {
    text = batchCount > 1 ? `Updated ${batchCount} memory items` : 'Memory updated'
  } else {
    text = batchCount > 1 ? `Saved ${batchCount} items to memory` : 'Saved to memory'
  }

  const tooltip = clean && clean !== text ? clean : undefined

  return (
    <div className="lumina-memory-badge" title={tooltip}>
      <Brain size={11} className="lumina-memory-badge-icon" />
      <span className="lumina-memory-badge-text">{text}</span>
      <Check size={10} className="lumina-memory-badge-check" />
    </div>
  )
})

export const LuminaMemoryBadge = MemoryBadge
export default MemoryBadge
