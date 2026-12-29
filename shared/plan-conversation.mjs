import { verifyRevision } from './plan-verification.mjs'
import { balancePlan, editPlan } from './plan-edit.mjs'

// Keep each revision self-contained. Older turns remain on their parent revisions.
export function proposeRevision(result, { edit, instruction = edit, selection = result.focus, scope = 'all' }) {
  const intents = []
  const change = /^balance rooms$/i.test(edit.trim())
    ? balancePlan(result.plan, scope)
    : editPlan(result.plan, edit, selection, intents)
  const room = change.plan.rooms.find(r => r.id === change.focus)
  const turn = {
    instruction, edit,
    target: room?.name ?? null,
    affected: change.changes.length,
    warnings: change.quality.warningCount
  }
  return {
    ...verifyRevision(result, change, {edit, instruction, selection, intents}),
    ...change, rules: result.rules ?? [], edit, mode: 'Edited concept',
    conversation: [...(result.conversation ?? []).slice(-19), turn]
  }
}

export function historyDirection(input) {
  const text = input.trim().toLowerCase().replace(/[.!]$/, '')
  if (/^(?:undo(?: last edit)?|restore (?:the )?previous revision|go back)$/.test(text)) return -1
  if (/^(?:redo|restore (?:the )?next revision)$/.test(text)) return 1
  return 0
}

export function checkInstruction(input, selection) {
  if (/\b(width|wider|narrower|widen)\b/i.test(input))
    throw Error('This layout supports depth changes only. Try “Grow Living by 30 cm” to move a shared partition.')
  if (!selection && /^(?:please )?(?:make|grow|shrink|lock|unlock|move|set|convert|swap) (?:it|this room)\b/i.test(input.trim()))
    throw Error('Which room do you mean? Select one on the plan, then preview again.')
}
