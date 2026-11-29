import React from 'react'
import { navigateToWorkspaceEntity } from '../services/entityResolver'
import { LuminaEntityMention } from './LuminaEntityMention'
import { handleExternalLinkClick } from '../../links/mediaModal'
import '../css/chatMentions.css'

/**
 * Global helper to find and navigate to a workspace entity (note, folder, PDF, image, diagram, code file, or brain doc).
 */
export const openNoteInEditor = (rawTitle?: string | null, contextFolder?: string): void => {
  if (!rawTitle) return
  navigateToWorkspaceEntity(rawTitle, contextFolder)
}

export interface ChatLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  href?: string
  children?: React.ReactNode
}

/**
 * ChatLink formats markdown links, wikilinks, and entity mentions inside chat bubbles.
 * External links invoke native OS browser navigation; internal workspace entities
 * render with their semantic icon (folder, note, PDF, image, diagram, code) and open on click.
 */
const extractNodeText = (node: React.ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractNodeText).join('')
  if (React.isValidElement(node)) return extractNodeText((node.props as any)?.children)
  return ''
}

export const ChatLink: React.FC<ChatLinkProps> = ({ href, children, ...props }) => {
  const isExternal = Boolean(href && /^(https?|mailto):/i.test(href))

  if (!isExternal || href?.startsWith('wikilink:') || href?.startsWith('folder:') || href?.startsWith('note:')) {
    const rawTarget = href
      ? href.replace(/^wikilink:/i, '')
      : extractNodeText(children)
    const preferFolder = Boolean(href && /^folder:/i.test(href))

    return (
      <LuminaEntityMention
        target={rawTarget}
        label={children}
        preferFolder={preferFolder}
      />
    )
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="chat-external-link"
      onClick={(e) => {
        if (href) {
          e.preventDefault()
          handleExternalLinkClick(href, extractNodeText(children) || undefined)
        }
      }}
      {...props}
    >
      {children}
    </a>
  )
}

export const LuminaChatLink = ChatLink
export default ChatLink
