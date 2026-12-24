import React, { useRef, useEffect, useCallback, useMemo } from 'react'
import { useDraggable, useDroppable } from '@dnd-kit/core'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import SidebarItem from '../../Navigation/components/SidebarItem'
import { countExplorerPerfRender } from '../utils/explorerPerf'

const STYLE_NORMAL: React.CSSProperties = {
  opacity: 1,
  zIndex: 1,
  position: 'relative'
}

const STYLE_DIMMED: React.CSSProperties = {
  opacity: 0.35,
  zIndex: 99,
  position: 'relative'
}

export interface SortableListItemProps {
  snippet: any
  isActive?: boolean
  isMultiDragging?: boolean
  /** Enables `@dnd-kit/sortable` live row shifting + dashed placeholder (used for Canvases & PDFs). */
  isSortable?: boolean
  onClick?: (snippet: any, e?: React.MouseEvent) => void
  onContextMenu?: (snippet: any, e: React.MouseEvent) => boolean | void
  searchQuery?: string
  matchSnippet?: string
  depth?: number
}

/**
 * Smooth sortable row used for flat Explorer tabs (Canvases & PDFs).
 * Shifts sibling rows in real time via `useSortable` and displays a dashed
 * accent placeholder slot while the item is being dragged.
 */
const SortableFlatListItem: React.FC<SortableListItemProps> = ({
  snippet,
  isActive,
  isMultiDragging,
  onClick,
  onContextMenu,
  searchQuery,
  matchSnippet,
  depth
}) => {
  countExplorerPerfRender('FileRow', snippet?.id)
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({
    id: snippet.id,
    data: {
      type: 'file',
      snippet
    }
  })

  const wasDraggingRef = useRef(false)
  useEffect(() => {
    if (isDragging) {
      wasDraggingRef.current = true
    }
  }, [isDragging])

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (wasDraggingRef.current) {
        wasDraggingRef.current = false
        return
      }
      if (onClick) onClick(snippet, e)
    },
    [onClick, snippet]
  )

  const isPlaceholder = isDragging || isMultiDragging
  const style: React.CSSProperties = useMemo(
    () => ({
      transform: CSS.Transform.toString(transform),
      transition: transition || 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
      position: 'relative',
      zIndex: isDragging ? 99 : 1
    }),
    [transform, transition, isDragging]
  )

  const dndProps = useMemo(
    () => ({ attributes, listeners, setNodeRef }),
    [attributes, listeners, setNodeRef]
  )

  return (
    <div className={isPlaceholder ? 'explorer-sortable-placeholder' : undefined} style={style}>
      <SidebarItem
        snippet={snippet}
        variant="list"
        onClick={handleClick}
        onContextMenu={onContextMenu}
        isActive={isActive}
        searchQuery={searchQuery}
        matchSnippet={matchSnippet}
        dndProps={dndProps}
        isDropOver={false}
        depth={depth}
      />
    </div>
  )
}

const DraggableTreeListItem: React.FC<SortableListItemProps> = ({
  snippet,
  isActive,
  isMultiDragging,
  onClick,
  onContextMenu,
  searchQuery,
  matchSnippet,
  depth
}) => {
  countExplorerPerfRender('FileRow', snippet?.id)
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging
  } = useDraggable({
    id: snippet.id,
    data: {
      type: 'file',
      snippet
    }
  })

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: snippet.id,
    data: {
      type: 'file',
      snippet
    }
  })

  const wasDraggingRef = useRef(false)
  useEffect(() => {
    if (isDragging) {
      wasDraggingRef.current = true
    }
  }, [isDragging])

  const setCombinedRef = useCallback(
    (node: any) => {
      setDragRef(node)
      setDropRef(node)
    },
    [setDragRef, setDropRef]
  )

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (wasDraggingRef.current) {
        wasDraggingRef.current = false
        return
      }
      if (onClick) onClick(snippet, e)
    },
    [onClick, snippet]
  )

  const isDimmed = isDragging || isMultiDragging
  const style = isDimmed ? STYLE_DIMMED : STYLE_NORMAL
  const dndProps = useMemo(
    () => ({ attributes, listeners, setNodeRef: setCombinedRef }),
    [attributes, listeners, setCombinedRef]
  )

  return (
    <SidebarItem
      snippet={snippet}
      variant="list"
      onClick={handleClick}
      onContextMenu={onContextMenu}
      isActive={isActive}
      searchQuery={searchQuery}
      matchSnippet={matchSnippet}
      dndProps={dndProps}
      isDropOver={isOver && !isDragging}
      style={style}
      depth={depth}
    />
  )
}

const SortableListItemComponent: React.FC<SortableListItemProps> = (props) => {
  if (props.isSortable) {
    return <SortableFlatListItem {...props} />
  }
  return <DraggableTreeListItem {...props} />
}

export function areNotePropsEqual(
  prev: Readonly<SortableListItemProps>,
  next: Readonly<SortableListItemProps>
): boolean {
  return (
    prev.isSortable === next.isSortable &&
    prev.snippet?.id === next.snippet?.id &&
    prev.snippet?.type === next.snippet?.type &&
    prev.snippet?.title === next.snippet?.title &&
    prev.snippet?.fileName === next.snippet?.fileName &&
    prev.snippet?.folderId === next.snippet?.folderId &&
    prev.snippet?.updatedAt === next.snippet?.updatedAt &&
    prev.snippet?.isPinned === next.snippet?.isPinned &&
    prev.snippet?.customIcon === next.snippet?.customIcon &&
    prev.snippet?.color === next.snippet?.color &&
    prev.isActive === next.isActive &&
    prev.isMultiDragging === next.isMultiDragging &&
    prev.searchQuery === next.searchQuery &&
    prev.matchSnippet === next.matchSnippet &&
    prev.depth === next.depth
  )
}

export const SortableListItem = React.memo(SortableListItemComponent, areNotePropsEqual)

SortableListItem.displayName = 'SortableListItem'

export default SortableListItem
