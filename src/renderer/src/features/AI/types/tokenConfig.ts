const DEFAULT_MAX_TOKENS = 16384
const DEEPSEEK_STANDARD_CEILING = 8192

function parsePositiveInt(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return Math.floor(parsed)
}

/**
 * Single source of truth for AI output token limits, read from `.env` (`MAX_TOKEN` or `VITE_MAX_TOKEN`).
 */
export const MAX_OUTPUT_TOKENS: number =
  parsePositiveInt((import.meta as any).env?.MAX_TOKEN) ??
  parsePositiveInt((import.meta as any).env?.VITE_MAX_TOKEN) ??
  DEFAULT_MAX_TOKENS

/**
 * Resolves the effective max output token limit for a provider request.
 */
export function resolveMaxOutputTokens(
  requested?: number,
  opts?: { floor?: number; ceiling?: number }
): number {
  let value =
    typeof requested === 'number' && Number.isFinite(requested) && requested > 0
      ? Math.floor(requested)
      : MAX_OUTPUT_TOKENS
  if (opts?.floor !== undefined) value = Math.max(value, opts.floor)
  if (opts?.ceiling !== undefined) value = Math.min(value, opts.ceiling)
  return value
}

/**
 * Resolves DeepSeek max_tokens safely (reasoner/pro models honor MAX_OUTPUT_TOKENS;
 * standard chat/flash models cap at 8,192 per DeepSeek API limits).
 */
export function resolveDeepSeekMaxTokens(modelId: string, requested?: number): number {
  const supportsHigherOutput = /(?:reasoner|pro)/i.test(modelId)
  return resolveMaxOutputTokens(
    requested,
    supportsHigherOutput ? undefined : { ceiling: DEEPSEEK_STANDARD_CEILING }
  )
}
