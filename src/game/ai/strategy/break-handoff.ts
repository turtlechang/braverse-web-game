import type { PlayerActionCommand } from '../../commands'
import type { PlayerView } from '../../player-view'

export interface BreakHandoffRootExposure {
  eligibleCommandCount: number
  eligibleRootDecision: boolean
}

const breakLevel = (view: PlayerView): number =>
  view.self.breakArea.reduce((total, card) => total + card.level, 0)

/**
 * Public-only root diagnostic for the late-Break phase-handoff candidate.
 *
 * This helper only describes an already legal root action set.  It never
 * changes command legality and deliberately does not inspect hidden cards,
 * pending effects, or opponent response choices.
 */
export const assessBreakHandoffRoot = (
  view: PlayerView,
  legalCommands: readonly PlayerActionCommand[],
  decisionLevel: number,
): BreakHandoffRootExposure => {
  if (
    decisionLevel !== 5 ||
    view.status !== 'playing' ||
    view.phase !== 'main' ||
    view.activePlayerId !== view.viewerId
  ) {
    return { eligibleCommandCount: 0, eligibleRootDecision: false }
  }

  const advancePhaseCount = legalCommands.filter((command) => command.kind === 'advance-phase').length
  const hasLegalAttack = legalCommands.some((command) => command.kind === 'attack')
  const hasNonAdvanceAction = legalCommands.some((command) => command.kind !== 'advance-phase')
  const eligible = breakLevel(view) >= 6 &&
    advancePhaseCount > 0 &&
    !hasLegalAttack &&
    hasNonAdvanceAction

  return {
    eligibleCommandCount: eligible ? advancePhaseCount : 0,
    eligibleRootDecision: eligible,
  }
}
