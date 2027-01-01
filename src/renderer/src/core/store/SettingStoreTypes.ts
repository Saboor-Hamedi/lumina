/**
 * SettingStoreTypes.ts
 *
 * Shared TypeScript interfaces, union types, and Zustand slice helpers for `SettingStore`.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If this file starts getting close, split domain-specific config interfaces into sibling modules.
 */

import type { AppBackdropSettings } from '../../features/backdrop/utils/backdropConfig'
import type {
  LinkCardColumns,
  LinkCardSize,
  LinkCardStyle,
  LinkCardThumbnailPosition,
  LinkCardWidth
} from '../../features/links/linkCardConfig'
import type { TelegramBotSettings } from '../../features/bot/botTypes'
import type { AppLanguage } from '../i18n/types'

export interface SidebarSectionCollapsedState {
  pinned: boolean
  recent: boolean
  all: boolean
}

export interface SidebarGeometry {
  width: number
  isLeftOpen: boolean
}

export interface RightSidebarGeometry {
  width: number
  isRightOpen: boolean
}

export interface ZenModeSettings {
  enabled: boolean
  hideTitleBar: boolean
  hideStatusBar: boolean
  hideActivityBar: boolean
  hideRightActivityBar?: boolean
  hidePrimarySidebar: boolean
  hideSecondarySidebar: boolean
  hideTabs?: boolean
}

export interface ZenPreState {
  titleBarVisible?: boolean
  statusBarVisible?: boolean
  activityBarVisible?: boolean
  rightActivityBarVisible?: boolean
  tabsVisible?: boolean
  breadcrumbsVisible?: boolean
  isLeftOpen?: boolean
  isRightOpen?: boolean
}

export type NotificationPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'

export type NotificationDuration = 'short' | 'medium' | 'long'

export interface Settings {
  editorScrollPositions?: Record<
    string,
    {
      top: number
      left: number
      anchor: number
      offset: number
      selAnchor?: number
      selHead?: number
      updatedAt: number
    }
  >
  /** Active Lumina interface language (persisted globally in app_config.json; never alters user note text). */
  language?: AppLanguage
  theme: string
  fontSize: number
  fontFamily: string
  lineHeight: number
  agentFontFamily?: string
  agentFontSize?: number
  agentLineHeight?: number
  showLineNumbers: boolean
  autoSave: boolean
  cursorStyle: string
  cursor?: { [key: string]: any }
  smoothScrolling: boolean
  /** Enables subtle GPU-composited 3D logo motion on the screen loader and title bar. */
  animatedBrandLogo?: boolean
  /** Lumina Canvas grid surface mode persisted in OS app-data settings.json. */
  drawGridMode?: 'dots' | 'lines' | 'ruled' | 'clean'
  /** Reserved editor keymap mode slot (`'default'` | `'vim'`). Vim mode wired later. */
  editorKeymapMode?: 'default' | 'vim'
  sidebarCollapsedSections: SidebarSectionCollapsedState
  sortBy: string
  sortDirection: string
  noteOrder: string[] | null
  imageOrder?: string[] | null
  /** Virtual image folders/collections mapping folder name -> asset relative paths (never breaks Markdown links). */
  imageFolders?: Record<string, string[]>
  /** Custom display names for sidebar images & videos (relPath -> display name, never breaks Markdown links). */
  assetNames?: Record<string, string>
  /** Sidebar image grid column density (2 = comfortable, 3 = compact). */
  imageGridColumns?: 2 | 3
  /** Virtual PDF folders/collections mapping folder name -> PDF relative paths. */
  pdfFolders?: Record<string, string[]>
  /** Custom sidebar PDF drag-and-sort order. */
  pdfOrder?: string[] | null
  /** Sidebar PDF grid column density (2 = comfortable, 3 = compact). */
  pdfGridColumns?: 2 | 3
  /** Virtual Canvas folders/collections mapping folder name -> canvas relative paths. */
  canvasFolders?: Record<string, string[]>
  /** Custom sidebar Canvas drag-and-sort order. */
  canvasOrder?: string[] | null
  /** Sidebar Canvas grid column density (2 = comfortable, 3 = compact). */
  canvasGridColumns?: 2 | 3
  inlineMetadata: boolean
  inlineTitle: boolean
  // Link & YouTube Preview Cards
  linkCardsEnabled?: boolean
  linkCardStyle?: LinkCardStyle
  linkCardWidth?: LinkCardWidth
  linkCardSize?: LinkCardSize
  linkCardThumbnailPosition?: LinkCardThumbnailPosition
  linkCardColumns?: LinkCardColumns
  linkCardShowDescription?: boolean
  youtubeOpenInModal?: boolean
  openLinksInApp?: boolean
  // Custom Left/Right ActivityBar icon order & hidden items (persisted across restarts)
  activityBarLayout?: {
    'left-top'?: string[]
    'left-bottom'?: string[]
    'right-top'?: string[]
    'right-bottom'?: string[]
  }
  activityBarHidden?: string[]
  // Per-note Notion-style cover banner & profile emoji (stored ONLY in app_config.json)
  noteAppearance?: Record<
    string,
    {
      cover?: {
        type: 'gradient' | 'image'
        value: string
        presetId?: string
        positionY?: number
      } | null
      emoji?: string | null
    }
  >
  graphTheme: string
  graphNodeSize: number
  graphShowTexts: boolean
  graphNodeColor: string
  graphSidebarOpen: boolean
  graph3DMode?: boolean
  graphLayoutMode?: 'force' | 'cluster' | 'radial' | 'timeline'
  graphColorMode?: 'default' | 'cluster' | 'folder' | 'recency' | 'centrality'
  graphShowClusters?: boolean
  graphEnablePulses?: boolean

  // AI Settings
  deepSeekKey: string | null
  deepSeekModel: string
  huggingFaceKey: string | null
  activeProvider: string
  activeModel: string | null
  activeModelProvider: string | null
  aiModelsByProvider: Record<string, string> | null
  aiAvailableModelsByProvider: Record<string, string[]> | null
  activeAIMode: string
  aiChatDisplayMode: string
  luminaDockOpen?: boolean
  luminaDockSide?: 'left' | 'right'
  luminaDockWidth?: number
  openaiKey: string | null
  anthropicKey: string | null
  geminiKey?: string | null
  openrouterKey?: string | null
  ollamaUrl: string
  ollamaModel: string | null

  // Command Palette
  commandPaletteMode: string
  commandPaletteSplitRatio: number

  // Desktop Integration
  launchOnStartup: boolean
  globalShortcut: string
  windowOpacity: number
  modernUi: boolean
  appBackdrop?: AppBackdropSettings

  // Notifications
  notificationsEnabled?: boolean
  notificationPosition?: NotificationPosition
  notificationDuration?: NotificationDuration
  notifyOnNoteSave?: boolean
  notifyOnSettingSave?: boolean
  notifyOnUpdates?: boolean
  notifyOnWorkspaceEvents?: boolean

  // Voice
  voiceAutoSend?: boolean
  useHexVoice?: boolean
  liveVoiceEngine?: 'deepseek' | 'gemini'
  // Local Computer Access Permissions ('review' | 'default' | 'auto' | 'turbo')
  localPermissions?: 'review' | 'default' | 'auto' | 'turbo'

  // Status Bar item visibility (VS Code-style). null = every item uses its default (visible).
  statusBarItems?: Record<string, boolean> | null

  // Favorites & Ordering
  pinnedFolders: string[]
  folderOrder: string[]
  expandedFolders: string[]

  // Sidebars geometry & state
  sidebar: SidebarGeometry
  rightSidebar: RightSidebarGeometry

  // Component Visibility & Zen Mode
  titleBarVisible: boolean
  statusBarVisible: boolean
  activityBarVisible: boolean
  rightActivityBarVisible?: boolean
  tabsVisible?: boolean
  breadcrumbsVisible?: boolean
  zenMode: ZenModeSettings
  zenPreState?: ZenPreState | null

  // Modal Window Persistence
  previewModalMaximized: boolean
  settingsModalMaximized: boolean
  themeModalMaximized: boolean
  graphModalMaximized: boolean
  docsModalMaximized: boolean
  guideModalMaximized: boolean
  templateModalMaximized: boolean
  aiModalMaximized: boolean

  // Email Modal Geometry & State Persistence
  emailModalWidth: number
  emailModalHeight: number
  emailSidebarWidth: number
  emailListWidth: number
  emailSidebarOpen: boolean
  emailDetailOpen: boolean

  // Calendar & Timer Suite (persisted in app-config.json)
  calendarEvents?: Array<{
    id: string
    dateStr: string
    title: string
    completed?: boolean
    createdAt: number
  }>
  calendarAlarms?: Array<{
    id: string
    title: string
    timeStr: string
    timestamp: number
    triggered?: boolean
    enabled: boolean
  }>
  calendarCountdown?: {
    id: string
    title: string
    targetTimestamp: number
  } | null
  calendarCoverTheme?: number

  // Persisted flex weights for the 3 File Explorer section panes (Notes / Canvases / PDFs)
  explorerSectionWeights?: {
    notes: number
    canvases: number
    pdfs: number
  }

  // Persisted image carousel groups & alignments (app_config.json)
  separatedCarouselGroups?: string[]
  groupedCarouselGroups?: string[]
  groupedVideoCarouselGroups?: string[]
  carouselAlignments?: Record<string, 'left' | 'center' | 'right'>
  explorerImagesCollapsed?: boolean
  explorerActiveTab?: 'notes' | 'canvases' | 'pdfs' | 'images'

  // Built-in Telegram Bot configuration (persisted in app_config.json)
  telegramBot?: TelegramBotSettings

  // Extensible for dynamic properties (e.g. googleUser, sound settings, shortcuts)
  [key: string]: any
}

export interface SettingStoreState {
  settings: Settings
  isLoading: boolean
  settingsWatcherUnsubscribe: (() => void) | null

  // Actions
  init: () => Promise<void>
  updateSetting: (key: string, value: any) => Promise<void>
  togglePinnedFolder: (folderId: string) => Promise<void>
  updateSettings: (settings: Partial<Settings>) => Promise<void>
  toggleZenMode: () => Promise<void>
  enterZenMode: () => Promise<void>
  exitZenMode: () => Promise<void>
  toggleTitleBar: () => Promise<void>
  toggleStatusBar: () => Promise<void>
  toggleActivityBar: () => Promise<void>
  toggleRightActivityBar: () => Promise<void>
  toggleTabs: () => Promise<void>
  toggleBreadcrumbs: () => Promise<void>
  togglePrimarySidebar: () => Promise<void>
  toggleSecondarySidebar: () => Promise<void>
  toggleEditorMetadata: () => Promise<void>
  resetToDefaults: () => Promise<void>
}

export type SettingStoreSet = (
  partial:
    | SettingStoreState
    | Partial<SettingStoreState>
    | ((state: SettingStoreState) => SettingStoreState | Partial<SettingStoreState>),
  replace?: false | undefined
) => void

export type SettingStoreGet = () => SettingStoreState
