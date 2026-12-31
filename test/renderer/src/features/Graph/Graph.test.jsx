import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('react-force-graph-2d', () => {
  const ForceGraph2D = () => <div data-testid="fg2d" />
  return { default: ForceGraph2D }
})

vi.mock('react-force-graph-3d', () => {
  const ForceGraph3D = () => <div data-testid="fg3d" />
  return { default: ForceGraph3D }
})

vi.mock('d3-force', () => ({
  forceRadial: () => ({ strength: vi.fn(), radius: vi.fn() }),
  forceManyBody: () => ({ strength: vi.fn(() => ({ distanceMax: vi.fn() })), distanceMax: vi.fn() }),
  forceCollide: () => ({ strength: vi.fn(), radius: vi.fn() }),
  forceCenter: () => ({}),
  forceX: () => ({ strength: vi.fn() }),
  forceY: () => ({ strength: vi.fn() })
}))

vi.mock('d3-force-3d', () => ({
  forceCollide: () => ({ strength: vi.fn(), radius: vi.fn() })
}))

vi.mock('three', () => {
  class MeshBasicMaterial {
    constructor() {}
  }
  class MeshLambertMaterial {
    constructor() {}
  }
  class SphereGeometry {
    constructor() {}
  }
  class OctahedronGeometry {
    constructor() {}
  }
  class IcosahedronGeometry {
    constructor() {}
  }
  class BufferGeometry {
    setAttribute() {}
  }
  class BufferAttribute {
    constructor() {}
  }
  class PointsMaterial {
    constructor() {}
  }
  class Color {
    constructor() {}
  }
  class FogExp2 {
    constructor() {}
  }
  class CanvasTexture {
    constructor() {}
  }
  return {
    MeshBasicMaterial,
    MeshLambertMaterial,
    SphereGeometry,
    OctahedronGeometry,
    IcosahedronGeometry,
    BufferGeometry,
    BufferAttribute,
    PointsMaterial,
    Color,
    FogExp2,
    CanvasTexture,
    Points: class Points {
      constructor() {}
    },
    Mesh: class Mesh {
      constructor() {
        this.scale = { set: vi.fn() }
      }
    }
  }
})

vi.mock('../../../../../src/renderer/src/features/graph/2d/Graph2D', () => ({
  default: () => <div data-testid="graph-2d" />
}))

vi.mock('../../../../../src/renderer/src/features/graph/3d/Graph3D', () => ({
  default: () => <div data-testid="graph-3d" />
}))

vi.mock('../../../../../src/renderer/src/features/graph/GraphSidebar', () => ({
  default: () => <div data-testid="graph-sidebar" />
}))

vi.mock('../../../../../src/renderer/src/features/graph/2d/GraphMiniMap', () => ({
  default: () => <div data-testid="minimap" />
}))

vi.mock('../../../../../src/renderer/src/features/graph/PerformancePanel', () => ({
  default: () => <div data-testid="perf-panel" />
}))

vi.mock('../../../../../src/renderer/src/features/graph/GraphThemeSelector', () => ({
  default: () => <div data-testid="theme-selector" />
}))

import { render, screen } from '@testing-library/react'
import Graph from '../../../../../src/renderer/src/features/graph/Graph'
import { useWorkspaceStore } from '../../../../../src/renderer/src/core/store/workspaceStore'
import { useSettingsStore } from '../../../../../src/renderer/src/core/store/SettingStore'

describe('Graph', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useWorkspaceStore.setState({ snippets: [], selectedSnippet: null, dirtySnippetIds: [] })
    useSettingsStore.setState({
      settings: {
        graphTheme: 'default',
        graphHideTags: false,
        graphHideGhosts: false,
        graphHideOrphans: false,
        graphSidebarOpen: true,
        graph3DMode: false,
        graphNodeSize: 1.5,
        graphNodeColor: '#40bafa',
        graphShowTexts: true,
        graphModalMaximized: false,
        graphAnimate: false
      }
    })
    global.performance = { now: () => 0 }
    global.ResizeObserver = class {
      constructor() {}
      observe() {}
      disconnect() {}
    }
  })

  it('renders nothing when closed and not embedded', () => {
    const { container } = render(<Graph isOpen={false} embedded={false} />)
    expect(container.firstChild).toBeNull()
  })

  it('renders graph and sidebar when open', async () => {
    render(<Graph isOpen={true} onNavigate={vi.fn()} />)
    expect(screen.getByTestId('graph-2d')).toBeInTheDocument()
    expect(screen.getByTestId('graph-sidebar')).toBeInTheDocument()
  })

  it('renders 2D graph by default', async () => {
    render(<Graph isOpen={true} onNavigate={vi.fn()} />)
    expect(screen.getByTestId('graph-2d')).toBeInTheDocument()
  })

  it('renders 3D graph when 3D mode enabled', async () => {
    useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, graph3DMode: true } })
    render(<Graph isOpen={true} onNavigate={vi.fn()} />)
    expect(screen.getByTestId('graph-3d')).toBeInTheDocument()
  })

  it('renders embedded graph without overlay', async () => {
    render(<Graph isOpen={true} embedded={true} onNavigate={vi.fn()} />)
    expect(screen.getByTestId('graph-2d')).toBeInTheDocument()
    expect(screen.getByTestId('graph-sidebar')).toBeInTheDocument()
  })

  it('does not render a floating performance panel overlay over the graph', async () => {
    render(<Graph isOpen={true} onNavigate={vi.fn()} />)
    expect(screen.queryByTestId('perf-panel')).not.toBeInTheDocument()
    expect(screen.getByTestId('graph-sidebar')).toBeInTheDocument()
  })
})
