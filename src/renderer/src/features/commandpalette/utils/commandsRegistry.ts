import { useSettingsStore } from '../../../core/store/SettingStore'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { requestConfirm } from '../../modals/Confirm'
import { getSnippetSection } from '../../Explorer/sections/types'

export interface CommandContext {
  onToggleSettings?: (tab?: string) => void
  onToggleGraph?: () => void
  onToggleChat?: () => void
  onToggleDocs?: () => void
  onRename?: () => void
  onNew?: () => void
  onClose: () => void
}

export interface LuminaCommand {
  id: string
  title: string
  category: 'View' | 'File' | 'Editor' | 'Preferences' | 'Theme' | 'Search' | 'Application' | 'Developer'
  shortcut?: string
  keywords?: string[]
  iconName?: string
  execute: (context: CommandContext) => void | Promise<void>
}

export const COMMANDS_REGISTRY: LuminaCommand[] = [
  // --- Workspace Switching ---
  {
    id: 'workspace.switch',
    title: 'Workspace: Switch Workspace',
    category: 'File',
    shortcut: 'Ctrl + Alt + W',
    keywords: ['workspace', 'switch', 'vault', 'project', 'folder', 'obsidian', 'notion', 'recent'],
    iconName: 'FolderOpen',
    execute: () => {
      window.dispatchEvent(new CustomEvent('toggle-workspace-switcher'))
    }
  },
  // --- View: Zen Mode & Component Visibility ---
  {
    id: 'view.toggleZenMode',
    title: 'View: Toggle Zen Mode',
    category: 'View',
    shortcut: 'Ctrl + .',
    keywords: ['zen', 'distraction free', 'focus', 'clean', 'toggle', 'hide ui'],
    iconName: 'Maximize',
    execute: async () => {
      await useSettingsStore.getState().toggleZenMode()
    }
  },
  {
    id: 'view.toggleTitleBar',
    title: 'View: Toggle Title Bar',
    category: 'View',
    keywords: ['title bar', 'window title', 'header', 'top bar', 'toggle', 'show title bar', 'hide title bar', 'restore title bar', 'bring back title bar'],
    iconName: 'PanelTop',
    execute: async () => {
      await useSettingsStore.getState().toggleTitleBar()
    }
  },
  {
    id: 'view.toggleTabs',
    title: 'View: Toggle Tabs',
    category: 'View',
    keywords: ['tabs', 'tab bar', 'editor tabs', 'toggle tabs', 'show tabs', 'hide tabs', 'restore tabs'],
    iconName: 'Layout',
    execute: async () => {
      await useSettingsStore.getState().toggleTabs()
    }
  },
  {
    id: 'view.toggleBreadcrumbs',
    title: 'View: Toggle Breadcrumbs',
    category: 'View',
    keywords: ['breadcrumbs', 'path navigation', 'file path', 'toggle breadcrumbs', 'show breadcrumbs', 'hide breadcrumbs', 'restore breadcrumbs'],
    iconName: 'ChevronRight',
    execute: async () => {
      await useSettingsStore.getState().toggleBreadcrumbs()
    }
  },
  {
    id: 'view.toggleStatusBar',
    title: 'View: Toggle Status Bar',
    category: 'View',
    keywords: ['status bar', 'bottom bar', 'word count', 'toggle', 'show status bar', 'hide status bar', 'restore status bar', 'bring back status bar'],
    iconName: 'PanelBottom',
    execute: async () => {
      await useSettingsStore.getState().toggleStatusBar()
    }
  },
  {
    id: 'view.toggleActivityBar',
    title: 'View: Toggle Activity Bar',
    category: 'View',
    keywords: ['activity bar', 'left activity bar', 'icon dock', 'left dock', 'navigation icons', 'toggle', 'show activity bar', 'hide activity bar', 'restore activity bar', 'bring back activity bar'],
    iconName: 'LayoutGrid',
    execute: async () => {
      await useSettingsStore.getState().toggleActivityBar()
    }
  },
  {
    id: 'view.toggleRightActivityBar',
    title: 'View: Toggle Right Activity Bar',
    category: 'View',
    keywords: ['right activity bar', 'right icon dock', 'right dock', 'right bar', 'activity bar right', 'inspector bar', 'toggle right activity bar', 'show right activity bar', 'hide right activity bar', 'restore right activity bar'],
    iconName: 'PanelRight',
    execute: async () => {
      await useSettingsStore.getState().toggleRightActivityBar()
    }
  },
  {
    id: 'view.togglePrimarySidebar',
    title: 'View: Toggle Primary Sidebar',
    category: 'View',
    shortcut: 'Ctrl + B',
    keywords: ['primary sidebar', 'left sidebar', 'explorer', 'vault', 'file tree', 'toggle', 'show sidebar', 'show left sidebar', 'hide sidebar', 'restore sidebar', 'bring back sidebar'],
    iconName: 'PanelLeft',
    execute: async () => {
      await useSettingsStore.getState().togglePrimarySidebar()
    }
  },
  {
    id: 'view.toggleSecondarySidebar',
    title: 'View: Toggle Secondary Sidebar',
    category: 'View',
    shortcut: 'Ctrl + I',
    keywords: ['secondary sidebar', 'right sidebar', 'inspector', 'details', 'backlinks', 'outline', 'toggle', 'show right sidebar', 'hide right sidebar', 'restore right sidebar'],
    iconName: 'PanelRight',
    execute: async () => {
      await useSettingsStore.getState().toggleSecondarySidebar()
    }
  },
  {
    id: 'view.toggleEditorMetadata',
    title: 'View: Toggle Note Metadata',
    category: 'View',
    keywords: ['editor metadata', 'note actions', 'action bar', 'meta header', 'meta tools', 'inline metadata', 'show metadata', 'hide metadata'],
    iconName: 'Sparkles',
    execute: async () => {
      await useSettingsStore.getState().toggleEditorMetadata()
    }
  },
  {
    id: 'view.toggleLocalGraph',
    title: 'View: Toggle Local Graph',
    category: 'View',
    shortcut: 'Alt + G',
    keywords: ['local graph', 'graph', 'linked mentions', 'backlinks', 'toggle', 'inline graph'],
    iconName: 'Network',
    execute: async () => {
      window.dispatchEvent(new CustomEvent('toggle-local-graph'))
    }
  },
  {
    id: 'view.toggleTerminal',
    title: 'View: Toggle Terminal',
    category: 'View',
    shortcut: 'Ctrl + J',
    keywords: ['terminal', 'console', 'shell', 'bash', 'powershell', 'toggle'],
    iconName: 'Terminal',
    execute: () => {
      window.dispatchEvent(new CustomEvent('toggle-terminal'))
    }
  },
  {
    id: 'view.toggleOutline',
    title: 'View: Toggle Document Outline',
    category: 'View',
    shortcut: 'Ctrl + Shift + O',
    keywords: ['outline', 'table of contents', 'headings', 'toc'],
    iconName: 'PanelRight',
    execute: () => {
      window.dispatchEvent(new CustomEvent('open-outline'))
    }
  },

  // --- File & Workspace Operations ---
  {
    id: 'file.newNote',
    title: 'File: New Note',
    category: 'File',
    shortcut: 'Ctrl + N',
    keywords: ['new note', 'create note', 'add note', 'blank note'],
    iconName: 'Plus',
    execute: (ctx) => {
      if (ctx.onNew) {
        ctx.onNew()
      } else {
        window.dispatchEvent(new CustomEvent('new-note'))
      }
    }
  },
  {
    id: 'file.saveNote',
    title: 'File: Save Current Note',
    category: 'File',
    shortcut: 'Ctrl + S',
    keywords: ['save', 'write to disk', 'persist'],
    iconName: 'Save',
    execute: async () => {
      const activeId = useWorkspaceStore.getState().activeTabId
      if (activeId) {
        await useWorkspaceStore.getState().saveNote({ id: activeId })
      }
    }
  },
  {
    id: 'file.renameNote',
    title: 'File: Rename Active Note',
    category: 'File',
    keywords: ['rename', 'change title', 'title'],
    iconName: 'Edit3',
    execute: (ctx) => {
      ctx.onRename?.()
    }
  },
  {
    id: 'file.deleteNote',
    title: 'File: Delete Active Note',
    category: 'File',
    shortcut: 'Ctrl + Shift + D',
    keywords: ['delete', 'remove', 'trash', 'destroy'],
    iconName: 'Trash2',
    execute: async () => {
      const state = useWorkspaceStore.getState()
      const activeId = state.activeTabId
      if (activeId) {
        const note = state.notes.find((item) => item.id === activeId)
        if (getSnippetSection(note) === 'canvases') {
          const confirmed = await requestConfirm({
            title: 'Delete canvas permanently?',
            message: 'This canvas will be permanently deleted from your workspace.',
            confirmText: 'Delete',
            cancelText: 'Cancel',
            danger: true
          })
          if (confirmed) await state.deleteNote(activeId, true)
        } else {
          await state.deleteNote(activeId)
        }
      }
    }
  },
  {
    id: 'file.openFolder',
    title: 'File: Open Workspace Folder',
    category: 'File',
    shortcut: 'Ctrl + O',
    keywords: ['open folder', 'open directory', 'workspace path', 'change folder'],
    iconName: 'FolderOpen',
    execute: async () => {
      const api = (window as any).api
      if (api && api.openDirectory) {
        const dir = await api.openDirectory()
        if (dir) {
          await useSettingsStore.getState().updateSetting('workspacePath', dir)
          window.location.reload()
        }
      }
    }
  },
  {
    id: 'file.syncWorkspace',
    title: 'File: Sync Workspace',
    category: 'File',
    keywords: ['sync', 'reload files', 'refresh directory', 'rescan'],
    iconName: 'FolderSync',
    execute: async () => {
      await useWorkspaceStore.getState().loadWorkspace()
    }
  },
  {
    id: 'file.exportNote',
    title: 'File: Export Note',
    category: 'File',
    keywords: ['export', 'pdf', 'html', 'markdown', 'print', 'download', 'share'],
    iconName: 'FileText',
    execute: () => {
      window.dispatchEvent(new CustomEvent('open-export-dialog'))
    }
  },
  {
    id: 'view.splitVertical',
    title: 'View: Split Editor Right (Vertical)',
    category: 'View',
    keywords: ['split', 'vertical', 'right', 'pane', 'side by side'],
    iconName: 'Layout',
    execute: () => {
      window.dispatchEvent(new CustomEvent('split-editor', { detail: { direction: 'vertical' } }))
    }
  },
  {
    id: 'view.splitHorizontal',
    title: 'View: Split Editor Down (Horizontal)',
    category: 'View',
    keywords: ['split', 'horizontal', 'down', 'pane', 'top bottom'],
    iconName: 'Layout',
    execute: () => {
      window.dispatchEvent(new CustomEvent('split-editor', { detail: { direction: 'horizontal' } }))
    }
  },
  {
    id: 'view.closeSplit',
    title: 'View: Close Split Pane',
    category: 'View',
    keywords: ['close split', 'unsplit', 'single pane'],
    iconName: 'X',
    execute: () => {
      useWorkspaceStore.getState().closeSplit()
    }
  },

  // --- Navigation & Tabs ---
  {
    id: 'navigation.quickOpen',
    title: 'Search: Quick Open',
    category: 'Search',
    shortcut: 'Ctrl + P',
    keywords: ['quick open', 'find file', 'search notes', 'go to file'],
    iconName: 'Search',
    execute: () => {
      window.dispatchEvent(new CustomEvent('open-quick-search'))
    }
  },
  {
    id: 'navigation.globalSearch',
    title: 'Search: Global Search',
    category: 'Search',
    shortcut: 'Ctrl + Shift + F',
    keywords: ['find in files', 'search vault', 'grep', 'search all'],
    iconName: 'Search',
    execute: () => {
      window.dispatchEvent(new CustomEvent('open-global-search'))
    }
  },
  {
    id: 'navigation.graphView',
    title: 'Navigation: Open Graph View',
    category: 'View',
    shortcut: 'Ctrl + G',
    keywords: ['graph', 'nexus', 'knowledge graph', 'links', 'nodes'],
    iconName: 'Network',
    execute: (ctx) => {
      if (ctx.onToggleGraph) {
        ctx.onToggleGraph()
      } else {
        useWorkspaceStore.getState().openGraphTab()
      }
    }
  },
  {
    id: 'navigation.nextTab',
    title: 'View: Next Tab',
    category: 'View',
    shortcut: 'Ctrl + Tab',
    keywords: ['next tab', 'switch tab', 'forward tab'],
    iconName: 'ArrowRight',
    execute: () => {
      const { openTabs, activeTabId, setActiveTabId } = useWorkspaceStore.getState()
      if (openTabs.length > 1 && activeTabId) {
        const idx = openTabs.indexOf(activeTabId)
        const nextIdx = (idx + 1) % openTabs.length
        setActiveTabId(openTabs[nextIdx])
      }
    }
  },
  {
    id: 'navigation.previousTab',
    title: 'View: Previous Tab',
    category: 'View',
    shortcut: 'Ctrl + Shift + Tab',
    keywords: ['previous tab', 'switch tab back', 'back tab'],
    iconName: 'ArrowLeft',
    execute: () => {
      const { openTabs, activeTabId, setActiveTabId } = useWorkspaceStore.getState()
      if (openTabs.length > 1 && activeTabId) {
        const idx = openTabs.indexOf(activeTabId)
        const prevIdx = (idx - 1 + openTabs.length) % openTabs.length
        setActiveTabId(openTabs[prevIdx])
      }
    }
  },
  {
    id: 'navigation.closeTab',
    title: 'View: Close Active Tab',
    category: 'View',
    shortcut: 'Ctrl + W',
    keywords: ['close tab', 'dismiss tab', 'exit note'],
    iconName: 'X',
    execute: () => {
      const { activeTabId, closeTab } = useWorkspaceStore.getState()
      if (activeTabId) {
        closeTab(activeTabId)
      }
    }
  },
  {
    id: 'navigation.closeAllTabs',
    title: 'View: Close All Tabs',
    category: 'View',
    keywords: ['close all', 'clear tabs', 'dismiss all'],
    iconName: 'X',
    execute: () => {
      useWorkspaceStore.getState().closeAllTabs()
    }
  },

  // --- AI & Intelligence ---
  {
    id: 'ai.openChat',
    title: 'AI: Open Assistant',
    category: 'Application',
    shortcut: 'Ctrl + Shift + \\',
    keywords: ['ai chat', 'lumina copilot', 'ask ai', 'assistant', 'prompt'],
    iconName: 'Bot',
    execute: (ctx) => {
      ctx.onToggleChat?.()
    }
  },
  {
    id: 'ai.voiceDictation',
    title: 'AI: Toggle Voice Dictation',
    category: 'Editor',
    shortcut: 'Shift + Alt + V',
    keywords: ['voice', 'speech to text', 'audio transcription', 'dictate', 'mic'],
    iconName: 'Mic',
    execute: () => {
      window.dispatchEvent(new CustomEvent('toggle-voice-dictation'))
    }
  },
  {
    id: 'ai.liveVoice',
    title: 'AI: Toggle Live Voice',
    category: 'Application',
    shortcut: 'Ctrl + Shift + L',
    keywords: ['live', 'voice', 'speak', 'real time', 'realtime', 'talk', 'call', 'audio'],
    iconName: 'Mic',
    execute: () => {
      window.dispatchEvent(new CustomEvent('toggle-live-voice'))
    }
  },

  // --- Preferences & Themes ---
  {
    id: 'preferences.openSettings',
    title: 'Preferences: Open Settings',
    category: 'Preferences',
    shortcut: 'Ctrl + ,',
    keywords: ['preferences', 'options', 'configure', 'setup'],
    iconName: 'Settings',
    execute: (ctx) => {
      ctx.onToggleSettings?.('general')
    }
  },
  {
    id: 'preferences.openAppearance',
    title: 'Preferences: Themes & Appearance',
    category: 'Preferences',
    keywords: ['theme', 'dark mode', 'light mode', 'colors', 'accent'],
    iconName: 'Palette',
    execute: (ctx) => {
      ctx.onToggleSettings?.('appearance')
    }
  },
  {
    id: 'preferences.openShortcuts',
    title: 'Preferences: Keyboard Shortcuts',
    category: 'Preferences',
    shortcut: 'Ctrl + /',
    keywords: ['hotkeys', 'keybindings', 'shortcuts', 'keyboard'],
    iconName: 'Keyboard',
    execute: (ctx) => {
      ctx.onToggleSettings?.('shortcuts')
    }
  },
  {
    id: 'theme.toggleTheme',
    title: 'Theme: Toggle Light / Dark Theme',
    category: 'Theme',
    shortcut: 'Ctrl + T',
    keywords: ['switch theme', 'night mode', 'day mode', 'toggle theme'],
    iconName: 'SunMoon',
    execute: async () => {
      const current = useSettingsStore.getState().settings.theme || 'default'
      const next = current === 'dark' || current === 'default' ? 'light' : 'dark'
      await useSettingsStore.getState().updateSetting('theme', next)
    }
  },

  // --- Developer & System ---
  {
    id: 'developer.reloadWindow',
    title: 'Developer: Reload Brinsharp Window',
    category: 'Developer',
    shortcut: 'Ctrl + R',
    keywords: ['reload', 'refresh', 'reboot', 'restart ui'],
    iconName: 'RefreshCw',
    execute: () => {
      window.location.reload()
    }
  },
  {
    id: 'developer.toggleDevTools',
    title: 'Developer: Toggle Developer Tools',
    category: 'Developer',
    keywords: ['inspect element', 'console', 'debugger', 'devtools'],
    iconName: 'Code',
    execute: () => {
      const api = (window as any).api
      if (api && api.toggleDevTools) {
        api.toggleDevTools()
      }
    }
  },
  {
    id: 'application.releaseNotes',
    title: "Release Notes: Show What's New",
    category: 'Application',
    keywords: [
      'release notes',
      "what's new",
      'whats new',
      'changelog',
      'updates',
      'version history',
      'releases'
    ],
    iconName: 'Sparkles',
    execute: () => {
      useWorkspaceStore.getState().openReleaseNotesTab()
    }
  },
  {
    id: 'application.documentation',
    title: 'Help: Documentation',
    category: 'Application',
    keywords: ['docs', 'help', 'guide', 'manual', 'learn'],
    iconName: 'Book',
    execute: (ctx) => {
      ctx.onToggleDocs?.()
    }
  },
  {
    id: 'window.close',
    title: 'Window: Close Window',
    category: 'Application',
    shortcut: 'Ctrl + Shift + W',
    keywords: [
      'windows close',
      'close window',
      'window close',
      'close windows',
      'close',
      'exit window',
      'dismiss window',
      'hide window'
    ],
    iconName: 'X',
    execute: () => {
      const winApi = (window as any).api
      if (winApi?.closeWindow) {
        winApi.closeWindow()
      } else {
        window.close()
      }
    }
  },
  {
    id: 'preferences.resetSettings',
    title: 'Preferences: Reset Settings to Default',
    category: 'Preferences',
    keywords: [
      'reset setting',
      'reset settings',
      'reset to default',
      'default settings',
      'restore defaults',
      'factory reset',
      'white theme',
      'light theme',
      '12px'
    ],
    iconName: 'RotateCcw',
    execute: async () => {
      await useSettingsStore.getState().resetToDefaults()
    }
  },
  {
    id: 'ai.usage',
    title: 'AI: Usage & Analytics',
    category: 'Preferences',
    keywords: ['usage', 'analytics', 'tokens', 'cost', 'latency', 'telemetry', 'stats'],
    iconName: 'BarChart3',
    execute: () => {
      window.dispatchEvent(new CustomEvent('open-ai-settings', { detail: { section: 'usage' } }))
    }
  },
  {
    id: 'recorder.toggle',
    title: 'View: Screen Recorder',
    category: 'View',
    keywords: ['record', 'screen', 'video', 'mp4', 'capture', 'mic'],
    iconName: 'Video',
    execute: () => {
      window.dispatchEvent(new CustomEvent('lumina-toggle-recorder'))
    }
  },
  {
    id: 'preferences.language',
    title: 'Preferences: Switch Language',
    category: 'Preferences',
    keywords: ['language', 'locale', 'translate', 'i18n', 'rtl'],
    iconName: 'Globe',
    execute: (ctx) => {
      ctx.onToggleSettings?.('look-and-feel')
    }
  },
  {
    id: 'application.guide',
    title: 'Help: Interactive Guide',
    category: 'Application',
    keywords: ['guide', 'tutorial', 'tour', 'onboarding', 'help'],
    iconName: 'Compass',
    execute: () => {
      window.dispatchEvent(new CustomEvent('open-guide'))
    }
  },
  {
    id: 'application.quit',
    title: 'Application: Close the App',
    category: 'Application',
    shortcut: 'Ctrl + Q',
    keywords: [
      'close the app',
      'close app',
      'quit app',
      'quit lumina',
      'exit app',
      'exit lumina',
      'quit',
      'exit',
      'close',
      'shutdown',
      'terminate',
      'kill'
    ],
    iconName: 'Power',
    execute: () => {
      const winApi = (window as any).api
      if (winApi?.quitApp) {
        winApi.quitApp()
      } else if (winApi?.closeWindow) {
        winApi.closeWindow()
      } else {
        window.close()
      }
    }
  }
]
