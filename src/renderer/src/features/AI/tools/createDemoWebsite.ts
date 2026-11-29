import * as aiSdk from 'ai'
import type { AIToolExecutionResult } from '../types/ai.types'

export interface WriteSiteFileInput {
  slug: string
  title?: string
  description?: string
  path: string
  content: string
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

/**
 * writeSiteFileTool
 * Incrementally writes ONE file at a time (index.html -> styles.css -> app.js -> optional data.js)
 * into `<workspace>/.lumina/sites/<slug>/` so rich, advanced websites never hit tool-call
 * payload limits or truncate mid-transfer. Updates one unified `<lumina-site>` Canvas badge in-place.
 */
export const writeSiteFileTool = aiSdk.tool({
  description:
    'PREFERRED tool for building interactive websites in Lumina. Writes ONE file at a time into a shared site folder (`slug`) so advanced multi-file websites never hit payload limits. STRICT FILE ORDER (NEVER REVERSE): Step 1 MUST ALWAYS be `index.html` (linking `styles.css` and `app.js`). Step 2 MUST be `styles.css` (high-contrast Light/Dark CSS variables, clean Grid/Flexbox). Step 3 (if interactivity is needed) MUST be `app.js` with `done: true` on the final file. NEVER write `styles.css` or `app.js` before `index.html`. Always reuse the exact same `slug` across files. Works in ALL modes including Plan Mode.',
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
 * createDemoWebsiteTool
 * Single-call convenience tool for small 1-file demos. For rich/advanced websites, prefer `writeSiteFile`.
 */
export const createDemoWebsiteTool = aiSdk.tool({
  description:
    'Build a polished, production-quality interactive HTML/CSS/JS Web Canvas from the user\'s notes, folders, PDFs, or prompt. Works in ALL modes (including Plan Mode) without modifying workspace notes. Renders a sleek interactive Canvas badge in chat (1-click Run in Lumina Browser, View Code, 24h Share Link, and Download ZIP). DESIGN QUALITY RULES: (1) Modern editorial/SaaS aesthetic with harmonious CSS variables, crisp typography hierarchy, generous spacing, subtle borders, and a working Light/Dark theme toggle. (2) Real interactivity tailored to the content: live search/filter, category/topic tabs, clickable detail modals or expandable cards, and interactive study tools (flashcards/quiz/checklist) when relevant. (3) Rock-solid layout: high foreground/background contrast, clean responsive CSS Grid/Flexbox, ZERO overlapping fixed/sticky layers, ZERO hidden opacity:0 elements, and ZERO external CDN dependencies (use crisp inline SVGs and system/clean font stacks). (4) Token efficiency: store content in a clean `const DATA = [...]` array in app.js and render dynamically so total HTML+CSS+JS stays concise (~240-380 lines / under ~3,500 tokens) and never hits the 8,192-token cutoff.',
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
        message: `Interactive Web Canvas "${saved.title}" is ready (${saved.fileCount} file${saved.fileCount === 1 ? '' : 's'}, ${totalLines} lines). The interactive <lumina-site> Canvas badge is automatically displayed in chat with 1-click Run in Lumina Browser, Source Code viewer, and Download ZIP. Do NOT output raw HTML/CSS/JS code blocks or duplicate JSON in your final reply — just give a concise 2-3 sentence overview of what you built.`
      }
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || String(err)
      }
    }
  }
})
