import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CommandPalettePreview } from '../CommandPalettePreview'

vi.mock('../PreviewCommandPalette', () => ({
  PreviewCommandPalette: ({ content }: { content: string }) => (
    <div data-testid="lazy-preview">{content}</div>
  )
}))

describe('CommandPalettePreview', () => {
  it('renders empty state when nothing is selected', () => {
    render(
      <CommandPalettePreview
        selectedItem={null}
        previewContent={null}
        isPreviewReady={false}
        settingsSnapshot={{} as any}
        onClose={vi.fn()}
        widthPercent={53}
      />
    )
    expect(document.querySelector('.palette-empty-preview')).not.toBeNull()
  })

  it('renders command details preview with category and shortcut', () => {
    render(
      <CommandPalettePreview
        selectedItem={{
          id: 'cmd-1',
          matchType: 'command',
          command: {
            id: '1',
            title: 'Open Graph',
            category: 'View',
            shortcut: 'Ctrl+G',
            execute: () => {}
          }
        }}
        previewContent={null}
        isPreviewReady={false}
        settingsSnapshot={{} as any}
        onClose={vi.fn()}
        widthPercent={53}
      />
    )

    expect(document.querySelector('.command-details-title')?.textContent).toBe('Open Graph')
    expect(screen.getByText('View')).toBeTruthy()
    expect(screen.getByText('Ctrl')).toBeTruthy()
    expect(screen.getByText('G')).toBeTruthy()
  })

  it('renders setting details preview with options and active badge', () => {
    render(
      <CommandPalettePreview
        selectedItem={{
          id: 'setting-theme',
          matchType: 'setting',
          settingDef: {
            id: 'theme',
            key: 'theme',
            title: 'Theme Mode',
            category: 'Appearance',
            description: 'Choose visual style',
            type: 'enum',
            options: [
              { label: 'Dark', value: 'dark' },
              { label: 'Light', value: 'light' }
            ],
            getValue: () => 'dark',
            setValue: async () => {},
            formatValue: (v: string) => v
          } as any
        }}
        previewContent={null}
        isPreviewReady={false}
        settingsSnapshot={{} as any}
        onClose={vi.fn()}
        widthPercent={53}
      />
    )

    expect(screen.getByText('Theme Mode')).toBeTruthy()
    expect(screen.getByText('Choose visual style')).toBeTruthy()
    expect(screen.getByText('Dark')).toBeTruthy()
    expect(screen.getByText('Light')).toBeTruthy()
  })

  it('renders plain fallback immediately when note preview is not hydrated yet', () => {
    render(
      <CommandPalettePreview
        selectedItem={{ id: 'n1', title: 'Specs', folderId: 'docs' }}
        previewContent="Plain fallback content"
        isPreviewReady={false}
        settingsSnapshot={{} as any}
        onClose={vi.fn()}
        widthPercent={53}
      />
    )

    expect(screen.getByText('Specs')).toBeTruthy()
    expect(screen.getByText('docs')).toBeTruthy()
    expect(screen.getByText('Plain fallback content')).toBeTruthy()
  })
})
