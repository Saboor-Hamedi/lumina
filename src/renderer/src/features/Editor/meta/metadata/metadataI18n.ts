import type { TranslationKey } from '../../../../core/i18n'
import { formatPropertyLabel } from './yamlMetadata'

const PROP_KEY_MAP: Record<string, TranslationKey> = {
  status: 'meta.prop.status',
  priority: 'meta.prop.priority',
  due_date: 'meta.prop.dueDate',
  url: 'meta.prop.url',
  done: 'meta.prop.done',
  author: 'meta.prop.author',
  stage: 'meta.prop.stage',
  ask_ai: 'meta.action.askAi',
  voice_dictation: 'meta.action.voiceDictation',
  live_voice: 'meta.action.liveVoice',
  drive_push: 'meta.action.drivePush',
  learned: 'meta.action.learned',
  progress: 'meta.action.progress',
  local_graph: 'meta.action.localGraph'
}

const OPTION_KEY_MAP: Record<string, TranslationKey> = {
  draft: 'meta.opt.draft',
  'in progress': 'meta.opt.inProgress',
  review: 'meta.opt.review',
  done: 'meta.opt.done',
  low: 'meta.opt.low',
  medium: 'meta.opt.medium',
  high: 'meta.opt.high',
  urgent: 'meta.opt.urgent',
  idea: 'meta.opt.idea',
  planning: 'meta.opt.planning',
  active: 'meta.opt.active',
  archived: 'meta.opt.archived'
}

const TYPE_KEY_MAP: Record<string, TranslationKey> = {
  text: 'meta.type.text',
  select: 'meta.type.select',
  date: 'meta.type.date',
  checkbox: 'meta.type.checkbox',
  url: 'meta.type.url',
  number: 'meta.type.number'
}

type TranslateFn = (key: TranslationKey, vars?: Record<string, string | number>) => string

export function translatePropertyLabel(key: string, t: TranslateFn): string {
  const mapped = PROP_KEY_MAP[key.toLowerCase()]
  return mapped ? t(mapped) : formatPropertyLabel(key)
}

export function translateSelectOption(value: string, t: TranslateFn): string {
  const mapped = OPTION_KEY_MAP[value.trim().toLowerCase()]
  return mapped ? t(mapped) : value
}

export function translatePropertyType(typeId: string, t: TranslateFn): string {
  const mapped = TYPE_KEY_MAP[typeId.toLowerCase()]
  return mapped ? t(mapped) : typeId
}
