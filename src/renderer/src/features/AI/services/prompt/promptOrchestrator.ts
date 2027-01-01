/**
 * ============================================================================
 * Lumina AI Prompt Orchestrator
 * ============================================================================
 * 
 * Central coordinator for composing the rich system prompt for LLMs:
 * 
 * 1. Persona & Mode Selection:
 *    - Injects base operational mode guidelines (Chat Mode vs Execution Mode).
 *    - Binds visual theme and editor typography settings.
 *    - Integrates native intelligence, interactive badges, and tool documentation.
 * 
 * 2. Multi-Tier Workspace Context Injection:
 *    - Tier 1: User @-mentioned notes (highest priority, 25k limit).
 *    - Tier 2: Implicitly referenced notes from prompt text.
 *    - Tier 3: Currently active editor tab (even if unsaved draft buffer).
 *    - Tier 4: Background open tabs.
 *    - Tier 5: Semantic RAG chunks (from vector embeddings).
 * 
 * 3. Knowledge Base & Topology:
 *    - Built-in Lumina product documentation (RAG).
 *    - Existing files catalog & folder hierarchy.
 *    - Knowledge graph 1-2 hop backlinks and forward links.
 *    - Dynamic intent exemplars (DIAGNOSTICS, AUDIT_WIKILINKS, QUERY_INDEX).
 */

import { extractGraphContext } from '../graphContext'
import { luminaLiveVoice } from '../../../voice'
import { getDynamicExemplars } from '../intentRouter'
import type { IntentCategoryType } from '../intentRouter'
// @ts-ignore
import { luminaMemory } from '../../../../core/ai/memory'
import type { AIModeConfig, MentionItem } from '../../types/ai.types'
import type { SafeUserSettings } from './contextRetriever'
import { truncateForContext } from './contextRetriever'
import { collectWorkspaceFolders } from './mentionResolver'
import { classifySnippetEntityType } from '../entityResolver'
import {
  formatPdfHitsForPrompt,
  isPdfSnippetOrPath,
  resolvePdfRelativePath,
  searchPdfIndex
} from '../../../media/pdf'
import { formatCanvasForPrompt, isCanvasSnippetOrPath } from './canvasContextFormatter'
import {
  buildSettingsAwarenessBlock,
  buildLuminaIntelligenceBlock,
  buildChatModeInstructions,
  buildExecutionModeInstructions,
  getIntentDirectives
} from './promptDirectives'

export interface BuildSystemPromptParams {
  modeCfg: AIModeConfig
  mentionedSnippets?: MentionItem[]
  requestedFiles?: any[]
  requestedBrainDocs?: any[]
  vaultContext?: Array<{ file: string; text: string; score: number }>
  vaultAccessNote?: string
  allSnippets?: any[]
  allFolders?: string[]
  selectedSnippet?: any | null
  drafts?: Record<string, string>
  contextSnippets?: any[]
  detectedIntent?: IntentCategoryType | null
  message?: string
  activeTheme?: string
  userSettings?: SafeUserSettings
}

/**
 * Builds the full system prompt string tailored to the active mode and workspace context.
 */
export const buildSystemPrompt = async ({
  modeCfg,
  mentionedSnippets = [],
  requestedFiles = [],
  requestedBrainDocs = [],
  vaultContext = [],
  vaultAccessNote = '',
  allSnippets = [],
  allFolders = [],
  selectedSnippet = null,
  drafts = {},
  contextSnippets = [],
  detectedIntent = null,
  message = '',
  activeTheme = 'Porcelain',
  userSettings
}: BuildSystemPromptParams): Promise<string> => {
  const isExecutionMode =
    modeCfg.enableTools !== false ||
    detectedIntent === 'DIAGNOSTICS' ||
    detectedIntent === 'AUDIT_WIKILINKS' ||
    detectedIntent === 'QUERY_INDEX'

  // Load persistent user profile & facts from memory.json
  await (luminaMemory as any).loadMemory()
  const userMemoryBlock = (luminaMemory as any).getPromptBlock()

  const settingsAwarenessBlock = buildSettingsAwarenessBlock(userSettings, modeCfg, activeTheme)
  const luminaIntelligenceBlock = buildLuminaIntelligenceBlock()

  // Base prompt: Chat mode vs Execution mode
  let systemPrompt = !isExecutionMode
    ? buildChatModeInstructions(
        modeCfg,
        settingsAwarenessBlock,
        luminaIntelligenceBlock,
        vaultAccessNote,
        userMemoryBlock
      )
    : buildExecutionModeInstructions(
        modeCfg,
        settingsAwarenessBlock,
        luminaIntelligenceBlock,
        vaultAccessNote,
        userMemoryBlock
      )

  // ── Tier 1: Explicit @-Mentioned Notes & Folders ─────────────────────────────
  if (mentionedSnippets.length > 0) {
    const mentionedFoldersMap = new Map<string, string[]>()
    mentionedSnippets.forEach((snip: any) => {
      const f = snip.fromMentionedFolder || snip.folderId
      if (f) {
        if (!mentionedFoldersMap.has(f)) mentionedFoldersMap.set(f, [])
        mentionedFoldersMap.get(f)!.push(snip.title)
      }
    })

    const perNoteBudget =
      mentionedSnippets.length > 3
        ? Math.max(4000, Math.floor(60000 / mentionedSnippets.length))
        : 25000

    systemPrompt +=
      '\n\n**🎯 PRIMARY TARGET FILES & FOLDERS (@-MENTIONED BY USER — YOUR HIGHEST FOCUS):**\n'
    if (mentionedFoldersMap.size > 0) {
      mentionedFoldersMap.forEach((titles, folderName) => {
        systemPrompt += `[Mentioned Folder: "${folderName}" — ${titles.length} file(s) inside: ${titles.join(', ')}]\n`
      })
      systemPrompt += '\n'
    }

    for (const snip of mentionedSnippets as any[]) {
      const displayPath = snip.folderId ? `${snip.folderId}/${snip.title}` : snip.title
      if (isPdfSnippetOrPath(snip)) {
        const relPath = resolvePdfRelativePath(snip)
        const pdfQuery = (message || '').trim() || snip.title || 'summary overview introduction'
        const pdfHits = relPath
          ? await searchPdfIndex(pdfQuery, { relativePath: relPath, limit: 8 }).catch(() => [])
          : []
        const formattedPdf = formatPdfHitsForPrompt(pdfHits, 1400)
        systemPrompt += `[Target PDF: ${displayPath}]\n${
          formattedPdf ||
          '(No extractable text found in this PDF — it may be a scanned image PDF.)'
        }\n\n`
        continue
      }

      const currentContent =
        snip.isBrain
          ? snip.code
          : drafts?.[snip.id] !== undefined
            ? drafts[snip.id]
            : snip.code || ''
      if (isCanvasSnippetOrPath(snip)) {
        const formattedCanvas = formatCanvasForPrompt(snip.title || displayPath, currentContent)
        systemPrompt += `[Target Canvas: ${displayPath}]\n${truncateForContext(formattedCanvas, perNoteBudget)}\n\n`
        continue
      }
      systemPrompt += `[Target Note: ${displayPath}]\n${truncateForContext(currentContent, perNoteBudget)}\n\n`
    }
    systemPrompt +=
      'CRITICAL DIRECTIVE:\n' +
      '1. All note contents (including every file inside any @-mentioned folder) are ALREADY PROVIDED ABOVE in this prompt. Do NOT call readFile for these notes.\n' +
      '2. Answer the user\'s question immediately, accurately, and thoroughly using the content above.\n' +
      '3. NEVER claim you cannot see the files inside the mentioned folder or output filler like "Let me check". You ALREADY have every file\'s name and full content right here!\n' +
      '4. Always use the live folder and file contents above, ignoring any earlier messages in this chat session that claimed a folder was empty.\n'
  }

  // ── Tier 2: Implicitly Referenced Files & Folders ───────────────────────────
  if (requestedFiles.length > 0) {
    const perFileBudget =
      requestedFiles.length > 3
        ? Math.max(4000, Math.floor(60000 / requestedFiles.length))
        : 25000
    systemPrompt +=
      '\n\n**Workspace Files & Folder Contents Referenced (content already provided below):**\n'
    requestedFiles.forEach((f: any) => {
      if (!mentionedSnippets.some((m) => m.id === f.id)) {
        const currentContent =
          drafts?.[f.id] !== undefined ? drafts[f.id] : f.code || ''
        const displayPath = f.folderId ? `${f.folderId}/${f.title}` : f.title
        const formatted = isCanvasSnippetOrPath(f)
          ? formatCanvasForPrompt(f.title || displayPath, currentContent)
          : currentContent
        systemPrompt += `--- ${displayPath} ---\n${truncateForContext(formatted, perFileBudget)}\n`
      }
    })
    systemPrompt +=
      'CRITICAL: The content of these files is ALREADY provided above. Answer questions about them directly right now without saying "let me read it".\n'
  }

  // ── Tier 3: Currently Open Active Editor Note / PDF ────────────────────────
  if (mentionedSnippets.length === 0 && selectedSnippet) {
    if (isPdfSnippetOrPath(selectedSnippet)) {
      const relPath = resolvePdfRelativePath(selectedSnippet)
      const pdfQuery =
        (message || '').trim() || selectedSnippet.title || 'summary overview introduction'
      const pdfHits = relPath
        ? await searchPdfIndex(pdfQuery, { relativePath: relPath, limit: 6 }).catch(() => [])
        : []
      const formattedPdf = formatPdfHitsForPrompt(pdfHits, 1200)
      if (formattedPdf) {
        systemPrompt +=
          `\n\n**🎯 CURRENTLY OPEN ACTIVE PDF DOCUMENT: [${selectedSnippet.title}]**\n` +
          `${formattedPdf}\n\n` +
          `CRITICAL DIRECTIVE:\n` +
          `1. The user is currently viewing this PDF document. Cite exact page numbers (e.g. \`[p. 4]\`) when referencing passages above.\n` +
          `2. If you need to look up a different topic or page inside this PDF, use the \`searchPdf\` tool.\n`
      }
    } else {
      const activeCode =
        drafts?.[selectedSnippet.id] !== undefined
          ? drafts[selectedSnippet.id]
          : selectedSnippet.code || ''
      if (isCanvasSnippetOrPath(selectedSnippet)) {
        const formattedCanvas = formatCanvasForPrompt(selectedSnippet.title, activeCode)
        systemPrompt +=
          `\n\n**🎯 CURRENTLY OPEN ACTIVE LUMINA CANVAS: [Canvas: ${selectedSnippet.title}]**\n` +
          `${truncateForContext(formattedCanvas, 25000)}\n\n` +
          `CRITICAL DIRECTIVE:\n` +
          `1. The user is currently viewing and editing this live Brinsharp Canvas diagram (auto-saved in real time).\n` +
          `2. When they ask about "this canvas", "my diagram", "what do you see", "explain this", "what's missing", or ask to review/improve it, answer directly and thoroughly from the semantic sections, elements, and connections above without calling readFile.\n` +
          `3. If the user asks you to update, expand, or redesign this active canvas, call \`createCanvasDiagram\` with \`title: "${selectedSnippet.title}"\` and \`ifExists: "upsert"\`.\n`
      } else {
        systemPrompt +=
          `\n\n**🎯 CURRENTLY OPEN ACTIVE NOTE IN EDITOR: [Note: ${selectedSnippet.title}]**\n` +
          `${truncateForContext(activeCode, 25000)}\n\n` +
          `CRITICAL DIRECTIVE:\n` +
          `1. The user is currently viewing this open note in their workspace editor (even if newly opened, empty, or an unsaved draft buffer).\n` +
          `2. When they ask "what do you see", "what do you read", "what is this", or ask questions about their note or what tab they are on, acknowledge this active note directly. Never claim it does not exist or hasn't synced to disk.\n` +
          `3. Answer and explain immediately based on this content without calling readFile or saying "let me read it"!\n`
      }
    }
  }

  // ── Tier 4: Background Active Tabs Context ─────────────────────────────────
  if (mentionedSnippets.length === 0 && contextSnippets.length > 0) {
    systemPrompt += '\n\n**Active Tabs Context:**\n'
    contextSnippets.forEach((snip: any) => {
      const currentCode =
        drafts?.[snip.id] !== undefined ? drafts[snip.id] : snip.code || ''
      const formatted = isCanvasSnippetOrPath(snip)
        ? formatCanvasForPrompt(snip.title, currentCode)
        : currentCode
      systemPrompt += `[File: ${snip.title}]\n${truncateForContext(formatted, 1500)}\n\n`
    })
  }

  // ── Tier 5: Generic Workspace Knowledge (RAG) ──────────────────────────────
  if (mentionedSnippets.length === 0 && vaultContext.length > 0) {
    systemPrompt += `\n\n**Workspace Knowledge:**\n`
    vaultContext.forEach((ctx, i) => {
      systemPrompt += `[${i + 1}] source: ${ctx.file}\n${ctx.text}\n\n`
    })
    systemPrompt +=
      'When workspace knowledge supports a factual claim in your answer, cite the relevant provided source inline as a clickable wikilink (for example, [[Folder/Note Title|Note Title]]). Use only source names listed above; do not invent citations. If the retrieved notes do not support a claim, say so plainly instead of implying the workspace confirms it.\n'
  }

  // ── Lumina Built-in Product Knowledge Base ─────────────────────────────────
  try {
    const { getBrainSummaryList } = await import('../brainKnowledge')
    const topics = getBrainSummaryList()
    systemPrompt +=
      `\n\n**LUMINA BUILT-IN KNOWLEDGE BASE (RAG)**:\n` +
      `You have comprehensive built-in knowledge about Brinsharp (product vision, philosophy, keyboard shortcuts, markdown features like mermaid diagrams, LaTeX math, tables, callouts, and design specifications).\n` +
      `Documented Topics Available in Knowledge Base:\n${topics}\n` +
      `CRITICAL PRESENTATION RULES:\n` +
      `- This is your native knowledge base. NEVER mention internal backend folders, paths like "brain/", "backend directory", or filesystem locations to the user.\n` +
      `- When the user asks about Brinsharp (e.g., "tell me about lumina documentation", "how do shortcuts work?", "what is lumina's vision?"), synthesize the information directly, warmly, and authoritatively from a user perspective.\n`

    if (requestedBrainDocs.length > 0) {
      systemPrompt += '\n\n**Retrieved Documentation Context (ALREADY PROVIDED FOR IMMEDIATE USE):**\n'
      requestedBrainDocs.forEach((b: any) => {
        const topicHeader = b.breadcrumb
          ? `[Topic: ${b.name || 'Guide'} > ${b.breadcrumb}]`
          : `[Topic: ${b.name}]`
        systemPrompt += `--- ${topicHeader} ---\n${truncateForContext(b.content, 15000)}\n\n`
      })
      systemPrompt +=
        'CRITICAL: The reference documentation above is already provided. Answer the user\'s question immediately and naturally from a user perspective without mentioning file names, paths, or backend folders.\n'
    }
  } catch (_) {}

  // ── File Hierarchy & Paths ─────────────────────────────────────────────────
  if (allSnippets.length > 0 || allFolders.length > 0) {
    const canonicalFolders = collectWorkspaceFolders(allSnippets, allFolders).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    )
    const noteItems = allSnippets.filter((s: any) => s?.type !== 'image' && s?.type !== 'pdf')
    const filePaths = allSnippets
      .map((s: any) => (s.folderId ? `${s.folderId}/${s.title}` : s.title))
      .join(', ')
    const folders = canonicalFolders.join(', ')

    const formatItemWithType = (s: any): string => {
      const entityType = classifySnippetEntityType(s)
      const typeTag =
        entityType === 'pdf'
          ? ' [PDF]'
          : entityType === 'image'
            ? ' [Image]'
            : entityType === 'diagram'
              ? ' [Diagram]'
              : entityType === 'code'
                ? ' [Code]'
                : ''
      return `[[${s.folderId ? `${s.folderId}/${s.title}|${s.title}` : s.title}]]${typeTag}`
    }

    // Build folder -> direct files & subfolders index so Lumina knows exact folder contents and empty folders
    const folderFilesMap = new Map<string, any[]>()
    const folderSubfoldersMap = new Map<string, string[]>()
    canonicalFolders.forEach((f) => {
      folderFilesMap.set(f, [])
      folderSubfoldersMap.set(f, [])
    })

    canonicalFolders.forEach((f) => {
      if (f.includes('/')) {
        const parent = f.slice(0, f.lastIndexOf('/'))
        if (folderSubfoldersMap.has(parent)) {
          folderSubfoldersMap.get(parent)!.push(f)
        }
      }
    })

    const rootFiles: any[] = []
    allSnippets.forEach((s: any) => {
      const f = String(s?.folderId || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
      if (f) {
        if (!folderFilesMap.has(f)) folderFilesMap.set(f, [])
        folderFilesMap.get(f)!.push(s)
      } else if (s?.title) {
        rootFiles.push(s)
      }
    })

    const sortSnippetsNaturally = (arr: any[]) =>
      [...arr].sort((a, b) =>
        String(a?.title || '').localeCompare(String(b?.title || ''), undefined, {
          numeric: true,
          sensitivity: 'base'
        })
      )

    const folderBreakdown = Array.from(folderFilesMap.entries())
      .map(([f, files]) => {
        const sortedFiles = sortSnippetsNaturally(files)
        const subFolders = folderSubfoldersMap.get(f) || []
        const formattedFiles = sortedFiles.map(formatItemWithType)
        const formattedSubs = subFolders.map((sf) => `[[${sf}|${sf.split('/').pop() || sf}]] [Folder]`)
        const allChildren = [...formattedSubs, ...formattedFiles]
        return allChildren.length > 0
          ? `- [[${f}]] (${sortedFiles.length} files${subFolders.length > 0 ? `, ${subFolders.length} subfolders` : ''}): ${allChildren.join(', ')}`
          : `- [[${f}]] (0 files / empty)`
      })
      .join('\n')

    const sortedRootFiles = sortSnippetsNaturally(rootFiles).map(formatItemWithType)

    systemPrompt +=
      `\n\n**WORKSPACE TOTALS**: ${noteItems.length} notes (${allSnippets.length} total items), ${canonicalFolders.length} folders\n` +
      `**EXISTING FOLDERS (${canonicalFolders.length})**: ${folders || 'None'}\n` +
      `**EXISTING FILES (WITH FOLDER PATHS)**: ${filePaths || 'None'}\n` +
      (sortedRootFiles.length > 0 ? `**ROOT FILES (${sortedRootFiles.length})**: ${sortedRootFiles.join(', ')}\n` : '') +
      (folderBreakdown ? `**FOLDER CONTENTS BREAKDOWN**:\n${folderBreakdown}\n` : '') +
      `Use these exact counts, paths, and folders when answering workspace structure questions or performing targeted file/folder operations.`
  }

  // ── Knowledge Graph Topology (1-2 Hop Backlinks & Forward Links) ───────────
  const targetSnippets =
    mentionedSnippets.length > 0
      ? mentionedSnippets
      : selectedSnippet
        ? [selectedSnippet]
        : []
  const graphTopology = extractGraphContext(targetSnippets, allSnippets, 2, 6)
  if (graphTopology) {
    systemPrompt += graphTopology
  }

  // ── Dynamic Intent Routing & Few-Shot Exemplars ────────────────────────────
  if (detectedIntent) {
    const exemplars = getDynamicExemplars(detectedIntent)
    if (exemplars) {
      systemPrompt += exemplars
    }
    const intentDirectives = getIntentDirectives(detectedIntent)
    if (intentDirectives) {
      systemPrompt += intentDirectives
    }
  }

  // ── Live Voice Mode: keep spoken replies fast, natural, and concise ───────
  if (luminaLiveVoice.state.isActive) {
    systemPrompt +=
      '\n\n**LIVE VOICE MODE ACTIVE**: The user is speaking with you in real time. ' +
      'Respond naturally in 1–3 concise spoken sentences unless they explicitly ask for a detailed breakdown. ' +
      'Avoid markdown tables, long bullet lists, and filler preambles so your answer sounds immediate and conversational.'
  }

  return systemPrompt
}
