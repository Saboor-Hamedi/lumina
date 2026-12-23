import { describe, expect, it } from 'vitest'
import {
  buildAttachmentEmbedMarkdown,
  extractImagePathsFromMarkdown,
  extractMermaidBlocksFromMarkdown,
  pickIncomingAttachment,
  resolveVaultAssetPath,
  sanitizeAttachmentName,
  upsertMermaidBlockInMarkdown
} from '../../../../../src/renderer/src/features/bot/botMedia'

describe('botMedia helpers', () => {
  it('extracts local Markdown and wiki image paths while skipping remote URLs', () => {
    const md = [
      '![Logo|200](.lumina/assets/Pasted%20image%201.png)',
      '![Web](https://example.com/pic.png)',
      '![[diagram-shot.webp|400]]',
      '![[not-an-image.canvas]]'
    ].join('\n')

    const imgs = extractImagePathsFromMarkdown(md)
    expect(imgs).toEqual([
      { alt: 'Logo', rawPath: '.lumina/assets/Pasted image 1.png' },
      { alt: 'diagram-shot.webp', rawPath: 'diagram-shot.webp' }
    ])
  })

  it('extracts and upserts fenced Mermaid blocks cleanly', () => {
    const md = '# Arch\n\n```mermaid\ngraph LR\nA --> B\n```\n\nNotes here.'
    expect(extractMermaidBlocksFromMarkdown(md)).toEqual(['graph LR\nA --> B'])

    const replaced = upsertMermaidBlockInMarkdown(md, 'graph TD\nX --> Y')
    expect(replaced.replaced).toBe(true)
    expect(replaced.updated).toContain('graph TD\nX --> Y')
    expect(replaced.updated).not.toContain('A --> B')
    expect(replaced.updated).toContain('Notes here.')

    const appended = upsertMermaidBlockInMarkdown('# Plain note', 'graph LR\nStart --> End')
    expect(appended.replaced).toBe(false)
    expect(appended.updated).toContain('```mermaid\ngraph LR\nStart --> End\n```')
  })

  it('resolves relative vault asset paths against workspacePath', () => {
    expect(resolveVaultAssetPath('.lumina/assets/a.png', 'B:\\vault')).toBe(
      'B:\\vault\\.lumina\\assets\\a.png'
    )
    expect(resolveVaultAssetPath('shot.png', 'B:\\vault')).toBe('B:\\vault\\.lumina\\assets\\shot.png')
    expect(resolveVaultAssetPath('C:\\pics\\photo.jpg', 'B:\\vault')).toBe('C:\\pics\\photo.jpg')
  })

  it('picks largest Telegram photo, documents, and voice notes cleanly', () => {
    const photo = pickIncomingAttachment({
      message_id: 42,
      chat: { id: 1, type: 'private' },
      date: 0,
      photo: [
        { file_id: 'small', width: 90, height: 90, file_size: 1000 },
        { file_id: 'large', width: 1280, height: 720, file_size: 50000 }
      ]
    })
    expect(photo?.kind).toBe('photo')
    expect(photo?.fileId).toBe('large')
    expect(photo?.fileName).toBe('telegram-photo-42.jpg')

    const doc = pickIncomingAttachment({
      message_id: 7,
      chat: { id: 1, type: 'private' },
      date: 0,
      document: { file_id: 'pdf1', file_name: 'my/bad:name?.pdf', mime_type: 'application/pdf' }
    })
    expect(doc?.kind).toBe('document')
    expect(doc?.fileName).toBe('my-bad-name-.pdf')

    const voice = pickIncomingAttachment({
      message_id: 9,
      chat: { id: 1, type: 'private' },
      date: 0,
      voice: { file_id: 'v1', duration: 4 }
    })
    expect(voice?.kind).toBe('voice')
    expect(voice?.fileName).toBe('telegram-voice-9.ogg')

    expect(sanitizeAttachmentName('notes', 'pdf')).toBe('notes.pdf')
    expect(buildAttachmentEmbedMarkdown('.lumina/assets/my pic.jpg', 'my pic.jpg', 'photo')).toBe(
      '![my pic.jpg](.lumina/assets/my%20pic.jpg)'
    )
    expect(buildAttachmentEmbedMarkdown('.lumina/assets/report.pdf', 'report.pdf', 'document')).toBe(
      '[report.pdf](.lumina/assets/report.pdf)'
    )
  })
})
