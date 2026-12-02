import React, { useMemo } from 'react'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ChatPreBlock } from './LuminaChatPreBlock'
import { ChatInlineCode } from './LuminaChatInlineCode'
import { ChatBlockquote } from './LuminaChatBlockquote'
import { ChatLink } from './LuminaChatLink'
import { ThinkingBlock } from './LuminaThinkingBlock'
import { ActivityCard } from './LuminaActivityCard'
import { MemoryBadge, classifyMemoryBadgeKind } from './LuminaMemoryBadge'
import { LuminaAuditBadge } from './LuminaAuditBadge'
import { LuminaHealthBadge } from './LuminaHealthBadge'
import { LuminaIndexBadge } from './LuminaIndexBadge'
import { LuminaSiteBadge } from './LuminaSiteBadge'
import { LuminaEmailBadge } from './LuminaEmailBadge'
import { LuminaLocalFileBadge } from '../../localAccess'
import {
  processMarkdownContent,
  parseMessageSections,
  parseMessageBlocks
} from '../services/chatMarkdownParser'

export { processMarkdownContent, parseMessageSections, parseMessageBlocks }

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

const luminaUrlTransform = (url: string): string => {
  if (LUMINA_INTERNAL_SCHEMES.test(url)) return url
  return defaultUrlTransform(url)
}

const MarkdownBlock: React.FC<{ content: string; components: any }> = React.memo(
  ({ content, components }) => {
    const processed = useMemo(() => processMarkdownContent(content), [content])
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
        table: ({ children }: any) => (
          <div className="table-wrapper chat-table-wrapper">
            <table>{children}</table>
          </div>
        ),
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
      <>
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
          return (
            <MarkdownBlock
              key={`md-${idx}`}
              content={block.content}
              components={markdownComponents}
            />
          )
        })}
        {hasMemoryFallback && (
          <div className="lumina-memory-block-wrap">
            <MemoryBadge content={memoryContent} />
          </div>
        )}
      </>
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
