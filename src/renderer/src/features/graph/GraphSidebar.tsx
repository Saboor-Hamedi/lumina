import React, { useState, useEffect } from 'react'
import { LuminaSlider } from '../../components/atoms/LuminaSlider'
import {
  RefreshCw,
  Layers,
  PanelRight,
  PanelRightClose,
  Download,
  FileCode,
  RotateCcw,
  Search,
  X,
  Bookmark,
  Plus
} from 'lucide-react'
import { useSettingsStore } from '../../core/store/SettingStore'
import ToolTip from '../../components/atoms/ToolTip'
import '../canvas/css/canvas-toolbar.css'
import '../canvas/css/canvas-studio.css'
import './css/GraphSidebar.css'
import '../../assets/toggle-theme.css'
import Toggle from '../../components/toggle'
import PerformancePanel from './PerformancePanel'
import type { GraphColorMode, GraphLayoutMode } from './utils/graphAnalytics'
import type { GraphLandmark } from './utils/graphLandmarks'
import { useI18n } from '../../core/i18n'

export interface GraphSidebarProps {
  isOpen?: boolean
  onToggleExpand?: () => void
  onClose?: () => void
  searchQuery?: string
  setSearchQuery?: (q: string) => void
  nodeCount?: number
  onRecenter?: (e?: any) => void
  is3DMode?: boolean
  onToggle3D?: () => void
  onExportPNG?: () => void
  onExportSVG?: () => void
  onResetLayout?: () => void
  layoutMode?: GraphLayoutMode
  onChangeLayoutMode?: (mode: GraphLayoutMode) => void
  colorMode?: GraphColorMode
  onChangeColorMode?: (mode: GraphColorMode) => void
  showClusters?: boolean
  onToggleClusters?: (show: boolean) => void
  enablePulses?: boolean
  onTogglePulses?: (enable: boolean) => void
  isTimeTravelOpen?: boolean
  onToggleTimeTravel?: (open: boolean) => void
  spotlightFilter?: 'all' | 'hubs' | 'orphans'
  onChangeSpotlightFilter?: (filter: 'all' | 'hubs' | 'orphans') => void
  landmarks?: GraphLandmark[]
  onSaveLandmark?: (name: string) => void
  onJumpLandmark?: (landmark: GraphLandmark) => void
  onDeleteLandmark?: (id: string) => void
}

const GraphSidebar: React.FC<GraphSidebarProps> = ({
  isOpen = true,
  onToggleExpand,
  onClose,
  searchQuery,
  setSearchQuery,
  nodeCount: _nodeCount,
  onRecenter,
  is3DMode,
  onToggle3D,
  onExportPNG,
  onExportSVG,
  onResetLayout,
  layoutMode = 'force',
  onChangeLayoutMode,
  colorMode = 'default',
  onChangeColorMode,
  showClusters = false,
  onToggleClusters,
  enablePulses = true,
  onTogglePulses,
  isTimeTravelOpen = false,
  onToggleTimeTravel,
  spotlightFilter = 'all',
  onChangeSpotlightFilter
}) => {
  const toggleHandler = onToggleExpand || onClose
  const { settings, updateSetting } = useSettingsStore()
  const { t } = useI18n()

  const fastUpdate = (key: string, val: any) => {
    useSettingsStore.setState((state) => ({
      settings: { ...state.settings, [key]: val }
    }))
  }

  const [localSearchQuery, setLocalSearchQuery] = useState(searchQuery || '')

  useEffect(() => {
    const timer = setTimeout(() => {
      if (localSearchQuery !== searchQuery) {
        setSearchQuery?.(localSearchQuery)
      }
    }, 150)
    return () => clearTimeout(timer)
  }, [localSearchQuery, setSearchQuery, searchQuery])

  useEffect(() => {
    if (searchQuery !== localSearchQuery) {
      setLocalSearchQuery(searchQuery || '')
    }
  }, [searchQuery])

  if (!isOpen) {
    return (
      <div
        className="nexus-sidebar closed lumina-canvas-toolbar lumina-canvas-toolbar-right"
        data-testid="graph-sidebar"
        aria-label="Graph Dock"
        onWheel={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <ToolTip text={t('graph.expandControls')} position="left">
          <button
            type="button"
            className="lumina-canvas-tool-btn active-hover"
            onClick={toggleHandler}
            aria-label={t('graph.expandControls')}
          >
            <PanelRight size={14} />
          </button>
        </ToolTip>

        <div className="lumina-canvas-divider horizontal" />

        {onRecenter && (
          <ToolTip text={t('graph.recenter')} position="left">
            <button
              type="button"
              className="lumina-canvas-tool-btn"
              onClick={onRecenter}
              aria-label={t('graph.recenter')}
            >
              <RefreshCw size={14} />
            </button>
          </ToolTip>
        )}

        {onToggle3D && (
          <ToolTip text={is3DMode ? t('graph.switch2D') : t('graph.switch3D')} position="left">
            <button
              type="button"
              className="lumina-canvas-tool-btn"
              onClick={onToggle3D}
              aria-label="Toggle 2D/3D"
            >
              <Layers size={14} />
            </button>
          </ToolTip>
        )}

        {onExportPNG && (
          <ToolTip text={t('graph.exportPng')} position="left">
            <button
              type="button"
              className="lumina-canvas-tool-btn"
              onClick={onExportPNG}
              aria-label={t('graph.exportPng')}
            >
              <Download size={14} />
            </button>
          </ToolTip>
        )}

        {onExportSVG && (
          <ToolTip text={t('graph.exportSvg')} position="left">
            <button
              type="button"
              className="lumina-canvas-tool-btn"
              onClick={onExportSVG}
              aria-label={t('graph.exportSvg')}
            >
              <FileCode size={14} />
            </button>
          </ToolTip>
        )}
      </div>
    )
  }

  return (
    <aside
      className="nexus-sidebar lumina-canvas-toolbar lumina-canvas-toolbar-right is-expanded"
      data-testid="graph-sidebar"
      aria-label="Graph Controls"
      onWheel={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      tabIndex={-1}
    >
      {/* Top Header: Search Input with Clear Button + Close Sidebar */}
      <div className="lumina-canvas-studio-header nexus-expanded-header">
        <div className="nexus-search-box">
          <Search size={13} className="nexus-search-icon" />
          <input
            type="text"
            placeholder={t('graph.searchNodes')}
            value={localSearchQuery}
            onChange={(e) => setLocalSearchQuery(e.target.value)}
            className="nexus-search-input"
          />
          {localSearchQuery && (
            <button
              type="button"
              className="nexus-search-clear"
              onClick={() => {
                setLocalSearchQuery('')
                setSearchQuery?.('')
              }}
              aria-label="Clear search"
            >
              <X size={11} />
            </button>
          )}
        </div>

        <ToolTip text={t('graph.closeSidebar')} position="bottom">
          <button
            type="button"
            className="lumina-canvas-studio-header-btn nexus-close-btn"
            onClick={toggleHandler}
            aria-label={t('graph.closeSidebar')}
          >
            <PanelRightClose size={14} />
          </button>
        </ToolTip>
      </div>

      {/* Controls Body */}
      <div className="lumina-canvas-studio-body nexus-sidebar-content">
        {/* Unified Performance & Recenter Bar */}
        <PerformancePanel embedded={true} is3DMode={is3DMode} onRecenter={onRecenter} />

        {/* Export & Reset Row */}
        {(onExportPNG || onExportSVG || onResetLayout) && (
          <div className="nexus-actions-row">
            {onExportPNG && (
              <ToolTip text={t('graph.exportPng')} position="bottom">
                <button type="button" className="nexus-chip-btn" onClick={onExportPNG}>
                  <Download size={12} />
                  <span>PNG</span>
                </button>
              </ToolTip>
            )}

            {onExportSVG && (
              <ToolTip text={t('graph.exportSvg')} position="bottom">
                <button type="button" className="nexus-chip-btn" onClick={onExportSVG}>
                  <FileCode size={12} />
                  <span>SVG</span>
                </button>
              </ToolTip>
            )}

            {onResetLayout && (
              <ToolTip text={t('graph.resetLayout')} position="bottom">
                <button
                  type="button"
                  className="nexus-chip-btn icon-only"
                  onClick={onResetLayout}
                  aria-label={t('graph.resetLayout')}
                >
                  <RotateCcw size={12} />
                </button>
              </ToolTip>
            )}
          </div>
        )}

        {/* Filters Card */}
        <div className="nexus-card-section">
          <div className="nexus-section-title">{t('graph.filters')}</div>
          <div className="nexus-toggle-list">
            <div className="nexus-toggle-row">
              <span>{t('graph.tags')}</span>
              <Toggle
                checked={!settings.graphHideTags}
                onChange={(e: any) => updateSetting('graphHideTags', !e.target.checked)}
              />
            </div>
            <div className="nexus-toggle-row">
              <span>{t('graph.unresolved')}</span>
              <Toggle
                checked={!settings.graphHideGhosts}
                onChange={(e: any) => updateSetting('graphHideGhosts', !e.target.checked)}
              />
            </div>
            <div className="nexus-toggle-row">
              <span>{t('graph.orphans')}</span>
              <Toggle
                checked={!settings.graphHideOrphans}
                onChange={(e: any) => updateSetting('graphHideOrphans', !e.target.checked)}
              />
            </div>
            <div className="nexus-toggle-row">
              <span>{t('graph.mode3D')}</span>
              <Toggle
                checked={is3DMode ?? (settings.graph3DMode ?? false)}
                onChange={(e: any) => {
                  if (onToggle3D) {
                    onToggle3D()
                  } else {
                    updateSetting('graph3DMode', e.target.checked)
                  }
                }}
              />
            </div>
            {onToggleClusters && !is3DMode && (
              <div className="nexus-toggle-row">
                <span>{t('graph.clusters')}</span>
                <Toggle
                  checked={showClusters}
                  onChange={(e: any) => onToggleClusters(e.target.checked)}
                />
              </div>
            )}
            {onTogglePulses && (
              <div className="nexus-toggle-row">
                <span>{t('graph.pulses')}</span>
                <Toggle
                  checked={enablePulses}
                  onChange={(e: any) => onTogglePulses(e.target.checked)}
                />
              </div>
            )}
            {onToggleTimeTravel && !is3DMode && (
              <div className="nexus-toggle-row">
                <span>{t('graph.timelapse')}</span>
                <Toggle
                  checked={isTimeTravelOpen}
                  onChange={(e: any) => onToggleTimeTravel(e.target.checked)}
                />
              </div>
            )}
          </div>
        </div>

        {/* Layout & Color Modes Card */}
        {(onChangeLayoutMode || onChangeColorMode) && (
          <div className="nexus-card-section">
            <div className="nexus-section-title">{t('graph.viewIntelligence')}</div>
            {onChangeLayoutMode && (
              <div className="nexus-mode-group">
                <span className="nexus-mode-label">{t('graph.layout')}</span>
                <div className="nexus-chip-grid">
                  {(
                    [
                      ['force', t('graph.layout.force')],
                      ['cluster', t('graph.layout.cluster')],
                      ['radial', t('graph.layout.radial')],
                      ['timeline', t('graph.layout.timeline')]
                    ] as Array<[GraphLayoutMode, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`nexus-mode-chip ${layoutMode === id ? 'active' : ''}`}
                      onClick={() => onChangeLayoutMode(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {onChangeSpotlightFilter && (
              <div className="nexus-mode-group">
                <span className="nexus-mode-label">{t('graph.spotlight')}</span>
                <div className="nexus-chip-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                  {(
                    [
                      ['all', t('graph.spotlight.all')],
                      ['hubs', t('graph.spotlight.hubs')],
                      ['orphans', t('graph.spotlight.orphans')]
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`nexus-mode-chip ${spotlightFilter === id ? 'active' : ''}`}
                      onClick={() => onChangeSpotlightFilter(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {onChangeColorMode && (
              <div className="nexus-mode-group">
                <span className="nexus-mode-label">{t('graph.colorBy')}</span>
                <div className="nexus-chip-grid">
                  {(
                    [
                      ['default', t('graph.color.default')],
                      ['cluster', t('graph.color.cluster')],
                      ['folder', t('graph.color.folder')],
                      ['recency', t('graph.color.recency')],
                      ['centrality', t('graph.color.hubs')]
                    ] as Array<[GraphColorMode, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`nexus-mode-chip ${colorMode === id ? 'active' : ''}`}
                      onClick={() => onChangeColorMode(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Display & Physics Forces Card */}
        <div className="nexus-card-section">
          <div className="nexus-section-header">
            <span className="nexus-section-title">{t('graph.forcesDisplay')}</span>
            <button
              type="button"
              className="nexus-reset-link"
              title="Reset physics defaults"
              onClick={() => {
                updateSetting('graphNodeSize', 1.5)
                updateSetting('graphCenterForce', 0.05)
                updateSetting('graphRepelForce', 0.3)
                updateSetting('graphLinkForce', 0.05)
                updateSetting('graphLinkHighlightOpacity', 0.6)
              }}
            >
              {t('graph.reset')}
            </button>
          </div>
          <div className="nexus-slider-list">
            <div className="nexus-slider-row">
              <div className="nexus-slider-meta">
                <span>{t('graph.nodeSize')}</span>
                <span className="nexus-slider-value">{(settings.graphNodeSize || 1.5).toFixed(1)}×</span>
              </div>
              <LuminaSlider
                min={0.5}
                max={2.0}
                step={0.1}
                value={settings.graphNodeSize || 1.5}
                onChange={(e) => fastUpdate('graphNodeSize', parseFloat(e.target.value))}
                onMouseUp={(e: any) => updateSetting('graphNodeSize', parseFloat(e.target.value))}
                onTouchEnd={(e: any) => updateSetting('graphNodeSize', parseFloat(e.target.value))}
              />
            </div>
            <div className="nexus-slider-row">
              <div className="nexus-slider-meta">
                <span>{t('graph.centerForce')}</span>
                <span className="nexus-slider-value">{(settings.graphCenterForce ?? 0.05).toFixed(2)}</span>
              </div>
              <LuminaSlider
                min={0.0}
                max={1.0}
                step={0.01}
                value={settings.graphCenterForce ?? 0.05}
                onChange={(e) => fastUpdate('graphCenterForce', parseFloat(e.target.value))}
                onMouseUp={(e: any) => updateSetting('graphCenterForce', parseFloat(e.target.value))}
                onTouchEnd={(e: any) => updateSetting('graphCenterForce', parseFloat(e.target.value))}
              />
            </div>
            <div className="nexus-slider-row">
              <div className="nexus-slider-meta">
                <span>{t('graph.repelForce')}</span>
                <span className="nexus-slider-value">{(settings.graphRepelForce ?? 0.3).toFixed(2)}</span>
              </div>
              <LuminaSlider
                min={0.0}
                max={1.0}
                step={0.01}
                value={settings.graphRepelForce ?? 0.3}
                onChange={(e) => fastUpdate('graphRepelForce', parseFloat(e.target.value))}
                onMouseUp={(e: any) => updateSetting('graphRepelForce', parseFloat(e.target.value))}
                onTouchEnd={(e: any) => updateSetting('graphRepelForce', parseFloat(e.target.value))}
              />
            </div>
            <div className="nexus-slider-row">
              <div className="nexus-slider-meta">
                <span>{t('graph.linkForce')}</span>
                <span className="nexus-slider-value">{(settings.graphLinkForce ?? 0.05).toFixed(2)}</span>
              </div>
              <LuminaSlider
                min={0.0}
                max={1.0}
                step={0.01}
                value={settings.graphLinkForce ?? 0.05}
                onChange={(e) => fastUpdate('graphLinkForce', parseFloat(e.target.value))}
                onMouseUp={(e: any) => updateSetting('graphLinkForce', parseFloat(e.target.value))}
                onTouchEnd={(e: any) => updateSetting('graphLinkForce', parseFloat(e.target.value))}
              />
            </div>
            <div className="nexus-slider-row">
              <div className="nexus-slider-meta">
                <span>{t('graph.linkHighlight')}</span>
                <span className="nexus-slider-value">
                  {Math.round((settings.graphLinkHighlightOpacity ?? 0.6) * 100)}%
                </span>
              </div>
              <LuminaSlider
                min={0.1}
                max={1.0}
                step={0.05}
                value={settings.graphLinkHighlightOpacity ?? 0.6}
                onChange={(e) => fastUpdate('graphLinkHighlightOpacity', parseFloat(e.target.value))}
                onMouseUp={(e: any) =>
                  updateSetting('graphLinkHighlightOpacity', parseFloat(e.target.value))
                }
                onTouchEnd={(e: any) =>
                  updateSetting('graphLinkHighlightOpacity', parseFloat(e.target.value))
                }
              />
            </div>
          </div>
        </div>

        {/* Saved Camera Landmarks */}
        {onSaveLandmark && (
          <div className="nexus-sidebar-section" style={{ marginTop: '10px' }}>
            <div className="nexus-sidebar-section-header" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Bookmark size={11} />
              <span>Pinned Views</span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const label = landmarkName.trim() || `${is3DMode ? '3D' : '2D'} View ${landmarks.length + 1}`
                onSaveLandmark(label)
                setLandmarkName('')
              }}
              style={{ display: 'flex', gap: '6px', marginTop: '6px' }}
            >
              <input
                type="text"
                value={landmarkName}
                onChange={(e) => setLandmarkName(e.target.value)}
                placeholder="Pin current view..."
                aria-label="Landmark name"
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '4px 8px',
                  fontSize: '11px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-subtle, rgba(255,255,255,0.12))',
                  background: 'var(--bg-surface, rgba(255,255,255,0.04))',
                  color: 'var(--text-main, inherit)',
                  outline: 'none'
                }}
              />
              <button
                type="submit"
                aria-label="Pin current view"
                title="Pin current view"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '26px',
                  height: '26px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-subtle, rgba(255,255,255,0.12))',
                  background: 'var(--bg-surface, rgba(255,255,255,0.06))',
                  color: 'var(--text-main, inherit)',
                  cursor: 'pointer'
                }}
              >
                <Plus size={12} />
              </button>
            </form>
            {landmarks.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '8px' }}>
                {landmarks.map((lm) => (
                  <div
                    key={lm.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 6px',
                      borderRadius: '5px',
                      border: '1px solid var(--border-subtle, rgba(255,255,255,0.1))',
                      background: 'var(--bg-surface, rgba(255,255,255,0.04))',
                      fontSize: '11px',
                      maxWidth: '100%'
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onJumpLandmark?.(lm)}
                      title={`Jump to ${lm.name} (${lm.mode.toUpperCase()})`}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        color: 'var(--text-main, inherit)',
                        fontSize: '11px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      <span style={{ opacity: 0.55, fontSize: '9px', textTransform: 'uppercase' }}>
                        {lm.mode}
                      </span>
                      <span>{lm.name}</span>
                    </button>
                    {onDeleteLandmark && (
                      <button
                        type="button"
                        onClick={() => onDeleteLandmark(lm.id)}
                        aria-label={`Delete landmark ${lm.name}`}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          color: 'var(--text-muted, #94a3b8)',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center'
                        }}
                      >
                        <X size={10} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="nexus-sidebar-footer">
        <button
          type="button"
          className={`nexus-rotate-btn ${settings.graphAnimate !== false ? 'active' : ''}`}
          title={settings.graphAnimate !== false ? 'Stop Rotation' : 'Auto Rotate'}
          onClick={() =>
            updateSetting('graphAnimate', settings.graphAnimate === false ? true : false)
          }
        >
          <RefreshCw
            size={12}
            className={settings.graphAnimate !== false ? 'spin-icon' : ''}
          />
          <span>{settings.graphAnimate !== false ? t('graph.animating') : t('graph.paused')}</span>
        </button>
        {typeof _nodeCount === 'number' && (
          <span className="nexus-node-count-pill">{t('graph.nodesCount', { count: _nodeCount })}</span>
        )}
      </div>
    </aside>
  )
}

export default GraphSidebar
