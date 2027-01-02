/**
 * ============================================================================
 * Lumina AI DeepSeek Streamer
 * ============================================================================
 * 
 * Manages full duplex text streaming and multi-step tool execution via Vercel AI SDK:
 * 
 * 1. AI SDK Dynamic Loading (`ensureAISdk`):
 *    - Dynamically loads `ai` and `@ai-sdk/deepseek` to minimize initial bundle overhead.
 * 
 * 2. Real-Time Timeline State Machine:
 *    - Streams reasoning tokens (`reasoning-delta`) into `<think>` blocks.
 *    - Captures tool arguments incrementally (`tool-input-delta`).
 *    - Updates tool execution status reactively (`tool-call`, `tool-result`).
 *    - Smooth 60fps UI flushes via `requestAnimationFrame`.
 * 
 * 3. Fallback Interception:
 *    - Intercepts leaked DSML/XML tokens from final text output.
 *    - Synthesizes clean markdown text without code block or token leaks.
 */

import type { AIModeConfig } from '../../types/ai.types'
import { resolveDeepSeekMaxTokens } from '../../types/tokenConfig'
import {
  normalizePlanState,
  getPlanProgress,
  buildPlanContinuationPrompt,
  type LuminaPlanState
} from '../../tools/updatePlan'
import type { LuminaStreamAbortController } from './luminaAndStreamHeartbeat'
import {
  buildRealtimeDisplay,
  getToolStatusDescription
} from './luminaDisplayBuilder'
import {
  cleanRawToolLeaks,
  parseAndExecuteDSML
} from './toolCallInterceptor'
import { luminaLiveVoice } from '../../../voice'
import {
  buildLuminaProAuthHeaders,
  fetchLuminaProStatus,
  getLuminaProApiBase,
  getLuminaProChatUrl,
  getStoredRefreshToken,
  isLuminaOffline,
  LUMINA_PRO_QUOTA_EVENT,
  refreshLuminaAuthSession
} from '../../../../core/luminaProClient'

let aiSdk: any
let createDeepseekProvider: any

/**
 * Lazily loads the Vercel AI SDK and DeepSeek provider packages.
 */
export const ensureAISdk = async (): Promise<{ aiSdk: any; createDeepseekProvider: any }> => {
  if (!aiSdk) {
    const [ai, ds] = await Promise.all([import('ai'), import('@ai-sdk/deepseek')])
    aiSdk = ai
    createDeepseekProvider = ds.createDeepSeek
  }
  return { aiSdk, createDeepseekProvider }
}

export interface RunDeepSeekStreamParams {
  apiKey: string
  activeModel?: string | null
  systemPrompt: string
  finalMessages: any[]
  modeCfg: AIModeConfig
  controller: LuminaStreamAbortController | AbortController
  sdkTools: Record<string, any>
  initialTimeline?: any[]
  onContentUpdate: (content: string) => void
  onThinkingStatusUpdate: (status: string) => void
  onToolActivity?: (toolName: string, args: Record<string, any>, result: any) => void
  onHeartbeat?: () => void
}

/**
 * Runs streaming text generation against DeepSeek with tool calling and live timeline updates.
 */
export const runDeepSeekStream = async ({
  apiKey,
  activeModel,
  systemPrompt,
  finalMessages,
  modeCfg,
  controller,
  sdkTools,
  initialTimeline,
  onContentUpdate,
  onThinkingStatusUpdate,
  onToolActivity,
  onHeartbeat
}: RunDeepSeekStreamParams): Promise<{ usage: any }> => {
  const { aiSdk: sdk, createDeepseekProvider: createDs } = await ensureAISdk()

  const innerAbort = new AbortController()
  const onOuterAbort = () => innerAbort.abort(controller.signal.reason)
  if (controller.signal.aborted) {
    innerAbort.abort(controller.signal.reason)
  } else {
    controller.signal.addEventListener('abort', onOuterAbort, { once: true })
  }

  const dsModelId = activeModel === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat'
  const dsMaxTokens = resolveDeepSeekMaxTokens(dsModelId, modeCfg.max_tokens)

  // Route @ai-sdk/deepseek through Lumina's managed proxy (`/api/pro/chat`) so users
  // never need a DeepSeek API key and Guest / Free / Pro / Admin quotas apply automatically.
  const managedDeepSeekFetch: typeof fetch = async (_input, init) => {
    if (isLuminaOffline()) {
      throw new Error("You're offline. Connect to the internet to use Brinsharp AI.")
    }
    const buildHeaders = (jwtOverride?: string | null) => {
      // Only send headers explicitly allowed by share.luminatabula.com's CORS policy
      // so cross-origin fallback requests are never blocked by preflight checks.
      const merged = new Headers()
      const proHeaders = buildLuminaProAuthHeaders(jwtOverride)
      for (const [k, v] of Object.entries(proHeaders)) {
        merged.set(k, v)
      }
      merged.set('Content-Type', 'application/json')
      return merged
    }

    const primaryUrl = getLuminaProChatUrl()
    const doFetch = async (jwtOverride?: string | null): Promise<Response> => {
      const reqInit: RequestInit = {
        ...init,
        headers: buildHeaders(jwtOverride)
      }
      try {
        return await fetch(primaryUrl, reqInit)
      } catch (err: any) {
        // In Vite dev mode, if the local `/api/pro/chat` proxy drops or refuses the connection,
        // fall back directly to the hosted proxy endpoint (allowed by CSP).
        if (primaryUrl.startsWith('/') && err?.name !== 'AbortError') {
          return await fetch('https://share.luminatabula.com/api/pro/chat', reqInit)
        }
        throw err
      }
    }

    let res = await doFetch()

    // If the 1-hour Supabase JWT expired mid-session, transparently refresh it once and retry
    // so Pro / Admin / Free users never fall back to Guest or hit a false auth/quota error.
    if ((res.status === 401 || res.status === 402) && getStoredRefreshToken()) {
      const refreshedToken = await refreshLuminaAuthSession()
      if (refreshedToken) {
        res = await doFetch(refreshedToken)
      }
    }

    if (res.status === 402 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(LUMINA_PRO_QUOTA_EVENT))
    } else if (res.ok && typeof window !== 'undefined') {
      // Refresh remaining % in footer/menu quietly after the response completes
      setTimeout(() => {
        void fetchLuminaProStatus().catch(() => {})
      }, 2200)
    }
    return res
  }

  const managedModel = createDs({
    apiKey: apiKey || 'lumina-managed',
    baseURL: `${getLuminaProApiBase()}/api/pro`,
    fetch: managedDeepSeekFetch
  })(dsModelId)

  let activeResult = sdk.streamText({
    model: managedModel,
    system: systemPrompt,
    messages: finalMessages,
    temperature: modeCfg.temperature,
    maxTokens: dsMaxTokens,
    providerOptions: {
      deepseek: {
        thinking: { type: 'disabled' }
      }
    },
    abortSignal: innerAbort.signal,
    tools: Object.fromEntries(
      Object.entries(sdkTools).filter(([, v]) => v !== undefined)
    ),
    toolChoice: 'auto',
    stopWhen: sdk.stepCountIs ? sdk.stepCountIs(30) : ({ steps }: any) => steps.length >= 30,
    maxSteps: 30
  })

  const timeline: any[] = initialTimeline ? [...initialTimeline] : []
  let activeToolStatus = ''
  let streamingToolName = ''
  let streamingArgsRaw = ''
  let lastSiteProgressAt = 0
  let recordedTarget = ''
  let isParsingModelThink = false
  let skippedThinking = false
  let hasAnswerText = false
  let latestPlan: LuminaPlanState | null = null

  const streamCtrl = controller as LuminaStreamAbortController
  if (streamCtrl) {
    streamCtrl.onSkipThinking = () => {
      if (skippedThinking) return
      skippedThinking = true
      const thinkSeg = timeline.find((s) => s.type === 'think')
      if (thinkSeg && !thinkSeg.content.includes('(Thinking skipped by user)')) {
        thinkSeg.content = (thinkSeg.content.trim() + '\n\n*(Thinking skipped by user)*').trim()
      }
      updateDisplay(true)
      onThinkingStatusUpdate('Skipping reasoning, answering directly...')
      if (!hasAnswerText && !controller.signal.aborted && !innerAbort.signal.aborted) {
        innerAbort.abort('skip-thinking')
      }
    }
  }

  const getOrCreateSiteSegment = () => {
    let siteSeg = timeline.slice().reverse().find((s) => s.type === 'site')
    if (!siteSeg) {
      siteSeg = {
        type: 'site',
        toolName: 'writeSiteFile',
        content: '',
        isExecuting: true,
        siteState: {
          slug: '',
          title: 'Web Canvas',
          description: '',
          fileCount: 0,
          totalLines: 0,
          totalBytes: 0,
          files: [] as Array<{ path: string; lines?: number; bytes?: number }>,
          activeFile: '',
          activeBytes: 0,
          isBuilding: true,
          error: undefined as string | undefined
        }
      }
      timeline.push(siteSeg)
    }
    return siteSeg
  }

  const syncSiteSegmentContent = (siteSeg: any) => {
    const st = siteSeg.siteState
    if (!st) return
    siteSeg.content = JSON.stringify({
      slug: st.slug || undefined,
      title: st.title || 'Web Canvas',
      description: st.description || undefined,
      fileCount: st.fileCount || st.files?.length || 0,
      totalLines: st.totalLines || 0,
      totalBytes: st.totalBytes || 0,
      files: st.files || [],
      activeFile: st.activeFile || undefined,
      bytes: st.activeBytes || 0,
      isBuilding: Boolean(st.isBuilding),
      error: st.error || undefined
    })
  }

  const getOrCreateThinkSegment = () => {
    let thinkSeg = timeline.find((s) => s.type === 'think')
    if (!thinkSeg) {
      thinkSeg = { type: 'think', content: '' }
      if (timeline.length > 0 && timeline[0].type === 'text') {
        timeline.splice(1, 0, thinkSeg)
      } else {
        timeline.unshift(thinkSeg)
      }
    }
    return thinkSeg
  }

  const appendTextDelta = (text: string) => {
    if (!text) return
    const lastSeg = timeline[timeline.length - 1]
    if (lastSeg && lastSeg.type === 'text') {
      lastSeg.content += text
    } else {
      timeline.push({ type: 'text', content: text })
    }
  }

  const STREAM_FLUSH_INTERVAL_MS = 65
  let flushTimer: ReturnType<typeof setTimeout> | null = null
  let lastFlushAt = 0
  let pendingDisplayUpdate = false

  const flushDisplay = () => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer)
      flushTimer = null
    }
    pendingDisplayUpdate = false
    lastFlushAt = performance.now()
    const content = buildRealtimeDisplay({ timeline })
    onContentUpdate(content)
  }

  const updateDisplay = (immediate = false) => {
    if (immediate) {
      flushDisplay()
      return
    }
    if (pendingDisplayUpdate) return
    pendingDisplayUpdate = true
    const elapsed = performance.now() - lastFlushAt
    const delay = Math.max(0, STREAM_FLUSH_INTERVAL_MS - elapsed)
    flushTimer = setTimeout(() => {
      flushTimer = null
      flushDisplay()
    }, delay)
  }

  onThinkingStatusUpdate('Thinking...')

  const consumeStream = async (streamResult: any) => {
    for await (const chunk of streamResult.fullStream) {
      if (controller.signal.aborted) break
      if (innerAbort.signal.aborted && streamResult === activeResult) break
      try {
        onHeartbeat?.()
      } catch (_) {}
    if (!chunk || typeof chunk.type !== 'string') continue

    if (chunk.type === 'tool-input-start' || chunk.type === 'tool-call-streaming-start') {
      isParsingModelThink = false
      streamingToolName = chunk.toolName || ''
      streamingArgsRaw = ''
      recordedTarget = ''
      activeToolStatus = getToolStatusDescription(streamingToolName, { title: 'note' })
      const isMemoryTool = ['saveMemory', 'updateMemory', 'forgetMemory', 'forgeMemory'].includes(streamingToolName)
      const isAuditTool = streamingToolName === 'auditWikilinks'
      const isHealthTool = ['diagnoseSystem', 'luminaDiagnoseSystem'].includes(streamingToolName)
      const isIndexTool = ['luminaQueryIndex', 'queryIndex'].includes(streamingToolName)
      const isSiteTool =
        streamingToolName === 'createDemoWebsite' ||
        streamingToolName === 'writeSiteFile' ||
        streamingToolName === 'patchSiteFile'
      if (isMemoryTool) {
        timeline.push({
          type: 'memory',
          toolName: streamingToolName,
          content: activeToolStatus,
          isExecuting: true
        })
      } else if (isAuditTool) {
        timeline.push({
          type: 'audit',
          toolName: streamingToolName,
          content: JSON.stringify({ isScanning: true }),
          isExecuting: true
        })
      } else if (isHealthTool) {
        timeline.push({
          type: 'health',
          toolName: streamingToolName,
          content: JSON.stringify({ isChecking: true }),
          isExecuting: true
        })
      } else if (isIndexTool) {
        timeline.push({
          type: 'index',
          toolName: streamingToolName,
          content: JSON.stringify({ isQuerying: true, filters: {} }),
          isExecuting: true
        })
      } else if (isSiteTool) {
        lastSiteProgressAt = Date.now()
        const siteSeg = getOrCreateSiteSegment()
        siteSeg.toolName = streamingToolName
        siteSeg.isExecuting = true
        siteSeg.siteState.isBuilding = true
        siteSeg.siteState.error = undefined
        siteSeg.siteState.activeFile = ''
        siteSeg.siteState.activeBytes = 0
        syncSiteSegmentContent(siteSeg)
      } else {
        timeline.push({
          type: 'activity',
          toolName: streamingToolName,
          summary: '',
          activeStatus: activeToolStatus,
          isExecuting: true
        })
      }
      updateDisplay(true)
      const cleanToolStatus = activeToolStatus.replace(/[*_`]/g, '').trim()
      onThinkingStatusUpdate(cleanToolStatus)
    } else if (chunk.type === 'tool-input-delta' || chunk.type === 'tool-call-delta') {
      const delta = chunk.argsTextDelta || chunk.delta || chunk.textDelta || ''
      if (delta) {
        streamingArgsRaw += delta
        const titleMatch = streamingArgsRaw.match(/"title"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"?/i)
        const folderMatch = streamingArgsRaw.match(/"folder"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"?/i)
        const pathMatch = streamingArgsRaw.match(/"path"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"?/i)

        const extractedTitle = titleMatch ? titleMatch[1] : ''
        const extractedFolder = folderMatch ? folderMatch[1] : ''
        const extractedPath = pathMatch ? pathMatch[1] : ''
        const currentTarget = extractedTitle || extractedPath

        if (
          streamingToolName === 'createDemoWebsite' ||
          streamingToolName === 'writeSiteFile' ||
          streamingToolName === 'patchSiteFile'
        ) {
          const now = Date.now()
          if (now - lastSiteProgressAt >= 250) {
            lastSiteProgressAt = now
            const siteSeg = getOrCreateSiteSegment()
            if (extractedTitle) siteSeg.siteState.title = extractedTitle
            if (extractedPath) siteSeg.siteState.activeFile = extractedPath
            siteSeg.siteState.activeBytes = streamingArgsRaw.length
            siteSeg.siteState.isBuilding = true
            syncSiteSegmentContent(siteSeg)
            updateDisplay(false)
            const fileLabel = extractedPath || extractedTitle || 'website'
            onThinkingStatusUpdate(
              `${streamingToolName === 'patchSiteFile' ? 'Updating' : 'Writing'} ${fileLabel} (${(streamingArgsRaw.length / 1024).toFixed(1)} KB)...`
            )
          }
        } else if (currentTarget && currentTarget !== recordedTarget) {
          recordedTarget = currentTarget
          activeToolStatus = getToolStatusDescription(streamingToolName, {
            title: extractedTitle || 'note',
            folder: extractedFolder,
            path: extractedPath
          })
          const lastActivitySeg = timeline.slice().reverse().find((s) => s.type === 'activity' && s.isExecuting)
          if (lastActivitySeg) {
            lastActivitySeg.activeStatus = activeToolStatus
          }
          updateDisplay(true)
          const cleanToolStatus = activeToolStatus.replace(/[*_`]/g, '').trim()
          onThinkingStatusUpdate(cleanToolStatus)
        }
      }
    } else if (chunk.type === 'tool-call') {
      isParsingModelThink = false
      const args = chunk.input || chunk.args || {}
      const target = args.title || args.path || args.newTitle || args.targetFolder || recordedTarget
      if (target) recordedTarget = target
      activeToolStatus = getToolStatusDescription(chunk.toolName, args)
      const isMemoryTool = ['saveMemory', 'updateMemory', 'forgetMemory', 'forgeMemory'].includes(chunk.toolName)
      const isAuditTool = chunk.toolName === 'auditWikilinks'
      const isHealthTool = ['diagnoseSystem', 'luminaDiagnoseSystem'].includes(chunk.toolName)
      const isIndexTool = ['luminaQueryIndex', 'queryIndex'].includes(chunk.toolName)
      const isSiteTool =
        chunk.toolName === 'createDemoWebsite' ||
        chunk.toolName === 'writeSiteFile' ||
        chunk.toolName === 'patchSiteFile'
      const isEmailTool = chunk.toolName === 'draftEmail'

      let targetSeg = timeline.slice().reverse().find(
        (s) =>
          s.isExecuting &&
          (isMemoryTool
            ? s.type === 'memory'
            : isAuditTool
              ? s.type === 'audit'
              : isHealthTool
                ? s.type === 'health'
                : isIndexTool
                  ? s.type === 'index'
                  : isSiteTool
                    ? s.type === 'site'
                    : isEmailTool
                      ? s.type === 'email'
                      : s.type === 'activity')
      )
      if (!targetSeg) {
        targetSeg = isMemoryTool
          ? { type: 'memory', toolName: chunk.toolName, content: activeToolStatus, isExecuting: true }
          : isAuditTool
            ? { type: 'audit', toolName: chunk.toolName, content: JSON.stringify({ isScanning: true }), isExecuting: true }
            : isHealthTool
              ? { type: 'health', toolName: chunk.toolName, content: JSON.stringify({ isChecking: true }), isExecuting: true }
              : isIndexTool
                ? { type: 'index', toolName: chunk.toolName, content: JSON.stringify({ isQuerying: true, filters: args }), isExecuting: true }
                : isSiteTool
                  ? { type: 'site', toolName: chunk.toolName, content: JSON.stringify({ isBuilding: true, title: args.title || 'Interactive Web Canvas', bytes: streamingArgsRaw.length }), isExecuting: true }
                  : isEmailTool
                    ? { type: 'email', toolName: chunk.toolName, content: JSON.stringify({ isBuilding: true, to: args.to || '', recipientName: args.recipientName || '', subject: args.subject || 'Drafting email…', body: args.body || '' }), isExecuting: true }
                    : { type: 'activity', toolName: chunk.toolName, summary: '', activeStatus: activeToolStatus, isExecuting: true }
        timeline.push(targetSeg)
      } else if (targetSeg.type === 'activity') {
        targetSeg.activeStatus = activeToolStatus
      } else if (targetSeg.type === 'site') {
        const siteSeg = getOrCreateSiteSegment()
        if (args.title) siteSeg.siteState.title = args.title
        if (args.slug) siteSeg.siteState.slug = args.slug
        if (args.path) siteSeg.siteState.activeFile = args.path
        siteSeg.siteState.activeBytes = streamingArgsRaw.length
        siteSeg.siteState.isBuilding = true
        syncSiteSegmentContent(siteSeg)
      }
      updateDisplay(true)
      const cleanToolStatus = activeToolStatus.replace(/[*_`]/g, '').trim()
      onThinkingStatusUpdate(cleanToolStatus)
    } else if (chunk.type === 'tool-result') {
      const res = chunk.output || chunk.result
      if (chunk.toolName === 'updatePlan') {
        // Remove any temporary activity spinner created on tool-input-start for updatePlan
        const tempIdx = timeline.findIndex(
          (s) => s.type === 'activity' && s.toolName === 'updatePlan' && s.isExecuting
        )
        if (tempIdx >= 0) timeline.splice(tempIdx, 1)

        if (res?.success !== false && res?.result) {
          const normalized = normalizePlanState(res.result)
          if (normalized) {
            latestPlan = normalized
            const serialized = JSON.stringify(normalized)
            const existingPlan = timeline.find((s) => s.type === 'plan')
            if (existingPlan) {
              existingPlan.content = serialized
              existingPlan.isExecuting = false
            } else {
              timeline.unshift({
                type: 'plan',
                toolName: 'updatePlan',
                content: serialized,
                isExecuting: false
              })
            }
          }
        }
        updateDisplay(true)
        onThinkingStatusUpdate('Following plan...')
        continue
      }
      const isMemoryTool = ['saveMemory', 'updateMemory', 'forgetMemory', 'forgeMemory'].includes(chunk.toolName)
      const isAuditTool = chunk.toolName === 'auditWikilinks'
      const isHealthTool = ['diagnoseSystem', 'luminaDiagnoseSystem'].includes(chunk.toolName)
      const isIndexTool = ['luminaQueryIndex', 'queryIndex'].includes(chunk.toolName)
      const isSiteTool =
        chunk.toolName === 'createDemoWebsite' ||
        chunk.toolName === 'writeSiteFile' ||
        chunk.toolName === 'patchSiteFile'
      const isEmailTool = chunk.toolName === 'draftEmail'

      let targetSeg = timeline.slice().reverse().find(
        (s) =>
          s.isExecuting &&
          (isMemoryTool
            ? s.type === 'memory'
            : isAuditTool
              ? s.type === 'audit'
              : isHealthTool
                ? s.type === 'health'
                : isIndexTool
                  ? s.type === 'index'
                  : isSiteTool
                    ? s.type === 'site'
                    : isEmailTool
                      ? s.type === 'email'
                      : s.type === 'activity')
      )
      if (!targetSeg) {
        targetSeg = isMemoryTool
          ? { type: 'memory', toolName: chunk.toolName, content: '', isExecuting: false }
          : isAuditTool
            ? { type: 'audit', toolName: chunk.toolName, content: '', isExecuting: false }
            : isHealthTool
              ? { type: 'health', toolName: chunk.toolName, content: '', isExecuting: false }
              : isIndexTool
                ? { type: 'index', toolName: chunk.toolName, content: '', isExecuting: false }
                : isSiteTool
                  ? { type: 'site', toolName: chunk.toolName, content: '', isExecuting: false }
                  : isEmailTool
                    ? { type: 'email', toolName: chunk.toolName, content: '', isExecuting: false }
                    : { type: 'activity', toolName: chunk.toolName, summary: '', activeStatus: '', isExecuting: false }
        timeline.push(targetSeg)
      }

      if (isMemoryTool) {
        if (res && res.success === false) {
          targetSeg.content = `⚠️ ${res.error || 'Failed to save memory'}`
        } else if (res?.summary) {
          targetSeg.content = res.summary
        }
        targetSeg.isExecuting = false
      } else if (isAuditTool) {
        if (res && res.success === false) {
          targetSeg.content = JSON.stringify({ error: res.error, isScanning: false })
        } else {
          const auditObj = res?.result || res || {}
          targetSeg.content = JSON.stringify({
            ...(auditObj || {}),
            isScanning: false
          })
        }
        targetSeg.isExecuting = false
      } else if (isHealthTool) {
        if (res && res.success === false) {
          targetSeg.content = JSON.stringify({ error: res.error, isChecking: false })
        } else {
          targetSeg.content = JSON.stringify({
            ...(res?.result || {}),
            isChecking: false
          })
        }
        targetSeg.isExecuting = false
      } else if (isIndexTool) {
        if (res && res.success === false) {
          targetSeg.content = JSON.stringify({ error: res.error, isQuerying: false })
        } else {
          const resultObj = res?.result || res || {}
          targetSeg.content = JSON.stringify({
            totalWorkspaceNotes: resultObj.totalWorkspaceNotes ?? res?.totalWorkspaceNotes ?? 0,
            totalMatched: resultObj.totalMatched ?? res?.totalMatched ?? 0,
            filters: resultObj.filters ?? res?.filters ?? {},
            notes: resultObj.notes ?? res?.notes ?? [],
            foldersRepresented: resultObj.foldersRepresented ?? res?.foldersRepresented ?? [],
            isQuerying: false
          })
        }
        targetSeg.isExecuting = false
      } else if (isSiteTool) {
        const siteSeg = getOrCreateSiteSegment()
        if (res && res.success === false) {
          siteSeg.siteState.error = res.error || 'Failed to build website'
          siteSeg.siteState.activeFile = ''
          siteSeg.siteState.activeBytes = 0
          siteSeg.siteState.isBuilding = false
        } else {
          if (res?.slug) siteSeg.siteState.slug = res.slug
          if (res?.title) siteSeg.siteState.title = res.title
          if (res?.description) siteSeg.siteState.description = res.description
          if (typeof res?.fileCount === 'number') siteSeg.siteState.fileCount = res.fileCount
          if (typeof res?.totalBytes === 'number') siteSeg.siteState.totalBytes = res.totalBytes
          if (typeof res?.totalLines === 'number') siteSeg.siteState.totalLines = res.totalLines
          if (Array.isArray(res?.files)) siteSeg.siteState.files = res.files
          siteSeg.siteState.activeFile = ''
          siteSeg.siteState.activeBytes = 0
          siteSeg.siteState.error = undefined
          // Keep building spinner active between incremental writeSiteFile/patchSiteFile steps until `done: true`
          siteSeg.siteState.isBuilding =
            chunk.toolName === 'writeSiteFile' || chunk.toolName === 'patchSiteFile'
              ? !Boolean(res?.done)
              : false
        }
        syncSiteSegmentContent(siteSeg)
        siteSeg.isExecuting = siteSeg.siteState.isBuilding
      } else if (isEmailTool) {
        if (res && res.success === false) {
          targetSeg.content = JSON.stringify({ error: res.error || 'Failed to draft email', isBuilding: false })
        } else {
          targetSeg.content = JSON.stringify({
            to: res?.to || '',
            recipientName: res?.recipientName || '',
            cc: res?.cc || '',
            subject: res?.subject || '(No Subject)',
            body: res?.body || '',
            resolvedFromMemory: Boolean(res?.resolvedFromMemory),
            isBuilding: false
          })
        }
        targetSeg.isExecuting = false
      } else {
        if (res && res.success === false) {
          console.warn(`[StreamRunner] Tool ${chunk.toolName} failed:`, res.error)
          targetSeg.summary = `⚠️ ${chunk.toolName} failed: ${res.error}`
        } else if (res?.summary) {
          targetSeg.summary = res.summary
        }
        targetSeg.activeStatus = ''
        targetSeg.isExecuting = false
      }

      activeToolStatus = ''
      streamingToolName = ''
      streamingArgsRaw = ''

      updateDisplay(true)
      onThinkingStatusUpdate('Reflecting on workspace changes...')
    } else if (chunk.type === 'start-step') {
      const hasExecutedTools = timeline.some((s) => s.type === 'activity')
      if (hasExecutedTools) {
        onThinkingStatusUpdate('Synthesizing response...')
      }
    } else if (chunk.type === 'reasoning' || chunk.type === 'reasoning-delta') {
      if (skippedThinking) continue
      const rDelta = chunk.textDelta || chunk.text || chunk.delta || ''
      if (rDelta) {
        const thinkSeg = getOrCreateThinkSegment()
        thinkSeg.content += rDelta
        updateDisplay()
        onThinkingStatusUpdate('Reasoning...')
      }
    } else if (chunk.type === 'text-delta') {
      let delta = chunk.textDelta || chunk.text || chunk.delta || ''
      if (isParsingModelThink) {
        if (delta.includes('</think>')) {
          const [thinkPart, afterPart] = delta.split('</think>')
          if (!skippedThinking) {
            const thinkSeg = getOrCreateThinkSegment()
            thinkSeg.content += thinkPart
          }
          isParsingModelThink = false
          delta = afterPart || ''
        } else {
          if (!skippedThinking) {
            const thinkSeg = getOrCreateThinkSegment()
            thinkSeg.content += delta
          }
          delta = ''
        }
      } else if (delta.includes('<think>')) {
        const [beforePart, thinkPart] = delta.split('<think>')
        if (beforePart) {
          appendTextDelta(beforePart)
        }
        isParsingModelThink = true
        if (thinkPart.includes('</think>')) {
          const [innerThink, rest] = thinkPart.split('</think>')
          if (!skippedThinking) {
            const thinkSeg = getOrCreateThinkSegment()
            thinkSeg.content += (thinkSeg.content ? '\n\n' : '') + innerThink
          }
          isParsingModelThink = false
          delta = rest || ''
        } else {
          if (!skippedThinking) {
            const thinkSeg = getOrCreateThinkSegment()
            thinkSeg.content += (thinkSeg.content ? '\n\n' : '') + thinkPart
          }
          delta = ''
        }
      }

      if (delta) {
        delta = delta
          .replace(/<[^>]*[｜|][^>]*>/g, '')
          .replace(/<[^>]*(?:DSML|tool_calls?)[^>]*>/gi, '')
          .replace(/<[｜|][^>]*$/g, '')
          .replace(/<[^>]*(?:DSML|tool_calls?)[^>]*$/gi, '')
          .replace(/<\/?(?:lumina-audit|lumina-health|lumina-index|lumina-activity|lumina-memory)[^>]*>[\s\S]*?(?:<\/(?:lumina-audit|lumina-health|lumina-index|lumina-activity|lumina-memory)[^>]*>|$)/gi, '')
          .replace(/<\/?(?:lumina-audit|lumina-health|lumina-index|lumina-activity|lumina-memory)[^>]*>/gi, '')
      }

      if (delta) {
        hasAnswerText = true
        appendTextDelta(delta)
        const hasExecutedTools = timeline.some((s) => s.type === 'activity')
        if (hasExecutedTools) {
          onThinkingStatusUpdate('Synthesizing response...')
        } else {
          onThinkingStatusUpdate('')
        }
      }
      updateDisplay()
    } else if (chunk.type === 'tool-error') {
      const errMsg = chunk.error?.message || chunk.error || 'Unknown tool error'
      console.warn(`[StreamRunner] Tool ${chunk.toolName} errored:`, errMsg)
      const lastTool = timeline.slice().reverse().find((s) => s.type === 'activity' && s.isExecuting)
      if (lastTool) {
        lastTool.summary = `⚠️ Tool error: ${errMsg}`
        lastTool.activeStatus = ''
        lastTool.isExecuting = false
      } else {
        timeline.push({ type: 'activity', summary: `⚠️ Tool error: ${errMsg}`, activeStatus: '', isExecuting: false })
      }
      updateDisplay(true)
    } else if (chunk.type === 'error') {
      console.error('Stream error:', chunk.error)
      updateDisplay(true)
      if (!controller.signal.aborted && !skippedThinking) {
        const rawErr = chunk.error
        const msg =
          (typeof rawErr === 'string' && rawErr) ||
          rawErr?.message ||
          rawErr?.data?.error?.message ||
          rawErr?.cause?.message ||
          'DeepSeek stream interrupted unexpectedly. Please try again.'
        throw rawErr instanceof Error ? rawErr : new Error(msg)
      }
    }
    }
  }

  try {
    await consumeStream(activeResult)
  } catch (streamErr: any) {
    if (!skippedThinking || controller.signal.aborted) {
      controller.signal.removeEventListener('abort', onOuterAbort)
      throw streamErr
    }
  }

  // If user skipped thinking before answer text started, immediately re-run with thinking disabled
  if (skippedThinking && !hasAnswerText && !controller.signal.aborted && innerAbort.signal.aborted) {
    isParsingModelThink = false
    activeResult = sdk.streamText({
      model: managedModel,
      system: `${systemPrompt}\n\n[User skipped reasoning — respond directly and concisely without <think> blocks.]`,
      messages: finalMessages,
      temperature: modeCfg.temperature,
      maxTokens: dsMaxTokens,
      providerOptions: {
        deepseek: {
          thinking: { type: 'disabled' }
        }
      },
      abortSignal: controller.signal,
      tools: Object.fromEntries(
        Object.entries(sdkTools).filter(([, v]) => v !== undefined)
      ),
      toolChoice: 'auto',
      stopWhen: sdk.stepCountIs ? sdk.stepCountIs(30) : ({ steps }: any) => steps.length >= 30,
      maxSteps: 30,
      experimental_transform: sdk.smoothStream
        ? sdk.smoothStream({
            chunking: 'word',
            delayInMs: 15
          })
        : undefined
    })
    await consumeStream(activeResult)
  }

  // Self-aware plan check: if DeepSeek finished a turn while plan steps remain unfinished,
  // automatically continue (up to 2 rounds) so large workspace tasks complete seamlessly.
  let autoContinueCount = 0
  while (
    !controller.signal.aborted &&
    !skippedThinking &&
    latestPlan &&
    !getPlanProgress(latestPlan).isComplete &&
    autoContinueCount < 2
  ) {
    autoContinueCount += 1
    onThinkingStatusUpdate('Continuing unfinished plan...')
    activeResult = sdk.streamText({
      model: managedModel,
      system: systemPrompt,
      messages: [
        ...finalMessages,
        { role: 'user', content: buildPlanContinuationPrompt(latestPlan) }
      ],
      temperature: modeCfg.temperature,
      maxTokens: dsMaxTokens,
      providerOptions: {
        deepseek: {
          thinking: { type: 'disabled' }
        }
      },
      abortSignal: controller.signal,
      tools: Object.fromEntries(
        Object.entries(sdkTools).filter(([, v]) => v !== undefined)
      ),
      toolChoice: 'auto',
      stopWhen: sdk.stepCountIs ? sdk.stepCountIs(30) : ({ steps }: any) => steps.length >= 30,
      maxSteps: 30,
      experimental_transform:
        !luminaLiveVoice.state.isActive && sdk.smoothStream
          ? sdk.smoothStream({
              chunking: 'word',
              delayInMs: 15
            })
          : undefined
    })
    await consumeStream(activeResult)
  }

  controller.signal.removeEventListener('abort', onOuterAbort)
  const result = activeResult

  // Finalize any in-flight site segments so stopping/finishing NEVER leaves a spinning loader
  for (const seg of timeline) {
    if (seg.type === 'site' && seg.siteState) {
      seg.siteState.isBuilding = false
      seg.siteState.activeFile = ''
      seg.siteState.activeBytes = 0
      syncSiteSegmentContent(seg)
      seg.isExecuting = false
    }
  }

  flushDisplay()
  activeToolStatus = ''
  onThinkingStatusUpdate('')

  try {
    const finishReason = await result.finishReason.catch(() => null)
    if (finishReason === 'length') {
      console.warn('[DeepSeekStreamer] Stream reached token ceiling (finish_reason: length).')
    }
    const steps = await result.steps
    const toolResults = steps?.flatMap((s: any) => s.toolResults || []) || []
    if (toolResults.length > 0) {
      toolResults.forEach((t: any) => {
        const res = t.output || t.result
        const toolName = t.toolName || t.name || t.toolCall?.toolName || ''
        const toolArgs = t.input || t.args || t.toolCall?.args || {}
        if (toolName) onToolActivity?.(toolName, toolArgs, res)
        const sum = res?.summary
        if (sum && !timeline.some((s) => s.type === 'activity' && s.summary === sum)) {
          timeline.push({ type: 'activity', summary: sum, activeStatus: '', isExecuting: false })
        }
      })
    }
    if (Array.isArray(steps) && steps.length >= 30 && !hasAnswerText && !controller.signal.aborted) {
      timeline.push({
        type: 'text',
        content:
          'I reached the 30-step tool limit for this turn while working through your workspace. Reply **"continue"** to pick up where I left off.'
      })
      flushDisplay()
    }

    const rawFinalText = await result.text
    if (rawFinalText && rawFinalText.trim()) {
      const executedActions: string[] = []
      const { cleanedText, toolOutputs } = await parseAndExecuteDSML(
        rawFinalText,
        sdkTools,
        executedActions
      )
      for (const act of executedActions) {
        if (!timeline.some((s) => s.type === 'activity' && s.summary === act)) {
          timeline.push({ type: 'activity', summary: act, activeStatus: '', isExecuting: false })
        }
      }

      if (toolOutputs && toolOutputs.length > 0) {
        for (const out of toolOutputs) {
          if (
            out.type === 'index' &&
            !timeline.some((s) => s.type === 'index' && s.content === out.content)
          ) {
            timeline.push({ type: 'index', content: out.content, isExecuting: false })
          } else if (
            out.type === 'health' &&
            !timeline.some((s) => s.type === 'health' && s.content === out.content)
          ) {
            timeline.push({ type: 'health', content: out.content, isExecuting: false })
          } else if (
            out.type === 'audit' &&
            !timeline.some((s) => s.type === 'audit' && s.content === out.content)
          ) {
            timeline.push({ type: 'audit', content: out.content, isExecuting: false })
          } else if (
            out.type === 'memory' &&
            !timeline.some((s) => s.type === 'memory' && s.content === out.content)
          ) {
            timeline.push({ type: 'memory', content: out.content, isExecuting: false })
          }
        }
      }

      const cleanFinal = cleanRawToolLeaks(
        cleanedText
          .replace(/<think>[\s\S]*?<\/think>/gi, '')
          .replace(/<\/?think>/gi, '')
      )

      if (cleanFinal) {
        const existingText = timeline
          .filter((s) => s.type === 'text')
          .map((s) => s.content)
          .join(' ')
          .trim()
        if (!existingText) {
          timeline.push({ type: 'text', content: cleanFinal })
        } else if (cleanFinal.length > existingText.length && !existingText.includes(cleanFinal)) {
          let extra = cleanFinal
          if (extra.startsWith(existingText)) {
            extra = extra.slice(existingText.length).trim()
          }
          if (extra) {
            appendTextDelta(extra)
          }
        }
      }
    }
  } catch (_) {}

  const stripStray = (txt?: string): string => {
    if (!txt) return ''
    const withoutSpecial = txt
      .replace(/<think[^>]*>[\s\S]*?<\/think[^>]*>/gi, '')
      .replace(/<\/?think[^>]*>/gi, '')
      .replace(/<lumina-activity[^>]*>[\s\S]*?<\/lumina-activity[^>]*>/gi, '')
      .replace(/<\/?lumina-activity[^>]*>/gi, '')
      .replace(/<lumina-memory[^>]*>[\s\S]*?<\/lumina-memory[^>]*>/gi, '')
      .replace(/<\/?lumina-memory[^>]*>/gi, '')
      .replace(/<lumina-audit[^>]*>[\s\S]*?(?:<\/lumina-audit[^>]*>|$)/gi, '')
      .replace(/<\/?lumina-audit[^>]*>/gi, '')
      .replace(/<lumina-health[^>]*>[\s\S]*?(?:<\/lumina-health[^>]*>|$)/gi, '')
      .replace(/<\/?lumina-health[^>]*>/gi, '')
      .replace(/<lumina-index[^>]*>[\s\S]*?(?:<\/lumina-index[^>]*>|$)/gi, '')
      .replace(/<\/?lumina-index[^>]*>/gi, '')
    return cleanRawToolLeaks(withoutSpecial)
  }

  for (const seg of timeline) {
    if (seg.type === 'text') {
      seg.content = stripStray(seg.content)
    }
  }

  let apiUsage: any = null
  try {
    apiUsage = await result.usage
  } catch (_) {}

  return { usage: apiUsage }
}
