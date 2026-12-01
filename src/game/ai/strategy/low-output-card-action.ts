import type { PlayerActionCommand } from '../../commands'
import { hasBlockingPending, hasPendingCardResolution } from '../../pending'
import type { PlayerView } from '../../player-view'
import type { GameState } from '../../types'
import { legalActionIdentityKey } from './lv3-strategy'
import { evaluatePlayerViewBreakdown } from './state-evaluation'
import type { TacticalPlan } from './tactical-plans'

const LOW_OUTPUT_CARD_ACTIONS = new Set(['play-stage', 'activate-stage', 'play-item'])

/** Public-only root diagnostic; it never changes a candidate's score. */
export const isLowOutputCardActionEligible = (
  actionKind: string,
  afterState: GameState,
  beforeView: PlayerView,
  afterView: PlayerView,
  beforeCommands: readonly PlayerActionCommand[],
  afterCommands: readonly PlayerActionCommand[],
  tacticalPlan: TacticalPlan | undefined,
  canExpandAfterAction: boolean,
): boolean => {
  if (!LOW_OUTPUT_CARD_ACTIONS.has(actionKind) || !canExpandAfterAction) return false
  if (tacticalPlan?.kind === 'setup' || tacticalPlan?.kind === 'payoff') return false
  if (hasBlockingPending(afterState) || hasPendingCardResolution(afterState) ||
      afterState.deckTrashResolution || afterState.costRecord ||
      afterState.pendingEndOfTurnEffects?.length) return false

  const beforeValue = evaluatePlayerViewBreakdown(beforeView)
  const afterValue = evaluatePlayerViewBreakdown(afterView)
  if (afterValue.total > beforeValue.total ||
      afterValue.hand > beforeValue.hand ||
      afterValue.board > beforeValue.board ||
      afterValue.attack > beforeValue.attack ||
      afterValue.hp > beforeValue.hp ||
      afterValue.resources > beforeValue.resources) return false

  const beforeLegalActions = new Set(beforeCommands.map(legalActionIdentityKey))
  return !afterCommands.some((command) =>
    command.kind !== 'advance-phase' &&
    !beforeLegalActions.has(legalActionIdentityKey(command)),
  )
}
