const EMAIL_HIDDEN_SELECTOR =
  '[hidden], [aria-hidden="true"], [style*="display:none"], [style*="display: none"], [style*="visibility:hidden"], [style*="visibility: hidden"]'
const TRACKING_QUERY_PARAMETERS =
  /^(utm_|trk|mc_|mkt_|vero_|oly_|_hs|hs|ref|referrer|lipi|midToken|midSig|trkEmail|eid|otpToken)/i

const DROP_SUBTREE_TAGS = new Set([
  'script',
  'style',
  'meta',
  'link',
  'base',
  'noscript',
  'template',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'svg',
  'math',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'audio',
  'video',
  'source',
  'track',
  'canvas',
  'portal'
])

const ALLOWED_EMAIL_TAGS = new Set([
  'a',
  'abbr',
  'b',
  'blockquote',
  'br',
  'caption',
  'code',
  'col',
  'colgroup',
  'dd',
  'del',
  'details',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'ins',
  'li',
  'mark',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'small',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'u',
  'ul'
])

const ALLOWED_GLOBAL_ATTRS = new Set(['dir', 'lang', 'title'])
const ALLOWED_TAG_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'rel', 'target']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading', 'decoding']),
  td: new Set(['colspan', 'rowspan', 'align', 'valign']),
  th: new Set(['colspan', 'rowspan', 'align', 'valign', 'scope']),
  col: new Set(['span']),
  colgroup: new Set(['span']),
  ol: new Set(['start', 'type']),
  details: new Set(['open'])
}

const SAFE_RASTER_DATA_IMG_RE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i
const HIDDEN_STYLE_RE =
  /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\D|$)|max-height\s*:\s*0(?:\D|$)/i

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function cleanEmailText(content: string | null | undefined): string {
  if (!content) return ''

  return content
    .replace(/[\u034F\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, '')
    .replace(/\\\|/g, '|')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function cleanEmailUrl(value: string): string | null {
  const trimmed = value.replace(/[\u0000-\u0020]+/g, '').trim()
  if (!trimmed) return null
  if (trimmed.startsWith('#')) return trimmed

  try {
    const url = new URL(trimmed)
    if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) return null
    if (url.protocol === 'mailto:') return trimmed

    Array.from(url.searchParams.keys()).forEach((key) => {
      if (TRACKING_QUERY_PARAMETERS.test(key)) url.searchParams.delete(key)
    })
    return url.toString()
  } catch {
    return null
  }
}

function cleanEmailImageSrc(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const compact = trimmed.replace(/[\u0000-\u0020]+/g, '')
  if (compact.toLowerCase().startsWith('cid:')) return trimmed
  if (SAFE_RASTER_DATA_IMG_RE.test(trimmed)) return trimmed
  try {
    const url = new URL(compact)
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.toString()
    }
    return null
  } catch {
    return null
  }
}

function sanitizeNodeChildren(parent: Node): void {
  const children = Array.from(parent.childNodes)
  for (const child of children) {
    if (child.nodeType === 8 /* Comment */) {
      child.remove()
      continue
    }
    if (child.nodeType !== 1 /* Element */) continue

    const el = child as Element
    const tag = el.tagName.toLowerCase()

    // Drop dangerous, executable, form, SVG/MathML, and embedded subtrees completely
    if (DROP_SUBTREE_TAGS.has(tag)) {
      el.remove()
      continue
    }

    // Remove hidden/preheader/tracking elements before stripping style/id/class
    const style = el.getAttribute('style') || ''
    const identity = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''}`.toLowerCase()
    if (
      el.hasAttribute('hidden') ||
      el.getAttribute('aria-hidden') === 'true' ||
      HIDDEN_STYLE_RE.test(style) ||
      /preheader|tracking[-_ ]?pixel|email[-_ ]?hidden/.test(identity)
    ) {
      el.remove()
      continue
    }

    // Unwrap unknown tags instead of allowing them through
    if (!ALLOWED_EMAIL_TAGS.has(tag)) {
      sanitizeNodeChildren(el)
      const fragment = el.ownerDocument.createDocumentFragment()
      while (el.firstChild) fragment.appendChild(el.firstChild)
      el.replaceWith(fragment)
      continue
    }

    // Special check for tracking-pixel images
    if (tag === 'img') {
      const width = Number.parseInt(el.getAttribute('width') || '', 10)
      const height = Number.parseInt(el.getAttribute('height') || '', 10)
      if ((width > 0 && width <= 1) || (height > 0 && height <= 1)) {
        el.remove()
        continue
      }
    }

    // Strict per-tag attribute allowlist (strips on*, style, id, class, xlink:href, srcset, formaction, etc.)
    const allowedAttrs = ALLOWED_TAG_ATTRS[tag]
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      if (!ALLOWED_GLOBAL_ATTRS.has(name) && !(allowedAttrs && allowedAttrs.has(name))) {
        el.removeAttribute(attr.name)
      }
    }

    if (tag === 'a') {
      const href = el.getAttribute('href')
      const cleanedUrl = href ? cleanEmailUrl(href) : null
      if (cleanedUrl) {
        el.setAttribute('href', cleanedUrl)
        el.setAttribute('rel', 'noopener noreferrer')
        if (/^https?:\/\//i.test(cleanedUrl)) el.setAttribute('target', '_blank')
        else el.removeAttribute('target')
      } else {
        el.removeAttribute('href')
        el.removeAttribute('target')
        el.removeAttribute('rel')
      }
    } else if (tag === 'img') {
      const src = el.getAttribute('src')
      const cleanedSrc = src ? cleanEmailImageSrc(src) : null
      if (!cleanedSrc) {
        el.remove()
        continue
      }
      el.setAttribute('src', cleanedSrc)
      el.setAttribute('loading', 'lazy')
      el.setAttribute('decoding', 'async')
    }

    sanitizeNodeChildren(el)
  }
}

export function sanitizeRichEmailHtml(content: string): string {
  if (!content) return ''
  if (typeof DOMParser === 'undefined') return escapeHtml(cleanEmailText(content))

  const doc = new DOMParser().parseFromString(content, 'text/html')
  doc.querySelectorAll(EMAIL_HIDDEN_SELECTOR).forEach((element) => element.remove())
  sanitizeNodeChildren(doc.body)
  return cleanEmailText(doc.body.innerHTML)
}

const NAV_ONLY_KEYWORDS = [
  'messaging',
  'my network',
  'notifications',
  'jobs',
  'unsubscribe',
  'view profile',
  'manage your job alerts',
  'see all jobs',
  'settings'
]

const DECORATIVE_ALT_TEXT = /^(linkedin|apply|icon|logo|spacer|pixel|button)\b/i

export interface EmailCleanupDiagnostics {
  bytesIn: number
  bytesOut: number
  removedCharacters: number
  removedImages: number
  removedLinks: number
  removedLines: number
  wasLarge: boolean
}

function stripBackslashEscapes(text: string): string {
  return text.replace(/\\+([|*_`~\[\]()#>.-])/g, '$1')
}

function stripDecorativeTableJunk(text: string): string {
  return text
    .replace(/(?:\|\s*(?:Apply|-{2,})?\s*){3,}/gi, ' ')
    .replace(/^\s*(?:\|\s*){2,}\s*$/gm, '')
    .replace(/^\s*[-|:\s]{3,}\s*$/gm, '')
    .replace(/^\s*(?:\|\s*)+$/gm, '')
}

function trimLineEdgeClutter(line: string): string {
  return line.replace(/^[\s|:-]+/, '').replace(/[\s|:-]+$/, '')
}

function isNavOnlyLine(line: string): boolean {
  const bareText = line.replace(/[|>*_`#-]/g, '').trim().toLowerCase()
  return (
    bareText.length > 0 &&
    bareText.length < 40 &&
    NAV_ONLY_KEYWORDS.some((keyword) => bareText === keyword || bareText.startsWith(keyword))
  )
}

function isSeparatorLine(line: string): boolean {
  const withoutPipes = line.replace(/\\?\|/g, '').trim()
  return withoutPipes === '' || !/[a-z0-9]/i.test(withoutPipes)
}

export function cleanEmailMarkdown(content: string | null | undefined): string {
  return cleanEmailMarkdownWithDiagnostics(content).text
}

export function cleanEmailMarkdownWithDiagnostics(
  content: string | null | undefined
): { text: string; diagnostics: EmailCleanupDiagnostics } {
  if (!content) {
    return {
      text: '',
      diagnostics: {
        bytesIn: 0,
        bytesOut: 0,
        removedCharacters: 0,
        removedImages: 0,
        removedLinks: 0,
        removedLines: 0,
        wasLarge: false
      }
    }
  }

  const linesIn = content ? content.split('\n').length : 0
  const bytesIn = content.length
  let working = cleanEmailText(content)
  let removedImages = 0
  let removedLinks = 0

  working = stripBackslashEscapes(working)
  working = working.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_match, alt: string) => {
    const trimmedAlt = alt.trim()
    if (!trimmedAlt || DECORATIVE_ALT_TEXT.test(trimmedAlt)) {
      removedImages++
      return ''
    }
    return trimmedAlt
  })
  working = stripDecorativeTableJunk(working)
  working = working.replace(
    /\[([^\]]*)\]\(((?:https?:\/\/|mailto:)[^)\s]*)\)/g,
    (_match, label: string, url: string) => {
      const cleanLabel = label.replace(/[|*_\s-]+/g, ' ').trim()
      const cleanedUrl = cleanEmailUrl(url)
      if (!cleanLabel || !cleanedUrl || /linkedin\.com|licdn\.com/i.test(cleanedUrl)) {
        removedLinks++
        return cleanLabel
      }
      return `[${cleanLabel}](${cleanedUrl})`
    }
  )

  const lines = working
    .split('\n')
    .map((line) => trimLineEdgeClutter(line.replace(/\s{2,}/g, ' ').trim()))
    .filter((line) => {
      const keep = line.length > 0 && !isNavOnlyLine(line) && !isSeparatorLine(line)
      return keep
    })

  const text = lines
    .join('\n')
    .replace(/https?:\/\/[^\s)>]+/gi, (value) => {
      const trailing = value.match(/[.,;:!?]+$/)?.[0] || ''
      const base = trailing ? value.slice(0, -trailing.length) : value
      const cleaned = cleanEmailUrl(base) || base
      return `${cleaned}${trailing}`
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return {
    text,
    diagnostics: {
      bytesIn,
      bytesOut: text.length,
      removedCharacters: Math.max(0, bytesIn - text.length),
      removedImages,
      removedLinks,
      removedLines: Math.max(0, linesIn - (text ? text.split('\n').length : 0)),
      wasLarge: bytesIn >= 1024 * 1024
    }
  }
}
