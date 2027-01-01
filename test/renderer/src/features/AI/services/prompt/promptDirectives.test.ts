import { describe, it, expect } from 'vitest'
import {
  buildSettingsAwarenessBlock,
  buildLuminaIntelligenceBlock,
  buildChatModeInstructions,
  buildExecutionModeInstructions,
  getIntentDirectives
} from '../../../../../../../src/renderer/src/features/AI/services/prompt/promptDirectives'
import type { AIModeConfig } from '../../../../../../../src/renderer/src/features/AI/types/ai.types'

const modeCfg = (overrides: Partial<AIModeConfig> = {}): AIModeConfig => ({
  id: 'general',
  name: 'General',
  description: '',
  temperature: 0.7,
  max_tokens: 1024,
  enableTools: true,
  systemAddon: 'CUSTOM-ADDON',
  ...overrides
})

describe('buildSettingsAwarenessBlock', () => {
  it('renders defaults for editor and graph settings', () => {
    const block = buildSettingsAwarenessBlock()
    expect(block).toContain('**APP SETTINGS & SECURITY**')
    expect(block).toContain('theme of the Brinsharp app is "Porcelain"')
    expect(block).toContain('Font Family: "Inter"')
    expect(block).toContain('Font Size: 16px')
    expect(block).toContain('Line Height: 1.6')
    expect(block).toContain('Line Numbers: Disabled')
    expect(block).toContain('Auto-save: Enabled')
    expect(block).toContain('Cursor Style: smooth')
    expect(block).toContain('Smooth Scrolling: Enabled')
    expect(block).toContain('View: 2D')
    expect(block).toContain('Layout Mode: "force"')
    expect(block).toContain('Cluster Hulls: Hidden')
  })

  it('reflects sanitized user settings and the active theme argument wins', () => {
    const block = buildSettingsAwarenessBlock(
      {
        theme: 'SettingsTheme',
        fontFamily: 'Fira Code',
        fontSize: 14,
        lineHeight: 1.8,
        showLineNumbers: true,
        autoSave: false,
        cursorStyle: 'line',
        smoothScrolling: false,
        graph3DMode: true,
        graphColorMode: 'folder',
        graphLayoutMode: 'radial',
        graphShowClusters: true
      },
      modeCfg({ name: 'Code' }),
      'Rose Pine'
    )
    expect(block).toContain('theme of the Brinsharp app is "Rose Pine"')
    expect(block).toContain('Code Mode')
    expect(block).toContain('Font Family: "Fira Code"')
    expect(block).toContain('Font Size: 14px')
    expect(block).toContain('Line Numbers: Enabled')
    expect(block).toContain('Auto-save: Disabled')
    expect(block).toContain('Cursor Style: line')
    expect(block).toContain('Smooth Scrolling: Disabled')
    expect(block).toContain('View: 3D')
    expect(block).toContain('Color Mode: "folder"')
    expect(block).toContain('Layout Mode: "radial"')
    expect(block).toContain('Cluster Hulls: Shown')
  })

  it('falls back to the settings theme when no active theme is passed', () => {
    const block = buildSettingsAwarenessBlock({ theme: 'SettingsTheme' }, modeCfg(), '')
    expect(block).toContain('"SettingsTheme"')
  })

  it('never leaks credential-like settings into the block', () => {
    const block = buildSettingsAwarenessBlock({
      deepSeekKey: 'sk-secret-value',
      theme: 'Dark'
    } as never)
    expect(block).not.toContain('sk-secret-value')
    expect(block).toContain('NEVER reveal')
    expect(block).toContain('enc:')
  })
})

describe('buildLuminaIntelligenceBlock', () => {
  it('documents the native badge tags and link grids', () => {
    const block = buildLuminaIntelligenceBlock()
    expect(block).toContain('**LUMINA NATIVE CAPABILITIES & BADGES**')
    expect(block).toContain('<lumina-health>')
    expect(block).toContain('<lumina-audit>')
    expect(block).toContain('<lumina-memory>')
    expect(block).toContain('<lumina-plan>')
    expect(block).toContain('<lumina-email>')
    expect(block).toContain('links-grid')
  })
})

describe('buildChatModeInstructions', () => {
  it('composes mode header, addon, blocks, and context sections', () => {
    const out = buildChatModeInstructions(
      modeCfg({ name: 'Creative' }),
      'SETTINGS-BLOCK',
      'INTELLIGENCE-BLOCK',
      'VAULT-NOTE',
      'MEMORY-BLOCK'
    )
    expect(out).toContain('CURRENT ACTIVE MODE: CREATIVE MODE.')
    expect(out).toContain('CUSTOM-ADDON')
    expect(out).toContain('**MODE RULES**')
    expect(out).toContain('are disabled in Creative Mode')
    expect(out).toContain('SETTINGS-BLOCK')
    expect(out).toContain('INTELLIGENCE-BLOCK')
    expect(out).toContain('**CONTEXT**:\nVAULT-NOTE')
    expect(out.endsWith('MEMORY-BLOCK')).toBe(true)
  })
})

describe('buildExecutionModeInstructions', () => {
  it('composes execution rules and tool routing', () => {
    const out = buildExecutionModeInstructions(
      modeCfg({ name: 'code' }),
      'SETTINGS-BLOCK',
      'INTELLIGENCE-BLOCK',
      'VAULT-NOTE',
      'MEMORY-BLOCK'
    )
    expect(out).toContain('CURRENT ACTIVE MODE: CODE MODE.')
    expect(out).toContain('**CORE EXECUTION RULES**')
    expect(out).toContain('**TOOL ROUTING**')
    expect(out).toContain('createFile')
    expect(out).toContain('SETTINGS-BLOCK')
    expect(out.endsWith('MEMORY-BLOCK')).toBe(true)
  })

  it('tolerates a sparse mode config', () => {
    const out = buildExecutionModeInstructions(
      { name: 'Deep' } as AIModeConfig,
      'S',
      'I',
      'V',
      'M'
    )
    expect(out).toContain('CURRENT ACTIVE MODE: DEEP MODE.')
  })
})

describe('getIntentDirectives', () => {
  it('returns a directive naming the required tool for each known intent', () => {
    expect(getIntentDirectives('DIAGNOSTICS')).toContain('diagnoseSystem')
    expect(getIntentDirectives('AUDIT_WIKILINKS')).toContain('auditWikilinks')
    expect(getIntentDirectives('QUERY_INDEX')).toContain('luminaQueryIndex')
    expect(getIntentDirectives('CREATE_CANVAS')).toContain('createCanvasDiagram')
    expect(getIntentDirectives('WEB_SEARCH')).toContain('webSearch')
  })

  it('returns an empty string for unknown or missing intents', () => {
    expect(getIntentDirectives(null)).toBe('')
    expect(getIntentDirectives('')).toBe('')
    expect(getIntentDirectives('SOMETHING_ELSE')).toBe('')
  })
})
