/**
 * ============================================================================
 * Lumina AI Tool Call Interceptor & Leaked Markup Parser
 * ============================================================================
 * 
 * Intercepts, extracts, and dispatches tool calls that leak as plain text or
 * pseudo-markup in the model stream:
 * 
 * 1. DeepSeek DSML Invocations: `<|invoke:toolName|>...<|/invoke|>`
 * 2. Standard XML Pseudo-Calls: `<tool_call name="toolName">...</tool_call>`
 * 3. Direct XML Tagged Calls: `<luminaQueryIndex>...</luminaQueryIndex>`
 * 4. Content Cleaning (`cleanRawToolLeaks`): Strips raw markup so leaked code
 *    does not pollute the user's visible chat text.
 */

export interface ParseAndExecuteResult {
  cleanedText: string
  didExecute: boolean
  toolOutputs: Array<{
    type: 'index' | 'health' | 'audit' | 'activity' | 'memory'
    content: string
    summary?: string
  }>
}

/**
 * Every tool name (modern + legacy aliases) that models can leak as raw
 * `<toolName ...>...</toolName>` — or the mangled `<toolName">...</toolName>`
 * form. Kept in one place so both detection (`parseAndExecuteDSML`) and
 * sanitization (`cleanRawToolLeaks`) stay in sync. The file tools (checkFile,
 * updateFile, createFile, …) previously leaked because they were missing here.
 */
export const TOOL_TAG_NAMES = [
  'lumina-audit',
  'lumina-health',
  'lumina-index',
  'lumina-activity',
  'lumina-memory',
  'luminaQueryIndex',
  'queryIndex',
  'luminaDiagnoseSystem',
  'diagnoseSystem',
  'auditWikilinks',
  'readBrainFile',
  'saveMemory',
  'updateMemory',
  'forgetMemory',
  'forgeMemory',
  'grepWorkspace',
  'searchPdf',
  'webSearch',
  'writeSiteFile',
  'readSiteFiles',
  'patchSiteFile',
  'createDemoWebsite',
  'browseLocalFolder',
  'searchLocalDrive',
  'readLocalFile',
  'checkFile',
  'createFile',
  'createCanvasDiagram',
  'updateFile',
  'appendToFile',
  'readFile',
  'openFile',
  'renameFile',
  'moveFile',
  'clearFile',
  'deleteFile',
  'createFolder',
  'renameFolder',
  'moveFolder',
  'deleteFolder'
] as const

const TOOL_TAG_ALTERNATION = TOOL_TAG_NAMES.join('|')

// Paired leaked invocation: `<checkFile ...>…</checkFile>` (also mangled `<checkFile">…`)
const PAIRED_TOOL_TAG_RE = new RegExp(
  `<\\b(?:${TOOL_TAG_ALTERNATION})\\b[^>]*>[\\s\\S]*?<\\/\\b(?:${TOOL_TAG_ALTERNATION})\\b>`,
  'gi'
)
// Any leftover lone opening/closing tool tag
const LONE_TOOL_TAG_RE = new RegExp(`<\\/?\\b(?:${TOOL_TAG_ALTERNATION})\\b[^>]*>`, 'gi')
// Detection: any leaked file/diagnostic/memory tool tag
const TOOL_TAG_DETECT_RE = new RegExp(`<\\/?\\b(?:${TOOL_TAG_ALTERNATION}|tool_call|invoke|parameter)\\b`, 'i')
const DIRECT_TOOL_TAG_RE = new RegExp(
  `(?:<tool_call[^>]*name=["']?)?<?\\b(${TOOL_TAG_ALTERNATION})["']?>\\s*([\\s\\S]*?)<\\/\\1>`,
  'gi'
)

/**
 * Strips raw XML, DSML, and tool tags from streamed content to prevent visual pollution.
 */
export const cleanRawToolLeaks = (text?: string): string => {
  if (!text) return ''
  return text
    .replace(/<[｜|]{1,2}[\s\S]*?[｜|]{1,2}>/g, '')
    .replace(/<[^>]*(?:DSML|tool_calls?)[^>]*>/gi, '')
    .replace(PAIRED_TOOL_TAG_RE, '')
    .replace(LONE_TOOL_TAG_RE, '')
    .replace(
      /<\/?(?:tool_calls?|invoke|parameter|lumina-audit|lumina-health|lumina-index|lumina-activity|lumina-memory|luminaQueryIndex|queryIndex|luminaDiagnoseSystem|diagnoseSystem|auditWikilinks)[^>]*>/gi,
      ''
    )
    .replace(
      /<(?:query|sortby|limit|tag|folder|linksTo|backlinksFor|hasFrontmatter|hasHeadings)>[\s\S]*?<\/(?:query|sortby|limit|tag|folder|linksTo|backlinksFor|hasFrontmatter|hasHeadings)>/gi,
      ''
    )
    .replace(/limit>\s*\d+\s*<\/limit>/gi, '')
    .replace(/<[a-zA-Z0-9_-]+"[^>]*>/g, '')
    .replace(/<[^>]+">\s*/g, '')
    .replace(/(?:^|\s)[a-zA-Z0-9_-]+">\s*/g, ' ')
    .replace(/\{"totalNotesScanned"[\s\S]*?(?:\n\n|$)/gi, '')
    .replace(/\{"totalChecks"[\s\S]*?(?:\n\n|$)/gi, '')
    .replace(/\{"totalWorkspaceNotes"[\s\S]*?(?:\n\n|$)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Parses tool arguments from XML bodies, attribute strings, and JSON objects.
 */
export const extractParamsFromBody = (body: string, tagAttrText: string = ''): Record<string, any> => {
  const params: Record<string, any> = {}

  if (tagAttrText) {
    const attrRegex = /([a-zA-Z0-9_-]+)=["']([^"']*)["']/g
    for (const attrMatch of tagAttrText.matchAll(attrRegex)) {
      params[attrMatch[1]] = attrMatch[2].trim()
    }
  }

  const paramRegex =
    /<[｜|]{1,2}(?:DSML[｜|]{1,2})?parameter\s+name=["']([a-zA-Z0-9_-]+)["']>([\s\S]*?)(?:<\/[｜|]{1,2}(?:DSML[｜|]{1,2})?parameter>|$)/gi
  for (const pMatch of body.matchAll(paramRegex)) {
    params[pMatch[1]] = pMatch[2].trim()
  }

  const childRegex = /<([a-zA-Z0-9_-]+)>([\s\S]*?)<\/\1>/gi
  for (const cMatch of body.matchAll(childRegex)) {
    params[cMatch[1]] = cMatch[2].trim()
  }

  const limitMatch = body.match(/limit>\s*(\d+)\s*<\/limit>/i)
  if (limitMatch && !params.limit) {
    params.limit = Number(limitMatch[1])
  }

  const trimmed = body.trim()
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed)
      Object.assign(params, parsed)
    } catch (_) {}
  }

  return params
}

/**
 * Robust parser for leaked tool invocations (DSML, standard XML, direct tags, or pseudo-markup).
 */
export const parseAndExecuteDSML = async (
  text: string,
  sdkTools: Record<string, any>,
  executedActions: string[]
): Promise<ParseAndExecuteResult> => {
  const toolOutputs: ParseAndExecuteResult['toolOutputs'] = []
  if (!text) {
    return { cleanedText: '', didExecute: false, toolOutputs }
  }

  const hasToolIndicator =
    text.includes('DSML') ||
    text.includes('tool_call') ||
    text.includes('invoke') ||
    text.includes('｜') ||
    text.includes('|') ||
    TOOL_TAG_DETECT_RE.test(text) ||
    /\b(?:luminaQueryIndex|queryIndex|luminaDiagnoseSystem|diagnoseSystem|auditWikilinks)">/i.test(text)

  if (!hasToolIndicator) {
    return {
      cleanedText: cleanRawToolLeaks(text),
      didExecute: false,
      toolOutputs
    }
  }

  let didExecute = false

  const handleToolRun = async (toolName: string, rawParams: Record<string, any>) => {
    const runnableName = toolName === 'luminaDiagnoseSystem' ? 'diagnoseSystem' : toolName
    if (!runnableName || !sdkTools || !sdkTools[runnableName]?.execute) return
    try {
      console.log(`[StreamRunner] Intercepted leaked tool call: ${toolName}`, rawParams)
      const res = await sdkTools[runnableName].execute(rawParams)
      didExecute = true
      if (toolName === 'luminaQueryIndex' || toolName === 'queryIndex') {
        const payload = res?.result
          ? `<<<LUMINA_INDEX_QUERY:${JSON.stringify(res.result)}>>>\n${res?.summaryMarkdown || res?.summary || ''}`
          : res?.summaryMarkdown || res?.summary || ''
        toolOutputs.push({ type: 'index', content: payload })
      } else if (toolName === 'luminaDiagnoseSystem' || toolName === 'diagnoseSystem') {
        toolOutputs.push({ type: 'health', content: res?.summaryMarkdown || res?.summary || '' })
      } else if (toolName === 'auditWikilinks') {
        toolOutputs.push({ type: 'audit', content: res?.summaryMarkdown || res?.summary || '' })
      } else if (toolName.includes('Memory')) {
        toolOutputs.push({ type: 'memory', content: res?.summary || 'Updated memory.' })
      } else if (res?.summary && !executedActions.includes(res.summary)) {
        executedActions.push(res.summary)
        toolOutputs.push({ type: 'activity', content: res.summary, summary: res.summary })
      }
    } catch (err) {
      console.warn(`[StreamRunner] Error executing intercepted tool ${toolName}:`, err)
    }
  }

  // Regex 1: DeepSeek DSML invokes <|invoke:name|>...<|/invoke|>
  const dsmlRegex =
    /<[｜|]{1,2}(?:DSML[｜|]{1,2})?invoke:?([a-zA-Z0-9_-]*)[\s\S]*?>([\s\S]*?)(?:<\/[｜|]{1,2}(?:DSML[｜|]{1,2})?invoke>|$)/gi
  for (const match of text.matchAll(dsmlRegex)) {
    let toolName = (match[1] || '').trim()
    const body = match[2] || ''
    if (!toolName) {
      const nameMatch = match[0].match(/name=["']([a-zA-Z0-9_-]+)["']/i)
      if (nameMatch) toolName = nameMatch[1].trim()
    }
    const params = extractParamsFromBody(body, match[0])
    await handleToolRun(toolName, params)
  }

  // Regex 2: Standard XML pseudo-calls: <tool_call name="luminaQueryIndex">...</tool_call>
  const toolCallRegex =
    /<(?:tool_call|call|invoke)(?:\s*:\s*([a-zA-Z0-9_-]+)|\s+name=["']([a-zA-Z0-9_-]+)["'])?[^>]*>([\s\S]*?)<\/(?:tool_call|call|invoke)>/gi
  for (const match of text.matchAll(toolCallRegex)) {
    const toolName = (match[1] || match[2] || '').trim()
    const body = match[3] || ''
    const params = extractParamsFromBody(body, match[0])
    await handleToolRun(toolName, params)
  }

  // Regex 3: Direct XML tool tag: <luminaQueryIndex>...</luminaQueryIndex> or mangled luminaQueryIndex">...
  const directTagRegex = DIRECT_TOOL_TAG_RE
  for (const match of text.matchAll(directTagRegex)) {
    const toolName = match[1].trim()
    const body = match[2] || ''
    const params = extractParamsFromBody(body, match[0])
    await handleToolRun(toolName, params)
  }

  // Regex 4: JSON code block tool invocations ```json { "name": "...", "parameters": { ... } } ```
  const jsonToolRegex = /```(?:json)?\s*(\{\s*"(?:name|tool|function)"\s*:\s*"([a-zA-Z0-9_-]+)"[\s\S]*?\})\s*```/gi
  for (const match of text.matchAll(jsonToolRegex)) {
    const rawJson = match[1]
    const toolName = match[2].trim()
    try {
      const parsed = JSON.parse(rawJson)
      const params = parsed.parameters || parsed.arguments || parsed.args || parsed.input || {}
      await handleToolRun(toolName, params)
    } catch (_) {}
  }

  const cleanedText = cleanRawToolLeaks(text).replace(jsonToolRegex, '').trim()
  return { cleanedText, didExecute, toolOutputs }
}