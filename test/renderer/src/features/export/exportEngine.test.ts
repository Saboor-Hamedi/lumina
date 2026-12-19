import { describe, it, expect, vi, afterEach } from 'vitest'
import { useWorkspaceStore } from '@renderer/core/store/workspaceStore'
import {
  buildPreviewDocument,
  buildPlainText,
  collectLocalAssets,
  formatCopyableContent,
  htmlToPlainText,
  rewriteMarkdownAssetLinks,
  safeFileName
} from '@renderer/features/export/exportEngine'

describe('exportEngine', () => {
  const originalApi = (window as any).api

  afterEach(() => {
    ;(window as any).api = originalApi
    vi.restoreAllMocks()
  })

  it('sanitizes filenames safely across platforms', () => {
    expect(safeFileName('  Notes: 2026 / Q4*?"<>|  ')).toBe('Notes_ 2026 _ Q4______')
    expect(safeFileName('   ...   ')).toBe('Untitled')
    expect(safeFileName('')).toBe('Untitled')
  })

  it('converts rendered HTML to readable plain text', () => {
    const html = '<h1>Heading</h1><p>Alpha &amp; Beta</p><ul><li>First</li><li>Second</li></ul>'
    expect(htmlToPlainText(html)).toBe('Heading\n\nAlpha & Beta\n\n- First\n\n- Second')
  })

  it('builds self-contained previews across pdf, docs, html, markdown, zip, and text', async () => {
    const sampleMd = [
      '# Section One',
      '',
      'Inline math $E = mc^2$ and link [[TargetNote|Alias]].',
      '',
      '## Section Two',
      '',
      '> Quoted line',
      '',
      '```ts',
      'const value = 42',
      '```'
    ].join('\n')

    const pdf = await buildPreviewDocument({
      format: 'pdf',
      title: 'Physics Notes',
      content: sampleMd,
      toc: true
    })
    expect(pdf.html).toContain('class="page"')
    expect(pdf.html).toContain('Table of Contents')
    expect(pdf.html).toContain('hljs')
    expect(pdf.html).toContain('<math')
    expect(pdf.html).not.toContain('cdn.jsdelivr.net')
    expect(pdf.html).not.toContain('cdnjs.cloudflare.com')

    const docs = await buildPreviewDocument({
      format: 'docs',
      title: 'Physics Notes',
      content: sampleMd,
      toc: true
    })
    expect(docs.html).toContain('urn:schemas-microsoft-com:office:word')
    expect(docs.html).toContain('class="export-quote"')
    expect(docs.html).not.toContain('<blockquote>')

    const html = await buildPreviewDocument({
      format: 'html',
      title: 'Physics Notes',
      content: sampleMd,
      toc: true,
      theme: { 'bg-editor': '#161822', 'text-main': '#f1f5f9' }
    })
    expect(html.html).toContain('class="container"')
    expect(html.html).toContain('class="wikilink"')
    expect(html.html).toContain('class="site-shell"')
    expect(html.html).toContain('class="site-header"')
    expect(html.html).toContain('class="site-toc"')
    expect(html.html).toContain('class="toc-mobile"')
    expect(html.html).toContain('class="code-card"')
    expect(html.html).toContain('data-theme-toggle')
    expect(html.html).toContain('data-copy-code')
    expect(html.html).toContain('Back to top')
    expect(html.html).not.toContain('cdn.jsdelivr.net')
    expect(html.html).not.toContain('cdnjs.cloudflare.com')

    const md = await buildPreviewDocument({
      format: 'markdown',
      title: 'Physics Notes',
      content: sampleMd
    })
    expect(md.html).toContain('class="md"')
    expect(md.html).toContain('[[TargetNote|Alias]]')

    const zip = await buildPreviewDocument({
      format: 'zip',
      title: 'Physics Notes',
      content: sampleMd
    })
    expect(zip.html).toContain('class="md"')

    const txtStripped = await buildPreviewDocument({
      format: 'text',
      title: 'Physics Notes',
      content: sampleMd,
      stripMarkdown: true,
      includeTitle: true
    })
    expect(txtStripped.html).toContain('class="txt"')
    expect(txtStripped.html).toContain('Physics Notes')
    expect(txtStripped.html).not.toContain('## Section Two')

    const txtRaw = await buildPlainText('Physics Notes', '# Raw\n**Bold**', {
      stripMarkdown: false,
      includeTitle: false
    })
    expect(txtRaw).toBe('# Raw\n**Bold**')
  })

  it('merges multi-note batch preview payloads with section dividers', async () => {
    const res = await buildPreviewDocument({
      format: 'html',
      title: 'Sprint Pack',
      notes: [
        { id: '1', title: 'Alpha', content: 'First body' },
        { id: '2', title: 'Beta', content: '# Beta\n\nSecond body' }
      ],
      toc: true
    })
    expect(res.html).toContain('<h1 id="toc-0-alpha">Alpha</h1>')
    expect(res.html).toContain('<h1 id="toc-1-beta">Beta</h1>')
    expect(res.html).toContain('<hr>')
  })

  it('collects local workspace assets and rewrites links cleanly', async () => {
    const readAsset = vi.fn().mockResolvedValue(new Uint8Array([137, 80, 78, 71]))
    ;(window as any).api = { readAsset }

    const md = 'Here is ![shot](asset://local/images/diagram.png) and ![web](https://example.com/a.png)'
    const assets = await collectLocalAssets(md, false)
    expect(readAsset).toHaveBeenCalledTimes(1)
    expect(readAsset).toHaveBeenCalledWith('images/diagram.png')
    expect(assets).toHaveLength(1)
    expect(assets[0].filename).toBe('diagram.png')

    const rewritten = rewriteMarkdownAssetLinks(md, assets, './assets/')
    expect(rewritten).toBe(
      'Here is ![shot](./assets/diagram.png) and ![web](https://example.com/a.png)'
    )
  })

  it('formats copyable content according to active format options', async () => {
    const copiedText = await formatCopyableContent({
      format: 'text',
      title: 'Checklist',
      content: '## Tasks\n- One\n- Two',
      stripMarkdown: true,
      includeTitle: true
    })
    expect(copiedText).toContain('Checklist')
    expect(copiedText).not.toContain('## Tasks')

    const copiedMd = await formatCopyableContent({
      format: 'markdown',
      title: 'Checklist',
      content: '## Tasks\n- One'
    })
    expect(copiedMd).toBe('## Tasks\n- One')
  })

  it('strips markdown artifacts, callouts, frontmatter, and headers/footers in PDF and Docs', async () => {
    const richMd = [
      '---',
      'title: Secret Meta',
      'tags: [draft]',
      '---',
      '',
      '# Clean Report',
      '---',
      '',
      'This has ==important highlight== and embeds ![[Architecture.canvas]].',
      '',
      '> [!NOTE] Heads up',
      '> Details inside the callout.',
      '',
      '- [x] Completed step',
      '- [ ] Pending step'
    ].join('\n')

    for (const format of ['pdf', 'docs'] as const) {
      const res = await buildPreviewDocument({
        format,
        title: 'Clean Report',
        content: richMd,
        toc: false
      })
      expect(res.html).not.toContain('Secret Meta')
      expect(res.html).not.toContain('<h1>Clean Report</h1>\n<hr>')
      expect(res.html).not.toContain('border-left:')
      expect(res.html).toContain('border-bottom: none;')
      expect(res.html).not.toContain('background: #fef08a')
      expect(res.html).not.toContain('==important highlight==')
      expect(res.html).toContain('<mark>important highlight</mark>')
      expect(res.html).not.toContain('![[')
      expect(res.html).not.toContain('[!NOTE]')
      expect(res.html).toContain('export-callout-note')
      expect(res.html).not.toContain('type="checkbox"')
      expect(res.html).toContain('☑')
      expect(res.html).toContain('☐')
      expect(res.html).toContain('@top-left { content: none; }')
      expect(res.html).toContain('@bottom-right { content: none; }')
      expect(res.html).toContain('text-align: justify;')
      expect(res.html.toLowerCase()).not.toContain('created with lumina')
      expect(res.html.toLowerCase()).not.toContain('generated by lumina')
    }
  })

  it('pre-renders inline canvas embeds and includes HTML parity and print pagination rules', async () => {
    const prevNotes = useWorkspaceStore.getState().notes
    const canvasScene = JSON.stringify({
      type: 'lumina-canvas',
      version: 1,
      elements: [
        {
          id: 'rect-1',
          type: 'rectangle',
          x: 20,
          y: 20,
          width: 140,
          height: 60,
          strokeColor: '#1e293b',
          backgroundColor: 'transparent',
          fillStyle: 'solid',
          strokeWidth: 2,
          strokeStyle: 'solid',
          roughness: 0,
          roundness: 'round',
          opacity: 100,
          fontFamily: 'sans',
          fontSize: 16,
          textAlign: 'center',
          text: 'API Gateway',
          isLocked: false,
          isHidden: false,
        },
      ],
    })

    useWorkspaceStore.setState({
      notes: [
        ...prevNotes,
        {
          id: 'canvas-arch-1',
          title: 'Arch.canvas',
          type: 'canvas',
          code: canvasScene,
          folderId: null,
          timestamp: Date.now(),
        } as any,
      ],
    })

    try {
      const md = '# System\n\n![[Arch.canvas]]\n\n> [!TIP] Fast\n> Inline check'
      const pdf = await buildPreviewDocument({ format: 'pdf', title: 'System', content: md, toc: false })
      expect(pdf.html).toContain('export-canvas-embed')
      expect(pdf.html).toContain('<svg')
      expect(pdf.html).toContain('API Gateway')
      expect(pdf.html).not.toContain('![[')
      expect(pdf.html).toContain('tfoot { display: table-footer-group; }')
      expect(pdf.html).toContain('break-inside: avoid-page;')

      const html = await buildPreviewDocument({ format: 'html', title: 'System', content: md, toc: false })
      expect(html.html).toContain('export-canvas-embed')
      expect(html.html).toContain('.export-callout')
      expect(html.html).toContain('.mermaid .labelBkg')
      expect(html.html).toContain('<svg')
    } finally {
      useWorkspaceStore.setState({ notes: prevNotes })
    }
  })
})
