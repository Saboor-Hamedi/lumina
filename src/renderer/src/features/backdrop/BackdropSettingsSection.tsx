import React from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { useSettingsStore } from '../../core/store/SettingStore'
import Toggle from '../../components/toggle'
import { BackdropControls } from './BackdropControls'
import { normalizeBackdropSettings } from './utils/backdropConfig'
import './css/backdrop.css'

export const BackdropSettingsSection: React.FC = () => {
  const rawBackdrop = useSettingsStore((state) => state.settings?.appBackdrop)
  const updateSetting = useSettingsStore((state) => state.updateSetting)
  const config = normalizeBackdropSettings(rawBackdrop)

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent)

  return (
    <section style={{ marginTop: '28px' }}>
      <h3>
        <ImageIcon size={15} style={{ marginRight: '6px', verticalAlign: '-2px' }} />
        App Backdrop Frame
      </h3>

      <div className="settings-row">
        <div className="row-info">
          <div className="row-label">Studio Wallpaper Frame</div>
          <div className="row-hint">
            Float the entire Brinsharp window inside a rounded wallpaper stage ({isMac ? '⌘⌥B' : 'Ctrl + Alt + B'}).
          </div>
        </div>
        <Toggle
          checked={config.enabled}
          onChange={(e) => updateSetting('appBackdrop', { ...config, enabled: e.target.checked })}
        />
      </div>

      {config.enabled && <BackdropControls />}
    </section>
  )
}

export default React.memo(BackdropSettingsSection)
