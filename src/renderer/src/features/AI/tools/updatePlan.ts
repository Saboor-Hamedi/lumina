import * as aiSdk from 'ai'
import type { AIToolExecutionResult } from '../types/ai.types'

export type PlanStepStatus = 'pending' | 'in_progress' | 'done' | 'failed'

export interface LuminaPlanStep {
  id: string
  title: string
  status: PlanStepStatus
  detail?: string
}

export interface LuminaPlanState {
  title: string
  folderTree?: string
  steps: LuminaPlanStep[]
  note?: string
  updatedAt: number
}

export interface UpdatePlanInput {
  title: string
  folderTree?: string
  steps: Array<{
    id?: string
    title: string
    status: PlanStepStatus
    detail?: string
  }>
  note?: string
}

const VALID_STATUSES = new Set<PlanStepStatus>(['pending', 'in_progress', 'done', 'failed'])

export function normalizePlanState(raw: any): LuminaPlanState | null {
  if (!raw || typeof raw !== 'object') return null
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Workspace Plan'
  const rawSteps = Array.isArray(raw.steps) ? raw.steps : []
  const steps: LuminaPlanStep[] = rawSteps
    .map((step: any, idx: number): LuminaPlanStep | null => {
      if (!step || typeof step !== 'object') return null
      const stepTitle = typeof step.title === 'string' ? step.title.trim() : ''
      if (!stepTitle) return null
      const rawStatus = String(step.status || 'pending').toLowerCase() as PlanStepStatus
      const status: PlanStepStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : 'pending'
      const id =
        typeof step.id === 'string' && step.id.trim()
          ? step.id.trim()
          : `step-${idx + 1}`
      const detail =
        typeof step.detail === 'string' && step.detail.trim()
          ? step.detail.trim().slice(0, 220)
          : undefined
      return { id, title: stepTitle, status, detail }
    })
    .filter((s: LuminaPlanStep | null): s is LuminaPlanStep => s !== null)

  if (steps.length === 0) return null

  const folderTree =
    typeof raw.folderTree === 'string' && raw.folderTree.trim()
      ? raw.folderTree.trim()
      : undefined
  const note =
    typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 300) : undefined

  return {
    title,
    folderTree,
    steps,
    note,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now()
  }
}

export function getPlanProgress(plan: LuminaPlanState | null | undefined) {
  if (!plan || !Array.isArray(plan.steps) || plan.steps.length === 0) {
    return { total: 0, done: 0, remaining: 0, failed: 0, isComplete: true }
  }
  const total = plan.steps.length
  const done = plan.steps.filter((s) => s.status === 'done').length
  const failed = plan.steps.filter((s) => s.status === 'failed').length
  const remaining = total - done
  return {
    total,
    done,
    remaining,
    failed,
    isComplete: remaining === 0
  }
}

export function buildPlanContinuationPrompt(plan: LuminaPlanState): string {
  const doneSteps = plan.steps.filter((s) => s.status === 'done')
  const remainingSteps = plan.steps.filter((s) => s.status !== 'done')
  const doneList =
    doneSteps.length > 0
      ? doneSteps.map((s) => `- [x] ${s.title}`).join('\n')
      : '- (none yet)'
  const remainingList = remainingSteps
    .map((s) => `- [${s.status === 'failed' ? '!' : ' '}] ${s.title}${s.detail ? ` (${s.detail})` : ''}`)
    .join('\n')

  return (
    `The workspace plan "${plan.title}" is not finished yet (${doneSteps.length}/${plan.steps.length} steps done).\n\n` +
    `Completed steps:\n${doneList}\n\n` +
    `Remaining / failed steps to fix and complete now:\n${remainingList}\n\n` +
    `Continue executing from the next unfinished step (fix any failed step first). ` +
    `Call \`updatePlan\` to checkmark each step as \`done\` when finished, and summarize once all steps are complete.`
  )
}

/**
 * updatePlanTool
 * Lets Lumina publish and update a live, structured execution plan (with an optional
 * proposed folder tree and checkable steps) for large workspace audits & reorganizations.
 */
export const updatePlanTool = aiSdk.tool({
  description:
    'Create or update the live workspace execution plan shown in chat. Use this BEFORE starting multi-step workspace audits, reorganizations, or large note/folder cleanups to draw the proposed folder structure and ordered steps, then call it again as each step finishes to checkmark it as "done".',
  inputSchema: aiSdk.jsonSchema<UpdatePlanInput>({
    type: 'object',
    properties: {
      title: {
        type: 'string',
        description: 'Short clear title for the plan (e.g., "Workspace Audit & Organization Plan").'
      },
      folderTree: {
        type: 'string',
        description:
          'Optional proposed folder structure in ASCII tree format (using ├── and └──) showing how folders and related notes will be organized.'
      },
      steps: {
        type: 'array',
        description: 'Full ordered list of plan steps with current status.',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Short stable step id (e.g., "1", "audit", "group-notes").' },
            title: { type: 'string', description: 'Concise action title for this step.' },
            status: {
              type: 'string',
              enum: ['pending', 'in_progress', 'done', 'failed'],
              description: 'Current status of this step.'
            },
            detail: {
              type: 'string',
              description: 'Optional brief note on progress, count of files updated, or error to fix.'
            }
          },
          required: ['title', 'status']
        }
      },
      note: {
        type: 'string',
        description: 'Optional concise status note shown at the bottom of the plan card.'
      }
    },
    required: ['title', 'steps']
  }),
  execute: async (input: UpdatePlanInput): Promise<AIToolExecutionResult> => {
    const plan = normalizePlanState(input)
    if (!plan) {
      return {
        success: false,
        error: 'Plan must include a title and at least one step.'
      }
    }
    const { done, total } = getPlanProgress(plan)
    return {
      success: true,
      result: plan,
      summary: `Plan "${plan.title}" (${done}/${total} done)`
    }
  }
})
