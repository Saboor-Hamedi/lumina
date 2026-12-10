import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { luminaMemory, type LuminaMemoryData } from '../../../../../../src/renderer/src/core/ai/memory/luminaMemory'
import { saveMemoryTool } from '../../../../../../src/renderer/src/core/ai/memory/saveMemory'
import { updateMemoryTool } from '../../../../../../src/renderer/src/core/ai/memory/updateMemory'
import {
  forgetMemoryTool as forgetToolFromForgetFile,
  forgeMemoryTool as forgeFromForgetFile
} from '../../../../../../src/renderer/src/core/ai/memory/forgetMemory'
import {
  forgetMemoryTool as forgetToolFromForgeFile,
  forgeMemoryTool as forgeFromForgeFile
} from '../../../../../../src/renderer/src/core/ai/memory/forgeMemory'
import * as memoryIndex from '../../../../../../src/renderer/src/core/ai/memory/index'

type ToolResult = { success: boolean; summary?: string; error?: string; instruction_to_ai?: string }
const execute = async (tool: unknown, input: Record<string, unknown>): Promise<ToolResult> =>
  (tool as { execute: (i: unknown, o: unknown) => Promise<ToolResult> }).execute(input, {})

let stored: LuminaMemoryData | null
const originalLoad = (window as never as { api: Record<string, unknown> }).api?.loadMemory
const originalSave = (window as never as { api: Record<string, unknown> }).api?.saveMemory

beforeEach(async () => {
  stored = null
  const api = (window as never as { api: Record<string, unknown> }).api
  api.loadMemory = vi.fn(async () => stored)
  api.saveMemory = vi.fn(async (memory: LuminaMemoryData) => {
    stored = memory
    return true
  })
  // reset the singleton cache to the (empty) storage snapshot
  await luminaMemory.loadMemory()
})

afterEach(async () => {
  const api = (window as never as { api: Record<string, unknown> }).api
  if (originalLoad === undefined) delete api.loadMemory
  else api.loadMemory = originalLoad
  if (originalSave === undefined) delete api.saveMemory
  else api.saveMemory = originalSave
  stored = null
})

describe('memory tool shapes', () => {
  it('all tools expose a description and an input schema', () => {
    for (const tool of [saveMemoryTool, updateMemoryTool, forgetToolFromForgetFile, forgeFromForgeFile]) {
      expect(typeof (tool as { description?: unknown }).description).toBe('string')
      expect((tool as { description: string }).description.length).toBeGreaterThan(0)
      expect((tool as { inputSchema?: unknown }).inputSchema).toBeTruthy()
    }
  })

  it('forgetMemory.ts aliases forgeMemoryTool to its forget tool', () => {
    expect(forgeFromForgetFile).toBe(forgetToolFromForgetFile)
  })

  it('forgeMemory.ts defines its own forget tool, distinct from forgetMemory.ts', () => {
    expect(forgeFromForgeFile).toBe(forgetToolFromForgeFile)
    expect(forgeFromForgeFile).not.toBe(forgetToolFromForgetFile)
  })

  it('the memory index re-exports the tools (forge from forgetMemory)', () => {
    expect(memoryIndex.saveMemoryTool).toBe(saveMemoryTool)
    expect(memoryIndex.updateMemoryTool).toBe(updateMemoryTool)
    expect(memoryIndex.forgetMemoryTool).toBe(forgetToolFromForgetFile)
    expect(memoryIndex.forgeMemoryTool).toBe(forgeFromForgetFile)
  })
})

describe('saveMemoryTool', () => {
  it('saves a preference and wraps the result with AI instructions', async () => {
    const res = await execute(saveMemoryTool, { fact: 'Likes tea', category: 'preferences' })
    expect(res.success).toBe(true)
    expect(res.summary).toBe('Saved a user preference.')
    expect(res.instruction_to_ai).toContain('Memory saved.')
    expect((await luminaMemory.getMemory()).preferences).toContain('Likes tea')
  })

  it('saves a user name by category', async () => {
    const res = await execute(saveMemoryTool, { fact: 'Ada', category: 'user', key: 'name' })
    expect(res.success).toBe(true)
    expect((await luminaMemory.getMemory()).user.name).toBe('Ada')
  })

  it('surfaces save failures as { success: false, error }', async () => {
    const res = await execute(saveMemoryTool, { fact: '   ' })
    expect(res).toEqual({ success: false, error: 'No fact provided.' })
  })
})

describe('updateMemoryTool', () => {
  it('updates an existing preference by substring', async () => {
    await execute(saveMemoryTool, { fact: 'Likes tea', category: 'preferences' })
    const res = await execute(updateMemoryTool, {
      oldFact: 'tea',
      newFact: 'Likes coffee',
      category: 'preferences'
    })
    expect(res.success).toBe(true)
    expect(res.instruction_to_ai).toContain('Memory updated.')
    expect((await luminaMemory.getMemory()).preferences).toEqual(['Likes coffee'])
  })

  it('surfaces update failures', async () => {
    const res = await execute(updateMemoryTool, { oldFact: 'missing', newFact: 'x' })
    expect(res.success).toBe(false)
    expect(res.error).toBe('No matching fact found.')
  })
})

describe('forgetMemoryTool (both modules)', () => {
  it('forgets via forgetMemory.ts tool', async () => {
    await execute(saveMemoryTool, { fact: 'Likes tea', category: 'preferences' })
    const res = await execute(forgetToolFromForgetFile, { target: 'tea' })
    expect(res.success).toBe(true)
    expect(res.instruction_to_ai).toContain('Memory removed.')
    expect((await luminaMemory.getMemory()).preferences).toEqual([])
  })

  it('forgets via forgeMemory.ts tool with its own instruction', async () => {
    await execute(saveMemoryTool, { fact: 'Works on Lumina' })
    const res = await execute(forgeFromForgeFile, { target: 'Lumina' })
    expect(res.success).toBe(true)
    expect(res.instruction_to_ai).toBe('Memory removed. Confirm warmly to the user.')
    expect((await luminaMemory.getMemory()).facts).toEqual([])
  })

  it('reports when nothing matches', async () => {
    const res = await execute(forgetToolFromForgetFile, { target: 'not there' })
    expect(res.success).toBe(false)
    expect(res.error).toContain('No matching memory found')
  })

  it('clears a user profile field by key', async () => {
    await execute(saveMemoryTool, { fact: 'Ada', category: 'user', key: 'name' })
    const res = await execute(forgetToolFromForgetFile, { target: 'name', key: 'name' })
    expect(res.success).toBe(true)
    expect((await luminaMemory.getMemory()).user.name).toBeNull()
  })
})
