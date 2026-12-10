import { describe, it, expect, vi } from 'vitest'

// The workspace store pulls in the Dexie cache module; stub it like the
// workspaceStore suite does so importing the orchestrator stays hermetic.
vi.mock('../../../../../../../src/renderer/src/core/db/cache', () => ({
  cacheSnippets: vi.fn(() => Promise.resolve()),
  getCachedSnippets: vi.fn(() => Promise.resolve([]))
}))

import { buildSystemPrompt } from '../../../../../../../src/renderer/src/features/AI/services/prompt/promptOrchestrator'
import type { AIModeConfig } from '../../../../../../../src/renderer/src/features/AI/types/ai.types'

const chatMode = (overrides: Partial<AIModeConfig> = {}): AIModeConfig => ({
  id: 'general',
  name: 'General',
  description: '',
  temperature: 0.7,
  max_tokens: 1024,
  enableTools: false,
  systemAddon: 'CHAT-ADDON',
  ...overrides
})

const codeMode = (overrides: Partial<AIModeConfig> = {}): AIModeConfig =>
  chatMode({ id: 'code', name: 'Code', enableTools: true, systemAddon: 'CODE-ADDON', ...overrides })

describe('buildSystemPrompt', () => {
  it('uses chat-mode instructions when tools are disabled', async () => {
    const prompt = await buildSystemPrompt({ modeCfg: chatMode() })
    expect(prompt).toContain('CURRENT ACTIVE MODE: GENERAL MODE.')
    expect(prompt).toContain('**MODE RULES**')
    expect(prompt).toContain('APP SETTINGS & SECURITY')
    expect(prompt).toContain('LUMINA NATIVE CAPABILITIES')
  })

  it('uses execution-mode instructions when tools are enabled', async () => {
    const prompt = await buildSystemPrompt({ modeCfg: codeMode() })
    expect(prompt).toContain('CURRENT ACTIVE MODE: CODE MODE.')
    expect(prompt).toContain('**CORE EXECUTION RULES**')
  })

  it('forces execution mode for diagnostics intents even without tools', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: chatMode(),
      detectedIntent: 'DIAGNOSTICS' as never
    })
    expect(prompt).toContain('**CORE EXECUTION RULES**')
    expect(prompt).toContain('diagnoseSystem')
  })

  it('injects @-mentioned notes as Tier 1 target files with folder grouping', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: codeMode(),
      mentionedSnippets: [
        { id: '1', title: 'Alpha', folderId: 'Docs', code: 'alpha body' },
        { id: '2', title: 'Beta', folderId: 'Docs', code: 'beta body' }
      ] as never
    })
    expect(prompt).toContain('PRIMARY TARGET FILES')
    expect(prompt).toContain('[Mentioned Folder: "Docs" — 2 file(s) inside: Alpha, Beta]')
    expect(prompt).toContain('[Target Note: Docs/Alpha]\nalpha body')
    expect(prompt).toContain('[Target Note: Docs/Beta]\nbeta body')
    expect(prompt).toContain('Do NOT call readFile for these notes')
  })

  it('prefers live drafts over stored code for mentioned notes', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: codeMode(),
      mentionedSnippets: [{ id: '1', title: 'Alpha', code: 'stored body' }] as never,
      drafts: { '1': 'draft body' }
    })
    expect(prompt).toContain('[Target Note: Alpha]\ndraft body')
    expect(prompt).not.toContain('stored body')
  })

  it('injects implicitly referenced files and skips already-mentioned duplicates', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: codeMode(),
      mentionedSnippets: [{ id: '1', title: 'Alpha', code: 'a' }] as never,
      requestedFiles: [
        { id: '1', title: 'Alpha', code: 'duplicate should be skipped' },
        { id: '2', title: 'Beta', folderId: 'Docs', code: 'beta referenced body' }
      ]
    })
    expect(prompt).toContain('Workspace Files & Folder Contents Referenced')
    expect(prompt).toContain('--- Docs/Beta ---\nbeta referenced body')
    expect(prompt).not.toContain('duplicate should be skipped')
  })

  it('injects the currently open editor note when nothing is mentioned', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: codeMode(),
      selectedSnippet: { id: '9', title: 'Gamma', code: 'gamma open body' }
    })
    expect(prompt).toContain('CURRENTLY OPEN ACTIVE NOTE IN EDITOR: [Note: Gamma]')
    expect(prompt).toContain('gamma open body')
  })

  it('injects background tab context truncated per note', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: codeMode(),
      contextSnippets: [{ id: '1', title: 'Tabby', code: 'tab body' }]
    })
    expect(prompt).toContain('**Active Tabs Context:**')
    expect(prompt).toContain('[File: Tabby]\ntab body')
  })

  it('injects RAG workspace knowledge with source labels', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: codeMode(),
      vaultContext: [{ file: 'Docs/Alpha.md', text: 'rag chunk', score: 0.9 }]
    })
    expect(prompt).toContain('**Workspace Knowledge:**')
    expect(prompt).toContain('[1] source: Docs/Alpha.md\nrag chunk')
  })

  it('renders workspace totals and folder breakdown for the catalog', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: codeMode(),
      allFolders: ['Docs'],
      allSnippets: [
        { id: '1', title: 'Alpha', folderId: 'Docs', code: 'see [[Beta]]' },
        { id: '2', title: 'Beta', code: '' },
        { id: '3', title: 'Pic', type: 'image', folderId: 'Docs' }
      ]
    })
    expect(prompt).toContain('**WORKSPACE TOTALS**: 2 notes (3 total items), 1 folders')
    expect(prompt).toContain('**EXISTING FOLDERS (1)**: Docs')
    expect(prompt).toContain('**FOLDER CONTENTS BREAKDOWN**')
    expect(prompt).toContain('[Image]')
  })

  it('appends knowledge-graph topology for mentioned targets', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: codeMode(),
      mentionedSnippets: [{ id: '1', title: 'Alpha', code: 'see [[Beta]]' }] as never,
      allSnippets: [
        { id: '1', title: 'Alpha', code: 'see [[Beta]]' },
        { id: '2', title: 'Beta', code: '' }
      ]
    })
    expect(prompt).toContain('Active Knowledge Graph Topology')
    expect(prompt).toContain('directly connects to: [[Beta]]')
  })

  it('includes retrieved brain documentation when provided', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: codeMode(),
      requestedBrainDocs: [{ name: 'Guide', breadcrumb: 'Intro', content: 'doc body text' }]
    })
    expect(prompt).toContain('Retrieved Documentation Context')
    expect(prompt).toContain('[Topic: Guide > Intro]')
    expect(prompt).toContain('doc body text')
  })

  it('passes the vault access note and user settings through', async () => {
    const prompt = await buildSystemPrompt({
      modeCfg: chatMode(),
      vaultAccessNote: 'CUSTOM VAULT NOTE',
      userSettings: { theme: 'Dark', fontFamily: 'Fira Code' },
      activeTheme: 'Dark'
    })
    expect(prompt).toContain('CUSTOM VAULT NOTE')
    expect(prompt).toContain('Font Family: "Fira Code"')
  })
})
