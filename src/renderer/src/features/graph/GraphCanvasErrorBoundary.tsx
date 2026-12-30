/**
 * GraphCanvasErrorBoundary.tsx
 *
 * Isolates runtime errors inside the 2D/3D graph canvas so that a renderer error
 * never crashes or hides GraphSidebar, controls, or view-switching buttons.
 * Automatically clears when `resetKey` changes (e.g. toggling between 2D and 3D).
 */

import React from 'react'

export interface GraphCanvasErrorBoundaryProps {
  /** Changing this value (e.g. `is3DMode ? '3d' : '2d'`) automatically resets the boundary. */
  resetKey: string
  is3DMode: boolean
  onSwitchMode?: () => void
  children: React.ReactNode
}

interface GraphCanvasErrorBoundaryState {
  hasError: boolean
  errorMessage: string
}

export class GraphCanvasErrorBoundary extends React.Component<
  GraphCanvasErrorBoundaryProps,
  GraphCanvasErrorBoundaryState
> {
  constructor(props: GraphCanvasErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error: Error): GraphCanvasErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected error while rendering graph canvas.'
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[GraphCanvasErrorBoundary] Graph canvas render error:', error, info)
  }

  componentDidUpdate(prevProps: GraphCanvasErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' })
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' })
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    const activeMode = this.props.is3DMode ? '3D' : '2D'
    const fallbackMode = this.props.is3DMode ? '2D' : '3D'

    return (
      <div
        role="alert"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          width: '100%',
          padding: '24px',
          textAlign: 'center',
          color: 'var(--text-main, #e2e8f0)',
          background: 'transparent',
          gap: '12px'
        }}
      >
        <div style={{ fontSize: '15px', fontWeight: 600 }}>
          {activeMode} graph canvas ran into an error
        </div>
        <div
          style={{
            fontSize: '12px',
            maxWidth: '420px',
            opacity: 0.72,
            lineHeight: 1.5,
            fontFamily: 'var(--font-mono, ui-monospace, monospace)',
            wordBreak: 'break-word'
          }}
        >
          {this.state.errorMessage}
        </div>
        <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
          <button
            type="button"
            onClick={this.handleRetry}
            style={{
              padding: '6px 14px',
              borderRadius: '6px',
              border: '1px solid var(--border-subtle, rgba(255,255,255,0.14))',
              background: 'var(--bg-surface, rgba(255,255,255,0.06))',
              color: 'inherit',
              fontSize: '12px',
              fontWeight: 500,
              cursor: 'pointer'
            }}
          >
            Retry {activeMode}
          </button>
          {this.props.onSwitchMode && (
            <button
              type="button"
              onClick={this.props.onSwitchMode}
              style={{
                padding: '6px 14px',
                borderRadius: '6px',
                border: '1px solid color-mix(in srgb, var(--text-accent, #7b9bb8) 55%, transparent)',
                background: 'color-mix(in srgb, var(--text-accent, #7b9bb8) 14%, transparent)',
                color: 'var(--text-accent, #7b9bb8)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Switch to {fallbackMode}
            </button>
          )}
        </div>
      </div>
    )
  }
}

export default GraphCanvasErrorBoundary
