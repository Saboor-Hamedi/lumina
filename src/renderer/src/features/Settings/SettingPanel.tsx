import React from 'react'
import type { SettingPanelProps } from './types'
import SettingLookAndFeel from './SettingLookAndFeel'
import SettingAssistant from './SettingAssistant'
import SettingVoice from './SettingVoice'
import SettingMemory from './SettingMemory'
import SettingShortcuts from './SettingShortcuts'
import SettingWorkspace from './SettingWorkspace'
import SettingAdvanced from './SettingAdvanced'
import SettingUpdate from './SettingUpdate'
import SettingMeta from './SettingMeta'
import SettingNotifications from './SettingNotifications'
import SettingMedia from './SettingMedia'
import SettingBot from './SettingBot'
import { McpSettingsPanel } from '../MCP'

/**
 * SettingPanel Component
 * Main viewport container that hosts the active settings section's properties,
 * input fields, sliders, and controls.
 */
export const SettingPanel: React.FC<SettingPanelProps> = ({ activeTab, onOpenTheme }) => {
  return (
    <main className="content settings-body seamless-scrollbar">
      <div className="settings-content-wrap">
        {activeTab === 'look-and-feel' && <SettingLookAndFeel onOpenTheme={onOpenTheme} />}
        {activeTab === 'media' && <SettingMedia />}
        {activeTab === 'shortcuts' && <SettingShortcuts />}
        {activeTab === 'workspace' && <SettingWorkspace />}
        {activeTab === 'assistant' && <SettingAssistant />}
        {activeTab === 'voice' && <SettingVoice />}
        {activeTab === 'memory' && <SettingMemory />}
        {activeTab === 'bot' && <SettingBot />}
        {activeTab === 'mcp' && <McpSettingsPanel />}
        {activeTab === 'advanced' && <SettingAdvanced />}
        {activeTab === 'notifications' && <SettingNotifications />}
        {activeTab === 'update' && <SettingUpdate />}
        {activeTab === 'meta' && <SettingMeta />}
      </div>
    </main>
  )
}

export default React.memo(SettingPanel)
