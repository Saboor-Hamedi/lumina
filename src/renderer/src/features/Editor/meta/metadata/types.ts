export type MetadataPropertyType =
  | 'text'
  | 'select'
  | 'date'
  | 'checkbox'
  | 'url'
  | 'number'
  | 'action'

export type NoteActionPropertyKey =
  | 'ask_ai'
  | 'voice_dictation'
  | 'live_voice'
  | 'drive_push'
  | 'learned'
  | 'progress'
  | 'local_graph'

export type MetadataPropertiesMap = Record<string, string>

export interface MetadataProperty {
  key: string
  value: string
  type: MetadataPropertyType
}

export const SELECT_PRESET_OPTIONS: Record<string, string[]> = {
  status: ['Draft', 'In Progress', 'Review', 'Done'],
  priority: ['Low', 'Medium', 'High', 'Urgent'],
  stage: ['Idea', 'Planning', 'Active', 'Archived']
}

export const QUICK_PROPERTY_PRESETS: Array<{
  key: string
  label: string
  type: MetadataPropertyType
  defaultValue: string
}> = [
  { key: 'status', label: 'Status', type: 'select', defaultValue: 'In Progress' },
  { key: 'priority', label: 'Priority', type: 'select', defaultValue: 'Medium' },
  { key: 'due_date', label: 'Due Date', type: 'date', defaultValue: '' },
  { key: 'url', label: 'URL', type: 'url', defaultValue: '' },
  { key: 'done', label: 'Done', type: 'checkbox', defaultValue: 'false' },
  { key: 'author', label: 'Author', type: 'text', defaultValue: '' }
]

export const ACTION_PROPERTY_PRESETS: Array<{
  key: NoteActionPropertyKey
  label: string
  type: 'action'
  defaultValue: string
}> = [
  { key: 'ask_ai', label: 'Ask AI', type: 'action', defaultValue: '' },
  { key: 'voice_dictation', label: 'Voice Dictation', type: 'action', defaultValue: '' },
  { key: 'live_voice', label: 'Live Voice', type: 'action', defaultValue: '' },
  { key: 'drive_push', label: 'Drive Push', type: 'action', defaultValue: '' },
  { key: 'progress', label: 'Progress', type: 'action', defaultValue: '' },
  { key: 'local_graph', label: 'Local Graph', type: 'action', defaultValue: '' }
]

const ACTION_KEY_SET = new Set<string>([
  ...ACTION_PROPERTY_PRESETS.map((p) => p.key),
  'learned'
])

export function isActionPropertyKey(key: string): key is NoteActionPropertyKey {
  return ACTION_KEY_SET.has(key.toLowerCase())
}
