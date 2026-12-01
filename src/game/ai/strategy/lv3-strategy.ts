import type { PlayerActionCommand } from '../../commands'
import type { PlayerView } from '../../player-view'
import type { CapabilityTiming } from './capability-model'
import { getKnownDeckFacts, type KnowledgeState } from './knowledge-state'
import {
  compareActionScoreBreakdowns,
  scoreAction,
  type ActionIdentity,
  type ActionScoreBreakdown,
} from './action-score'
import {
  capabilitiesForVisibleCard,
  createLv3StrategyContext,
  deriveTacticalPlan,
  findVisibleSelfCard,
  type TacticalPlanDerivationOptions,
  type Lv3StrategyContext,
} from './tactical-plans'

export interface Lv3ActionCandidate<T> {
  value: T
  identity: ActionIdentity
  afterView: PlayerView
  postActionBoardScore: number
  legalAttackCountBefore: number
  legalAttackCountAfter: number
  /** 已合法 attack command 的公開宣告傷害，供 action score 正確識別斬殺。 */
  publicAttackDamage?: number
  conditionalAttackAftereffectValue?: number
  tacticalPlanOptions?: TacticalPlanDerivationOptions
}

export interface ScoredLv3ActionCandidate<T> {
  candidate: Lv3ActionCandidate<T>
  breakdown: ActionScoreBreakdown
}

/** The rule command identifies the ability, independently of the card's other effects. */
export const capabilityTimingFromCommand = (command: PlayerActionCommand): CapabilityTiming => {
  switch (command.kind) {
    case 'attack': return 'attack'
    case 'activate-skill':
      return command.trigger === 'on-play' ? 'on-play' : command.trigger === 'activate' ? 'activate' : 'other'
    case 'deploy-cookie':
    case 'play-extra-deck-cookie':
    case 'play-stage': return 'on-play'
    case 'play-item':
    case 'activate-stage': return 'activate'
    default: return 'other'
  }
}

export const actionIdentityFromCommand = (
  command: PlayerActionCommand,
  view?: PlayerView,
): ActionIdentity => {
  const sourceInstanceId =
    command.kind === 'activate-stage' && view?.self.stage
      ? view.self.stage.card.instanceId
      : 'instanceId' in command
      ? command.instanceId
      : 'attackerInstanceId' in command
        ? command.attackerInstanceId
        : 'cookieInstanceId' in command
          ? command.cookieInstanceId
          : 'sourceInstanceId' in command
            ? command.sourceInstanceId
            : undefined
  return {
    kind: command.kind,
    sourceInstanceId,
    targetInstanceId: 'targetInstanceId' in command
      ? command.targetInstanceId
      : undefined,
    paymentIds: 'supportPaymentIds' in command
      ? command.supportPaymentIds
      : 'paymentIds' in command
        ? command.paymentIds
        : command.kind === 'deploy-cookie'
          ? command.specialPlayCookieInstanceIds ??
            (command.specialPlayCookieInstanceId ? [command.specialPlayCookieInstanceId] : undefined)
          : undefined,
  }
}

const PAYMENT_ID_FIELDS = new Set([
  'paymentIds',
  'supportPaymentIds',
  'discardHandIds',
  'costSupportToTrashIds',
  'supportToTrashIds',
  'supportToHandIds',
  'hpToTrashTargetIds',
  'trashBattleCookieIds',
  'trashCookieToBreakAreaIds',
  'handToBreakAreaIds',
  'trashToDeckBottomIds',
  'trashToDeckIds',
  'specialPlayCookieInstanceId',
  'specialPlayCookieInstanceIds',
])

/** Identifies an action independently of which legal payment objects are used. */
export const legalActionIdentityKey = (command: PlayerActionCommand): string => {
  const properties = Object.entries(command)
    .filter(([key]) => !PAYMENT_ID_FIELDS.has(key))
    .sort(([left], [right]) => left.localeCompare(right))
  const semantic = Object.fromEntries(properties)
  if (command.kind === 'deploy-cookie') {
    semantic.specialPlayCostCount = command.specialPlayCookieInstanceIds?.length ??
      (command.specialPlayCookieInstanceId ? 1 : 0)
  }
  return JSON.stringify(semantic)
}

export const scoreLv3ActionCandidate = <T>(
  context: Lv3StrategyContext,
  beforeView: PlayerView,
  candidate: Lv3ActionCandidate<T>,
): ScoredLv3ActionCandidate<T> => {
  const sourceCard = findVisibleSelfCard(
    beforeView,
    candidate.identity.sourceInstanceId,
  )
  const tacticalPlan = deriveTacticalPlan(
    context,
    beforeView,
    sourceCard?.id,
    candidate.afterView,
    candidate.identity.kind,
    candidate.tacticalPlanOptions,
  )
  const breakdown = scoreAction({
    identity: candidate.identity,
    beforeView,
    afterView: candidate.afterView,
    postActionBoardScore: candidate.postActionBoardScore,
    deckProfile: context.deckProfile,
    tacticalPlan,
    sourceCapabilities: capabilitiesForVisibleCard(context, sourceCard?.id),
    knownDeckFactCount: getKnownDeckFacts(
      context.knowledgeState,
      beforeView.viewerId,
    ).length,
    legalAttackCountBefore: candidate.legalAttackCountBefore,
    legalAttackCountAfter: candidate.legalAttackCountAfter,
    publicAttackDamage: candidate.publicAttackDamage,
    conditionalAttackAftereffectValue: candidate.conditionalAttackAftereffectValue,
  })
  return { candidate, breakdown }
}

export const selectBestLv3Action = <T>(
  candidates: readonly ScoredLv3ActionCandidate<T>[],
): ScoredLv3ActionCandidate<T> | null => {
  if (candidates.length === 0) return null
  return candidates.reduce((best, candidate) =>
    compareActionScoreBreakdowns(candidate.breakdown, best.breakdown) > 0
      ? candidate
      : best,
  )
}

export const createLv3ContextForView = (
  view: PlayerView,
  knowledgeState: KnowledgeState,
  opponentMillControl = false,
): Lv3StrategyContext => createLv3StrategyContext(view, knowledgeState, { opponentMillControl })
