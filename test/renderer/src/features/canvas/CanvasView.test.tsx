import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { CanvasView } from '../../../../../src/renderer/src/features/canvas/CanvasView'
import { CanvasTabPane } from '../../../../../src/renderer/src/features/canvas/CanvasTabPane'
import { CanvasData } from '../../../../../src/renderer/src/features/canvas/types'
import { useWorkspaceStore } from '../../../../../src/renderer/src/core/store/workspaceStore'

vi.mock('../../../../../src/renderer/src/features/canvas/utils/canvasExport', () => ({
  copyCanvasAsImage: vi.fn().mockResolvedValue(true),
  downloadCanvasPng: vi.fn(),
  downloadCanvasSvg: vi.fn()
}))

describe('CanvasView (TypeScript)', () => {
  const initialData: CanvasData = {
    nodes: [
      {
        id: 'node-1',
        type: 'note',
        title: 'Project Architecture',
        text: 'Overview of core system modules',
        x: 100,
        y: 150,
        width: 250,
        height: 180,
        color: 'default'
      }
    ],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 }
  }

  it('renders initial node card with title and text', () => {
    render(<CanvasView initialData={initialData} />)
    expect(screen.getByText('Project Architecture')).toBeInTheDocument()
    expect(screen.getByText('Overview of core system modules')).toBeInTheDocument()
  })

  it('renders canvas toolbar with sticky, tool modes, and zoom tools', () => {
    render(<CanvasView initialData={initialData} />)
    expect(screen.getByLabelText('Select Tool (V)')).toBeInTheDocument()
    expect(screen.getByLabelText('Hand / Pan Tool (H or hold Space)')).toBeInTheDocument()
    expect(screen.getByLabelText('Add Sticky Note')).toBeInTheDocument()
    expect(screen.getByLabelText('Zoom In (Ctrl + Scroll)')).toBeInTheDocument()
    expect(screen.getByLabelText('Zoom Out')).toBeInTheDocument()
    expect(screen.getByText('100%')).toBeInTheDocument()
  })

  it('adds a new sticky note when Add Sticky Note is clicked', () => {
    render(<CanvasView initialData={initialData} />)
    const addStickyBtn = screen.getByLabelText('Add Sticky Note')
    fireEvent.click(addStickyBtn)

    expect(screen.getByText('Quick Idea')).toBeInTheDocument()
  })

  it('allows double clicking to edit node text inline', () => {
    render(<CanvasView initialData={initialData} />)
    const textEl = screen.getByText('Overview of core system modules')
    fireEvent.doubleClick(textEl)

    const textarea = screen.getByDisplayValue('Overview of core system modules')
    expect(textarea).toBeInTheDocument()

    fireEvent.change(textarea, { target: { value: 'Updated system architecture' } })
    fireEvent.blur(textarea)

    expect(screen.getByText('Updated system architecture')).toBeInTheDocument()
  })

  it('cycles card colors when color button is clicked', () => {
    const { container } = render(<CanvasView initialData={initialData} />)
    const colorBtn = screen.getByLabelText('Change Color')
    fireEvent.click(colorBtn)

    const card = container.querySelector('.lumina-canvas-node')
    expect(card?.classList.contains('color-yellow')).toBe(true)
  })

  it('handles HTML5 dropped note snippets from FileExplorer', () => {
    const { container } = render(<CanvasView initialData={initialData} />)
    const canvasContainer = container.querySelector('.lumina-canvas-container')!

    const snippet = {
      id: 'snippet-dropped-html5',
      title: 'Dropped HTML5 Note',
      content: 'Testing direct dataTransfer',
      fileName: 'test.md'
    }

    fireEvent.drop(canvasContainer, {
      clientX: 200,
      clientY: 200,
      dataTransfer: {
        getData: (key: string) => {
          if (key === 'application/lumina-snippet') return JSON.stringify(snippet)
          return ''
        },
        files: []
      }
    })

    expect(screen.getByText('Dropped HTML5 Note')).toBeInTheDocument()
    expect(screen.getByText('Testing direct dataTransfer')).toBeInTheDocument()
  })

  it('preserves PDF file types when dropped onto canvas', () => {
    const { container } = render(<CanvasView initialData={initialData} />)
    const canvasContainer = container.querySelector('.lumina-canvas-container')!

    const pdfSnippet = {
      id: 'snippet-pdf-1',
      title: 'Whitepaper.pdf',
      fileName: 'Whitepaper.pdf',
      type: 'pdf'
    }

    fireEvent.drop(canvasContainer, {
      clientX: 200,
      clientY: 200,
      dataTransfer: {
        getData: (key: string) => {
          if (key === 'application/lumina-snippet') return JSON.stringify(pdfSnippet)
          return ''
        },
        files: []
      }
    })

    expect(screen.getByText('Whitepaper.pdf')).toBeInTheDocument()
    expect(screen.getByText('PDF')).toBeInTheDocument()
    expect(screen.getByText('Open PDF Tab')).toBeInTheDocument()
  })

  it('handles dropped image snippets and renders an image node', () => {
    const { container } = render(<CanvasView initialData={initialData} />)
    const canvasContainer = container.querySelector('.lumina-canvas-container')!

    const imgSnippet = {
      id: 'snippet-img-1',
      title: 'Architecture Diagram',
      fileName: 'diagram.png',
      type: 'image'
    }

    fireEvent.drop(canvasContainer, {
      clientX: 300,
      clientY: 200,
      dataTransfer: {
        getData: (key: string) => {
          if (key === 'application/lumina-snippet') return JSON.stringify(imgSnippet)
          return ''
        },
        files: []
      }
    })

    expect(screen.getByText('Architecture Diagram')).toBeInTheDocument()
    const imgEl = container.querySelector('.lumina-canvas-node-image-wrap img')
    expect(imgEl).toBeInTheDocument()
    expect(imgEl?.getAttribute('src')).toContain('asset://local/diagram.png')
  })

  it('allows linking two nodes by clicking on connection ports', () => {
    const twoNodesData: CanvasData = {
      nodes: [
        {
          id: 'n1',
          type: 'text',
          title: 'Start Node',
          text: 'From here',
          x: 100,
          y: 100,
          width: 200,
          height: 120
        },
        {
          id: 'n2',
          type: 'text',
          title: 'End Node',
          text: 'To here',
          x: 400,
          y: 100,
          width: 200,
          height: 120
        }
      ],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 }
    }

    const { container } = render(<CanvasView initialData={twoNodesData} />)

    // Find the right port of the first node
    const n1 = screen.getByText('Start Node').closest('.lumina-canvas-node')!
    const rightPort = n1.querySelector('.port-right')!
    fireEvent.mouseDown(rightPort)

    // Click the left port of the second node
    const n2 = screen.getByText('End Node').closest('.lumina-canvas-node')!
    const leftPort = n2.querySelector('.port-left')!
    fireEvent.mouseDown(leftPort)

    // Verify an edge connector SVG line now exists with color matching target note
    const edge = container.querySelector('.lumina-canvas-edge-line')
    expect(edge).toBeInTheDocument()
    expect(edge?.getAttribute('marker-end')).toBe('url(#arrow-default)')
  })

  it('sets edge arrow and stroke color matching target sticky note color', () => {
    const coloredNodesData: CanvasData = {
      nodes: [
        {
          id: 'n-src',
          type: 'text',
          title: 'Source Note',
          text: 'From here',
          x: 100,
          y: 100,
          width: 200,
          height: 120,
          color: 'cyan'
        },
        {
          id: 'n-dest',
          type: 'text',
          title: 'Target Yellow Note',
          text: 'To here',
          x: 400,
          y: 100,
          width: 200,
          height: 120,
          color: 'yellow'
        }
      ],
      edges: [
        {
          id: 'e1',
          fromNode: 'n-src',
          toNode: 'n-dest'
        }
      ],
      viewport: { x: 0, y: 0, zoom: 1 }
    }

    const { container } = render(<CanvasView initialData={coloredNodesData} />)
    const edge = container.querySelector('.lumina-canvas-edge-line')

    expect(edge).toBeInTheDocument()
    // Arrow marker matches the target sticky note color (yellow)
    expect(edge?.getAttribute('marker-end')).toBe('url(#arrow-yellow)')
    // Edge class matches the target sticky note color
    expect(edge?.classList.contains('edge-yellow')).toBe(true)
  })

  it('renders colored SVG arrow markers in defs for all node colors', () => {
    const { container } = render(<CanvasView initialData={initialData} />)
    const defs = container.querySelector('defs')!
    expect(defs).toBeInTheDocument()

    const colors = ['yellow', 'purple', 'cyan', 'green', 'orange', 'red', 'default']
    colors.forEach((c) => {
      const marker = defs.querySelector(`#arrow-${c}`)
      expect(marker).toBeInTheDocument()
    })
  })

  it('switches between Select and Hand/Pan tool modes', () => {
    render(<CanvasView initialData={initialData} />)
    const handBtn = screen.getByLabelText('Hand / Pan Tool (H or hold Space)')
    fireEvent.click(handBtn)
    expect(handBtn.classList.contains('active')).toBe(true)

    const selectBtn = screen.getByLabelText('Select Tool (V)')
    fireEvent.click(selectBtn)
    expect(selectBtn.classList.contains('active')).toBe(true)
    expect(handBtn.classList.contains('active')).toBe(false)
  })

  it('renders Export / Copy as Image button and opens export flyout menu', () => {
    render(<CanvasView initialData={initialData} />)
    const exportBtn = screen.getByLabelText('Export / Copy as Image')
    expect(exportBtn).toBeInTheDocument()

    // Click to open export flyout
    fireEvent.click(exportBtn)

    expect(screen.getByText('Copy as Image')).toBeInTheDocument()
    expect(screen.getByText('Export as PNG')).toBeInTheDocument()
    expect(screen.getByText('Export as Vector SVG')).toBeInTheDocument()
  })

  it('triggers Notification when Copy as Image is clicked', async () => {
    render(<CanvasView initialData={initialData} />)
    const exportBtn = screen.getByLabelText('Export / Copy as Image')
    fireEvent.click(exportBtn)

    const copyBtn = screen.getByText('Copy as Image')
    fireEvent.click(copyBtn)

    await waitFor(() => {
      // Notification component renders with .toast-notification and message text
      expect(document.querySelector('.toast-notification')).toBeInTheDocument()
    })
  })

  it('pastes an image file onto canvas when paste event fires', async () => {
    const { container } = render(<CanvasView initialData={initialData} />)

    const blob = new Blob(['dummy-image-data'], { type: 'image/png' })
    const file = new File([blob], 'my-diagram.png', { type: 'image/png' })

    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as any
    pasteEvent.clipboardData = {
      items: [
        {
          kind: 'file',
          type: 'image/png',
          getAsFile: () => file
        }
      ],
      files: [file]
    }

    const canvasEl = container.querySelector('.lumina-canvas-container')
    expect(canvasEl).toBeInTheDocument()

    act(() => {
      canvasEl!.dispatchEvent(pasteEvent)
    })

    await waitFor(
      () => {
        expect(screen.getByText('my-diagram')).toBeInTheDocument()
      },
      { timeout: 5000 }
    )
  })

  it('renders image preview card with fallback and image tag', () => {
    const imageCanvasData: CanvasData = {
      nodes: [
        {
          id: 'img-1',
          type: 'image',
          title: 'Architecture Diagram',
          text: '',
          url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          x: 100,
          y: 100,
          width: 280,
          height: 200,
          color: 'cyan'
        }
      ],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 }
    }

    render(<CanvasView initialData={imageCanvasData} />)
    expect(screen.getByText('Architecture Diagram')).toBeInTheDocument()
    const img = screen.getByRole('img')
    expect(img).toBeInTheDocument()
    expect(img).toHaveAttribute('src', expect.stringContaining('data:image/png;base64'))
  })
})

describe('CanvasTabPane (TypeScript)', () => {
  it('renders canvas from snippet.code and auto-saves on mutation', async () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext
    const originalResizeObserver = (globalThis as any).ResizeObserver
    const canvasContext: Record<string, any> = {
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      clearRect: vi.fn(),
      strokeRect: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      rect: vi.fn(),
      roundRect: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      clip: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 0 })),
      setLineDash: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      createPattern: vi.fn(() => null)
    }
    HTMLCanvasElement.prototype.getContext = vi.fn(() => canvasContext) as any
    ;(globalThis as any).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }

    const onSaveMock = vi.fn().mockResolvedValue({})
    const snippet = {
      id: 'snippet-canvas-1',
      title: 'Brainstorming',
      fileName: 'Brainstorming.canvas',
      type: 'canvas',
      code: JSON.stringify({
        nodes: [
          {
            id: 'n1',
            type: 'text',
            title: 'Concept 1',
            text: 'Exploring ideas',
            x: 50,
            y: 50,
            width: 200,
            height: 120
          }
        ],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 }
      })
    }

    const previousNotes = useWorkspaceStore.getState().notes
    useWorkspaceStore.setState({ notes: [snippet as any], snippets: [snippet as any] } as any)

    try {
      const { container } = render(
        <CanvasTabPane snippet={snippet} onSave={onSaveMock} isSelected={true} />
      )
      expect(container.querySelector('canvas')).toBeInTheDocument()
      expect(screen.getByRole('toolbar', { name: 'Drawing tools' })).toBeInTheDocument()

      fireEvent.click(screen.getByLabelText('Toggle layers panel'))
      const layerLabel = screen.getByText('Exploring ideas')
      expect(layerLabel).toBeInTheDocument()

      fireEvent.doubleClick(layerLabel)
      const renameInput = screen.getByDisplayValue('Exploring ideas')
      fireEvent.change(renameInput, { target: { value: 'Renamed Concept' } })
      fireEvent.keyDown(renameInput, { key: 'Enter' })

      await waitFor(() => {
        expect(onSaveMock).toHaveBeenCalled()
      })
    } finally {
      useWorkspaceStore.setState({ notes: previousNotes, snippets: previousNotes } as any)
      HTMLCanvasElement.prototype.getContext = originalGetContext
      if (originalResizeObserver === undefined) {
        delete (globalThis as any).ResizeObserver
      } else {
        ;(globalThis as any).ResizeObserver = originalResizeObserver
      }
    }
  })
})
