import React, { createContext, useContext, useMemo } from 'react'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ChatPreBlock, ChatLinkGridBlock } from './LuminaChatPreBlock'
import { extractYouTubeId, type LinkWrapperItem } from '../../links'
import { ChatInlineCode } from './LuminaChatInlineCode'
import { ChatBlockquote } from './LuminaChatBlockquote'
import { ChatLink } from './LuminaChatLink'
import { ChatTableBlock } from './ChatTableBlock'
import { ThinkingBlock } from './LuminaThinkingBlock'
import { ActivityCard } from './LuminaActivityCard'
import { MemoryBadge, classifyMemoryBadgeKind } from './LuminaMemoryBadge'
import { LuminaAuditBadge } from './LuminaAuditBadge'
import { LuminaHealthBadge } from './LuminaHealthBadge'
import { LuminaIndexBadge } from './LuminaIndexBadge'
import { LuminaSiteBadge } from './LuminaSiteBadge'
import { LuminaEmailBadge } from './LuminaEmailBadge'
import { LuminaPlanBadge } from './LuminaPlanBadge'
import { LuminaLocalFileBadge } from '../../localAccess'
import {
  processMarkdownContent,
  parseMessageSections,
  parseMessageBlocks
} from '../services/chatMarkdownParser'
import { preprocessMathMarkdown } from '../utils/chatKatex'

export { processMarkdownContent, parseMessageSections, parseMessageBlocks }

const StreamingMarkdownContext = createContext<boolean>(false)
export const useIsMarkdownStreaming = (): boolean => useContext(StreamingMarkdownContext)

/**
 * Splits streaming Markdown into stable, completed top-level chunks and one active
 * trailing chunk so previously streamed paragraphs, lists, and fenced code blocks
 * remain memoized and never re-parse or re-highlight while new tokens arrive.
 */
function splitStreamingMarkdownChunks(markdown: string): string[] {
  if (!markdown) return []
  const lines = markdown.split('\n')
  const chunks: string[] = []
  let current: string[] = []
  let inFence = false
  let fenceChar = ''
  let inMathBlock = false

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trimStart()
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/)
    if (fenceMatch) {
      const markerChar = fenceMatch[1][0]
      if (!inFence) {
        inFence = true
        fenceChar = markerChar
      } else if (markerChar === fenceChar) {
        inFence = false
        fenceChar = ''
      }
      current.push(line)
      continue
    }

    if (!inFence) {
      if (trimmed.startsWith('$$')) {
        const rest = trimmed.slice(2)
        if (!rest.includes('$$')) inMathBlock = !inMathBlock
      } else if (trimmed.startsWith('\\[')) {
        if (!trimmed.includes('\\]')) inMathBlock = true
      } else if (inMathBlock && trimmed.includes('\\]')) {
        inMathBlock = false
      }
    }

    if (!inFence && !inMathBlock && trimmed === '' && current.length > 0) {
      // Split on blank line outside fenced blocks (keep tables/lists intact only while contiguous)
      const prevLine = current[current.length - 1]?.trimStart() || ''
      const nextLine = lines[i + 1]?.trimStart() || ''
      const isTableContinuation = prevLine.startsWith('|') && nextLine.startsWith('|')
      if (!isTableContinuation) {
        chunks.push(current.join('\n'))
        current = []
        continue
      }
    }

    current.push(line)
  }

  if (current.length > 0) {
    chunks.push(current.join('\n'))
  }

  return chunks
}

export interface MessageContentProps {
  content?: string
  isStreaming?: boolean
  imageUrl?: string
  imagePrompt?: string
  onCopy?: (content: string) => void
  onSkipThinking?: () => void
}

const REMARK_PLUGINS = [remarkGfm]
const LUMINA_INTERNAL_SCHEMES = /^(?:wikilink|folder|note):/i

/**
 * Extracts playable YouTube video links from Markdown that are NOT already inside a
 * fenced ` ```links ` block, so YouTube search results always render as interactive video cards.
 */
function extractUncardedYouTubeVideos(rawText: string): LinkWrapperItem[] {
  if (!rawText || !/youtu\.?be/i.test(rawText)) return []

  // Collect YouTube IDs already rendered inside explicit ```links blocks so we never duplicate
  const alreadyCardedIds = new Set<string>()
  const stripped = rawText.replace(/```(?:links?|links?-grid)[^\n]*\n([\s\S]*?)```/gi, (_, body: string) => {
    const urls = body.match(/https?:\/\/[^\s)>"']+/gi) || []
    for (const u of urls) {
      const id = extractYouTubeId(u)
      if (id) alreadyCardedIds.add(id)
    }
    return ''
  })

  // Also ignore generic code fences (e.g. ```js)
  const withoutCodeFences = stripped.replace(/```[\s\S]*?```/g, '')

  const seenIds = new Set<string>(alreadyCardedIds)
  const items: LinkWrapperItem[] = []

  // 1. Match Markdown links: [Label](https://www.youtube.com/watch?v=...)
  const mdLinkRe = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi
  let m: RegExpExecArray | null
  while ((m = mdLinkRe.exec(withoutCodeFences)) !== null) {
    const rawLabel = m[1].replace(/\*\*/g, '').trim()
    const url = m[2].trim()
    const ytId = extractYouTubeId(url)
    if (!ytId || seenIds.has(ytId)) continue
    seenIds.add(ytId)
    const label = /^https?:\/\//i.test(rawLabel) || /^youtube\.com$/i.test(rawLabel) ? undefined : rawLabel
    items.push({ url, label, youtubeId: ytId })
  }

  // 2. Match bare YouTube URLs not already captured
  const bareUrlRe = /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^\s)<>"']+|shorts\/[^\s)<>"']+)|youtu\.be\/[^\s)<>"']+)/gi
  while ((m = bareUrlRe.exec(withoutCodeFences)) !== null) {
    const url = m[0].replace(/[.,;:!?]+$/, '')
    const ytId = extractYouTubeId(url)
    if (!ytId || seenIds.has(ytId)) continue
    seenIds.add(ytId)
    items.push({ url, youtubeId: ytId })
  }

  return items.slice(0, 6)
}

const luminaUrlTransform = (url: string): string => {
  if (LUMINA_INTERNAL_SCHEMES.test(url)) return url
  return defaultUrlTransform(url)
}

const MarkdownChunk: React.FC<{ content: string; components: any }> = React.memo(
  ({ content, components }) => {
    const processed = useMemo(
      () => preprocessMathMarkdown(processMarkdownContent(content)),
      [content]
    )
    return (
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        urlTransform={luminaUrlTransform}
        components={components}
      >
        {processed}
      </ReactMarkdown>
    )
  }
)
MarkdownChunk.displayName = 'MarkdownChunk'

const MarkdownBlock: React.FC<{ content: string; components: any; isStreaming?: boolean }> = React.memo(
  ({ content, components, isStreaming = false }) => {
    const chunks = useMemo(
      () => (isStreaming ? splitStreamingMarkdownChunks(content) : [content]),
      [content, isStreaming]
    )

    if (!isStreaming || chunks.length <= 1) {
      return <MarkdownChunk content={content} components={components} />
    }

    return (
      <>
        {chunks.map((chunk, idx) => (
          <StreamingMarkdownContext.Provider
            key={idx}
            value={idx === chunks.length - 1}
          >
            <MarkdownChunk content={chunk} components={components} />
          </StreamingMarkdownContext.Provider>
        ))}
      </>
    )
  }
)
MarkdownBlock.displayName = 'MarkdownBlock'

/**
 * MessageContent orchestrates multi-modal rendering of an AI message:
 * memory badges, reasoning thinking blocks, workspace activities, and Markdown.
 */
export const MessageContent: React.FC<MessageContentProps> = React.memo(
  ({ content, isStreaming = false, onSkipThinking }) => {
    const rawBlocks = useMemo(() => {
      return parseMessageBlocks(content)
    }, [content])

    // Collapse/batch multiple memory blocks of the same action (e.g. 100 deleted memory items -> 1 badge)
    const blocks = useMemo(() => {
      const result: Array<any> = []
      const seenMemoryByKind = new Map<string, number>()

      for (const block of rawBlocks) {
        if (block.type === 'memory') {
          const kind = classifyMemoryBadgeKind(block.content)
          const existingIdx = seenMemoryByKind.get(kind)
          if (existingIdx !== undefined) {
            const existing = result[existingIdx]
            existing.batchCount = (existing.batchCount || 1) + 1
            if (existing.batchCount <= 5 && block.content) {
              existing.content = existing.content
                ? `${existing.content}\n${block.content}`
                : block.content
            }
          } else {
            seenMemoryByKind.set(kind, result.length)
            result.push({ ...block, batchCount: 1 })
          }
          continue
        }
        result.push(block)
      }
      return result
    }, [rawBlocks])

    const hasExplicitMemoryBlock = useMemo(() => {
      return blocks.some((b) => b.type === 'memory')
    }, [blocks])

    const hasMemoryFallback = useMemo(() => {
      return (
        !hasExplicitMemoryBlock &&
        Boolean(content) &&
        /\b(memory\.json|Saved to memory|Updated user (?:name|role|bio)|Cleared user (?:name|role|bio)|Updated preference:)\b/i.test(
          content || ''
        ) &&
        !(content || '').includes('```')
      )
    }, [hasExplicitMemoryBlock, content])

    const memoryContent = useMemo(() => {
      const memBlock = blocks.find((b) => b.type === 'memory')
      if (memBlock) return memBlock.content
      const m = (content || '').match(
        /(?:Updated user [^\n]+|Saved to memory[^\n]*|Saved preference:[^\n]+|Cleared user [^\n]+|Removed "[^"]+" from memory)/i
      )
      return m ? m[0] : ''
    }, [blocks, content])

    const autoYouTubeItems = useMemo(() => {
      if (isStreaming || !content) return []
      return extractUncardedYouTubeVideos(content)
    }, [content, isStreaming])

    const lastThinkIdx = useMemo(() => {
      let idx = -1
      for (let i = 0; i < blocks.length; i++) {
        if (blocks[i].type === 'think') idx = i
      }
      return idx
    }, [blocks])

    const markdownComponents = useMemo(
      () => ({
        pre: ChatPreBlock,
        code: ChatInlineCode,
        blockquote: ChatBlockquote,
        a: ChatLink,
        hr: ({ ...props }: any) => <hr className="horizontal" {...props} />,
        table: ({ children }: any) => <ChatTableBlock>{children}</ChatTableBlock>,
        input: ({ type, checked, ...props }: any) => {
          if (type === 'checkbox') {
            return (
              <input
                type="checkbox"
                defaultChecked={checked}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => e.stopPropagation()}
                {...props}
              />
            )
          }
          return <input type={type} {...props} />
        }
      }),
      []
    )

    return (
      <StreamingMarkdownContext.Provider value={isStreaming}>
        {blocks.map((block, idx) => {
          if (block.type === 'memory') {
            return (
              <div key={`mem-${idx}`} className="lumina-memory-block-wrap">
                <MemoryBadge content={block.content} count={block.batchCount || 1} />
              </div>
            )
          }
          if (block.type === 'think') {
            return (
              <ThinkingBlock
                key={`think-${idx}`}
                thinkContent={block.content}
                isStreaming={isStreaming && idx === lastThinkIdx}
                onSkipThinking={onSkipThinking}
              />
            )
          }
          if (block.type === 'activity') {
            return (
              <ActivityCard
                key={`act-${idx}`}
                rawContent={block.content}
                isStreaming={isStreaming}
              />
            )
          }
          if (block.type === 'audit') {
            return (
              <LuminaAuditBadge
                key={`audit-${idx}`}
                content={block.content}
                isStreaming={isStreaming}
              />
            )
          }
          if (block.type === 'health') {
            return (
              <LuminaHealthBadge
                key={`health-${idx}`}
                content={block.content}
                isStreaming={isStreaming}
              />
            )
          }
          if (block.type === 'index') {
            return (
              <LuminaIndexBadge
                key={`index-${idx}`}
                content={block.content}
                isStreaming={isStreaming}
              />
            )
          }
          if (block.type === 'site') {
            return (
              <LuminaSiteBadge
                key={`site-${idx}`}
                content={block.content}
                isStreaming={isStreaming}
              />
            )
          }
          if (block.type === 'email') {
            return (
              <LuminaEmailBadge
                key={`email-${idx}`}
                content={block.content}
                isStreaming={isStreaming}
              />
            )
          }
          if (block.type === 'file') {
            return <LuminaLocalFileBadge key={`file-${idx}`} content={block.content} />
          }
          if (block.type === 'plan') {
            return (
              <LuminaPlanBadge
                key={`plan-${idx}`}
                content={block.content}
                isStreaming={isStreaming}
              />
            )
          }
          return (
            <MarkdownBlock
              key={`md-${idx}`}
              content={block.content}
              components={markdownComponents}
              isStreaming={isStreaming && idx === blocks.length - 1}
            />
          )
        })}
        {autoYouTubeItems.length > 0 && (
          <ChatLinkGridBlock items={autoYouTubeItems} columns={1} />
        )}
        {hasMemoryFallback && (
          <div className="lumina-memory-block-wrap">
            <MemoryBadge content={memoryContent} />
          </div>
        )}
      </StreamingMarkdownContext.Provider>
    )
  },
  (prevProps, nextProps) => {
    return (
      prevProps.content === nextProps.content &&
      prevProps.isStreaming === nextProps.isStreaming
    )
  }
)

export const LuminaMessageContent = MessageContent
export default MessageContent