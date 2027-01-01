import * as aiSdk from 'ai'
import type { AIToolExecutionResult } from '../types/ai.types'

export const LUMINA_SITE_UPDATED_EVENT = 'lumina-site-updated'

export interface SiteUpdatedEventDetail {
  slug: string
  path?: string
  title?: string
  description?: string
  files?: Array<{ path: string; lines?: number; bytes?: number }>
}

export interface WriteSiteFileInput {
  slug: string
  title?: string
  description?: string
  path: string
  content: string
  done?: boolean
}

export interface ReadSiteFilesInput {
  slug: string
  paths?: string[]
}

export interface SiteEditHunk {
  search: string
  replace: string
  replaceAll?: boolean
}

export interface PatchSiteFileInput {
  slug: string
  path: string
  edits?: SiteEditHunk[]
  search?: string
  replace?: string
  replaceAll?: boolean
  title?: string
  description?: string
  done?: boolean
}

export interface CreateDemoWebsiteInput {
  title: string
  description?: string
  slug?: string
  html: string
  css?: string
  js?: string
  extraFiles?: Array<{ path: string; content: string }>
}

function toSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'demo-site'
  )
}

function normalizeRelPath(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
}

function ensureLinkedAssets(html: string, hasCss: boolean, hasJs: boolean): string {
  let out = html
  if (hasCss && !/href\s*=\s*["']\.?\/?styles\.css["']/i.test(out)) {
    const tag = '<link rel="stylesheet" href="styles.css" />'
    out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, `  ${tag}\n</head>`) : `${tag}\n${out}`
  }
  if (hasJs && !/src\s*=\s*["']\.?\/?app\.js["']/i.test(out)) {
    const tag = '<script src="app.js" defer></script>'
    out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, `  ${tag}\n</body>`) : `${out}\n${tag}`
  }
  return out
}

function notifySiteUpdated(detail: SiteUpdatedEventDetail): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  window.dispatchEvent(new CustomEvent<SiteUpdatedEventDetail>(LUMINA_SITE_UPDATED_EVENT, { detail }))
}

function normalizeSiteEntries(raw: unknown): Array<{ path: string; content: string }> {
  if (!Array.isArray(raw)) return []
  const out: Array<{ path: string; content: string }> = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const path =
      typeof (item as any).name === 'string'
        ? (item as any).name
        : typeof (item as any).path === 'string'
          ? (item as any).path
          : ''
    const content =
      typeof (item as any).text === 'string'
        ? (item as any).text
        : typeof (item as any).content === 'string'
          ? (item as any).content
          : ''
    if (path && normalizeRelPath(path) !== 'site.json') {
      out.push({ path: normalizeRelPath(path), content })
    }
  }
  return out
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0
  let count = 0
  let idx = 0
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count++
    idx += needle.length
  }
  return count
}

/**
 * Applies targeted search-and-replace hunks to an existing website file.
 * Preserves CRLF if the original file used CRLF, and rejects missing or ambiguous matches.
 */
export function applySiteFileEdits(
  originalContent: string,
  edits: SiteEditHunk[]
): { ok: true; content: string; appliedCount: number } | { ok: false; error: string } {
  if (!Array.isArray(edits) || edits.length === 0) {
    return { ok: false, error: 'At least one edit ({ search, replace }) is required.' }
  }

  const usesCrlf = originalContent.includes('\r\n')
  let working = originalContent.replace(/\r\n/g, '\n')
  let appliedCount = 0

  for (let i = 0; i < edits.length; i++) {
    const hunk = edits[i]
    if (!hunk || typeof hunk.search !== 'string' || typeof hunk.replace !== 'string') {
      return { ok: false, error: `Edit #${i + 1} must include string "search" and "replace".` }
    }
    const searchNorm = hunk.search.replace(/\r\n/g, '\n')
    const replaceNorm = hunk.replace.replace(/\r\n/g, '\n')

    if (!searchNorm) {
      return { ok: false, error: `Edit #${i + 1} has an empty "search" string.` }
    }

    const matches = countOccurrences(working, searchNorm)
    if (matches === 0) {
      return {
        ok: false,
        error: `Edit #${i + 1} could not find target snippet in file. Call readSiteFiles first to inspect the exact current lines.`
      }
    }
    if (matches > 1 && !hunk.replaceAll) {
      return {
        ok: false,
        error: `Edit #${i + 1} matched ${matches} places. Include slightly more surrounding lines in "search" or pass replaceAll: true.`
      }
    }

    working = hunk.replaceAll
      ? working.split(searchNorm).join(replaceNorm)
      : working.replace(searchNorm, replaceNorm)
    appliedCount++
  }

  const finalContent = usesCrlf ? working.replace(/\n/g, '\r\n') : working
  return { ok: true, content: finalContent, appliedCount }
}

/**
 * writeSiteFileTool
 * Incrementally writes ONE file at a time (index.html -> styles.css -> app.js -> optional data.js)
 * into `<workspace>/.lumina/sites/<slug>/` so rich, advanced websites never hit tool-call
 * payload limits or truncate mid-transfer. Updates one unified `<lumina-site>` Canvas badge in-place.
 */
export const writeSiteFileTool = aiSdk.tool({
  description:
    'PREFERRED tool for building a NEW interactive website in Brinsharp (for modifying an existing website, prefer `readSiteFiles` + `patchSiteFile`). Writes ONE file at a time into a shared site folder (`slug`) so advanced multi-file websites never hit payload limits. STRICT FILE ORDER for new sites: Step 1 `index.html` (linking `styles.css` and `app.js`), Step 2 `styles.css`, Step 3 `app.js` with `done: true` on the final file. Always reuse the exact same `slug`. Works in ALL modes including Plan Mode.',
  inputSchema: aiSdk.jsonSchema<WriteSiteFileInput>({
    type: 'object',
    properties: {
      slug: {
        type: 'string',
        description: 'URL-safe folder slug shared across all files of this website (e.g. "ai-study-hub").'
      },
      title: {
        type: 'string',
        description: 'Human-readable website title (pass on index.html or all calls).'
      },
      description: {
        type: 'string',
        description: 'Short 1-sentence description of the website.'
      },
      path: {
        type: 'string',
        description: 'Relative file path to write (e.g. "index.html", "styles.css", "app.js", "data.js").'
      },
      content: {
        type: 'string',
        description: 'Complete contents of this single file. Zero external CDN dependencies.'
      },
      done: {
        type: 'boolean',
        description: 'Set to true on the final file to mark the website build complete.'
      }
    },
    required: ['slug', 'path', 'content']
  }),
  execute: async (input): Promise<AIToolExecutionResult & Record<string, any>> => {
    try {
      const api = (window as any).api
      const slug = toSlug(input.slug || input.title || 'demo-site')
      const title = (input.title || slug).trim()
      const description = (input.description || '').trim()
      const filePath = (input.path || 'index.html').trim()
      const content = typeof input.content === 'string' ? input.content : ''
      const isDone = Boolean(input.done)

      if (api?.writeDemoSiteFile) {
        try {
          const saved = await api.writeDemoSiteFile({
            slug,
            title,
            description,
            path: filePath,
            content
          })
          notifySiteUpdated({
            slug: saved.slug,
            path: saved.path,
            title: saved.title || title,
            description: saved.description || description,
            files: saved.files
          })
          return {
            success: true,
            slug: saved.slug,
            title: saved.title || title,
            description: saved.description || description,
            writtenPath: saved.path,
            previewUrl: saved.previewUrl,
            fileCount: saved.fileCount,
            totalLines: saved.totalLines,
            totalBytes: saved.totalBytes,
            files: saved.files,
            done: isDone,
            message: isDone
              ? `Saved final file "${saved.path}" (${saved.fileCount} files, ${saved.totalLines} lines total). The unified <lumina-site> Canvas badge is ready — reply with a concise 2-3 sentence summary (no raw code blocks).`
              : `Saved "${saved.path}" (${saved.fileCount} file${saved.fileCount === 1 ? '' : 's'} written so far). Continue by writing the next file using the exact same slug "${saved.slug}", and set done: true on the final file.`
          }
        } catch (ipcErr: any) {
          const msg = String(ipcErr?.message || ipcErr || '')
          if (!msg.includes('not found') || !api?.saveDemoSite) {
            throw ipcErr
          }
          // Fall through to saveDemoSite if Tauri backend hasn't been restarted yet
        }
      }

      // Fallback if Tauri hasn't restarted yet
      if (api?.saveDemoSite) {
        const saved = await api.saveDemoSite({
          slug,
          title,
          description,
          files: [{ path: filePath, content }]
        })
        const lines = content ? content.split('\n').length : 0
        notifySiteUpdated({
          slug: saved.slug,
          path: filePath,
          title: saved.title,
          description: saved.description
        })
        return {
          success: true,
          slug: saved.slug,
          title: saved.title,
          description: saved.description,
          writtenPath: filePath,
          previewUrl: saved.previewUrl,
          fileCount: saved.fileCount,
          totalLines: lines,
          totalBytes: content.length,
          files: [{ path: filePath, lines, bytes: content.length }],
          done: isDone,
          message: `Saved "${filePath}". Continue with the next file using slug "${saved.slug}".`
        }
      }

      return {
        success: false,
        error: 'Website saving is unavailable in this environment (restart Tauri app to enable).'
      }
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || String(err)
      }
    }
  }
})

/**
 * readSiteFilesTool
 * Reads the current files of an already-generated Web Canvas (`slug`) so the AI
 * can inspect exact code before applying targeted edits with `patchSiteFile`.
 */
export const readSiteFilesTool = aiSdk.tool({
  description:
    'Read the current source files (`index.html`, `styles.css`, `app.js`, etc.) of an existing generated Web Canvas (`slug`). ALWAYS call this before editing an existing website so you can apply surgical diffs with `patchSiteFile` instead of rewriting files from scratch.',
  inputSchema: aiSdk.jsonSchema<ReadSiteFilesInput>({
    type: 'object',
    properties: {
      slug: {
        type: 'string',
        description: 'Slug of the generated Web Canvas to read (e.g. "ai-study-hub").'
      },
      paths: {
        type: 'array',
        description: 'Optional list of relative file paths to filter (e.g. ["index.html", "styles.css"]).',
        items: { type: 'string' }
      }
    },
    required: ['slug']
  }),
  execute: async (input): Promise<AIToolExecutionResult & Record<string, any>> => {
    try {
      const api = (window as any).api
      if (!api?.readDemoSiteFiles) {
        return {
          success: false,
          error: 'Reading generated website files is unavailable in this environment.'
        }
      }
      const slug = toSlug(input.slug || 'demo-site')
      const raw = await api.readDemoSiteFiles(slug)
      let files = normalizeSiteEntries(raw)

      if (Array.isArray(input.paths) && input.paths.length > 0) {
        const wanted = new Set(input.paths.map((p) => normalizeRelPath(p)))
        files = files.filter((f) => wanted.has(f.path))
      }

      if (files.length === 0) {
        return {
          success: false,
          slug,
          error: `No files found for Web Canvas "${slug}".`
        }
      }

      return {
        success: true,
        slug,
        fileCount: files.length,
        files: files.map((f) => ({
          path: f.path,
          lines: f.content ? f.content.split('\n').length : 0,
          bytes: f.content.length,
          content: f.content
        })),
        summary: `Read ${files.length} file${files.length === 1 ? '' : 's'} from Web Canvas "${slug}"`
      }
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || String(err)
      }
    }
  }
})

/**
 * patchSiteFileTool
 * Applies targeted search-and-replace edits to a single file of an existing generated
 * Web Canvas without rewriting untouched lines or other files.
 */
export const patchSiteFileTool = aiSdk.tool({
  description:
    'Update an existing file in a generated Web Canvas (`slug`) using surgical search-and-replace edits (`edits: [{ search, replace }]`) WITHOUT rewriting the entire website. Always call `readSiteFiles` first so `search` matches exact lines. Set `done: true` on the final edit.',
  inputSchema: aiSdk.jsonSchema<PatchSiteFileInput>({
    type: 'object',
    properties: {
      slug: {
        type: 'string',
        description: 'Slug of the existing Web Canvas to update (e.g. "ai-study-hub").'
      },
      path: {
        type: 'string',
        description: 'Relative file path to patch (e.g. "index.html", "styles.css", "app.js").'
      },
      edits: {
        type: 'array',
        description: 'Ordered list of targeted search-and-replace hunks to apply to this file.',
        items: {
          type: 'object',
          properties: {
            search: {
              type: 'string',
              description: 'Exact existing snippet in the file to replace.'
            },
            replace: {
              type: 'string',
              description: 'Replacement snippet.'
            },
            replaceAll: {
              type: 'boolean',
              description: 'Optional: replace every occurrence of `search` in this file.'
            }
          },
          required: ['search', 'replace']
        }
      },
      search: {
        type: 'string',
        description: 'Single-hunk shorthand: exact existing snippet to replace.'
      },
      replace: {
        type: 'string',
        description: 'Single-hunk shorthand: replacement snippet.'
      },
      replaceAll: {
        type: 'boolean',
        description: 'Single-hunk shorthand: replace every occurrence.'
      },
      title: {
        type: 'string',
        description: 'Optional website title to display on the Canvas badge.'
      },
      description: {
        type: 'string',
        description: 'Optional updated description.'
      },
      done: {
        type: 'boolean',
        description: 'Set to true on the final patch so the Canvas marks the update complete.'
      }
    },
    required: ['slug', 'path']
  }),
  execute: async (input): Promise<AIToolExecutionResult & Record<string, any>> => {
    try {
      const api = (window as any).api
      if (!api?.readDemoSiteFiles || (!api?.writeDemoSiteFile && !api?.saveDemoSite)) {
        return {
          success: false,
          error: 'Website patching is unavailable in this environment.'
        }
      }

      const slug = toSlug(input.slug || 'demo-site')
      const relPath = normalizeRelPath(input.path || 'index.html')
      const hunks: SiteEditHunk[] =
        Array.isArray(input.edits) && input.edits.length > 0
          ? input.edits
          : typeof input.search === 'string' && typeof input.replace === 'string'
            ? [{ search: input.search, replace: input.replace, replaceAll: input.replaceAll }]
            : []

      const existingEntries = normalizeSiteEntries(await api.readDemoSiteFiles(slug))
      const targetFile = existingEntries.find((f) => f.path === relPath)
      if (!targetFile) {
        return {
          success: false,
          slug,
          error: `File "${relPath}" was not found in Web Canvas "${slug}". Available files: ${existingEntries.map((f) => f.path).join(', ') || 'none'}.`
        }
      }

      const applied = applySiteFileEdits(targetFile.content, hunks)
      if (!applied.ok) {
        return {
          success: false,
          slug,
          error: applied.error
        }
      }

      const title = (input.title || slug).trim()
      const description = (input.description || '').trim()
      const isDone = input.done !== false

      if (api?.writeDemoSiteFile) {
        const saved = await api.writeDemoSiteFile({
          slug,
          title,
          description,
          path: relPath,
          content: applied.content
        })
        notifySiteUpdated({
          slug: saved.slug,
          path: saved.path,
          title: saved.title || title,
          description: saved.description || description,
          files: saved.files
        })
        return {
          success: true,
          slug: saved.slug,
          title: saved.title || title,
          description: saved.description || description,
          writtenPath: saved.path,
          appliedEdits: applied.appliedCount,
          previewUrl: saved.previewUrl,
          fileCount: saved.fileCount,
          totalLines: saved.totalLines,
          totalBytes: saved.totalBytes,
          files: saved.files,
          done: isDone,
          summary: `Patched ${saved.path} (${applied.appliedCount} edit${applied.appliedCount === 1 ? '' : 's'})`,
          message: isDone
            ? `Patched "${saved.path}" (${applied.appliedCount} edit${applied.appliedCount === 1 ? '' : 's'}) without rewriting other files. The Canvas preview updated automatically — reply concisely.`
            : `Patched "${saved.path}" (${applied.appliedCount} edit${applied.appliedCount === 1 ? '' : 's'}). Continue patching the remaining files on slug "${saved.slug}" and set done: true on the final call.`
        }
      }

      const saved = await api.saveDemoSite({
        slug,
        title,
        description,
        files: [{ path: relPath, content: applied.content }]
      })
      notifySiteUpdated({
        slug: saved.slug,
        path: relPath,
        title: saved.title,
        description: saved.description
      })
      const lines = applied.content ? applied.content.split('\n').length : 0
      return {
        success: true,
        slug: saved.slug,
        title: saved.title,
        description: saved.description,
        writtenPath: relPath,
        appliedEdits: applied.appliedCount,
        previewUrl: saved.previewUrl,
        fileCount: saved.fileCount,
        totalLines: lines,
        totalBytes: applied.content.length,
        files: [{ path: relPath, lines, bytes: applied.content.length }],
        done: isDone,
        summary: `Patched ${relPath} (${applied.appliedCount} edit${applied.appliedCount === 1 ? '' : 's'})`,
        message: `Patched "${relPath}" (${applied.appliedCount} edit${applied.appliedCount === 1 ? '' : 's'}).`
      }
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || String(err)
      }
    }
  }
})

/**
 * createDemoWebsiteTool
 * Single-call convenience tool for small 1-file demos. For rich/advanced websites, prefer `writeSiteFile`.
 */
export const createDemoWebsiteTool = aiSdk.tool({
  description:
    'Build a polished, production-quality interactive HTML/CSS/JS Web Canvas from the user\'s notes, folders, PDFs, or prompt. Works in ALL modes (including Plan Mode) without modifying workspace notes. Renders a sleek interactive Canvas preview in chat with 1-click Fullscreen Canvas, Source Code viewer, and Download ZIP. DESIGN QUALITY RULES: (1) Modern editorial/SaaS aesthetic with harmonious CSS variables, crisp typography hierarchy, generous spacing, subtle borders, and a working Light/Dark theme toggle. (2) Real interactivity tailored to the content: live search/filter, category/topic tabs, clickable detail modals or expandable cards, and interactive study tools (flashcards/quiz/checklist) when relevant. (3) Rock-solid layout: high foreground/background contrast, clean responsive CSS Grid/Flexbox, ZERO overlapping fixed/sticky layers, ZERO hidden opacity:0 elements, and ZERO external CDN dependencies (use crisp inline SVGs and system/clean font stacks). (4) Token efficiency: store content in a clean `const DATA = [...]` array in app.js and render dynamically so total HTML+CSS+JS stays concise (~240-380 lines / under ~3,500 tokens) and never hits the 8,192-token cutoff.',
  inputSchema: aiSdk.jsonSchema<CreateDemoWebsiteInput>({
    type: 'object',
    properties: {
      title: {
        type: 'string',
        description: 'Human-readable title of the interactive website (e.g. "Machine Learning Study Hub").'
      },
      description: {
        type: 'string',
        description: 'Short 1-sentence summary of what the interactive website includes.'
      },
      slug: {
        type: 'string',
        description: 'Optional URL-safe folder slug (auto-derived from title if omitted).'
      },
      html: {
        type: 'string',
        description:
          'Complete, clean HTML5 document for index.html (include <!DOCTYPE html>, responsive meta viewport, semantic layout). Keep markup concise and render repeated cards/lists via app.js data arrays rather than repeating raw HTML. Ensure zero external CDN dependencies and clean non-overlapping layout.'
      },
      css: {
        type: 'string',
        description:
          'Optional concise modern stylesheet saved as styles.css (auto-linked into index.html). Ensure strong foreground/background contrast, clean flexbox/grid spacing, and avoid overlapping fixed/sticky layers or hidden opacity elements.'
      },
      js: {
        type: 'string',
        description: 'Optional interactive vanilla JS saved as app.js (auto-linked into index.html).'
      },
      extraFiles: {
        type: 'array',
        description: 'Optional extra files (e.g. data.json, subpages) with relative path and content.',
        items: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            content: { type: 'string' }
          },
          required: ['path', 'content']
        }
      }
    },
    required: ['title', 'html']
  }),
  execute: async (input): Promise<AIToolExecutionResult & Record<string, any>> => {
    try {
      const api = (window as any).api
      if (!api?.saveDemoSite) {
        return {
          success: false,
          error: 'Demo website saving is unavailable in this environment (restart Tauri app to enable).'
        }
      }

      const title = (input.title || 'Interactive Web Canvas').trim()
      const description = (
        input.description ||
        'Interactive web experience generated from your workspace notes.'
      ).trim()
      const slug = toSlug(input.slug || title)

      const hasCss = Boolean(input.css && input.css.trim().length > 0)
      const hasJs = Boolean(input.js && input.js.trim().length > 0)
      const indexHtml = ensureLinkedAssets(input.html, hasCss, hasJs)

      const files: Array<{ path: string; content: string }> = [
        { path: 'index.html', content: indexHtml }
      ]
      if (hasCss && input.css) files.push({ path: 'styles.css', content: input.css })
      if (hasJs && input.js) files.push({ path: 'app.js', content: input.js })
      if (Array.isArray(input.extraFiles)) {
        for (const f of input.extraFiles) {
          if (f?.path && typeof f.content === 'string') {
            files.push({ path: f.path, content: f.content })
          }
        }
      }

      const saved = await api.saveDemoSite({
        slug,
        title,
        description,
        files
      })

      const fileMeta = files.map((f) => ({
        path: f.path,
        lines: f.content ? f.content.split('\n').length : 0,
        bytes: f.content.length
      }))
      const totalBytes = fileMeta.reduce((acc, f) => acc + f.bytes, 0)
      const totalLines = fileMeta.reduce((acc, f) => acc + f.lines, 0)

      notifySiteUpdated({
        slug: saved.slug,
        title: saved.title,
        description: saved.description,
        files: fileMeta
      })

      return {
        success: true,
        slug: saved.slug,
        title: saved.title,
        description: saved.description,
        previewUrl: saved.previewUrl,
        fileCount: saved.fileCount,
        totalBytes,
        totalLines,
        files: fileMeta,
        message: `Interactive Web Canvas "${saved.title}" is ready (${saved.fileCount} file${saved.fileCount === 1 ? '' : 's'}, ${totalLines} lines). The interactive <lumina-site> Canvas preview is automatically displayed in chat with 1-click Fullscreen Canvas, Source Code viewer, and Download ZIP. Do NOT output raw HTML/CSS/JS code blocks or duplicate JSON in your final reply — just give a concise 2-3 sentence overview of what you built.`
      }
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || String(err)
      }
    }
  }
})