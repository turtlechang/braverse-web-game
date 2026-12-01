import type { PlayerView } from '../../player-view'
import type { TacticalPlan } from './tactical-plans'

const RESPONSE_ACTION_KINDS = new Set([
  'play-trap',
  'play-blocker',
  'play-attack-response',
  'skip-trap',
])

/**
 * Public-only root diagnostic for low-hand consumption. Lv.5/root filtering
 * is performed by the caller; this helper only evaluates visible views,
 * action kind, and the already-derived public tactical plan.
 */
export const isHandPressureRootCandidateEligible = (
  beforeView: PlayerView,
  afterView: PlayerView,
  actionKind: string,
  tacticalPlan?: Pick<TacticalPlan, 'kind'>,
): boolean => {
  if (
    beforeView.status !== 'playing' ||
    beforeView.phase !== 'main' ||
    beforeView.activePlayerId !== beforeView.viewerId ||
    actionKind === 'attack' ||
    actionKind === 'place-support' ||
    RESPONSE_ACTION_KINDS.has(actionKind)
  ) return false

  if (tacticalPlan?.kind === 'setup' || tacticalPlan?.kind === 'payoff') return false

  return afterView.self.handCount < beforeView.self.handCount &&
    afterView.self.handCount <= 2
}
