import { describe, it, expect, beforeEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import SettingNotifications from '../../../../../src/renderer/src/features/Settings/SettingNotifications'
import { useSettingsStore } from '../../../../../src/renderer/src/core/store/SettingStore'

describe('SettingNotifications', () => {
  beforeEach(() => {
    useSettingsStore.setState((state) => ({
      settings: {
        ...state.settings,
        notificationsEnabled: true,
        notificationPosition: 'bottom-center',
        autoSave: true,
        notifyOnNoteSave: true,
        notifyOnSettingSave: true,
        notifyOnUpdates: true,
        notifyOnWorkspaceEvents: true
      }
    }))
  })

  const switchFor = (label: string): HTMLInputElement =>
    screen.getByText(label).closest('.settings-row')?.querySelector('input') as HTMLInputElement

  it('toggles Auto-Save and Save Notification in the store', () => {
    render(<SettingNotifications />)

    const autoSaveInput = switchFor('Auto-Save')
    expect(autoSaveInput.checked).toBe(true)
    fireEvent.click(autoSaveInput)
    expect(useSettingsStore.getState().settings.autoSave).toBe(false)

    const saveNotifInput = switchFor('Save Notification')
    expect(saveNotifInput.checked).toBe(true)
    fireEvent.click(saveNotifInput)
    expect(useSettingsStore.getState().settings.notifyOnNoteSave).toBe(false)
  })

  it('updates notification position when a placement card is clicked', () => {
    render(<SettingNotifications />)
    fireEvent.click(screen.getByRole('radio', { name: 'Top Right' }))
    expect(useSettingsStore.getState().settings.notificationPosition).toBe('top-right')
  })
})
