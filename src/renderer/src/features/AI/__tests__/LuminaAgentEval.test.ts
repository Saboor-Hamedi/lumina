/**
 * LuminaAgentEval.test.ts - Automated Agent Regression & Eval Suite
 *
 * Verifies core Lumina agent guarantees across every provider and Live Voice:
 * 1. Intent routing accuracy & zero false refusals (tool-first default).
 * 2. System prompt conciseness and presence of critical execution directives.
 * 3. Gemini function declaration schema sanitization (no unsupported keywords).
 * 4. Live Voice workspace tool registry, status labels, and safe execution.
 * 5. Leaked tool-tag stripping & interception (including `createCanvasDiagram`).
 */

import { describe, expect, it, vi } from 'vitest'
import {
  detectUserIntent,
  getDynamicExemplars,
  IntentCategory
} from '../services/intentRouter'
import {
  buildChatModeInstructions,
  buildExecutionModeInstructions,
  buildLuminaIntelligenceBlock,
  buildSettingsAwarenessBlock,
  getIntentDirectives
} from '../services/prompt/promptDirectives'
import {
  cleanRawToolLeaks,
  parseAndExecuteDSML
} from '../services/streaming/toolCallInterceptor'
import { toGeminiFunctionDeclarations } from '../providers/LuminaGeminiProvider'
import {
  executeLuminaLiveTool,
  getGeminiLiveFunctionDeclarations,
  getLuminaLiveToolStatusLabel,
  getLuminaLiveWorkspaceTools
} from '../../voice/LuminaLiveWorkspaceTools'
import { sanitizeTextForSpeech } from '../../voice/LuminaVoicePatterns'

describe('Lumina Agent Eval — Intent Routing & Tool-First Policy', () => {
  it('routes .canvas and visual diagram requests to CREATE_CANVAS', () => {
    expect(detectUserIntent('create a .canvas for my RAG pipeline')).toBe(IntentCategory.CREATE_CANVAS)
    expect(detectUserIntent('make a canvas mindmap of React hooks')).toBe(IntentCategory.CREATE_CANVAS)
    expect(detectUserIntent('build a flowchart canvas for auth')).toBe(IntentCategory.CREATE_CANVAS)
    expect(detectUserIntent('turn this note into a visual diagram')).toBe(IntentCategory.CREATE_CANVAS)
  })

  it('does not misroute website requests to CREATE_CANVAS', () => {
    expect(detectUserIntent('build an interactive web canvas landing page')).not.toBe(
      IntentCategory.CREATE_CANVAS
    )
    expect(detectUserIntent('create an HTML website demo')).not.toBe(IntentCategory.CREATE_CANVAS)
  })

  it('routes specialized workflows accurately', () => {
    expect(detectUserIntent('run doctor')).toBe(IntentCategory.DIAGNOSTICS)
    expect(detectUserIntent('audit my broken wikilinks')).toBe(IntentCategory.AUDIT_WIKILINKS)
    expect(detectUserIntent('show all tags in my workspace')).toBe(IntentCategory.QUERY_INDEX)
    expect(detectUserIntent('search online for Tauri v2 release notes')).toBe(IntentCategory.WEB_SEARCH)
    expect(detectUserIntent('remember my name is Saboor')).toBe(IntentCategory.MEMORY_OP)
    expect(detectUserIntent('create a note about Graph RAG')).toBe(IntentCategory.CREATE_NOTE)
    expect(detectUserIntent('rewrite the opening paragraph', [], { id: '1', title: 'Doc' })).toBe(
      IntentCategory.TARGETED_EDIT
    )
  })

  it('only suppresses workspace tools on explicit conversational override', () => {
    expect(detectUserIntent("let's just talk first, don't write any files")).toBe(
      IntentCategory.CONVERSATIONAL_OVERRIDE
    )
    expect(getDynamicExemplars(IntentCategory.CONVERSATIONAL_OVERRIDE)).toContain(
      'Do NOT call workspace write tools'
    )

    // Neutral/unmatched or non-English prompts must NOT inject "DO NOT call file tools"
    expect(detectUserIntent('یک فایل یادداشت برای امروز بساز')).toBe(
      IntentCategory.CONVERSATIONAL_EXPLAIN
    )
    expect(getDynamicExemplars(IntentCategory.CONVERSATIONAL_EXPLAIN)).toBe('')
  })
})

describe('Lumina Agent Eval — System Prompt Budget & Directives', () => {
  const modeCfg = {
    id: 'code' as const,
    name: 'Code',
    description: 'Execution mode',
    systemAddon: 'Focus on clean, practical execution.',
    temperature: 0.4,
    max_tokens: 4096,
    enableTools: true
  }

  it('keeps execution mode prompt concise and preserves mandatory rules', () => {
    const prompt = buildExecutionModeInstructions(
      modeCfg,
      buildSettingsAwarenessBlock(undefined, modeCfg, 'Porcelain'),
      buildLuminaIntelligenceBlock(),
      'Workspace active.',
      ''
    )

    expect(prompt.length).toBeLessThan(7200)
    expect(prompt).toContain('createCanvasDiagram')
    expect(prompt).toContain('writeSiteFile')
    expect(prompt).toContain('<lumina-file>')
    expect(prompt).toContain('ANTI-LEAK')
    expect(prompt).toContain('Opt-In Folders')
    expect(prompt).not.toContain('undefined')
  })

  it('keeps chat mode prompt clean and distinct from execution mode', () => {
    const planMode = { ...modeCfg, id: 'plan' as const, name: 'Plan', enableTools: false }
    const prompt = buildChatModeInstructions(
      planMode,
      buildSettingsAwarenessBlock(undefined, planMode, 'Obsidian'),
      buildLuminaIntelligenceBlock(),
      'Workspace active.',
      ''
    )

    expect(prompt).toContain('PLAN MODE')
    expect(prompt).toContain('writeSiteFile')
    expect(prompt).toContain('Obsidian')
  })

  it('emits mandatory directive for CREATE_CANVAS intent', () => {
    const directive = getIntentDirectives(IntentCategory.CREATE_CANVAS)
    expect(directive).toContain('createCanvasDiagram')
    expect(directive).toContain('NEVER refuse'.toLowerCase().slice(0, 5))
  })
})

describe('Lumina Agent Eval — Gemini Schema Sanitization & Live Voice Tools', () => {
  const FORBIDDEN_GEMINI_KEYS = new Set(['$schema', 'additionalProperties', 'default', 'examples', '$id'])

  function assertGeminiSchemaClean(node: any): void {
    if (!node || typeof node !== 'object') return
    for (const key of Object.keys(node)) {
      expect(FORBIDDEN_GEMINI_KEYS.has(key)).toBe(false)
      assertGeminiSchemaClean(node[key])
    }
  }

  it('produces valid Gemini functionDeclarations for all Live Voice workspace tools', () => {
    const tools = getLuminaLiveWorkspaceTools()
    expect(Object.keys(tools)).toEqual(
      expect.arrayContaining([
        'createFile',
        'updateFile',
        'appendToFile',
        'createCanvasDiagram',
        'createFolder'
      ])
    )

    const decls = getGeminiLiveFunctionDeclarations()
    expect(decls.length).toBe(Object.keys(tools).length)
    for (const decl of decls) {
      expect(decl.name).toBeTruthy()
      expect(decl.parameters).toBeTruthy()
      assertGeminiSchemaClean(decl.parameters)
    }

    // Also verify custom tool with forbidden keys gets sanitized cleanly
    const custom = toGeminiFunctionDeclarations({
      sampleTool: {
        description: 'Sample',
        inputSchema: {
          type: 'object',
          $schema: 'http://json-schema.org/draft-07/schema#',
          additionalProperties: false,
          properties: {
            title: { type: 'string', default: 'Untitled' }
          }
        },
        execute: async () => ({ success: true })
      }
    })
    expect(custom).toHaveLength(1)
    assertGeminiSchemaClean(custom[0].parameters)
  })

  it('formats concise Live Voice status labels and safely handles unknown tools', async () => {
    expect(getLuminaLiveToolStatusLabel('createFile', { title: 'Roadmap' })).toBe('Creating Roadmap')
    expect(getLuminaLiveToolStatusLabel('createCanvasDiagram', { title: 'Auth Flow' })).toBe(
      'Creating Auth Flow.canvas'
    )

    const unknownRes = await executeLuminaLiveTool('nonExistentTool', {})
    expect(unknownRes.success).toBe(false)
    expect(String(unknownRes.error)).toContain('Unknown workspace tool')
  })
})

describe('Lumina Agent Eval — Tool Leak Interception', () => {
  it('strips and executes leaked <createCanvasDiagram> markup', async () => {
    const executeSpy = vi.fn().mockResolvedValue({
      success: true,
      summary: 'Created interactive canvas [[Architecture]]'
    })
    const raw =
      'Sure, creating it now.\n<createCanvasDiagram>{"title":"Architecture","nodes":[{"id":"a","label":"API"}]}</createCanvasDiagram>'

    expect(cleanRawToolLeaks(raw)).toBe('Sure, creating it now.')

    const executed: string[] = []
    const res = await parseAndExecuteDSML(
      raw,
      { createCanvasDiagram: { execute: executeSpy } },
      executed
    )
    expect(res.didExecute).toBe(true)
    expect(executeSpy).toHaveBeenCalledTimes(1)
    expect(res.cleanedText).toBe('Sure, creating it now.')
  })

  it('converts English citations and numbers to spoken words so bilingual TTS never reads them in Chinese', () => {
    const spoken = sanitizeTextForSpeech(
      'See Section 2 [p. 4] and the 3rd paragraph (42% faster in 2026).</searchPdf>',
      true
    )
    expect(spoken).not.toMatch(/\d/)
    expect(spoken).not.toContain('searchPdf')
    expect(spoken).toContain('Section two')
    expect(spoken).toContain('page four')
    expect(spoken).toContain('third paragraph')
    expect(spoken).toContain('forty two percent')
    expect(spoken).toContain('twenty twenty six')
  })
})
