/**
 * siteBundler.ts
 *
 * Bundles a multi-file Lumina Web Canvas (`index.html`, `styles.css`, `app.js`, etc.)
 * into a self-contained HTML `srcDoc` string so the Canvas preview renders instantly
 * inside a sandboxed `<iframe>` without extra network requests or port/CSP issues.
 */

export interface SiteBundleFile {
  path: string
  content: string
}

function normalizeAssetPath(raw: string): string {
  return raw
    .trim()
    .split(/[?#]/)[0]
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
}

function escapeInlineScript(js: string): string {
  // Prevent literal `</script>` inside JS strings/comments from terminating the HTML tag
  return js.replace(/<\/script/gi, '<\\/script')
}

function escapeInlineStyle(css: string): string {
  return css.replace(/<\/style/gi, '<\\/style')
}

/**
 * Combines `index.html` with local `.css`, `.js`, and `.json` files in the site folder
 * into a single self-contained HTML string suitable for `<iframe srcDoc={...} />`.
 */
export function buildSiteSrcDoc(files: SiteBundleFile[]): string {
  if (!Array.isArray(files) || files.length === 0) {
    return '<!doctype html><html><body style="font-family:system-ui;padding:24px;color:#888;">No HTML file found in this Web Canvas.</body></html>'
  }

  const fileMap = new Map<string, string>()
  for (const f of files) {
    if (f?.path && typeof f.content === 'string') {
      fileMap.set(normalizeAssetPath(f.path), f.content)
    }
  }

  const indexEntry =
    fileMap.get('index.html') ??
    files.find((f) => /\.html?$/i.test(f.path))?.content ??
    ''

  if (!indexEntry) {
    return '<!doctype html><html><body style="font-family:system-ui;padding:24px;color:#888;">Missing index.html in this Web Canvas.</body></html>'
  }

  const inlinedPaths = new Set<string>(['index.html'])

  // 1. Inline local <link rel="stylesheet" href="..."> tags
  let html = indexEntry.replace(
    /<link\b([^>]*?)\bhref\s*=\s*(["'])([^"']+)\2([^>]*)\/?>/gi,
    (full, before, _q, href, after) => {
      const attrs = `${before} ${after}`
      if (!/rel\s*=\s*["']?stylesheet["']?/i.test(attrs)) return full
      if (/^(?:https?:|data:|blob:|\/\/)/i.test(href.trim())) return full

      const key = normalizeAssetPath(href)
      const css = fileMap.get(key)
      if (css === undefined) return full
      inlinedPaths.add(key)
      return `<style data-lumina-file="${key}">\n${escapeInlineStyle(css)}\n</style>`
    }
  )

  // 2. Inline local <script src="..."></script> tags
  html = html.replace(
    /<script\b([^>]*?)\bsrc\s*=\s*(["'])([^"']+)\2([^>]*)>\s*<\/script>/gi,
    (full, before, _q, src, after) => {
      if (/^(?:https?:|data:|blob:|\/\/)/i.test(src.trim())) return full
      const key = normalizeAssetPath(src)
      const js = fileMap.get(key)
      if (js === undefined) return full
      inlinedPaths.add(key)
      const isModule = /\btype\s*=\s*["']?module["']?/i.test(`${before} ${after}`)
      const typeAttr = isModule ? ' type="module"' : ''
      return `<script${typeAttr} data-lumina-file="${key}">\n${escapeInlineScript(js)}\n</script>`
    }
  )

  // 3. Hide visible scrollbars inside inline Canvas previews while preserving scrolling
  const hideScrollbarStyle =
    '<style id="__lumina_hide_scrollbars">html,body,*{scrollbar-width:none!important;-ms-overflow-style:none!important}html::-webkit-scrollbar,body::-webkit-scrollbar,*::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}</style>'
  if (/<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, `${hideScrollbarStyle}\n</head>`)
  } else {
    html = `${hideScrollbarStyle}\n${html}`
  }

  // 4. Inject lightweight static fetch shim if any .json / .txt / .svg / .md assets exist
  const assetEntries: Record<string, string> = {}
  for (const [path, content] of fileMap.entries()) {
    if (!inlinedPaths.has(path) && /\.(?:json|txt|md|svg|csv)$/i.test(path)) {
      assetEntries[path] = content
    }
  }

  if (Object.keys(assetEntries).length > 0) {
    const serializedAssets = JSON.stringify(assetEntries).replace(/</g, '\\u003c')
    const shimScript = `<script>(function(){var A=${serializedAssets};var F=window.fetch;window.fetch=function(u,o){try{var s=typeof u==="string"?u:(u&&u.url)||"";var k=s.split(/[?#]/)[0].replace(/^\\.\\//,"").replace(/^\\//,"");if(Object.prototype.hasOwnProperty.call(A,k)){return Promise.resolve(new Response(A[k],{status:200,headers:{"Content-Type":k.endsWith(".json")?"application/json":"text/plain"}}));}}catch(e){}return F?F.apply(this,arguments):Promise.reject(new Error("fetch unavailable"));};})();</script>`
    if (/<head\b[^>]*>/i.test(html)) {
      html = html.replace(/<head\b([^>]*)>/i, `<head$1>\n${shimScript}`)
    } else {
      html = `${shimScript}\n${html}`
    }
  }

  return html
}
