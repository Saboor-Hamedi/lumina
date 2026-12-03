import * as aiSdk from 'ai'
import type { AIToolExecutionResult } from '../types/ai.types'
import { confirmWorkspaceChange, getActivePermissionMode } from './confirmWorkspaceChange'
import { recordAIFileSnapshot } from '../safety'

interface SingleEditHunk {
  sectionHeader?: string
  search?: string
  replace?: string
  text?: string
  insertAfter?: string
  insertBefore?: string
  position?: string
  startLine?: number
  endLine?: number
}

interface UpdateFileInput extends SingleEditHunk {
  title: string
  folder?: string
  content?: string
  edits?: SingleEditHunk[]
}

export const updateFileTool = aiSdk.tool({
  description:
    'Update an existing file with targeted precision. ALWAYS prefer `sectionHeader`, `search` & `replace`, `startLine` & `endLine`, `edits` (multi-hunk batch), `insertAfter`, or `insertBefore` to edit specific paragraphs, sections, lines, or blocks without wiping the rest of the file. Only use full `content` when complete document rewrite is explicitly requested.',
  inputSchema: aiSdk.jsonSchema<UpdateFileInput>({
    type: 'object',
    properties: {
      title: { type: 'string', description: 'The file title to update (or "current" for active note)' },
      folder: {
        type: 'string',
        description: 'Optional workspace-relative folder to disambiguate notes with the same title.'
      },
      sectionHeader: {
        type: 'string',
        description:
          'Markdown section heading (e.g. "## Features", "### Summary", or "Features") to replace or update only that specific section.'
      },
      search: {
        type: 'string',
        description:
          'Exact text, line, or block in the file to find and replace. Keep this as specific as possible.'
      },
      replace: {
        type: 'string',
        description: 'New text, section content, or code to insert in place of `search`, `startLine`..`endLine`, or under `sectionHeader`.'
      },
      text: {
        type: 'string',
        description: 'New text, paragraph, or section content to update into the note.'
      },
      startLine: {
        type: 'number',
        description: 'Optional 1-indexed start line number for line-range replacement (used with `endLine` and `replace`).'
      },
      endLine: {
        type: 'number',
        description: 'Optional 1-indexed end line number (inclusive) for line-range replacement.'
      },
      insertAfter: {
        type: 'string',
        description: 'Text, line, or heading in the file after which to insert the new content.'
      },
      insertBefore: {
        type: 'string',
        description: 'Text, line, or heading in the file before which to insert the new content.'
      },
      position: {
        type: 'string',
        description: 'Where to insert content. Use "top" to place right below the title header (ideal for wikilinks and summaries), or "bottom".'
      },
      edits: {
        type: 'array',
        description: 'Optional list of sequential targeted edits (each with search/replace, sectionHeader/replace, or startLine/endLine/replace) to apply in a single atomic update.',
        items: {
          type: 'object',
          properties: {
            sectionHeader: { type: 'string' },
            search: { type: 'string' },
            replace: { type: 'string' },
            text: { type: 'string' },
            startLine: { type: 'number' },
            endLine: { type: 'number' },
            insertAfter: { type: 'string' },
            insertBefore: { type: 'string' },
            position: { type: 'string' }
          }
        }
      },
      content: {
        type: 'string',
        description:
          'Full document markdown content. ONLY use if the user explicitly requested a complete rewrite of the entire file.'
      }
    },
    required: ['title']
  }),
  execute: async ({
    title,
    folder,
    search,
    replace,
    text,
     startLine,
    endLine,
    insertAfter,
    insertBefore,
    position,
    edits,
    content,
    sectionHeader
  }): Promise<AIToolExecutionResult> => {
    const { useWorkspaceStore } = await import('../../../core/store/workspaceStore')
    const { collectWorkspaceFolders, matchFolderByQuery, normalizeTitle } = await import(
      '../services/prompt/mentionResolver'
    )
    const vs = (useWorkspaceStore as any).getState()
    const snippets = (Array.isArray(vs.notes) && vs.notes.length > 0 ? vs.notes : vs.snippets) || []
    const knownFolders = collectWorkspaceFolders(snippets, vs.folders || [])

    const rawInput = (title || '').trim().replace(/^@/, '').replace(/\\/g, '/').replace(/\.md$/i, '')
    let cleanTitle = rawInput.toLowerCase()
    let cleanFolder = (folder || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase()
    if (/^(?:root|workspace root|vault root|project root|workspace|vault|\.)$/i.test(cleanFolder)) {
      cleanFolder = ''
    }
    if (rawInput.includes('/')) {
      const parts = rawInput.split('/').filter(Boolean)
      cleanTitle = (parts.pop() || '').toLowerCase()
      const titleFolder = parts.join('/').toLowerCase()
      cleanFolder = cleanFolder ? `${cleanFolder}/${titleFolder}` : titleFolder
    }
    const resolvedCleanFolder = cleanFolder
      ? (matchFolderByQuery(cleanFolder, knownFolders) || cleanFolder).toLowerCase()
      : ''

    const matchesFolder = (note: any) => {
      if (!cleanFolder) return true
      const noteFolder = String(note?.folderId || '')
        .replace(/\\/g, '/')
        .replace(/^\/+|\/+$/g, '')
        .toLowerCase()
      return noteFolder === cleanFolder || noteFolder === resolvedCleanFolder
    }

    let target: any = null

    // Prefer active open note if it matches or if requested as 'current'
    const activeNote = vs.selectedNote || vs.selectedSnippet
    if (activeNote && matchesFolder(activeNote)) {
      const activeTitle = (activeNote.title || '').toLowerCase().replace(/\.md$/, '')
      if (
        cleanTitle === 'current' ||
        !cleanTitle ||
        activeTitle === cleanTitle ||
        normalizeTitle(activeTitle) === normalizeTitle(cleanTitle) ||
        activeTitle.includes(cleanTitle) ||
        cleanTitle.includes(activeTitle)
      ) {
        target = activeNote
      }
    }

    if (!target) {
      if (cleanTitle === 'current' || !cleanTitle) {
        target = activeNote || (snippets.length > 0 ? snippets[0] : null)
      } else {
        target = snippets.find(
          (s: any) =>
            matchesFolder(s) &&
            ((s.title || '').toLowerCase().replace(/\.md$/, '') === cleanTitle ||
              normalizeTitle(s.title) === normalizeTitle(cleanTitle))
        )
        if (!target && cleanFolder) {
          target = snippets.find(
            (s: any) =>
              (s.title || '').toLowerCase().replace(/\.md$/, '') === cleanTitle ||
              normalizeTitle(s.title) === normalizeTitle(cleanTitle)
          )
        }
        if (!target) {
          target = snippets.find(
            (s: any) => matchesFolder(s) && (s.title || '').toLowerCase().includes(cleanTitle)
          )
        }
        if (!target) {
          target = snippets.find((s: any) => (s.title || '').toLowerCase().includes(cleanTitle))
        }
        if (!target && activeNote && !cleanFolder) {
          target = activeNote
        }
      }
    }

    if (!target) return { success: false, error: `File "${title}" not found.` }

    const currentCode =
      vs.drafts?.[target.id] !== undefined ? vs.drafts[target.id] : target.code || ''

    const normalize = (str: string) =>
      (str || '')
        .replace(/\r\n/g, '\n')
        .replace(/[“”]/g, '"')
        .replace(/[‘’]/g, "'")
        .replace(/[—–]/g, '--')
        .replace(/[ \t]+/g, ' ')

    const effectiveReplace = replace !== undefined ? replace : text
    let effectiveHeader = sectionHeader

    if (
      !effectiveHeader &&
      search === undefined &&
      startLine === undefined &&
      endLine === undefined &&
      (!Array.isArray(edits) || edits.length === 0) &&
      insertAfter === undefined &&
      insertBefore === undefined &&
      position === undefined &&
      content === undefined &&
      effectiveReplace !== undefined
    ) {
      effectiveHeader = 'Opening'
    }

    let newCode = currentCode
    let writtenText = effectiveReplace || content || ''
    let diffPreview = ''
    let summaryText = `Updated **${target.title}**`
    let changePos: number | null = null
    let changeLine: number | null = null

    if (Array.isArray(edits) && edits.length > 0) {
      let workingCode = currentCode
      const appliedSummaries: string[] = []
      const writtenChunks: string[] = []

      for (let idx = 0; idx < edits.length; idx++) {
        const hunk = edits[idx]
        const hunkReplace = hunk.replace !== undefined ? hunk.replace : (hunk.text ?? '')
        if (typeof hunk.startLine === 'number' && typeof hunk.endLine === 'number') {
          const lines = workingCode.split('\n')
          const sLine = Math.max(1, Math.floor(hunk.startLine))
          const eLine = Math.min(lines.length, Math.max(sLine, Math.floor(hunk.endLine)))
          const before = lines.slice(0, sLine - 1)
          const after = lines.slice(eLine)
          workingCode = [...before, hunkReplace, ...after].join('\n')
          if (changeLine === null) changeLine = sLine
          appliedSummaries.push(`lines ${sLine}-${eLine}`)
          writtenChunks.push(hunkReplace)
        } else if (hunk.sectionHeader) {
          const hLines = workingCode.split('\n')
          const cleanH = hunk.sectionHeader.trim().replace(/^#{1,6}\s*/, '').toLowerCase()
          let mIdx = -1
          let mLevel = 2
          let mFull = ''
          for (let i = 0; i < hLines.length; i++) {
            const hm = hLines[i].match(/^(#{1,6})\s+(.*)$/)
            if (hm && (hm[2].trim().toLowerCase() === cleanH || hm[2].trim().toLowerCase().includes(cleanH))) {
              mIdx = i
              mLevel = hm[1].length
              mFull = hLines[i]
              break
            }
          }
          if (mIdx !== -1) {
            let eIdx = hLines.length
            for (let j = mIdx + 1; j < hLines.length; j++) {
              const nh = hLines[j].match(/^(#{1,6})\s+/)
              if (nh && (mLevel === 1 || nh[1].length <= mLevel)) {
                eIdx = j
                break
              }
            }
            const cleanBody = hunkReplace.trim().replace(/^#{1,6}\s+[^\r\n]+[\r\n]*/, '').trim()
            workingCode = [...hLines.slice(0, mIdx + 1), '', cleanBody, '', ...hLines.slice(eIdx)].join('\n')
            if (changeLine === null) changeLine = mIdx + 1
            appliedSummaries.push(`section "${mFull}"`)
            writtenChunks.push(cleanBody)
          } else {
            const formatted = hunk.sectionHeader.trim().startsWith('#') ? hunk.sectionHeader.trim() : `## ${hunk.sectionHeader.trim()}`
            workingCode = workingCode.trimEnd() + `\n\n${formatted}\n\n${hunkReplace.trim()}\n`
            appliedSummaries.push(`added section "${formatted}"`)
            writtenChunks.push(hunkReplace.trim())
          }
        } else if (hunk.search !== undefined && hunk.search !== '') {
          if (workingCode.includes(hunk.search)) {
            if (changePos === null) changePos = workingCode.indexOf(hunk.search)
            workingCode = workingCode.replace(hunk.search, hunkReplace)
            appliedSummaries.push(`hunk #${idx + 1}`)
            writtenChunks.push(hunkReplace)
          } else {
            const escaped = hunk.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            const regex = new RegExp(escaped, 'i')
            if (regex.test(workingCode)) {
              if (changePos === null) changePos = workingCode.search(regex)
              workingCode = workingCode.replace(regex, hunkReplace)
              appliedSummaries.push(`hunk #${idx + 1}`)
              writtenChunks.push(hunkReplace)
            } else {
              const availableHeadings = (workingCode.match(/^#{1,6}\s+.+$/gm) || []).slice(0, 15)
              return {
                success: false,
                title: target.title,
                error: `Edit hunk #${idx + 1} search text not found in "${target.title}": "${hunk.search.slice(0, 80)}". No changes were saved.`,
                availableHeadings
              }
            }
          }
        } else if (hunk.insertAfter) {
          const idxPos = workingCode.indexOf(hunk.insertAfter.trim())
          if (idxPos !== -1) {
            const ins = idxPos + hunk.insertAfter.trim().length
            workingCode = workingCode.slice(0, ins) + '\n\n' + hunkReplace.trim() + '\n' + workingCode.slice(ins)
            appliedSummaries.push(`insertAfter #${idx + 1}`)
            writtenChunks.push(hunkReplace.trim())
          }
        } else if (hunk.insertBefore) {
          const idxPos = workingCode.indexOf(hunk.insertBefore.trim())
          if (idxPos !== -1) {
            workingCode = workingCode.slice(0, idxPos) + hunkReplace.trim() + '\n\n' + workingCode.slice(idxPos)
            appliedSummaries.push(`insertBefore #${idx + 1}`)
            writtenChunks.push(hunkReplace.trim())
          }
        }
      }

      newCode = workingCode
      writtenText = writtenChunks.join('\n\n')
      summaryText = `Applied ${appliedSummaries.length} targeted edits to **${target.title}**`
      diffPreview = `\`\`\`markdown\n${writtenText.slice(0, 400)}\n\`\`\``
    } else if (typeof startLine === 'number' && typeof endLine === 'number' && effectiveReplace !== undefined) {
      const lines = currentCode.split('\n')
      const sLine = Math.max(1, Math.floor(startLine))
      const eLine = Math.min(lines.length, Math.max(sLine, Math.floor(endLine)))
      const before = lines.slice(0, sLine - 1)
      const after = lines.slice(eLine)
      newCode = [...before, effectiveReplace, ...after].join('\n')
      writtenText = effectiveReplace
      changeLine = sLine
      changePos = before.join('\n').length + (before.length > 0 ? 1 : 0)
      summaryText = `Updated lines ${sLine}–${eLine} in **${target.title}**`
      diffPreview = `\`\`\`markdown\n${effectiveReplace.trim()}\n\`\`\``
    } else if (position === 'top' && effectiveReplace !== undefined) {
      const titleMatch = currentCode.match(/^#\s+[^\r\n]+[\r\n]*/m)
      if (titleMatch) {
        const afterTitleIndex = (titleMatch.index || 0) + titleMatch[0].length
        newCode = currentCode.slice(0, afterTitleIndex) + '\n' + effectiveReplace.trim() + '\n\n' + currentCode.slice(afterTitleIndex).replace(/^\n+/, '')
        changePos = afterTitleIndex + 1
        changeLine = 2
      } else {
        newCode = effectiveReplace.trim() + '\n\n' + currentCode
        changePos = 0
        changeLine = 1
      }
      writtenText = effectiveReplace.trim()
      summaryText = `Added top references to **${target.title}**`
      diffPreview = `\`\`\`markdown\n${effectiveReplace.trim()}\n\`\`\``
    } else if (effectiveHeader && effectiveReplace !== undefined) {
      const cleanHeader = effectiveHeader.trim()
      const headerTitle = cleanHeader.replace(/^#{1,6}\s*/, '').trim().toLowerCase()
      const isIntroRequest =
        /^(intro|introduction|opening|opening paragraph|first paragraph|overview|summary|lead|top)$/i.test(
          headerTitle
        ) || headerTitle === (target.title || '').toLowerCase()

      const lines = currentCode.split('\n')

      if (isIntroRequest) {
        // Smart update for opening/introduction before first heading
        let titleLineIdx = -1
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].match(/^#\s+/)) {
            titleLineIdx = i
            break
          }
        }

        let firstSubheadingIdx = lines.length
        const searchStart = titleLineIdx !== -1 ? titleLineIdx + 1 : 0
        for (let j = searchStart; j < lines.length; j++) {
          if (lines[j].match(/^#{1,6}\s+/)) {
            firstSubheadingIdx = j
            break
          }
        }

        let cleanBody = effectiveReplace.trim()
        cleanBody = cleanBody.replace(/^#\s+[^\r\n]+[\r\n]*/, '').trim()

        const beforeLines = titleLineIdx !== -1 ? lines.slice(0, titleLineIdx + 1) : []
        const afterLines = lines.slice(firstSubheadingIdx)
        newCode = [...beforeLines, '', cleanBody, '', ...afterLines].join('\n')
        writtenText = cleanBody
        summaryText = `Updated opening section in **${target.title}**`
        diffPreview = `\`\`\`markdown\n${cleanBody}\n\`\`\``
        changeLine = titleLineIdx !== -1 ? titleLineIdx + 2 : 1
        changePos = beforeLines.length > 0 ? beforeLines.join('\n').length + 1 : 0
      } else {
        let matchLineIndex = -1
        let matchHeaderLevel = 2
        let matchFullHeader = ''

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]
          const hMatch = line.match(/^(#{1,6})\s+(.*)$/)
          if (hMatch) {
            const level = hMatch[1].length
            const lineText = hMatch[2].trim().toLowerCase()
            const cleanLineText = lineText.replace(/^[0-9.\s\-_:]+/, '').trim()

            if (
              lineText === headerTitle ||
              cleanLineText === headerTitle ||
              lineText.includes(headerTitle) ||
              headerTitle.includes(cleanLineText)
            ) {
              matchLineIndex = i
              matchHeaderLevel = level
              matchFullHeader = line
              break
            }
          }
        }

        if (matchLineIndex !== -1) {
          let endLineIndex = lines.length
          for (let j = matchLineIndex + 1; j < lines.length; j++) {
            const nextH = lines[j].match(/^(#{1,6})\s+/)
            if (nextH) {
              if (matchHeaderLevel === 1 || nextH[1].length <= matchHeaderLevel) {
                endLineIndex = j
                break
              }
            }
          }

          let cleanBody = effectiveReplace.trim()
          const leadingHeadingMatch = cleanBody.match(/^#{1,6}\s+[^\r\n]+[\r\n]*/)
          if (leadingHeadingMatch) {
            const headingText = leadingHeadingMatch[0].replace(/^#{1,6}\s*/, '').trim().toLowerCase()
            if (
              headingText === headerTitle ||
              headerTitle.includes(headingText) ||
              headingText.includes(headerTitle) ||
              headingText === (target.title || '').toLowerCase()
            ) {
              cleanBody = cleanBody.slice(leadingHeadingMatch[0].length).trim()
            }
          }

          const beforeLines = lines.slice(0, matchLineIndex + 1)
          const afterLines = lines.slice(endLineIndex)
          newCode = [...beforeLines, '', cleanBody, '', ...afterLines].join('\n')
          writtenText = `${matchFullHeader}\n\n${cleanBody}`
          summaryText = `Updated section \`${matchFullHeader}\` in **${target.title}**`
          diffPreview = `\`\`\`markdown\n${matchFullHeader}\n\n${cleanBody}\n\`\`\``
          changeLine = matchLineIndex + 1
          changePos = beforeLines.join('\n').length + 1
        } else {
          const formattedHeader = cleanHeader.startsWith('#') ? cleanHeader : `## ${effectiveHeader.trim()}`
          const newSection = `\n\n${formattedHeader}\n\n${effectiveReplace.trim()}\n`
          newCode = currentCode.trimEnd() + newSection
          writtenText = newSection
          summaryText = `Added section \`${formattedHeader}\` to **${target.title}**`
          diffPreview = `\`\`\`markdown\n${formattedHeader}\n\n${effectiveReplace.trim()}\n\`\`\``
          changePos = currentCode.trimEnd().length + 2
        }
      }
    } else if (insertAfter !== undefined && replace !== undefined) {
      const trimmedTarget = insertAfter.trim()
      let index = currentCode.indexOf(trimmedTarget)
      if (index === -1) {
        const normCurrent = currentCode.replace(/\r\n/g, '\n')
        const normTarget = trimmedTarget.replace(/\r\n/g, '\n')
        index = normCurrent.indexOf(normTarget)
      }

      if (index !== -1) {
        const insertionPoint = index + trimmedTarget.length
        newCode = currentCode.slice(0, insertionPoint) + '\n\n' + replace.trim() + '\n' + currentCode.slice(insertionPoint)
        changePos = insertionPoint + 2
      } else {
        const lines = currentCode.split('\n')
        const lowerTarget = trimmedTarget.toLowerCase()
        let foundLine = -1
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(lowerTarget)) {
            foundLine = i
            break
          }
        }

        if (foundLine !== -1) {
          const beforeLines = lines.slice(0, foundLine + 1)
          const afterLines = lines.slice(foundLine + 1)
          newCode = [...beforeLines, '', replace.trim(), '', ...afterLines].join('\n')
          changeLine = foundLine + 2
          changePos = beforeLines.join('\n').length + 1
        } else {
          newCode = currentCode.trimEnd() + '\n\n' + replace.trim() + '\n'
          changePos = currentCode.trimEnd().length + 2
        }
      }
      writtenText = replace.trim()
      summaryText = `Inserted updates into **${target.title}**`
      diffPreview = `\`\`\`markdown\n${replace.trim()}\n\`\`\``
    } else if (insertBefore !== undefined && replace !== undefined) {
      const trimmedTarget = insertBefore.trim()
      let index = currentCode.indexOf(trimmedTarget)
      if (index === -1) {
        const normCurrent = currentCode.replace(/\r\n/g, '\n')
        const normTarget = trimmedTarget.replace(/\r\n/g, '\n')
        index = normCurrent.indexOf(normTarget)
      }

      if (index !== -1) {
        newCode = currentCode.slice(0, index) + replace.trim() + '\n\n' + currentCode.slice(index)
        changePos = index
      } else {
        const lines = currentCode.split('\n')
        const lowerTarget = trimmedTarget.toLowerCase()
        let foundLine = -1
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(lowerTarget)) {
            foundLine = i
            break
          }
        }

        if (foundLine !== -1) {
          const beforeLines = lines.slice(0, foundLine)
          const afterLines = lines.slice(foundLine)
          newCode = [...beforeLines, replace.trim(), '', ...afterLines].join('\n')
          changeLine = foundLine + 1
          changePos = beforeLines.join('\n').length
        } else {
          newCode = replace.trim() + '\n\n' + currentCode
          changePos = 0
          changeLine = 1
        }
      }
      writtenText = replace.trim()
      summaryText = `Prepended updates to **${target.title}**`
      diffPreview = `\`\`\`markdown\n${replace.trim()}\n\`\`\``
    } else if (search !== undefined) {
      const normSearch = normalize(search).trim()
      const words = normSearch.split(/\s+/).filter(Boolean)

      if (search === '') {
        newCode = (replace ?? '') + '\n' + currentCode
        writtenText = replace ?? ''
        summaryText = `Updated top of **${target.title}**`
        changePos = 0
        changeLine = 1
      } else if (currentCode.includes(search)) {
        changePos = currentCode.indexOf(search)
        newCode = currentCode.replace(search, replace ?? '')
        writtenText = replace ?? ''
        summaryText = `Updated targeted section in **${target.title}**`
      } else {
        const blocks = currentCode.split(/\n{2,}/)
        let matchedBlockIdx = -1

        for (let i = 0; i < blocks.length; i++) {
          const block = blocks[i]
          const normBlock = normalize(block).trim()

          if (normBlock === normSearch || normBlock.includes(normSearch) || normSearch.includes(normBlock)) {
            matchedBlockIdx = i
            break
          }

          if (words.length >= 4) {
            const startWords = words.slice(0, Math.min(5, words.length)).join(' ').toLowerCase()
            const endWords = words.slice(-Math.min(4, words.length)).join(' ').toLowerCase()
            const lowerBlock = normBlock.toLowerCase()
            if (lowerBlock.includes(startWords) && lowerBlock.includes(endWords)) {
              matchedBlockIdx = i
              break
            }
          }
        }

        if (matchedBlockIdx !== -1) {
          let lineCount = 1
          for (let k = 0; k < matchedBlockIdx; k++) {
            lineCount += blocks[k].split('\n').length + 1
          }
          changeLine = lineCount

          let cleanReplace = (replace ?? '').trim()
          const blockHeading = blocks[matchedBlockIdx].match(/^(#{1,6}\s+[^\r\n]+[\r\n]*)/)
          if (blockHeading && !/^#{1,6}\s+/.test(cleanReplace)) {
            cleanReplace = blockHeading[1].trim() + '\n\n' + cleanReplace
          }

          blocks[matchedBlockIdx] = cleanReplace
          newCode = blocks.join('\n\n')
          writtenText = cleanReplace
          summaryText = `Updated targeted paragraph in **${target.title}**`
          changePos = blocks.slice(0, matchedBlockIdx).join('\n\n').length + 2
        } else {
          const currentLines = currentCode.split('\n')
          const searchLines = normSearch.split('\n').map((l: string) => l.trim()).filter(Boolean)
          let matchIdx = -1
          let matchLen = 0

          if (searchLines.length > 0) {
            for (let i = 0; i <= currentLines.length - searchLines.length; i++) {
              let allMatch = true
              for (let j = 0; j < searchLines.length; j++) {
                if (normalize(currentLines[i + j]).trim() !== searchLines[j]) {
                  allMatch = false
                  break
                }
              }
              if (allMatch) {
                matchIdx = i
                matchLen = searchLines.length
                break
              }
            }
          }

          if (matchIdx !== -1) {
            const before = currentLines.slice(0, matchIdx).join('\n')
            const after = currentLines.slice(matchIdx + matchLen).join('\n')
            newCode = (before ? before + '\n' : '') + (effectiveReplace ?? '') + (after ? '\n' + after : '')
            writtenText = effectiveReplace ?? ''
            summaryText = `Updated targeted block in **${target.title}**`
            changeLine = matchIdx + 1
            changePos = before ? before.length + 1 : 0
          } else {
            const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            const regex = new RegExp(escaped, 'i')
            if (regex.test(currentCode)) {
              changePos = currentCode.search(regex)
              newCode = currentCode.replace(regex, effectiveReplace ?? '')
              writtenText = effectiveReplace ?? ''
              summaryText = `Updated targeted section in **${target.title}**`
            } else {
              const availableHeadings = (currentCode.match(/^#{1,6}\s+.+$/gm) || []).slice(0, 15)
              return {
                success: false,
                title: target.title,
                error: `Target text to replace was not found in "${target.title}". File was NOT modified to prevent accidental data loss. Tip: use checkFile or readFile to inspect exact lines/headings, or pass sectionHeader / startLine & endLine.`,
                availableHeadings
              }
            }
          }
        }
      }
      diffPreview = `\`\`\`markdown\n${effectiveReplace ?? ''}\n\`\`\``
    } else if (content !== undefined) {
      const trimmedContent = content.trim()
      const contentLines = trimmedContent.split('\n')
      const firstLine = contentLines[0] || ''
      const hasHeading = /^#{1,6}\s+/.test(firstLine)

      const isMuchShorter = currentCode.length > 400 && trimmedContent.length < currentCode.length * 0.5
      const isMissingMainTitle = !firstLine.startsWith('# ')

      if (isMuchShorter && isMissingMainTitle) {
        const currentLines = currentCode.split('\n')
        if (hasHeading) {
          const hMatch = firstLine.match(/^(#{1,6})\s+(.*)$/)
          const level = hMatch ? hMatch[1].length : 2
          const hText = hMatch ? hMatch[2].trim().toLowerCase() : ''

          let matchIdx = -1
          for (let i = 0; i < currentLines.length; i++) {
            const lMatch = currentLines[i].match(/^(#{1,6})\s+(.*)$/)
            if (lMatch && (lMatch[2].toLowerCase().includes(hText) || hText.includes(lMatch[2].toLowerCase()))) {
              matchIdx = i
              break
            }
          }

          if (matchIdx !== -1) {
            let endIdx = currentLines.length
            for (let j = matchIdx + 1; j < currentLines.length; j++) {
              const nH = currentLines[j].match(/^(#{1,6})\s+/)
              if (nH && nH[1].length <= level) {
                endIdx = j
                break
              }
            }
            const beforeLines = currentLines.slice(0, matchIdx)
            newCode = [...beforeLines, trimmedContent, '', ...currentLines.slice(endIdx)].join('\n')
            writtenText = trimmedContent
            summaryText = `Updated section \`${firstLine}\` in **${target.title}**`
            changeLine = matchIdx + 1
            changePos = beforeLines.length > 0 ? beforeLines.join('\n').length + 1 : 0
          } else {
            newCode = currentCode.trimEnd() + '\n\n' + trimmedContent + '\n'
            writtenText = trimmedContent
            summaryText = `Appended updates to **${target.title}**`
            changePos = currentCode.trimEnd().length + 2
          }
        } else {
          let titleLineIdx = -1
          for (let i = 0; i < currentLines.length; i++) {
            if (currentLines[i].match(/^#\s+/)) {
              titleLineIdx = i
              break
            }
          }

          let firstSubheadingIdx = currentLines.length
          const searchStart = titleLineIdx !== -1 ? titleLineIdx + 1 : 0
          for (let j = searchStart; j < currentLines.length; j++) {
            if (currentLines[j].match(/^#{1,6}\s+/)) {
              firstSubheadingIdx = j
              break
            }
          }

          const beforeLines = titleLineIdx !== -1 ? currentLines.slice(0, titleLineIdx + 1) : []
          const afterLines = currentLines.slice(firstSubheadingIdx)
          newCode = [...beforeLines, '', trimmedContent, '', ...afterLines].join('\n')
          writtenText = trimmedContent
          summaryText = `Updated opening section in **${target.title}**`
          changeLine = titleLineIdx !== -1 ? titleLineIdx + 2 : 1
          changePos = beforeLines.length > 0 ? beforeLines.join('\n').length + 1 : 0
        }
      } else {
        newCode = content
        writtenText = content
        summaryText = `Updated **${target.title}**`
      }
      diffPreview = `\`\`\`markdown\n${writtenText.slice(0, 300)}${writtenText.length > 300 ? '...' : ''}\n\`\`\``
    } else {
      return {
        success: false,
        error: 'Must provide `sectionHeader`, `search` & `replace`, `startLine` & `endLine`, `edits`, `insertAfter`, `insertBefore`, or `content`'
      }
    }

    // Auto-heal duplicate consecutive headings if any were created
    newCode = newCode.replace(/^(#{1,6}\s+[^\r\n]+)\r?\n+(?:\1\r?\n*)+/gm, '$1\n\n')

    const newWordCounts = new Map<string, number>()
    for (const word of newCode.match(/\S+/g) || []) {
      const key = word.toLocaleLowerCase()
      newWordCounts.set(key, (newWordCounts.get(key) || 0) + 1)
    }
    const oldWordCounts = new Map<string, number>()
    for (const word of currentCode.match(/\S+/g) || []) {
      const key = word.toLocaleLowerCase()
      oldWordCounts.set(key, (oldWordCounts.get(key) || 0) + 1)
    }
    let removedWords = 0
    for (const [word, count] of oldWordCounts) {
      removedWords += Math.max(0, count - (newWordCounts.get(word) || 0))
    }
    if (removedWords > 0 && getActivePermissionMode() !== 'review') {
      const confirmed = await confirmWorkspaceChange(
        'replace',
        [target.folderId, target.title].filter(Boolean).join('/'),
        `This edit removes or replaces existing text (up to ${removedWords} word${removedWords === 1 ? '' : 's'}). You can review and undo the completed edit from Workspace Changes.`
      )
      if (!confirmed) return { success: false, error: 'Edit cancelled; the note was not changed.', cancelled: true }
    }

    const isCurrentlySelected = vs.selectedNote?.id === target.id

    try {
      const { streamCodeToEditor } = await import('../services/editorStreamer')
      await streamCodeToEditor({
        targetId: target.id,
        oldCode: currentCode,
        newCode: newCode,
        changePos,
        changeLine,
        scrollToBottom: false,
        isCurrentlySelected
      })
    } catch (_) {
      window.dispatchEvent(
        new CustomEvent('ai-saved-snippet', {
          detail: {
            id: target.id,
            code: newCode,
            title: target.title,
            changePos,
            changeLine,
            scrollToBottom: false
          }
        })
      )
    }

    recordAIFileSnapshot({
      action: 'update',
      targetPath: [target.folderId, target.title].filter(Boolean).join('/'),
      noteId: target.id,
      previousNote: target
    })

    const saveAction = vs.saveNote || vs.saveSnippet
    const updated = saveAction ? await saveAction({ ...target, code: newCode }) : null
    if (isCurrentlySelected && vs.setSelectedNote) {
      vs.setSelectedNote(updated || { ...target, code: newCode })
    }

    // Compare the full before/after documents so targeted edits report replaced
    // words as both removals and additions, even when the total length is equal.
    let addedWords = 0
    for (const [word, count] of newWordCounts) {
      addedWords += Math.max(0, count - (oldWordCounts.get(word) || 0))
    }

    const diffBadge = `(+${addedWords}${removedWords > 0 ? `, -${removedWords}` : ''})`
    const didChange = newCode !== currentCode
    const lineCount = newCode ? newCode.split(/\r?\n/).length : 0
    const charDelta = newCode.length - currentCode.length
    const headings = (newCode.match(/^#{1,6}\s+.+$/gm) || []).slice(0, 12)

    return {
      success: true,
      id: target.id,
      title: target.title,
      folderId: target.folderId || '',
      addedWords,
      removedWords,
      previousContent: currentCode,
      newContent: newCode,
      writtenContent: writtenText || newCode,
      diffPreview: diffPreview,
      verification: {
        verified: true,
        changed: didChange,
        lineCount,
        charDelta,
        headings
      },
      summary: `✏️ Updated [[${target.title}]] ${diffBadge}`,
      instruction_to_ai: didChange
        ? 'Targeted update applied and verified. Highlight the updated part concisely in your walkthrough.'
        : 'Note: the resulting file content was identical to the previous content (no-op). If you intended a change, inspect exact headings/text and retry.'
    }
  }
})
