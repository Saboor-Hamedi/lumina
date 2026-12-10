import { describe, it, expect } from 'vitest'
import * as builder from '../../../../../../src/renderer/src/features/AI/services/luminaPromptBuilder'
import * as orchestrator from '../../../../../../src/renderer/src/features/AI/services/prompt/promptOrchestrator'
import * as directives from '../../../../../../src/renderer/src/features/AI/services/prompt/promptDirectives'
import * as retriever from '../../../../../../src/renderer/src/features/AI/services/prompt/contextRetriever'
import * as mentions from '../../../../../../src/renderer/src/features/AI/services/prompt/mentionResolver'

describe('luminaPromptBuilder re-exports', () => {
  it('re-exports the orchestrator entry point', () => {
    expect(builder.buildSystemPrompt).toBe(orchestrator.buildSystemPrompt)
  })

  it('re-exports prompt directive builders', () => {
    expect(builder.buildChatModeInstructions).toBe(directives.buildChatModeInstructions)
    expect(builder.buildExecutionModeInstructions).toBe(
      directives.buildExecutionModeInstructions
    )
    expect(builder.buildSettingsAwarenessBlock).toBe(directives.buildSettingsAwarenessBlock)
    expect(builder.getIntentDirectives).toBe(directives.getIntentDirectives)
  })

  it('re-exports the context retriever helpers', () => {
    expect(builder.retrieveWorkspaceRAG).toBe(retriever.retrieveWorkspaceRAG)
    expect(builder.truncateForContext).toBe(retriever.truncateForContext)
    expect(builder.sanitizeSafeSettings).toBe(retriever.sanitizeSafeSettings)
  })

  it('re-exports the mention resolver helpers', () => {
    expect(builder.normalizeTitle).toBe(mentions.normalizeTitle)
    expect(builder.resolveMentions).toBe(mentions.resolveMentions)
    expect(builder.resolveReferencedFiles).toBe(mentions.resolveReferencedFiles)
    expect(builder.matchFolderByQuery).toBe(mentions.matchFolderByQuery)
  })
})
