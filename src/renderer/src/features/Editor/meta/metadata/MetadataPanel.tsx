import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Columns2,
  Columns3,
  Download,
  GripVertical,
  Plus,
  Rows3,
  X
} from 'lucide-react'
import type { Snippet } from '../../../../core/editor/types'
import {
  ACTION_PROPERTY_PRESETS,
  isActionPropertyKey,
  QUICK_PROPERTY_PRESETS,
  SELECT_PRESET_OPTIONS,
  type MetadataProperty,
  type MetadataPropertyType
} from './types'
import {
  extractCustomYamlProperties,
  formatPropertyLabel,
  inferPropertyType,
  isReservedMetadataKey,
  sanitizePropertyKey,
  toPropertyList
} from './yamlMetadata'
import {
  deleteNoteMetadata,
  fetchNoteMetadata,
  fetchNoteMetadataColumns,
  reorderNoteMetadata,
  saveNoteMetadataColumns,
  upsertNoteMetadata
} from './metadataClient'
import { CalendarDatePicker } from './CalendarDatePicker'
import {
  ActionPropertyControl,
  PropertyTypeIcon,
  SelectPillControl,
  SmoothValueInput
} from './MetadataControls'
import { useMetadataDrag } from './useMetadataDrag'
import { useI18n } from '../../../../core/i18n'
import {
  translatePropertyLabel,
  translatePropertyType,
  translateSelectOption
} from './metadataI18n'
import './metadata.css'

export interface MetadataPanelProps {
  snippet: Snippet | null
  onSave?: (snippet: Snippet) => Promise<Snippet | void>
  onOpenExportDialog?: () => void
}

const PROPERTY_TYPE_CHOICES: Array<{ id: MetadataPropertyType; label: string }> = [
  { id: 'text', label: 'Text' },
  { id: 'select', label: 'Select' },
  { id: 'date', label: 'Date' },
  { id: 'checkbox', label: 'Checkbox' },
  { id: 'url', label: 'URL' },
  { id: 'number', label: 'Number' }
]

export const MetadataPanel: React.FC<MetadataPanelProps> = React.memo(({ snippet, onOpenExportDialog }) => {
  const { t } = useI18n()
  const noteId = snippet?.id || null
  const [properties, setProperties] = useState<MetadataProperty[]>([])
  const [columns, setColumns] = useState<1 | 2 | 3>(1)
  const [addOpen, setAddOpen] = useState(false)
  const [newKeyInput, setNewKeyInput] = useState('')
  const [newPropType, setNewPropType] = useState<MetadataPropertyType>('text')
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const loadedNoteRef = useRef<string | null>(null)

  // Load metadata & column layout from Rust SQLite (and seed any existing YAML frontmatter properties once)
  useEffect(() => {
    if (!noteId) {
      setProperties([])
      setColumns(1)
      loadedNoteRef.current = null
      return
    }

    let cancelled = false
    loadedNoteRef.current = noteId

    const load = async () => {
      const [dbEntries, savedCols] = await Promise.all([
        fetchNoteMetadata(noteId),
        fetchNoteMetadataColumns(noteId)
      ])
      if (cancelled) return

      setColumns(savedCols)

      if (dbEntries.length > 0) {
        setProperties(
          dbEntries.map((e) => ({
            key: e.key,
            value: e.value,
            type: (e.propType as MetadataPropertyType) || inferPropertyType(e.key, e.value)
          }))
        )
        return
      }

      // Fallback: read any YAML frontmatter properties already on the note and seed SQLite
      const yamlProps = extractCustomYamlProperties(snippet)
      const list = toPropertyList(yamlProps)
      setProperties(list)
      for (let i = 0; i < list.length; i++) {
        void upsertNoteMetadata(noteId, list[i].key, list[i].type, list[i].value, i)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [noteId])

  useEffect(() => {
    if (!addOpen) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null
      if (target && popoverRef.current && !popoverRef.current.contains(target)) {
        setAddOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [addOpen])

  const handleCommitValue = useCallback(
    (key: string, type: MetadataPropertyType, value: string) => {
      if (!noteId) return
      setProperties((prev) =>
        prev.map((item) => (item.key === key ? { ...item, value, type } : item))
      )
      void upsertNoteMetadata(noteId, key, type, value)
    },
    [noteId]
  )

  const handleDeleteProperty = useCallback(
    (key: string) => {
      if (!noteId) return
      setProperties((prev) => prev.filter((item) => item.key !== key))
      void deleteNoteMetadata(noteId, key)
    },
    [noteId]
  )

  const handleAddProperty = useCallback(
    (rawKey: string, type: MetadataPropertyType, defaultValue = '') => {
      if (!noteId) return
      const cleanKey = sanitizePropertyKey(rawKey)
      if (!cleanKey || (type !== 'action' && isReservedMetadataKey(cleanKey))) return

      setProperties((prev) => {
        if (prev.some((p) => p.key.toLowerCase() === cleanKey.toLowerCase())) {
          return prev
        }
        const nextPos = prev.length
        void upsertNoteMetadata(noteId, cleanKey, type, defaultValue, nextPos)
        return [...prev, { key: cleanKey, type, value: defaultValue }]
      })
      setAddOpen(false)
      setNewKeyInput('')
      setNewPropType('text')
    },
    [noteId]
  )

  const handleChangeColumns = useCallback(
    (nextCols: 1 | 2 | 3) => {
      setColumns(nextCols)
      if (noteId) {
        void saveNoteMetadataColumns(noteId, nextCols)
      }
    },
    [noteId]
  )

  const handleReorderProperties = useCallback(
    (sourceKey: string, targetKey: string) => {
      if (!noteId || sourceKey === targetKey) return
      setProperties((prev) => {
        const fromIdx = prev.findIndex((p) => p.key === sourceKey)
        const toIdx = prev.findIndex((p) => p.key === targetKey)
        if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev
        const next = [...prev]
        const [item] = next.splice(fromIdx, 1)
        next.splice(toIdx, 0, item)
        void reorderNoteMetadata(
          noteId,
          next.map((p) => p.key)
        )
        return next
      })
    },
    [noteId]
  )

  const { draggedKey, dropTargetKey, ghostRef, ghostPosRef, handleRowPointerDown } =
    useMetadataDrag({
      noteId,
      listRef,
      onReorder: handleReorderProperties
    })

  if (!noteId || !snippet || snippet.isPartial) return null

  const existingKeys = new Set(properties.map((p) => p.key.toLowerCase()))
  const availablePresets = QUICK_PROPERTY_PRESETS.filter((p) => !existingKeys.has(p.key))
  const availableActionPresets = ACTION_PROPERTY_PRESETS.filter((p) => !existingKeys.has(p.key))
  const draggedProp = draggedKey ? properties.find((p) => p.key === draggedKey) || null : null

  return (
    <div className={`meta-props-root ${properties.length === 0 ? 'is-empty' : ''}`}>
      {properties.length > 0 && (
        <div
          ref={listRef}
          className={`meta-props-list meta-props-cols-${columns}`}
          data-cols={columns}
          role="region"
          aria-label="Note properties"
        >
          {properties.map((prop) => {
            const selectOptions =
              SELECT_PRESET_OPTIONS[prop.key.toLowerCase()] ||
              (prop.type === 'select' ? SELECT_PRESET_OPTIONS.status : undefined)
            const isDragging = draggedKey === prop.key
            const isDropTarget = dropTargetKey === prop.key && draggedKey !== prop.key

            return (
              <div
                key={prop.key}
                data-prop-key={prop.key}
                className={`meta-prop-row ${isDragging ? 'is-dragging' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
                onPointerDown={(e) => handleRowPointerDown(e, prop.key)}
              >
                <div className="meta-prop-key-cell" title={`${translatePropertyLabel(prop.key, t)} (${t('meta.dragToReorder')})`}>
                  <span className="meta-prop-drag-handle" aria-hidden="true">
                    <GripVertical size={11} />
                  </span>
                  {!isActionPropertyKey(prop.key) && (
                    <PropertyTypeIcon type={prop.type} propKey={prop.key} />
                  )}
                  <span className="meta-prop-key-label">{translatePropertyLabel(prop.key, t)}</span>
                </div>

                <div className="meta-prop-value-cell">
                  {isActionPropertyKey(prop.key) ? (
                    <ActionPropertyControl actionKey={prop.key} snippet={snippet} />
                  ) : prop.type === 'checkbox' ? (
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={prop.value === 'true'}
                      aria-label={translatePropertyLabel(prop.key, t)}
                      className={`meta-prop-check-pill ${prop.value === 'true' ? 'is-checked' : ''}`}
                      onClick={() =>
                        handleCommitValue(
                          prop.key,
                          'checkbox',
                          prop.value === 'true' ? 'false' : 'true'
                        )
                      }
                    >
                      <span className="meta-prop-check-box">
                        {prop.value === 'true' && <Check size={8} strokeWidth={3} />}
                      </span>
                      <span>{prop.value === 'true' ? t('meta.done') : t('meta.notDone')}</span>
                    </button>
                  ) : prop.type === 'select' && selectOptions ? (
                    <SelectPillControl
                      prop={prop}
                      options={selectOptions}
                      onSelect={(nextVal) => handleCommitValue(prop.key, 'select', nextVal)}
                    />
                  ) : prop.type === 'date' ? (
                    <CalendarDatePicker
                      value={prop.value}
                      label={translatePropertyLabel(prop.key, t)}
                      onChange={(nextDate) => handleCommitValue(prop.key, 'date', nextDate)}
                    />
                  ) : (
                    <SmoothValueInput prop={prop} onCommit={handleCommitValue} />
                  )}
                </div>

                <button
                  type="button"
                  className="meta-prop-delete"
                  title={`${t('common.delete')} ${translatePropertyLabel(prop.key, t)}`}
                  aria-label={`${t('common.delete')} ${translatePropertyLabel(prop.key, t)}`}
                  onClick={() => handleDeleteProperty(prop.key)}
                >
                  <X size={12} />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {draggedProp &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={ghostRef}
            className="meta-prop-drag-ghost"
            aria-hidden="true"
            style={{
              transform: `translate3d(${ghostPosRef.current.x}px, ${ghostPosRef.current.y}px, 0)`
            }}
          >
            <PropertyTypeIcon type={draggedProp.type} propKey={draggedProp.key} />
            <span className="meta-prop-key-label">{translatePropertyLabel(draggedProp.key, t)}</span>
            {draggedProp.value && (
              <span className="meta-prop-ghost-val">
                {draggedProp.type === 'checkbox'
                  ? draggedProp.value === 'true'
                    ? t('meta.done')
                    : t('meta.notDone')
                  : draggedProp.type === 'select'
                    ? translateSelectOption(draggedProp.value, t)
                    : draggedProp.value}
              </span>
            )}
          </div>,
          document.body
        )}

      <div className="meta-props-footer" ref={popoverRef}>
        <button
          type="button"
          className="meta-props-add-btn"
          onClick={() => setAddOpen((v) => !v)}
        >
          <Plus size={12} />
          <span>{t('meta.addProperty')}</span>
        </button>

        {properties.length > 1 && (
          <div className="meta-props-layout-switch" role="group" aria-label={t('meta.columns')}>
            <button
              type="button"
              className={`meta-props-col-btn ${columns === 1 ? 'is-active' : ''}`}
              title={t('meta.col1')}
              aria-label={t('meta.col1')}
              aria-pressed={columns === 1}
              onClick={() => handleChangeColumns(1)}
            >
              <Rows3 size={11} />
            </button>
            <button
              type="button"
              className={`meta-props-col-btn ${columns === 2 ? 'is-active' : ''}`}
              title={t('meta.col2')}
              aria-label={t('meta.col2')}
              aria-pressed={columns === 2}
              onClick={() => handleChangeColumns(2)}
            >
              <Columns2 size={11} />
            </button>
            <button
              type="button"
              className={`meta-props-col-btn ${columns === 3 ? 'is-active' : ''}`}
              title={t('meta.col3')}
              aria-label={t('meta.col3')}
              aria-pressed={columns === 3}
              onClick={() => handleChangeColumns(3)}
            >
              <Columns3 size={11} />
            </button>
          </div>
        )}

        {addOpen && (
          <div className="meta-props-add-popover" role="dialog" aria-label={t('meta.addProperty')}>
            {availablePresets.length > 0 && (
              <div className="meta-props-preset-group">
                <div className="meta-props-preset-section-label">{t('meta.properties')}</div>
                <div className="meta-props-presets">
                  {availablePresets.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      className="meta-props-preset-chip"
                      onClick={() =>
                        handleAddProperty(preset.key, preset.type, preset.defaultValue)
                      }
                    >
                      <PropertyTypeIcon type={preset.type} />
                      <span>{translatePropertyLabel(preset.key, t)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(availableActionPresets.length > 0 || onOpenExportDialog) && (
              <div className="meta-props-actions-section">
                <div className="meta-props-preset-section-label">{t('meta.noteActions')}</div>
                <div className="meta-props-presets">
                  {availableActionPresets.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      className="meta-props-preset-chip"
                      onClick={() =>
                        handleAddProperty(preset.key, preset.type, preset.defaultValue)
                      }
                    >
                      <PropertyTypeIcon type={preset.type} propKey={preset.key} />
                      <span>{translatePropertyLabel(preset.key, t)}</span>
                    </button>
                  ))}
                  {onOpenExportDialog && (
                    <button
                      type="button"
                      className="meta-props-preset-chip"
                      onClick={() => {
                        setAddOpen(false)
                        onOpenExportDialog()
                      }}
                    >
                      <Download size={12} style={{ color: '#2dd4bf', flexShrink: 0 }} />
                      <span>{t('meta.export')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <form
              className="meta-props-custom-form"
              onSubmit={(e) => {
                e.preventDefault()
                const defaultVal =
                  newPropType === 'checkbox'
                    ? 'false'
                    : newPropType === 'select'
                      ? 'In Progress'
                      : ''
                handleAddProperty(newKeyInput, newPropType, defaultVal)
              }}
            >
              <div className="meta-props-preset-section-label">{t('meta.customProperty')}</div>
              <input
                type="text"
                className="meta-props-custom-input"
                placeholder={t('meta.propertyNamePlaceholder')}
                value={newKeyInput}
                onChange={(e) => setNewKeyInput(e.target.value)}
                autoFocus
              />
              <div className="meta-props-type-row">
                <div className="meta-props-type-pills">
                  {PROPERTY_TYPE_CHOICES.map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      className={`meta-props-type-pill ${newPropType === pt.id ? 'is-active' : ''}`}
                      onClick={() => setNewPropType(pt.id)}
                    >
                      {translatePropertyType(pt.id, t)}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  className="meta-props-custom-submit"
                  disabled={
                    !sanitizePropertyKey(newKeyInput) ||
                    isReservedMetadataKey(sanitizePropertyKey(newKeyInput))
                  }
                >
                  {t('common.add')}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  )
})

MetadataPanel.displayName = 'MetadataPanel'
export default MetadataPanel
