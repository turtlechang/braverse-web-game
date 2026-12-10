import {preservesPublicWinningAttack} from './ai/break-recovery-payoff'
import { chooseAiHandToBreakCostIds } from './ai/hand-break-cost-selection'
import { getBattleCookiePositionCostCandidates } from './battle-position-cost'
import { getItemActivateDiscardRequirement, playItem } from './card-abilities'
import { getForcedAttackTargetId } from './battle'
import { applyGameCommand, type PlayerActionCommand } from './commands'
import { getActingPlayerId } from './controller'
import {
  createSeededRandom,
  createSeededShuffle,
  getCookieEffectiveLevel,
} from './helpers'
import {
  getBreakToTrashCandidates,
  findBreakToHandBySumSelection,
  findRevealHandSelection,
  getCookieOwnerId,
  getEffectSelectionCandidates,
  getEffectSelectionLimits,
  getEffectTargetCandidates,
  getEffectTargetCandidatesForEffect,
  getTargetPlayerId,
  getTrashCookieCandidates,
  getTrashToBreakCandidates,
  getTrashToDeckCandidates,
  getTrashToSupportCandidates,
  getEffectiveAttack,
  isEffectConditionMet,
  isEffectUntargeted,
  requiresEffectCardSelection,
} from './effects'
import { getAttackEnergyCostForState, selectEnergyPayment } from './energy'
import { getRefreshCandidates } from './refresh'
import { getLegalTurnCommands } from './legal-actions'
import { getReplacementCandidates } from './replacement'
import {
  activateCookieSkill,
  activateOnPlayReplacement,
  canActivateCookieSkill,
  getActiveOnPlayReplacement,
  getCookieActivateDiscardRequirement,
  getCookieSkillCost,
  getCookieSkillEffects,
  getDiscardAllHandCostCandidates,
  getDiscardHandCostCandidates,
  getBattleCookieToHandCostCandidates,
  isSupportToHandCostCandidate,
  getTrashBattleCookieCostCandidates,
  getTrashCookieToBreakAreaCostCandidates,
  getTrashToDeckCostCandidates,
  getTrashToDeckBottomCostCandidates,
} from './skills'
import { chooseAiHpToTrashIds } from './ai/hp-cost-selection'
import { simulateAbilityEffects } from './ai/ability-effects'
import { chooseAiEffectMode } from './ai/choose-one-mode'
import type {
  AbilityCost,
  CardEffect,
  CardSkill,
  CookieInBattle,
  EffectContext,
  GameState,
  PlayerId,
  SupportCard,
} from './types'
import type {
  AiDecision,
  AiLevel,
  AiMatchMetrics,
  AiMatchResult,
  AiStepOptions,
  SimulateAiMatchOptions,
} from './ai/types'
import { handleAiPendingDecision } from './ai/pending-handler'
import { handleAiPendingBattle } from './ai/battle-handler'
import { getPublicEffectDamageByTarget } from './ai/public-effect-damage'
import { dispatchAiStep } from './ai/dispatcher'
import { createPlayerView } from './player-view'
import {
  createKnowledgeStateFromPlayerView,
  synchronizeKnowledgeWithPlayerView,
} from './ai/strategy/knowledge-state'
import type { KnowledgeState } from './ai/strategy/knowledge-state'
import { expireInspectedTopKnowledge, rememberInspectedTop } from './ai/strategy/inspected-top-knowledge'
import {
  advanceAiStrategyMemory,
  createAiStrategyMemory,
  type AiStrategyMemory,
} from './ai/strategy/session'
import {
  createPendingSelectionStrategy,
  type PendingSelectionStrategy,
  type PendingSelectionKind,
} from './ai/strategy/pending-selection'
import { commandActionTypes, describeCommand, handleAiRandomTurnState } from './ai/random-turn-handler'
import { handleAiEvaluatedTurnState, handleAiTwoPlyTurnState, scoreAppliedSearchCommand } from './ai/evaluated-turn-handler'
import {
  handleAiTurnState,
  chooseAiStageCostIds,
  type AiTurnStrategy,
} from './ai/turn-handler'
import {
  evaluateBreakPressure,
  getMatchupProfile,
  scoreReplacement,
  scoreReplacementAdvanced,
  sumBreakLevel,
  scoreAttackTarget,
} from './ai/bs2MatchupProfiles'
import { isRuleEnabled } from './ai/rule-profiles'
import { chooseBraversePpoCommand, validateBraversePpoModel } from './ai/strategy/ppo-braverse'
import { chooseBraverseSearchCommand } from './ai/strategy/braverse-search'
import {
  chooseLv5TurnLookaheadCommand,
  type Lv5LookaheadAbilityCandidate,
} from './ai/strategy/lv5-turn-lookahead'
import { getActivatableSkillSources } from './skills'
import {
  DEFAULT_LV5_TOURNAMENT_EXPERIENCE_PROFILE,
} from './ai/strategy/tournament-experience'

export type {
  AiActionType,
  AiDecision,
  AiExperienceProfileByPlayer,
  AiDecisionReason,
  AiEffectSelection,
  AiLevel,
  AiMatchMetrics,
  AiMatchResult,
  AiStepOptions,
  SimulateAiMatchOptions,
} from './ai/types'
export type { AiStrategyMemory, AiTacticalIntent } from './ai/strategy/session'
export type {
  AiDecisionProfile,
  AiTournamentExperienceProfile,
  TournamentExperienceAdjustment,
  TournamentExperienceSource,
} from './ai/strategy/tournament-experience'

export const selectAiEnergyPayment = (
  skill: CardSkill,
  supportArea: SupportCard[],
): string[] | null =>
  selectEnergyPayment(skill.cost.energy ?? skill.cost, supportArea)

const chooseEffectTargets = (
  state: GameState,
  context: EffectContext,
  effect: CardEffect,
): string[] => {
  if ('target' in effect && effect.target?.countPerPlayer !== undefined) {
    const selector = effect.target
    return (['self', 'opponent'] as const).flatMap((side) =>
      chooseEffectTargets(state, context, {
        ...effect, target: { ...selector, side, countPerPlayer: undefined,
          min: selector.countPerPlayer!, max: selector.countPerPlayer! },
      } as CardEffect))
  }
  if (effect.kind === 'break-to-hand-by-level-sum') {
    return findBreakToHandBySumSelection(state, context, effect) ?? []
  }
  if (
    effect.kind === 'reveal-hand' &&
    effect.selectCard &&
    effect.levelSum !== undefined
  ) {
    return findRevealHandSelection(state, context, effect) ?? []
  }

  if (effect.kind === 'opponent-break-to-trash-then-battle-to-break') {
    return getEffectSelectionCandidates(state, context, effect)
      .slice(0, 1)
      .map((card) => card.instanceId)
  }

  if (
    effect.kind === 'break-to-battle' ||
    effect.kind === 'support-to-battle' ||
    effect.kind === 'hand-to-break' ||
    (effect.kind === 'reveal-hand' && effect.selectCard) ||
    effect.kind === 'break-to-hand' ||
    effect.kind === 'hand-to-hp' ||
    effect.kind === 'rest-support' ||
    effect.kind === 'support-to-hp' ||
    effect.kind === 'cycle-hp' ||
    effect.kind === 'rest-support-and-damage' ||
    effect.kind === 'field-to-deck-bottom' ||
    effect.kind === 'hand-to-battle' ||
    effect.kind === 'opponent-trash-to-break' ||
    (effect.kind === 'set-active' && effect.selectable)
  ) {
    if (effect.kind === 'rest-support-and-damage') {
      const candidates = getEffectSelectionCandidates(state, context, effect)
      const targetIds = new Set(
        getEffectTargetCandidates(state, context, effect.target).map(
          (cookie) => cookie.card.instanceId,
        ),
      )
      return [
        ...candidates.filter((card) => !targetIds.has(card.instanceId)).slice(0, effect.supportAmount),
        ...candidates.filter((card) => targetIds.has(card.instanceId)).slice(0, effect.target.max),
      ].map((card) => card.instanceId)
    }
    if (effect.kind === 'support-to-hp' && effect.selectTarget) {
      const candidates = getEffectSelectionCandidates(state, context, effect)
      const targetIds = new Set(
        getEffectTargetCandidates(state, context, effect.target).map(
          (cookie) => cookie.card.instanceId,
        ),
      )
      return [
        candidates.find((card) => !targetIds.has(card.instanceId)),
        candidates.find((card) => targetIds.has(card.instanceId)),
      ].flatMap((card) => (card ? [card.instanceId] : []))
    }
    const max = getEffectSelectionLimits(effect)?.max ?? 0
    return getEffectSelectionCandidates(state, context, effect)
      .slice(0, max)
      .map((card) => card.instanceId)
  }

  if (
    effect.kind === 'support-to-trash' ||
    effect.kind === 'support-to-hand'
  ) {
    // Candidate ownership, rested state, color and type come from the same
    // rules selector used by command validation, including opponent support.
    return getEffectSelectionCandidates(state, context, effect)
      .slice(0, effect.amount)
      .map((card) => card.instanceId)
  }

  if (effect.kind === 'trash-to-battle') {
    return getTrashCookieCandidates(state, context, effect)
      .slice(0, effect.amount)
      .map((card) => card.instanceId)
  }

  if (effect.kind === 'trash-to-support') {
    return getTrashToSupportCandidates(state, context, effect)
      .slice(0, effect.amount)
      .map((card) => card.instanceId)
  }

  if (effect.kind === 'hand-to-support') {
    const player = state.players[context.sourcePlayerId]
    return player.hand
      .filter((card) => card.instanceId !== context.sourceInstanceId)
      .slice(0, effect.amount)
      .map((card) => card.instanceId)
  }

  if (effect.kind === 'field-to-trash') {
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const targetPlayer = state.players[targetPlayerId]
    const stageOnly = effect.stageOnly ?? false
    if (effect.target.sourceOnly) {
      return getEffectTargetCandidatesForEffect(state, context, effect)
        .map((cookie) => cookie.card.instanceId)
    }
    if (stageOnly) {
      if (targetPlayer.stage) {
        return [targetPlayer.stage.card.instanceId]
      }
      return []
    }
    const battleCandidates = getEffectTargetCandidatesForEffect(state, context, effect)
    if (battleCandidates.length > 0) {
      const ordered = [...battleCandidates].sort(
        (left, right) => left.hpCards.length - right.hpCards.length,
      )
      return [ordered[0]!.card.instanceId]
    }
    if (effect.allowStage && targetPlayer.stage) {
      return [targetPlayer.stage.card.instanceId]
    }
    return []
  }

  if (effect.kind === 'return-to-hand') {
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const targetPlayer = state.players[targetPlayerId]
    const candidates = getEffectTargetCandidates(state, context, effect.target)
    const maxReturn = Math.min(effect.target.max, candidates.length, targetPlayer.battleArea.length - 1)
    if (maxReturn < effect.target.min) return []
    const ordered = [...candidates].sort(
      (left, right) => left.hpCards.length - right.hpCards.length,
    )
    return ordered.slice(0, maxReturn).map((cookie) => cookie.card.instanceId)
  }

  if (effect.kind === 'return-to-deck-bottom') {
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const targetPlayer = state.players[targetPlayerId]
    const candidates = getEffectTargetCandidates(state, context, effect.target)
    const maxReturn = Math.min(effect.target.max, candidates.length, targetPlayer.battleArea.length - 1)
    if (maxReturn < effect.target.min) return []
    const ordered = [...candidates].sort(
      (left, right) => left.hpCards.length - right.hpCards.length,
    )
    return ordered.slice(0, maxReturn).map((cookie) => cookie.card.instanceId)
  }

  if (effect.kind === 'gain-hp' && effect.target) {
    if (effect.target.sourceOnly) return []
    return getEffectTargetCandidates(state, context, effect.target)
      .slice(0, effect.target.max)
      .map((cookie) => cookie.card.instanceId)
  }

  if (effect.kind === 'opponent-battle-to-trash') {
    const candidates = getEffectTargetCandidatesForEffect(state, context, effect)
    return candidates
      .sort((left, right) => right.hpCards.length - left.hpCards.length)
      .slice(0, 1)
      .map((cookie) => cookie.card.instanceId)
  }

  // Sequential damage-all is still an explicit target-order decision even
  // though the non-sequential form is untargeted. Composite effects such as
  // BS3-113 carry the same decision on the nested `thenEffects` branch. The
  // rules layer validates that every currently legal target appears exactly
  // once, so the AI must pass the complete deterministic ordering rather than
  // the empty target list used by ordinary untargeted effects.
  const sequentialDamage =
    effect.kind === 'damage-all' && effect.sequential
      ? effect
      : effect.kind === 'trash-to-deck-all'
        ? effect.thenEffects?.find(
            (thenEffect): thenEffect is Extract<CardEffect, { kind: 'damage-all' }> =>
              thenEffect.kind === 'damage-all' && thenEffect.sequential === true,
          )
        : undefined
  if (sequentialDamage?.target) {
    const candidates = getEffectSelectionCandidates(
      state,
      context,
      sequentialDamage,
    )
    return candidates.map((card) => card.instanceId)
  }

  if (isEffectUntargeted(effect)) {
    return []
  }

  if (effect.kind === 'break-to-trash') {
    const candidates = getBreakToTrashCandidates(state, context, effect)
    const count = Math.min(effect.max, candidates.length)
    const selected = candidates.slice(0, count).map(card => card.instanceId)
    if ((aiTurnStrategy.currentLevel ?? 2) >= 3 && preservesPublicWinningAttack(state, context, effect, selected)) return []
    return candidates
      .slice(0, count)
      .map((card) => card.instanceId)
  }

  if (effect.kind === 'trash-to-break') {
    const candidates = getTrashToBreakCandidates(state, context, effect)
    if (candidates.length < effect.amount) return []
    return candidates
      .slice(0, effect.amount)
      .map((card) => card.instanceId)
  }

  if (effect.kind === 'trash-to-deck') {
    return getTrashToDeckCandidates(state, context, effect)
      .slice(0, effect.max)
      .map((card) => card.instanceId)
  }

  if (
    effect.kind === 'inspect-deck' ||
    effect.kind === 'optional-cost-attack' ||
    effect.kind === 'disable-block' ||
    effect.kind === 'trash-to-hand' ||
    effect.kind === 'flip-to-support'
  ) {
    return []
  }

  if (!('target' in effect) || !effect.target) return []

  const candidates = getEffectTargetCandidates(
    state,
    context,
    effect.target,
  )
  const ordered = [...candidates]

  if (effect.kind === 'split-damage') {
    const maxTargets = effect.target.max ?? 1
    const configs: CookieInBattle[][] = []
    for (let i = 0; i < candidates.length; i++) {
      configs.push([candidates[i]])
      if (maxTargets >= 2) {
        for (let j = i + 1; j < candidates.length; j++) {
          configs.push([candidates[i], candidates[j]])
          configs.push([candidates[j], candidates[i]])
        }
      }
    }
    configs.sort((a, b) => {
      const faints = (cfg: CookieInBattle[]): number => {
        let count = 0
        for (let k = 0; k < cfg.length; k++) {
          const dmg = k === 0 ? effect.primaryAmount : effect.secondaryAmount
          if (cfg[k].hpCards.length <= dmg) count++
        }
        return count
      }
      const aFaints = faints(a)
      const bFaints = faints(b)
      if (aFaints !== bFaints) return bFaints - aFaints
      const remaining = (cfg: CookieInBattle[]): number =>
        cfg.reduce(
          (sum, c, k) =>
            sum + Math.max(0, c.hpCards.length - (k === 0 ? effect.primaryAmount : effect.secondaryAmount)),
          0,
        )
      return remaining(a) - remaining(b)
    })
    return configs[0].map((c) => c.card.instanceId)
  } else if (effect.kind === 'hp-to-trash') {
    const targetSide = effect.target.side
    if (targetSide === 'self') {
      ordered.sort(
        (left, right) => right.hpCards.length - left.hpCards.length,
      )
    } else {
      ordered.sort((left, right) => {
        const leftFaintable = left.hpCards.length <= effect.amount ? 0 : 1
        const rightFaintable = right.hpCards.length <= effect.amount ? 0 : 1
        if (leftFaintable !== rightFaintable) return leftFaintable - rightFaintable
        return left.hpCards.length - right.hpCards.length
      })
    }
  } else if (effect.kind === 'hp-to-support') {
    ordered.sort(
      (left, right) => right.hpCards.length - left.hpCards.length,
    )
  } else if (effect.kind === 'disable-flip') {
    ordered.sort(
      (left, right) => getCookieEffectiveLevel(right) - getCookieEffectiveLevel(left),
    )
  } else if (effect.kind === 'disable-attack') {
    ordered.sort(
      (left, right) =>
        getEffectiveAttack(state, right.card.instanceId) -
        getEffectiveAttack(state, left.card.instanceId),
    )
  } else if (effect.kind === 'battle-to-support') {
    ordered.sort(
      (left, right) => left.hpCards.length - right.hpCards.length,
    )
  } else if (effect.kind === 'prevent-effect-damage') {
    const sourceOnly = ordered.filter(
      (c) => c.card.instanceId === context.sourceInstanceId,
    )
    if (sourceOnly.length === 0) return []
    return sourceOnly.map((c) => c.card.instanceId)
  } else if (effect.kind === 'damage') {
    ordered.sort((left, right) => {
      const leftLethal = left.hpCards.length <= effect.amount ? 0 : 1
      const rightLethal = right.hpCards.length <= effect.amount ? 0 : 1
      return (
        leftLethal - rightLethal ||
        left.hpCards.length - right.hpCards.length
      )
    })
  } else if (effect.kind === 'make-faint') {
    // 昏厥目標（BS5-036 Milk Cookie）：優先挑 HP 最少的，直接送進休息區。
    ordered.sort((left, right) => left.hpCards.length - right.hpCards.length)
  } else if (effect.kind === 'transfer-hp') {
    if (effect.direction === 'to-source') {
      // 供牌方是被選中的我方餅乾，抽乾它等於送對手 break 進度，只挑撐得住的。
      const survivors = ordered.filter(
        (cookie) => cookie.hpCards.length > effect.amount,
      )
      if (survivors.length === 0) return []
      survivors.sort((left, right) => right.hpCards.length - left.hpCards.length)
      return survivors
        .slice(0, Math.min(effect.target.max, survivors.length))
        .map((cookie) => cookie.card.instanceId)
    }
    // from-source：供牌方是來源自己，HP 不夠就別搬，否則來源直接昏厥。
    const source = state.players[context.sourcePlayerId].battleArea.find(
      (cookie) => cookie.card.instanceId === context.sourceInstanceId,
    )
    if (!source || source.hpCards.length <= effect.amount) return []
    ordered.sort((left, right) => left.hpCards.length - right.hpCards.length)
  } else if (
    (effect.kind === 'battle-to-break' ||
      effect.kind === 'battle-to-deck-top') &&
    effect.target.side === 'either'
  ) {
    // 兩者都是把餅乾趕出戰鬥區，只值得對對手用；沒有對手目標時寧可不選。
    const opponentId =
      context.sourcePlayerId === 'player-one' ? 'player-two' : 'player-one'
    const opponentCandidates = ordered.filter(
      (cookie) => getCookieOwnerId(state, cookie.card.instanceId) === opponentId,
    )
    if (opponentCandidates.length === 0) return []
    opponentCandidates.sort(
      (left, right) => right.hpCards.length - left.hpCards.length,
    )
    return opponentCandidates
      .slice(0, Math.min(effect.target.max, opponentCandidates.length))
      .map((cookie) => cookie.card.instanceId)
  } else if (effect.kind === 'set-cookie-active') {
    ordered.sort(
      (left, right) =>
        getEffectiveAttack(state, right.card.instanceId) -
        getEffectiveAttack(state, left.card.instanceId),
    )
  } else if (
    (effect.kind === 'modify-attack' ||
      effect.kind === 'modify-damage-received') &&
    effect.amount > 0
  ) {
    ordered.sort(
      (left, right) =>
        getEffectiveAttack(state, right.card.instanceId) -
        getEffectiveAttack(state, left.card.instanceId),
    )
  } else {
    ordered.sort(
      (left, right) => left.hpCards.length - right.hpCards.length,
    )
  }

  if (!('target' in effect) || !effect.target) return []

  const count = Math.min(effect.target.max, ordered.length)
  if (count < effect.target.min) {
    return []
  }

  return ordered
    .slice(0, count)
    .map((cookie) => cookie.card.instanceId)
}

// Universal Lv.3/Lv.4 selection delegates unsupported or multi-group effects
// to the long-standing effect-specific selector above. Keep the fallback
// explicit so the descriptor-aware path never calls an undefined symbol.
const legacyChooseEffectTargets = chooseEffectTargets

const chooseAbilityCostIds = (
  state: GameState,
  playerId: PlayerId,
  cost: AbilityCost,
  sourceInstanceId: string,
  effects: CardEffect[] = [],
  universal?: PendingSelectionStrategy,
) => {
  const player = state.players[playerId]
  const orderedSupportCards = universal?.enabled
    ? universal.orderPaymentIds(
        player.supportArea.map((support) => support.card.instanceId),
      ).map((instanceId) =>
        player.supportArea.find(
          (support) => support.card.instanceId === instanceId,
        )!,
      )
    : player.supportArea
  const paymentIds = selectEnergyPayment(
    cost.energy ?? cost,
    orderedSupportCards,
  )
  if (!paymentIds) return null

  const paymentSet = new Set(paymentIds)
  const remainingSupports = player.supportArea.filter(
    (support) => !paymentSet.has(support.card.instanceId),
  )
  const supportToTrashCandidateIds = remainingSupports
    .filter(
      (support) =>
        cost.supportToTrashKeyword === undefined ||
        support.card.keywords?.includes(cost.supportToTrashKeyword),
    )
    .map((support) => support.card.instanceId)
  const supportToTrashIds = universal?.enabled
    ? universal.orderCostIds(
        supportToTrashCandidateIds,
        cost.supportToTrash ?? 0,
      )
    : supportToTrashCandidateIds.slice(0, cost.supportToTrash ?? 0)
  if (supportToTrashIds.length < (cost.supportToTrash ?? 0)) return null

  const supportToTrashSet = new Set(supportToTrashIds)
  const supportToHandCandidateIds = remainingSupports
    .filter(
      (support) =>
        !supportToTrashSet.has(support.card.instanceId) &&
        isSupportToHandCostCandidate(cost, support),
    )
    .map((support) => support.card.instanceId)
  const supportToHandIds = universal?.enabled
    ? universal.orderCostIds(
        supportToHandCandidateIds,
        cost.supportToHand ?? 0,
      )
    : supportToHandCandidateIds.slice(0, cost.supportToHand ?? 0)
  if (supportToHandIds.length < (cost.supportToHand ?? 0)) return null

  const discardCandidates = player.hand.filter(
    (card) =>
      card.instanceId !== sourceInstanceId &&
      (!cost.discardHandColor || card.energyColor === cost.discardHandColor),
  )
  const handLimit = effects
    .map((effect) => ('condition' in effect ? effect.condition : undefined))
    .find((condition) => condition?.kind === 'hand-count-at-most')
  const discardCount =
    cost.discardHandAtLeast && handLimit?.kind === 'hand-count-at-most'
      ? Math.max(
          cost.discardHand ?? 0,
          player.hand.length - 1 - handLimit.count,
        )
      : cost.discardHand ?? 0
  const discardHandIds = universal?.enabled
    ? universal.orderCostIds(
        discardCandidates.map((card) => card.instanceId),
        discardCount,
      )
    : discardCandidates.slice(0, discardCount).map((card) => card.instanceId)
  if (discardHandIds.length < discardCount) return null

  const hpToTrashTargetIds = chooseAiHpToTrashIds(cost, player.battleArea, sourceInstanceId, universal)
  if (!hpToTrashTargetIds) return null

  const trashBattleCookieCandidateIds = cost.trashBattleCookie
    ? getTrashBattleCookieCostCandidates(cost, player.battleArea, sourceInstanceId)
        .map((cookie) => cookie.card.instanceId)
    : []
  const trashBattleCookieIds = cost.trashBattleCookie
    ? universal?.enabled
      ? universal.orderCostIds(
          trashBattleCookieCandidateIds,
          cost.trashBattleCookie.count,
        )
      : trashBattleCookieCandidateIds.slice(0, cost.trashBattleCookie.count)
    : []
  if (
    cost.trashBattleCookie &&
    trashBattleCookieIds.length < cost.trashBattleCookie.count
  ) {
    return null
  }

  const trashToDeckBottomCandidateIds = cost.trashToDeckBottom
    ? getTrashToDeckBottomCostCandidates(cost, player.discardPile)
        .map((card) => card.instanceId)
    : []
  const trashToDeckBottomIds = cost.trashToDeckBottom
    ? universal?.enabled
      ? universal.orderCostIds(
          trashToDeckBottomCandidateIds,
          cost.trashToDeckBottom.count,
        )
      : trashToDeckBottomCandidateIds.slice(0, cost.trashToDeckBottom.count)
    : []
  if (
    cost.trashToDeckBottom &&
    trashToDeckBottomIds.length < cost.trashToDeckBottom.count
  ) {
    return null
  }

  const trashToDeckCandidateIds = cost.trashToDeck
    ? getTrashToDeckCostCandidates(cost, player.discardPile)
        .map((card) => card.instanceId)
    : []
  const trashToDeckIds = cost.trashToDeck
    ? universal?.enabled
      ? universal.orderCostIds(
          trashToDeckCandidateIds,
          cost.trashToDeck.count,
        )
      : trashToDeckCandidateIds.slice(0, cost.trashToDeck.count)
    : []
  if (
    cost.trashToDeck &&
    trashToDeckIds.length < cost.trashToDeck.count
  ) {
    return null
  }

  const trashCookieToBreakAreaIds = getTrashCookieToBreakAreaCostCandidates(cost, player.discardPile)
    .filter(card => !trashToDeckBottomIds.includes(card.instanceId) && !trashToDeckIds.includes(card.instanceId))
    .sort((left, right) => (left.type === 'cookie' ? left.level : 0) - (right.type === 'cookie' ? right.level : 0))
    .slice(0, cost.trashCookieToBreakArea?.count ?? 0).map(card => card.instanceId)
  if (trashCookieToBreakAreaIds.length !== (cost.trashCookieToBreakArea?.count ?? 0)) return null
  const paidBreakLevel = player.breakArea.reduce((sum, card) => sum + card.level, 0) +
    trashCookieToBreakAreaIds.reduce((sum, id) => {
      const card = player.discardPile.find(entry => entry.instanceId === id)
      return sum + (card?.type === 'cookie' ? card.level : 0)
    }, 0)
  if (trashCookieToBreakAreaIds.length > 0 && paidBreakLevel >= 10) return null
  const handToBreakAreaIds = chooseAiHandToBreakCostIds(state, playerId, cost, sourceInstanceId, discardHandIds, trashCookieToBreakAreaIds)
  if (!handToBreakAreaIds) return null

  return {
    paymentIds,
    supportToTrashIds,
    supportToHandIds,
    discardHandIds,
    hpToTrashTargetIds,
    trashBattleCookieIds,
    trashToDeckBottomIds,
    trashToDeckIds,
    trashCookieToBreakAreaIds,
    handToBreakAreaIds,
  }
}

const hasEnoughHandAfterAbilityCost = (
  state: GameState,
  playerId: PlayerId,
  sourceInstanceId: string,
  costDiscardIds: string[],
  effects: CardEffect[],
) => {
  const requiredDiscardCount = effects.reduce(
    (count, effect) =>
      effect.kind === 'discard-hand' ? count + effect.count : count,
    0,
  )
  if (requiredDiscardCount === 0) return true

  const remainingHandCount = state.players[playerId].hand.filter(
    (card) =>
      card.instanceId !== sourceInstanceId &&
      !costDiscardIds.includes(card.instanceId),
  ).length
  return remainingHandCount >= requiredDiscardCount
}

const hasUsableOptionalCostAttackPath = (
  state: GameState,
  playerId: PlayerId,
  sourceInstanceId: string,
  effects: CardEffect[],
  universal: ReturnType<typeof createUniversalPendingStrategy>,
): boolean => {
  if (!effects.every((effect) =>
    effect.kind === 'optional-cost-attack' && effect.resolution === 'ability',
  )) return true

  return effects.some((effect) => {
    if (effect.kind !== 'optional-cost-attack') return false
    const thenCostIds = chooseAbilityCostIds(
      state,
      playerId,
      effect.cost,
      sourceInstanceId,
      effect.effects,
      universal ?? undefined,
    )
    if (!thenCostIds) return false
    return effect.effects.every((thenEffect) =>
      thenEffect.kind !== 'equip-source' ||
      state.players[playerId].battleArea.some(
        (cookie) => cookie.card.id === thenEffect.requiredCookieId,
      ),
    )
  })
}

const resolveAiCardAbility = (
  state: GameState,
  playerId: PlayerId,
  card: GameState['players'][PlayerId]['hand'][number],
  shuffleSeed?: number,
): AiDecision | null => {
  const ability = card.item
  if (!ability) return null
  const revealCost = ability.effects[0]
  if (
    revealCost?.kind === 'reveal-hand' &&
    revealCost.asCost &&
    getEffectSelectionCandidates(
      state,
      { sourcePlayerId: playerId, sourceInstanceId: card.instanceId },
      revealCost,
    ).length < revealCost.amount
  ) {
    // Reveal-hand costs are checked by playItem as an atomic pre-payment rule.
    // Return no candidate here as well, so Lv.5's fallback path does not try an
    // item whose public reveal requirement cannot be paid.
    return null
  }
  const universal = createUniversalPendingStrategy(
    state,
    playerId,
    aiTurnStrategy.currentLevel,
    aiTurnStrategy.knowledgeState,
  )
  const costIds = chooseAbilityCostIds(
    state,
    playerId,
    ability.cost,
    card.instanceId,
    ability.effects,
    universal ?? undefined,
  )
  if (!costIds) return null

  const itemDiscardRequirement = getItemActivateDiscardRequirement(state, playerId)
  if (itemDiscardRequirement) {
    const revealTargetIds = revealCost?.kind === 'reveal-hand' && revealCost.asCost
      ? findRevealHandSelection(state, {
        sourcePlayerId: playerId, sourceInstanceId: card.instanceId,
      }, revealCost) ?? []
      : []
    const excludedTaxIds = new Set([
      card.instanceId,
      ...costIds.discardHandIds,
      ...costIds.handToBreakAreaIds,
      ...revealTargetIds,
    ])
    const taxCandidates = state.players[playerId].hand
      .filter(candidate => !excludedTaxIds.has(candidate.instanceId))
      .map(candidate => candidate.instanceId)
    const taxDiscardIds = universal?.enabled
      ? universal.orderCostIds(taxCandidates, itemDiscardRequirement.count)
      : taxCandidates.slice(0, itemDiscardRequirement.count)
    if (taxDiscardIds.length !== itemDiscardRequirement.count) return null

    let preview: GameState
    try {
      preview = playItem(
        state,
        playerId,
        card.instanceId,
        costIds.paymentIds,
        costIds.supportToTrashIds,
        costIds.supportToHandIds,
        costIds.discardHandIds,
        costIds.hpToTrashTargetIds,
        costIds.trashBattleCookieIds,
        costIds.handToBreakAreaIds,
        taxDiscardIds,
        costIds.trashCookieToBreakAreaIds,
      )
    } catch {
      return null
    }
    if (preview.status !== 'playing') return null
    const previewEffects = ability.effects.filter(effect =>
      isEffectConditionMet(preview, {
        sourcePlayerId: playerId,
        sourceInstanceId: card.instanceId,
      }, effect),
    )
    if (
      previewEffects.length === 0 ||
      !hasUsableOptionalCostAttackPath(
        preview,
        playerId,
        card.instanceId,
        previewEffects,
        universal,
      )
    ) return null

    // Keep the additional opponent-imposed cost as its own authoritative
    // decision; the ordinary Item cost is paid only when that choice resolves.
    const pending = applyGameCommand(state, {
      kind: 'begin-play-item', playerId, instanceId: card.instanceId,
      ...costIds,
      ...(revealTargetIds.length > 0 ? {
        targetIds: revealTargetIds,
      } : {}),
    }, { shuffleSeed })
    return {
      state: pending, action: 'play-item', revealedCard: card,
      description: `${state.players[playerId].name}宣告使用${card.name}，等待支付額外棄牌代價。`,
    }
  }

  const context = {
    sourcePlayerId: playerId,
    sourceInstanceId: card.instanceId,
  }
  const played = playItem(
    state,
    playerId,
    card.instanceId,
    costIds.paymentIds,
    costIds.supportToTrashIds,
    costIds.supportToHandIds,
    costIds.discardHandIds,
    costIds.hpToTrashTargetIds,
    costIds.trashBattleCookieIds,
    costIds.handToBreakAreaIds,
    [],
    costIds.trashCookieToBreakAreaIds,
  )
  if (played.status !== 'playing') return null
  // Conditions such as BS6-084's hand limit are checked after the item and
  // its cost cards leave the hand, matching the real command path.
  const effects = ability.effects.filter((effect) =>
    isEffectConditionMet(played, context, effect),
  )
  if (effects.length === 0) return null
  if (!hasUsableOptionalCostAttackPath(played, playerId, card.instanceId, effects, universal)) {
    // Do not spend an Item whose only remaining effect is an unaffordable or
    // targetless optional Then. For example, BS10-119 with no Refresh and no
    // Silent Salt in battle must stay in hand when its post-play P is unavailable.
    return null
  }
  if (
    !hasEnoughHandAfterAbilityCost(
      state,
      playerId,
      card.instanceId,
      costIds.discardHandIds,
      effects,
    )
  ) {
    return null
  }

  const hasModifyAttack = effects.some(
    (effect) => effect.kind === 'modify-attack',
  )
  if (hasModifyAttack) {
    const player = state.players[playerId]
    const remainingSupportsAfterItem = player.supportArea.filter(
      (support) => !costIds.paymentIds.includes(support.card.instanceId),
    )
    const canAttackAfterItem = player.battleArea.some((cookie) => {
      const attackCost = getAttackEnergyCostForState(state, cookie.card.instanceId)
      return selectEnergyPayment(attackCost, remainingSupportsAfterItem)
    })
    if (!canAttackAfterItem) return null
  }

  const effectShuffleSeed = shuffleSeed ?? [...card.instanceId].reduce(
    (seed, character) => Math.imul(seed ^ character.charCodeAt(0), 16777619),
    state.turnNumber,
  )
  const shuffle = createSeededShuffle(effectShuffleSeed)
  const sim = simulateAbilityEffects(
    played,
    context,
    ability.effects,
    universalChooseEffectTargets,
    isItemEffectTargetCountSufficient,
    { sourceInstanceId: card.instanceId, paymentIds: costIds.paymentIds },
    shuffle,
    universalChooseEffectMode,
  )
  if (sim.aborted) return null

  return {
    state: applyGameCommand(
      state,
      {
        kind: 'play-item',
        playerId,
        instanceId: card.instanceId,
        paymentIds: costIds.paymentIds,
        supportToTrashIds: costIds.supportToTrashIds,
        supportToHandIds: costIds.supportToHandIds,
        discardHandIds: costIds.discardHandIds,
        hpToTrashTargetIds: costIds.hpToTrashTargetIds,
        trashBattleCookieIds: costIds.trashBattleCookieIds,
        handToBreakAreaIds: costIds.handToBreakAreaIds,
        trashCookieToBreakAreaIds: costIds.trashCookieToBreakAreaIds,
        effectTargets: sim.effectTargets,
        chooseOneModes: sim.chooseOneModes,
      },
      { shuffleSeed: effectShuffleSeed },
    ),
    action: 'play-item',
    description: `${state.players[playerId].name}使用${card.name}。`,
    revealedCard: card,
    effectSelections: sim.effectSelections,
  }
}

const isItemEffectTargetCountSufficient = (
  effect: CardEffect,
  targetIds: string[],
): boolean => {
  if (effect.kind === 'break-to-hand-by-level-sum' && effect.cardCount !== undefined) {
    return targetIds.length === effect.cardCount
  }
  if (
    effect.kind === 'hand-to-break' ||
    effect.kind === 'break-to-hand' ||
    effect.kind === 'hand-to-support' ||
    effect.kind === 'hand-to-hp' ||
    effect.kind === 'rest-support' ||
    effect.kind === 'support-to-hp' ||
    (effect.kind === 'set-active' && effect.selectable)
  ) {
    return targetIds.length >= (getEffectSelectionLimits(effect)?.min ?? 0)
  }
  if (
    (effect.kind === 'support-to-trash' ||
      effect.kind === 'support-to-hand' ||
      effect.kind === 'trash-to-battle' ||
      effect.kind === 'trash-to-support' ||
      effect.kind === 'trash-to-break') &&
    targetIds.length <
      (effect.kind === 'trash-to-battle' && effect.optional
        ? 0
        : effect.kind === 'trash-to-support' && effect.optional
          ? 0
          : effect.amount)
  ) {
    return false
  }
  if (
    !isEffectUntargeted(effect) &&
    effect.kind !== 'break-to-trash' &&
    effect.kind !== 'support-to-trash' &&
    effect.kind !== 'support-to-hand' &&
    effect.kind !== 'trash-to-battle' &&
    effect.kind !== 'trash-to-support' &&
    effect.kind !== 'trash-to-break' &&
    effect.kind !== 'inspect-deck' &&
    effect.kind !== 'optional-cost-attack' &&
    effect.kind !== 'disable-block' &&
    effect.kind !== 'trash-to-hand' &&
    effect.kind !== 'trash-to-deck' &&
    effect.kind !== 'flip-to-support' &&
    effect.kind !== 'hand-to-battle' &&
    effect.kind !== 'opponent-trash-to-break' &&
    effect.kind !== 'opponent-battle-to-trash' &&
    'target' in effect &&
    effect.target &&
    targetIds.length < effect.target.min
  ) {
    return false
  }
  return true
}

const resolveAiSkill = (
  state: GameState,
  playerId: PlayerId,
  source: CookieInBattle,
  trigger: 'activate' | 'on-play',
  shuffleSeed?: number,
): AiDecision | null => {
  const baseSkill = source.card.skill
  const replacement = trigger === 'on-play'
    ? getActiveOnPlayReplacement(state, playerId)
    : undefined
  const skill = replacement
    ? baseSkill
      ? {
          ...baseSkill,
          cost: replacement.cost,
          restSource: false,
          effects: replacement.effects,
        }
      : undefined
    : baseSkill
      ? { ...baseSkill, cost: getCookieSkillCost(baseSkill, trigger), effects: getCookieSkillEffects(baseSkill, trigger) }
      : undefined
  if (
    !baseSkill ||
    (baseSkill.trigger !== trigger &&
      !(trigger === 'on-play' && Boolean(baseSkill.onPlayEffects?.length))) ||
    !skill ||
    !canActivateCookieSkill(
      state,
      playerId,
      source.card.instanceId,
      trigger,
    )
  ) {
    return null
  }

  const player = state.players[playerId]
  const universal = createUniversalPendingStrategy(
    state,
    playerId,
    aiTurnStrategy.currentLevel,
    aiTurnStrategy.knowledgeState,
  )
  const orderedSupportCards = universal?.enabled
    ? universal.orderPaymentIds(
        player.supportArea.map((support) => support.card.instanceId),
      ).map((instanceId) =>
        player.supportArea.find(
          (support) => support.card.instanceId === instanceId,
        )!,
      )
    : player.supportArea
  const paymentIds = selectEnergyPayment(
    skill.cost.energy ?? skill.cost,
    orderedSupportCards,
  )
  if (!paymentIds) return null

  // cycle-hp（BS4-030）：整個效果依賴「我方其他黃色餅乾」，沒有合法目標時
  // 發動只會白付代價，直接視為不可發動（與 UI 的發動權詢問門檻一致）。
  if (
    skill.effects.some(
      (effect) =>
        effect.kind === 'cycle-hp' &&
        getEffectTargetCandidates(state, {
          sourcePlayerId: playerId,
          sourceInstanceId: source.card.instanceId,
        }, effect.target).length === 0,
    )
  ) {
    return null
  }

  const remainingSupportsAfterPayment = player.supportArea.filter(
    (support) => !paymentIds.includes(support.card.instanceId),
  )
  const supportToTrashCandidateIds = remainingSupportsAfterPayment
    .filter(
      (support) =>
        skill.cost.supportToTrashKeyword === undefined ||
        support.card.keywords?.includes(skill.cost.supportToTrashKeyword),
    )
    .map((support) => support.card.instanceId)
  const costSupportToTrashIds = skill.cost.supportToTrash
    ? universal?.enabled
      ? universal.orderCostIds(
          supportToTrashCandidateIds,
          skill.cost.supportToTrash,
        )
      : supportToTrashCandidateIds.slice(0, skill.cost.supportToTrash)
    : []

  if (
    skill.cost.supportToTrash &&
    costSupportToTrashIds.length < skill.cost.supportToTrash
  ) {
    return null
  }

  const costSupportToTrashSet = new Set(costSupportToTrashIds)
  const supportToHandCandidateIds = remainingSupportsAfterPayment
    .filter(
      (support) =>
        !costSupportToTrashSet.has(support.card.instanceId) &&
        isSupportToHandCostCandidate(skill.cost, support),
    )
    .map((support) => support.card.instanceId)
  const costSupportToHandIds = skill.cost.supportToHand
    ? universal?.enabled
      ? universal.orderCostIds(
          supportToHandCandidateIds,
          skill.cost.supportToHand,
        )
      : supportToHandCandidateIds.slice(0, skill.cost.supportToHand)
    : []

  if (
    skill.cost.supportToHand &&
    costSupportToHandIds.length < skill.cost.supportToHand
  ) {
    return null
  }

  const pendingAbility = state.pendingAbilityEffect
  const lockedRevealedIds = trigger === 'on-play' && pendingAbility?.playerId === playerId &&
    pendingAbility.sourceInstanceId === state.costRecord?.revealedHandSourceInstanceId &&
    pendingAbility.effects.slice(pendingAbility.effectIndex).some(effect =>
      effect.kind === 'hand-to-break' && effect.revealedCardOnly)
    ? new Set(state.costRecord?.revealedHandCardInstanceIds ?? [])
    : new Set<string>()
  const rawDiscardHandCandidates = skill.cost.discardAllHand
    ? getDiscardAllHandCostCandidates(
        skill.cost,
        player.hand,
        source.card.instanceId,
      )
    : getDiscardHandCostCandidates(skill.cost, player.hand, source.card.instanceId)
  if (skill.cost.discardAllHand && rawDiscardHandCandidates.some(card => lockedRevealedIds.has(card.instanceId))) return null
  const discardHandCandidates = rawDiscardHandCandidates.filter(card => !lockedRevealedIds.has(card.instanceId))
  const discardHandCost = skill.cost.discardHand ?? 0
  const discardHandIds = skill.cost.discardAllHand
    ? discardHandCandidates.map((card) => card.instanceId)
    : discardHandCost > 0
      ? universal?.enabled
        ? universal.orderCostIds(
            discardHandCandidates.map((card) => card.instanceId),
            discardHandCost,
          )
        : discardHandCandidates
            .slice(0, discardHandCost)
            .map((card) => card.instanceId)
      : []

  if (
    (skill.cost.discardAllHand && discardHandCandidates.length === 0) ||
    (discardHandCost > 0 && discardHandIds.length < discardHandCost)
  ) {
    return null
  }

  const activationRequirement = trigger === 'activate'
    ? getCookieActivateDiscardRequirement(state, playerId, source.card.instanceId)
    : undefined
  const activationRestrictionDiscardIds = activationRequirement
    ? (universal?.enabled
        ? universal.orderCostIds(
            player.hand
              .filter((card) => !discardHandIds.includes(card.instanceId))
              .map((card) => card.instanceId),
            activationRequirement.count,
          ).slice(0, activationRequirement.count)
        : player.hand
            .filter((card) => !discardHandIds.includes(card.instanceId))
            .slice(0, activationRequirement.count)
            .map((card) => card.instanceId))
    : []
  if (
    activationRequirement &&
    activationRestrictionDiscardIds.length < activationRequirement.count
  ) {
    return null
  }

  const hpToTrashTargetIds = chooseAiHpToTrashIds(skill.cost, player.battleArea, source.card.instanceId, universal)
  if (!hpToTrashTargetIds) return null

  const trashBattleCookieCandidateIds = skill.cost.trashBattleCookie
    ? getTrashBattleCookieCostCandidates(
        skill.cost,
        player.battleArea,
        source.card.instanceId,
      )
        .sort((left, right) => left.hpCards.length - right.hpCards.length)
        .map((cookie) => cookie.card.instanceId)
    : []
  const trashBattleCookieIds = skill.cost.trashBattleCookie
    ? universal?.enabled
      ? universal.orderCostIds(
          trashBattleCookieCandidateIds,
          skill.cost.trashBattleCookie.count,
        )
      : trashBattleCookieCandidateIds.slice(0, skill.cost.trashBattleCookie.count)
    : []

  if (
    skill.cost.trashBattleCookie &&
    trashBattleCookieIds.length < skill.cost.trashBattleCookie.count
  ) {
    return null
  }

  const positionCostCandidates = getBattleCookiePositionCostCandidates(skill.cost, player.battleArea, source.card.instanceId).map(cookie => cookie.card.instanceId)
  const positionCostTargetIds = skill.cost.battleCookiePosition
    ? universal?.enabled
      ? universal.orderCostIds(positionCostCandidates, skill.cost.battleCookiePosition.count)
      : positionCostCandidates.slice(0, skill.cost.battleCookiePosition.count)
    : []
  if (positionCostTargetIds.length < (skill.cost.battleCookiePosition?.count ?? 0)) return null

  const battleToHandCandidateIds = skill.cost.battleCookieToHand
    ? getBattleCookieToHandCostCandidates(
        skill.cost,
        player.battleArea,
        source.card.instanceId,
      ).map((cookie) => cookie.card.instanceId)
    : []
  const battleToHandIds = skill.cost.battleCookieToHand
    ? universal?.enabled
      ? universal.orderCostIds(
          battleToHandCandidateIds,
          skill.cost.battleCookieToHand.count,
        )
      : battleToHandCandidateIds.slice(0, skill.cost.battleCookieToHand.count)
    : []

  if (
    skill.cost.battleCookieToHand &&
    battleToHandIds.length < skill.cost.battleCookieToHand.count
  ) {
    return null
  }

  if (costSupportToTrashIds.length > 0) {
    const remainingSupportAfterSkillCost = player.supportArea.filter(
      (support) =>
        !paymentIds.includes(support.card.instanceId) &&
        !costSupportToTrashIds.includes(support.card.instanceId),
    )
    const canStillAttackAfterSkill = player.battleArea.some((cookie) => {
      const attackCost = getAttackEnergyCostForState(state, cookie.card.instanceId)
      return selectEnergyPayment(attackCost, remainingSupportAfterSkillCost)
    })
    if (!canStillAttackAfterSkill) {
      return null
    }
  }

  const trashCookieToBreakAreaIds = getTrashCookieToBreakAreaCostCandidates(skill.cost, player.discardPile)
    .slice(0, skill.cost.trashCookieToBreakArea?.count ?? 0).map((card) => card.instanceId)
  if (trashCookieToBreakAreaIds.length < (skill.cost.trashCookieToBreakArea?.count ?? 0)) return null
  const handToBreakAreaIds = chooseAiHandToBreakCostIds(state, playerId, skill.cost, source.card.instanceId, discardHandIds, trashCookieToBreakAreaIds)
  if (!handToBreakAreaIds) return null

  const trashToDeckBottomCandidateIds = skill.cost.trashToDeckBottom
    ? getTrashToDeckBottomCostCandidates(skill.cost, player.discardPile)
        .map((card) => card.instanceId)
    : []
  const trashToDeckBottomIds = skill.cost.trashToDeckBottom
    ? universal?.enabled
      ? universal.orderCostIds(
          trashToDeckBottomCandidateIds,
          skill.cost.trashToDeckBottom.count,
        )
      : trashToDeckBottomCandidateIds.slice(0, skill.cost.trashToDeckBottom.count)
    : []
  if (
    skill.cost.trashToDeckBottom &&
    trashToDeckBottomIds.length < skill.cost.trashToDeckBottom.count
  ) {
    return null
  }

  const trashToDeckCandidateIds = skill.cost.trashToDeck
    ? getTrashToDeckCostCandidates(skill.cost, player.discardPile)
        .map((card) => card.instanceId)
    : []
  const trashToDeckIds = skill.cost.trashToDeck
    ? universal?.enabled
      ? universal.orderCostIds(
          trashToDeckCandidateIds,
          skill.cost.trashToDeck.count,
        )
      : trashToDeckCandidateIds.slice(0, skill.cost.trashToDeck.count)
    : []
  if (
    skill.cost.trashToDeck &&
    trashToDeckIds.length < skill.cost.trashToDeck.count
  ) {
    return null
  }

  const context = {
    sourcePlayerId: playerId,
    sourceInstanceId: source.card.instanceId,
  }
  const effects = skill.effects.filter((effect) =>
    isEffectConditionMet(state, context, effect),
  )
  if (effects.length === 0) return null

  // BS3-019 / BS6-039 uses a special two-step effect. The command layer must
  // keep the selected break-cookie level between its mandatory first choice
  // and optional second choice, so it cannot be simulated as an ordinary
  // executeCardEffect call.
  const requiresPendingResolution = effects.some(
    (effect) => effect.kind === 'opponent-break-to-trash-then-battle-to-break',
  )

  if (requiresPendingResolution) {
    return {
      state: applyGameCommand(state, {
        kind: 'begin-activate-skill',
        playerId,
        sourceInstanceId: source.card.instanceId,
        trigger,
        paymentIds,
        costSupportToTrashIds,
        supportToHandIds: costSupportToHandIds,
        discardHandIds,
        hpToTrashTargetIds,
        trashBattleCookieIds,
        battleToHandIds,
        ...(skill.cost.battleCookiePosition ? { positionCostTargetIds } : {}),
        trashToDeckBottomIds,
        trashToDeckIds,
        trashCookieToBreakAreaIds,
        handToBreakAreaIds,
      }),
      action: 'activate-skill',
      description: `${state.players[playerId].name}發動${source.card.name}的技能。`,
    }
  }

  const effectShuffleSeed = shuffleSeed ?? state.turnNumber
  const effectShuffle = createSeededShuffle(effectShuffleSeed)
  const activated = replacement
    ? activateOnPlayReplacement(state, playerId, source.card.instanceId, paymentIds)
    : activateCookieSkill(
    state,
    playerId,
    source.card.instanceId,
    trigger,
    paymentIds,
    costSupportToTrashIds,
    discardHandIds,
    trashBattleCookieIds,
    trashToDeckBottomIds,
    trashToDeckIds,
    effectShuffle,
    hpToTrashTargetIds,
    costSupportToHandIds,
    battleToHandIds,
    trashCookieToBreakAreaIds,
    handToBreakAreaIds,
    effects[0]?.kind === 'damage' && effects[0].selectionAsCost
      ? universalChooseEffectTargets(state, context, effects[0]) : [],
    activationRestrictionDiscardIds,
    positionCostTargetIds,
  )
  const sim = simulateAbilityEffects(
    activated,
    context,
    skill.effects,
    universalChooseEffectTargets,
    isSkillEffectTargetCountSufficient,
    { sourceInstanceId: source.card.instanceId, paymentIds },
    effectShuffle,
    universalChooseEffectMode,
  )
  if (sim.aborted) return null

  const onlySupportDeployment = skill.effects.length === 1 &&
    skill.effects[0].kind === 'support-to-battle' &&
    !skill.effects[0].thenEffects?.length
  const hasNoActivationCost = [
    paymentIds,
    costSupportToTrashIds,
    costSupportToHandIds,
    discardHandIds,
    activationRestrictionDiscardIds,
    hpToTrashTargetIds,
    trashBattleCookieIds,
    positionCostTargetIds,
    battleToHandIds,
    trashCookieToBreakAreaIds,
    handToBreakAreaIds,
    trashToDeckBottomIds,
    trashToDeckIds,
  ].every((ids) => ids.length === 0) &&
    Object.entries(skill.cost).every(([field, value]) =>
      field === 'energy' || value === undefined || value === 0 || value === false,
    )
  const emptySupportDeployment = sim.effectSelections.length === 1 &&
    sim.effectSelections[0].effect.kind === 'support-to-battle' &&
    sim.effectSelections[0].targetIds.length === 0
  // BS7-055 may legally choose zero Cookies. Preserve its Once for a later
  // support entry instead of offering a free activation with no effect.
  // Check the complete printed effect list and cost, since independent Then
  // effects or moving cards as a cost can still make a zero-target play useful.
  if (
    trigger === 'activate' && skill.oncePerTurn && !skill.restSource &&
    onlySupportDeployment && hasNoActivationCost && emptySupportDeployment
  ) return null

  const simulatedEffects = sim.effectSelections.map((selection) => selection.effect)
  const onlyTemporarySourceAttackBonuses = simulatedEffects.length > 0 &&
    simulatedEffects.every((effect) =>
      effect.kind === 'modify-attack' &&
      effect.amount > 0 &&
      effect.duration === 'this-turn' &&
      effect.target.side === 'self' &&
      effect.target.sourceOnly === true &&
      !effect.thenEffects?.length &&
      !effect.thenDrawUpToIfTargetRemainingHp,
    )
  const activatedSource = activated.players[playerId].battleArea.find(
    (cookie) => cookie.card.instanceId === source.card.instanceId,
  )
  if (onlyTemporarySourceAttackBonuses) {
    // A source-only attack bonus expires this turn; require a legal attack by
    // that same Cookie after paying the skill cost before spending a hand card.
    const attackCheckState = trigger === 'on-play' &&
      activated.pendingOnPlay?.playerId === playerId &&
      activated.pendingOnPlay.sourceInstanceId === source.card.instanceId
      ? { ...activated, pendingOnPlay: null }
      : activated
    const sourceBonusIsSelected = sim.effectSelections.some((selection) =>
      selection.targetIds.includes(source.card.instanceId),
    )
    const canUseSourceBonusThisTurn =
      activatedSource !== undefined &&
      sourceBonusIsSelected &&
      getLegalTurnCommands(attackCheckState, playerId).some(
        (command) =>
          command.kind === 'attack' &&
          command.attackerInstanceId === source.card.instanceId,
      )
    if (!canUseSourceBonusThisTurn) return null
  }

  return {
    state: applyGameCommand(
      state,
      {
        kind: 'activate-skill',
        playerId,
        sourceInstanceId: source.card.instanceId,
        trigger,
        paymentIds,
        costSupportToTrashIds,
        supportToHandIds: costSupportToHandIds,
        discardHandIds,
        hpToTrashTargetIds,
        trashBattleCookieIds,
        battleToHandIds,
        ...(skill.cost.battleCookiePosition ? { positionCostTargetIds } : {}),
        trashToDeckBottomIds,
        trashToDeckIds,
        effectTargets: sim.effectTargets,
        trashCookieToBreakAreaIds,
        handToBreakAreaIds,
        chooseOneModes: sim.chooseOneModes,
      },
      { shuffleSeed: effectShuffleSeed },
    ),
    action: 'activate-skill',
    description: `${state.players[playerId].name}發動${source.card.name}的技能。`,
    effectSelections: sim.effectSelections,
  }
}

const isSkillEffectTargetCountSufficient = (
  effect: CardEffect,
  targetIds: string[],
): boolean => {
  if (effect.kind === 'break-to-hand-by-level-sum' && effect.cardCount !== undefined) {
    return targetIds.length === effect.cardCount
  }
  if (
    effect.kind === 'hand-to-break' ||
    effect.kind === 'break-to-hand' ||
    effect.kind === 'hand-to-support' ||
    effect.kind === 'hand-to-hp' ||
    effect.kind === 'rest-support' ||
    effect.kind === 'support-to-hp' ||
    (effect.kind === 'set-active' && effect.selectable)
  ) {
    return targetIds.length >= (getEffectSelectionLimits(effect)?.min ?? 0)
  }
  if (effect.kind === 'gain-hp' && effect.target && !effect.target.sourceOnly) {
    return targetIds.length >= effect.target.min
  }
  if (effect.kind === 'opponent-battle-to-trash') {
    return true
  }
  if (isEffectUntargeted(effect)) {
    return true
  }
  if (
    (effect.kind === 'support-to-trash' ||
      effect.kind === 'support-to-hand' ||
      effect.kind === 'trash-to-battle' ||
      effect.kind === 'trash-to-support' ||
      effect.kind === 'trash-to-break') &&
    targetIds.length <
      (effect.kind === 'trash-to-battle' && effect.optional
        ? 0
        : effect.amount)
  ) {
    return false
  }
  if (
    effect.kind !== 'break-to-trash' &&
    effect.kind !== 'support-to-trash' &&
    effect.kind !== 'support-to-hand' &&
    effect.kind !== 'trash-to-battle' &&
    effect.kind !== 'trash-to-support' &&
    effect.kind !== 'trash-to-break' &&
    effect.kind !== 'inspect-deck' &&
    effect.kind !== 'optional-cost-attack' &&
    effect.kind !== 'field-to-trash' &&
    effect.kind !== 'disable-block' &&
    effect.kind !== 'trash-to-hand' &&
    effect.kind !== 'trash-to-deck' &&
    effect.kind !== 'flip-to-support' &&
    effect.kind !== 'hand-to-battle' &&
    effect.kind !== 'opponent-trash-to-break' &&
    'target' in effect &&
    effect.target &&
    targetIds.length < effect.target.min
  ) {
    return false
  }
  return true
}

const createUniversalPendingStrategy = (
  state: GameState,
  playerId: PlayerId,
  level: AiLevel | undefined,
  knowledgeState: KnowledgeState | undefined,
) => {
  if (level !== 3 && level !== 4 && level !== 5) return null

  const view = createPlayerView(state, playerId)
  const synchronizedKnowledge = knowledgeState?.observerId === playerId
    ? synchronizeKnowledgeWithPlayerView(knowledgeState, view)
    : createKnowledgeStateFromPlayerView(view)
  return createPendingSelectionStrategy(view, synchronizedKnowledge, level)
}

/**
 * Lv.3／Lv.4 的直接技能／物品模擬也必須使用和 pending 相同的候選排序器。
 * 這裡只把「單一候選集合、單一數量限制」的效果交給通用策略；多區域／多階段
 * 效果仍交回既有 effect-specific fallback，避免把一組 instance id 套到不同
 * selector 而製造非法 command。最終合法性仍由 `applyGameCommand` 驗證。
 */
const universalChooseEffectTargets = (
  state: GameState,
  context: EffectContext,
  effect: CardEffect,
): string[] => {
  const universal = createUniversalPendingStrategy(
    state,
    context.sourcePlayerId,
    aiTurnStrategy.currentLevel,
    aiTurnStrategy.knowledgeState,
  )
  if (!universal?.enabled) {
    return legacyChooseEffectTargets(state, context, effect)
  }

  // These effects have multiple independent target groups or a special
  // command-level continuation. Keep their existing legal fallback until the
  // command contract can carry one target list per group.
  if (
    effect.kind === 'rest-support-and-damage' ||
    (effect.kind === 'support-to-hp' && effect.selectTarget) ||
    effect.kind === 'field-to-trash' ||
    effect.kind === 'field-to-deck-bottom' ||
    effect.kind === 'split-damage' ||
    effect.kind === 'opponent-break-to-trash-then-battle-to-break' ||
    effect.kind === 'break-to-hand-by-level-sum'
  ) {
    return legacyChooseEffectTargets(state, context, effect)
  }

  if (!requiresEffectCardSelection(effect)) {
    return legacyChooseEffectTargets(state, context, effect)
  }

  const limits = getEffectSelectionLimits(effect)
  if (!limits) return legacyChooseEffectTargets(state, context, effect)

  const candidateIds = getEffectSelectionCandidates(state, context, effect)
    .map((card) => card.instanceId)
  const max = Math.min(limits.max, candidateIds.length)
  const selected = universal.selectEffectTargetIds(effect, candidateIds, max,
    getPublicEffectDamageByTarget(state, context.sourcePlayerId, context, effect, candidateIds))
  if (effect.kind === 'break-to-trash' && (aiTurnStrategy.currentLevel ?? 2) >= 3 && preservesPublicWinningAttack(state, context, effect, selected)) return []
  return selected.length >= limits.min
    ? selected
    : legacyChooseEffectTargets(state, context, effect)
}

const universalChooseEffectMode = (
  state: GameState,
  context: EffectContext,
  effect: Extract<CardEffect, { kind: 'choose-one' }>,
): number => {
  const universal = createUniversalPendingStrategy(
    state,
    context.sourcePlayerId,
    aiTurnStrategy.currentLevel,
    aiTurnStrategy.knowledgeState,
  )
  return chooseAiEffectMode(
    state,
    context,
    effect,
    universal?.enabled
      ? universal.preferredModeIndices(effect, context.sourceInstanceId)
      : [],
  )
}

const chooseReplacement = (state: GameState, playerId: PlayerId, level?: AiLevel) => {
  const candidates = getReplacementCandidates(state, playerId)
  if (candidates.length === 0) return undefined

  const pendingStrategy = createUniversalPendingStrategy(
    state,
    playerId,
    level,
    aiTurnStrategy.knowledgeState,
  )
  if (pendingStrategy?.enabled) {
    const selectedId = pendingStrategy.chooseReplacementId(
      candidates.map((candidate) => candidate.instanceId),
    )
    return candidates.find((candidate) => candidate.instanceId === selectedId)
  }

  const profile = getMatchupProfile(state, playerId)
  const breakPressure = evaluateBreakPressure(
    state.players[playerId].breakArea,
  )

  const useR6b = level !== undefined && isRuleEnabled(level, 'R6b')

  if (useR6b) {
    const opponentId = playerId === 'player-one' ? 'player-two' : 'player-one'
    const myBreakLevel = sumBreakLevel(state.players[playerId].breakArea)
    const oppBreakLevel = sumBreakLevel(state.players[opponentId].breakArea)
    const myBattleAreaCount = state.players[playerId].battleArea.length
    const myTotalBattleHp = state.players[playerId].battleArea.reduce(
      (sum, c) => sum + c.hpCards.length, 0,
    )
    const oppTotalBattleHp = state.players[opponentId].battleArea.reduce(
      (sum, c) => sum + c.hpCards.length, 0,
    )

    return candidates
      .filter((c) => c.type === 'cookie')
      .sort((left, right) => {
        const leftScore = scoreReplacementAdvanced(left, profile, breakPressure, {
          myBreakLevel, oppBreakLevel, myBattleAreaCount, myTotalBattleHp, oppTotalBattleHp,
        })
        const rightScore = scoreReplacementAdvanced(right, profile, breakPressure, {
          myBreakLevel, oppBreakLevel, myBattleAreaCount, myTotalBattleHp, oppTotalBattleHp,
        })
        return rightScore - leftScore
      })[0]
  }

  return candidates
    .filter((c) => c.type === 'cookie')
    .sort((left, right) => {
      const leftScore = scoreReplacement(left, profile, breakPressure)
      const rightScore = scoreReplacement(right, profile, breakPressure)
      return rightScore - leftScore
    })[0]
}

const chooseRefresh = (
  state: GameState,
  playerId: PlayerId,
  level?: AiLevel,
) => {
  const candidates = getRefreshCandidates(state, playerId)
  if (candidates.length === 0) return undefined

  const pendingStrategy = createUniversalPendingStrategy(
    state,
    playerId,
    level,
    aiTurnStrategy.knowledgeState,
  )
  if (pendingStrategy?.enabled) {
    const selectedId = pendingStrategy.chooseRefreshId(
      candidates.map((candidate) => candidate.instanceId),
    )
    return candidates.find((candidate) => candidate.instanceId === selectedId)
  }

  return candidates[0]
}

const chooseAttackTarget = (
  state: GameState,
  playerId: PlayerId,
) => {
  const opponentId =
    playerId === 'player-one' ? 'player-two' : 'player-one'
  const forcedTargetId = getForcedAttackTargetId(state, playerId)
  if (forcedTargetId) {
    return state.players[opponentId].battleArea.find(
      (cookie) => cookie.card.instanceId === forcedTargetId,
    )
  }
  const profile = getMatchupProfile(state, playerId)

  return [...state.players[opponentId].battleArea].sort((left, right) => {
    const leftScore = scoreAttackTarget(left, profile, state, playerId)
    const rightScore = scoreAttackTarget(right, profile, state, playerId)
    return rightScore - leftScore
  })[0]
}

const aiTurnStrategy: AiTurnStrategy = {
  chooseEffectTargets: universalChooseEffectTargets,
  chooseEffectMode: universalChooseEffectMode,
  chooseStageCostIds: (state, playerId, cost, sourceInstanceId) =>
    chooseAiStageCostIds(
      state,
      playerId,
      cost,
      sourceInstanceId,
      createUniversalPendingStrategy(
        state,
        playerId,
        aiTurnStrategy.currentLevel,
        aiTurnStrategy.knowledgeState,
      ) ?? undefined,
    ),
  resolveCardAbility: (state, playerId, card) =>
    resolveAiCardAbility(state, playerId, card, aiTurnStrategy.shuffleSeed),
  resolveSkill: (state, playerId, source, trigger) =>
    resolveAiSkill(state, playerId, source, trigger, aiTurnStrategy.shuffleSeed),
  chooseReplacement,
  chooseRefresh,
  chooseAttackTarget,
}

const createStepRandom = (
  seed: number,
  state: GameState,
): (() => number) => {
  const entropy =
    (state.turnNumber * 97) ^
    (state.players['player-one'].hand.length * 13) ^
    (state.players['player-two'].hand.length * 31) ^
    (state.players['player-one'].deck.length * 7) ^
    (state.players['player-two'].deck.length * 3)
  return createSeededRandom((seed ^ entropy) >>> 0)
}

const createStepShuffleSeed = (
  seed: number,
  state: GameState,
  playerId: PlayerId,
): number => {
  const entropy =
    (state.turnNumber * 97) ^
    (state.players['player-one'].hand.length * 13) ^
    (state.players['player-two'].hand.length * 31) ^
    (state.players['player-one'].deck.length * 7) ^
    (state.players['player-two'].deck.length * 3) ^
    (playerId === 'player-one' ? 0x13579bdf : 0x2468ace0)
  return (seed ^ entropy) >>> 0
}

const pendingSelectionForState = (
  state: GameState,
  playerId: PlayerId,
  decision: AiDecision,
): { kind: PendingSelectionKind; sourceInstanceId?: string } | null => {
  if (state.pendingRefresh?.playerId === playerId) return { kind: 'refresh' }
  if (state.pendingReplacement?.tasks[0]?.playerId === playerId) {
    return { kind: 'replacement' }
  }
  if (state.pendingExtraDeckAttack) {
    return {
      kind: 'extra-deck-attack',
      sourceInstanceId: state.pendingExtraDeckAttack.sourceInstanceId,
    }
  }
  if (state.pendingBattle) {
    if (state.pendingBattle.stage === 'flip') {
      return {
        kind: 'flip',
        sourceInstanceId: state.pendingBattle.revealedHpCard?.instanceId,
      }
    }
    if (state.pendingBattle.stage === 'trap') {
      return {
        kind: decision.action === 'play-blocker'
          ? 'blocker'
          : decision.action === 'play-attack-response'
            ? 'attack-response'
            : 'trap',
        // 防守卡已由 battle handler 放在 revealedCard；沒有實際出牌時才退回
        // 攻擊者，讓 telemetry 的能力／unsupported 統計對應真正決策來源。
        sourceInstanceId: decision.revealedCard?.instanceId ??
          state.pendingBattle.attackerInstanceId,
      }
    }
    if (state.pendingBattle.stage === 'attack-effect') {
      return {
        kind: 'effect-target',
        sourceInstanceId: state.pendingBattle.attackerInstanceId,
      }
    }
  }
  const pendingAbility = state.pendingAbilityEffect
  if (pendingAbility?.playerId === playerId) {
    return {
      kind: pendingAbility.effects[pendingAbility.effectIndex]?.kind === 'choose-one'
        ? 'choose-one'
        : 'effect-target',
      sourceInstanceId: pendingAbility.sourceInstanceId,
    }
  }
  if (state.pendingOptionalCostAttack?.playerId === playerId) {
    return {
      kind: 'payment',
      sourceInstanceId: state.pendingOptionalCostAttack.sourceInstanceId,
    }
  }
  if (state.pendingOpponentHandDiscard?.playerId === playerId) {
    return {
      kind: 'discard',
      sourceInstanceId: state.pendingOpponentHandDiscard.sourceInstanceId,
    }
  }
  if (state.pendingEffectOrder?.playerId === playerId) {
    return {
      kind: 'effect-order',
      sourceInstanceId: state.pendingEffectOrder.items[0]?.sourceInstanceId,
    }
  }
  return null
}

const baselineRootCommand = (
  state: GameState,
  baselineDecision: AiDecision,
  playerId: PlayerId,
): PlayerActionCommand | undefined => {
  const previousLogLength = state.commandLog?.length ?? 0
  const entries = baselineDecision.state.commandLog?.slice(previousLogLength) ?? []
  if (entries.length !== 1) return undefined
  const payload = entries[0]?.payload
  if (!payload || payload.playerId !== playerId || typeof payload.kind !== 'string') return undefined
  if (payload.kind === 'declare-attack') {
    if (
      typeof payload.attackerInstanceId !== 'string' ||
      typeof payload.targetInstanceId !== 'string' ||
      !Array.isArray(payload.supportPaymentIds) ||
      !payload.supportPaymentIds.every((id): id is string => typeof id === 'string')
    ) return undefined
    return {
      kind: 'attack',
      playerId,
      attackerInstanceId: payload.attackerInstanceId,
      targetInstanceId: payload.targetInstanceId,
      supportPaymentIds: payload.supportPaymentIds,
    }
  }
  return payload as unknown as PlayerActionCommand
}

const PPO_REFINABLE_COMMAND_KINDS = new Set<PlayerActionCommand['kind']>([
  'place-support',
  'deploy-cookie',
  'play-extra-deck-cookie',
])

/** PPO refines same-kind support/deployment choices after Lv.5 picks the family. */
const handleAiPpoRefinementStep = (
  state: GameState,
  playerId: PlayerId,
  options: AiStepOptions,
  baselineDecision: AiDecision,
): AiDecision | null => {
  const model = options.ppoModel
  if (!model || state.status !== 'playing' || state.activePlayerId !== playerId ||
      (state.phase !== 'support' && state.phase !== 'main')) {
    return null
  }
  if (options.ppoPreserveOpeningSupport && state.phase === 'support' && state.turnNumber <= 2) {
    return null
  }
  const baselineCommand = baselineRootCommand(state, baselineDecision, playerId)
  if (!baselineCommand || !PPO_REFINABLE_COMMAND_KINDS.has(baselineCommand.kind) ||
      (state.phase === 'support' && baselineCommand.kind !== 'place-support') ||
      (state.phase === 'main' && baselineCommand.kind === 'place-support')) {
    return null
  }
  const legalCommands = getLegalTurnCommands(state, playerId)
  const candidateCommands = legalCommands.filter((command) =>
    command.kind === baselineCommand.kind,
  )
  const baselineKey = JSON.stringify(baselineCommand)
  const preferredCommand = candidateCommands.find(command => JSON.stringify(command) === baselineKey)
  if (!preferredCommand) return null
  try {
    validateBraversePpoModel(model)
    const selection = chooseBraversePpoCommand(
      state,
      playerId,
      candidateCommands,
      model,
      options.seed ?? 1,
      options.recordPpoTrace ?? false,
      {
        preferredCommand,
        minimumAlternativeProbabilityRatio: 1.1,
      },
    )
    if (!selection) return null
    if (selection.command === preferredCommand) {
      if (!options.recordPpoTrace) return baselineDecision
      return {
        ...baselineDecision,
        reason: { level: 5, ...baselineDecision.reason, ppoTrace: selection.transition },
      }
    }
    const nextState = applyGameCommand(state, selection.command, { shuffleSeed: aiTurnStrategy.shuffleSeed })
    if (nextState === state) return null
    return {
      state: nextState,
      action: commandActionTypes[selection.command.kind],
      description: describeCommand(state, playerId, selection.command),
      reason: {
        ...scoreAppliedSearchCommand(state, nextState, selection.command, aiTurnStrategy),
        ...(options.recordPpoTrace ? { ppoTrace: selection.transition } : {}),
      },
    }
  } catch {
    // An incompatible or malformed candidate checkpoint leaves Lv.5 in control.
    return null
  }
}

const resolveTrainedValueModel = (options: AiStepOptions) => {
  if (options.valueModel === null) return undefined
  if (options.valueModel !== undefined) {
    return options.valueModel.updates > 0 ? options.valueModel : undefined
  }
  if (options.ppoModel !== undefined && options.ppoModel.updates > 0) {
    return options.ppoModel
  }
  return undefined
}

const handleAiAdvancedSearchStep = (
  state: GameState,
  playerId: PlayerId,
  options: AiStepOptions,
  preferredRootCommand?: PlayerActionCommand,
  preferredRootCommandKind?: string,
): { decision: AiDecision | null; trace: NonNullable<AiDecision['reason']>['advancedSearchTrace'] } | null => {
  const searchOptions = options.advancedSearch
  if (!searchOptions) return null
  const selection = chooseBraverseSearchCommand(state, playerId, {
    algorithm: searchOptions.algorithm,
    seed: options.seed ?? 1,
    iterations: searchOptions.iterations ?? 48,
    maxPlies: searchOptions.maxPlies ?? 16,
    timeBudgetMs: searchOptions.timeBudgetMs ?? 24,
    maxNodesPerTraversal: searchOptions.maxNodesPerTraversal ?? 512,
    restrictRootCommandKind: searchOptions.restrictRootCommandKind,
    pairedRootConfirmation: searchOptions.pairedRootConfirmation,
    openingAttackReadiness: searchOptions.openingAttackReadiness,
    usePublicOpponentPrior: searchOptions.usePublicOpponentPrior,
    knowledgeState: aiTurnStrategy.knowledgeState,
    preferredRootCommand,
    preferredRootCommandKind,
    regretStore: options.mccfrRegretStore,
    valueModel: resolveTrainedValueModel(options),
    valueModels: options.valueModel === null ? undefined : options.valueModels,
    now: options.searchNow,
  })
  if (selection.trace.reason === 'baseline-feature-selected' && selection.command) {
    return { decision: null, trace: selection.trace }
  }
  if (!selection.command) return { decision: null, trace: selection.trace }
  try {
    // Search ranks `attack` from the AI legal-action mask, but the selected
    // move must enter the same trap / blocker response window as Lv.5.
    const commandToApply: PlayerActionCommand = selection.command.kind === 'attack'
      ? { ...selection.command, kind: 'declare-attack' }
      : selection.command
    const nextState = applyGameCommand(state, commandToApply, { shuffleSeed: aiTurnStrategy.shuffleSeed })
    if (nextState === state) {
      return {
        decision: null,
        trace: { ...selection.trace, selected: false, reason: 'illegal-action' },
      }
    }
    return {
      decision: {
        state: nextState,
        action: commandActionTypes[selection.command.kind],
        description: describeCommand(state, playerId, selection.command),
        reason: {
          ...scoreAppliedSearchCommand(state, nextState, selection.command, aiTurnStrategy),
          advancedSearchTrace: selection.trace,
        },
      },
      trace: selection.trace,
    }
  } catch {
    return {
      decision: null,
      trace: { ...selection.trace, selected: false, reason: 'illegal-action' },
    }
  }
}

const DEFAULT_LV5_MCTS_MINIMAX_OPTIONS: NonNullable<AiStepOptions['advancedSearch']> = {
  algorithm: 'ismcts',
  iterations: 48,
  maxPlies: 16,
  timeBudgetMs: 24,
  maxNodesPerTraversal: 512,
  restrictRootCommandKind: true,
  pairedRootConfirmation: true,
  openingAttackReadiness: true,
}

const SEARCHABLE_LV5_ACTIONS = new Set([
  'advance-phase',
  'place-support',
  'deploy-cookie',
  'play-stage',
  'attack',
])

const advancedSearchSkipTrace = (algorithm: NonNullable<AiStepOptions['advancedSearch']>['algorithm']) => ({
  algorithm,
  selected: false,
  reason: 'baseline-feature-selected' as const,
  completedIterations: 0,
  informationSetCount: 0,
  stoppedByTimeBudget: false,
  elapsedMs: 0,
})

const chooseLv5TurnDecision = (state: GameState, playerId: PlayerId, options: AiStepOptions): AiDecision => {
  const baseline = handleAiTwoPlyTurnState(state, playerId, aiTurnStrategy)
  const lookahead = chooseLv5TurnLookaheadCommand(
    state,
    playerId,
    baseline.state,
    baseline.action,
    aiTurnStrategy.shuffleSeed ?? (options.seed ?? 1),
    {
      getMaskedAbilityCandidates: (maskedRoot) => {
        const list: Lv5LookaheadAbilityCandidate[] = []
        for (const source of getActivatableSkillSources(maskedRoot.players[playerId])) {
          try {
            const resolved = aiTurnStrategy.resolveSkill(maskedRoot, playerId, source, 'activate')
            if (resolved && resolved.state !== maskedRoot) {
              const sourceId = source.card.instanceId
              list.push({
                action: 'activate-skill',
                description: resolved.description,
                maskedAfterState: resolved.state,
                applyToRealState: () => {
                  const realSource = state.players[playerId].battleArea.find(
                    (c) => c.card.instanceId === sourceId,
                  )
                  return realSource
                    ? aiTurnStrategy.resolveSkill(state, playerId, realSource, 'activate')?.state ?? null
                    : null
                },
              })
            }
          } catch {
            // skip invalid masked skill
          }
        }
        for (const card of maskedRoot.players[playerId].hand) {
          if (card.type !== 'item') continue
          try {
            const resolved = aiTurnStrategy.resolveCardAbility(maskedRoot, playerId, card)
            if (resolved && resolved.state !== maskedRoot) {
              const cardId = card.instanceId
              list.push({
                action: 'play-item',
                description: resolved.description,
                maskedAfterState: resolved.state,
                applyToRealState: () => {
                  const realCard = state.players[playerId].hand.find(
                    (c) => c.instanceId === cardId,
                  )
                  return realCard
                    ? aiTurnStrategy.resolveCardAbility(state, playerId, realCard)?.state ?? null
                    : null
                },
              })
            }
          } catch {
            // skip invalid masked item
          }
        }
        return list
      },
    },
  )
  let refinedBaseline = baseline
  if (lookahead?.ability) {
    try {
      const nextState = lookahead.ability.applyToRealState()
      if (nextState && nextState !== state) {
        refinedBaseline = {
          state: nextState,
          action: lookahead.ability.action,
          description: lookahead.ability.description,
          reason: {
            level: 5,
            chosenCommandKind: lookahead.ability.action,
          },
        }
      }
    } catch {
      // Keep baseline if rule-layer validation rejects lookahead ability.
    }
  } else if (lookahead?.command) {
    try {
      const commandToApply: PlayerActionCommand = lookahead.command.kind === 'attack'
        ? { ...lookahead.command, kind: 'declare-attack' }
        : lookahead.command
      const nextState = applyGameCommand(state, commandToApply, { shuffleSeed: aiTurnStrategy.shuffleSeed })
      if (nextState !== state) {
        refinedBaseline = {
          state: nextState,
          action: commandActionTypes[lookahead.command.kind],
          description: describeCommand(state, playerId, lookahead.command),
          reason: {
            ...scoreAppliedSearchCommand(state, nextState, lookahead.command, aiTurnStrategy),
            level: 5,
          },
        }
      }
    } catch {
      // Keep baseline if rule-layer validation rejects lookahead command.
    }
  }
  const activeAdvancedSearch = options.advancedSearch === undefined ? DEFAULT_LV5_MCTS_MINIMAX_OPTIONS : options.advancedSearch
  const skipDefaultIsmcts = Boolean(lookahead) && options.advancedSearch === undefined
  const result = !skipDefaultIsmcts && activeAdvancedSearch && SEARCHABLE_LV5_ACTIONS.has(refinedBaseline.action) &&
    (activeAdvancedSearch.rootActions?.includes(refinedBaseline.action) ?? true)
    ? handleAiAdvancedSearchStep(state, playerId, { ...options, advancedSearch: activeAdvancedSearch },
      baselineRootCommand(state, refinedBaseline, playerId), refinedBaseline.reason?.chosenCommandKind)
    : null
  const decision: AiDecision = result?.decision ?? (activeAdvancedSearch ? {
    ...refinedBaseline,
    reason: {
      ...refinedBaseline.reason,
      level: 5,
      advancedSearchTrace: result?.trace ?? advancedSearchSkipTrace(activeAdvancedSearch.algorithm),
    },
  } : refinedBaseline)
  return options.ppoModel
    ? handleAiPpoRefinementStep(state, playerId, options, decision) ?? decision
    : decision
}

export const takeAiStep = (
  state: GameState,
  playerId: PlayerId = 'player-two',
  options: AiStepOptions = {},
): AiDecision => {
  const level: AiLevel = options.level ?? 2
  try {
    if (state.status !== 'playing') {
      return {
        state,
        action: 'idle',
        description: '對局已結束。',
      }
    }

    const shuffleSeed = createStepShuffleSeed(options.seed ?? 1, state, playerId)
    aiTurnStrategy.shuffleSeed = shuffleSeed
    aiTurnStrategy.currentLevel = level
    aiTurnStrategy.conservativeDeployment = level === 5
    aiTurnStrategy.tournamentExperienceProfile = level === 5
      ? options.experienceProfile === null
        ? null
        : options.experienceProfile ?? DEFAULT_LV5_TOURNAMENT_EXPERIENCE_PROFILE
      : null
    aiTurnStrategy.attackTempoPenalty = level === 5
      ? options.attackTempoPenalty
      : undefined
    aiTurnStrategy.nextTurnBreakThreat = level === 5 ? options.nextTurnBreakThreat : undefined
    // 外部只能提供以 PlayerView／合法事件建立的 KnowledgeState；同局可
    // 明確傳回上一個 memory，不同對局則由 caller 重置，避免全域串局。
    const providedMemory = options.memory?.observerId === playerId
      ? { ...options.memory, knowledgeState: expireInspectedTopKnowledge(options.memory.knowledgeState, state) }
      : undefined
    aiTurnStrategy.knowledgeState = providedMemory?.knowledgeState ??
      (options.knowledgeState?.observerId === playerId ? expireInspectedTopKnowledge(options.knowledgeState, state) : options.knowledgeState)
    aiTurnStrategy.searchNow = options.searchNow
    aiTurnStrategy.strategyMemory = providedMemory
    aiTurnStrategy.valueModel = resolveTrainedValueModel(options)
    aiTurnStrategy.valueModels =
      options.valueModel === null ? undefined : options.valueModels

    const turnHandler =
      level === 1
        ? (current: GameState, currentPlayerId: PlayerId) =>
            handleAiRandomTurnState(
              current,
              currentPlayerId,
              createStepRandom(options.seed ?? 1, current),
              shuffleSeed,
            )
        : level === 3
          ? (current: GameState, currentPlayerId: PlayerId) => {
              aiTurnStrategy.currentLevel = level
              return handleAiEvaluatedTurnState(current, currentPlayerId, aiTurnStrategy)
            }
          : level === 4 || level === 5
            ? (current: GameState, currentPlayerId: PlayerId) => {
                aiTurnStrategy.currentLevel = level
                return level === 5
                  ? chooseLv5TurnDecision(current, currentPlayerId, options)
                  : handleAiTwoPlyTurnState(current, currentPlayerId, aiTurnStrategy)
              }
            : (current: GameState, currentPlayerId: PlayerId) => {
                aiTurnStrategy.currentLevel = level
                return handleAiTurnState(current, currentPlayerId, aiTurnStrategy)
              }

    const decision =
      dispatchAiStep(state, playerId, [
        (current, currentPlayerId) => handleAiPendingDecision(
          current,
          currentPlayerId,
          { level, knowledgeState: aiTurnStrategy.knowledgeState, shuffleSeed },
        ),
        (s, p) => handleAiPendingBattle(
          s,
          p,
          level,
          aiTurnStrategy.knowledgeState,
          shuffleSeed,
        ),
        turnHandler,
      ]) ?? {
        state,
        action: 'idle' as const,
        description: `${state.players[playerId].name}等待行動。`,
      }

    const levelledDecision: AiDecision = {
      ...decision,
      reason: {
        ...(decision.reason ?? {}),
        level: decision.reason?.level ?? level,
      },
    }
    const attachStrategyMemory = (nextDecision: AiDecision): AiDecision => {
      const initialMemory = providedMemory
        ? providedMemory
        : createAiStrategyMemory(
            playerId,
            aiTurnStrategy.knowledgeState?.observerId === playerId
              ? aiTurnStrategy.knowledgeState
              : createKnowledgeStateFromPlayerView(createPlayerView(state, playerId)),
          )
      const advancedMemory = advanceAiStrategyMemory(
        initialMemory,
        createPlayerView(nextDecision.state, playerId),
        {
          chosenCommandKind:
            nextDecision.reason?.chosenCommandKind ?? nextDecision.action,
          actionScore: nextDecision.reason?.actionScore,
          tacticalPlan: nextDecision.reason?.tacticalPlan,
        },
      )
      const strategyMemory = { ...advancedMemory, knowledgeState: rememberInspectedTop(
        expireInspectedTopKnowledge(advancedMemory.knowledgeState, nextDecision.state), state, nextDecision.state, playerId,
      ) }
      return {
        ...nextDecision,
        reason: {
          ...(nextDecision.reason ?? { level }),
          level: nextDecision.reason?.level ?? level,
          strategyMemory,
        },
      }
    }
    // pending／battle handler 已為實際選擇記錄更精確的種類（例如 FLIP、
    // blocker 或多階段）。只有既有 handler 尚未附帶 telemetry 時，才以
    // 入口狀態補上通用分類，避免覆寫真實決策原因。
    const pendingSelection = level >= 3 && !levelledDecision.reason?.pendingStrategy
      ? pendingSelectionForState(state, playerId, levelledDecision)
      : null
    if (!pendingSelection) return attachStrategyMemory(levelledDecision)

    const view = createPlayerView(state, playerId)
    const knowledgeState = aiTurnStrategy.knowledgeState?.observerId === playerId
      ? synchronizeKnowledgeWithPlayerView(aiTurnStrategy.knowledgeState, view)
      : createKnowledgeStateFromPlayerView(view)
    const selectionStrategy = createPendingSelectionStrategy(
      view,
      knowledgeState,
      level,
    )
    return attachStrategyMemory({
      ...levelledDecision,
      reason: {
        ...levelledDecision.reason,
        level: levelledDecision.reason?.level ?? level,
        pendingStrategy: selectionStrategy.telemetry(
          pendingSelection.kind,
          pendingSelection.sourceInstanceId,
        ),
      },
    })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'AI 執行失敗。'
    return {
      state,
      action: 'error',
      description: message,
      error: message,
    }
  }
}

export const simulateAiMatch = (
  initialState: GameState,
  maxActions = 500,
  options: SimulateAiMatchOptions = {},
): AiMatchResult => {
  let state = initialState
  const logs: string[] = []
  const metrics: AiMatchMetrics = {
    skillActivations: 0,
    refreshes: 0,
    replacements: 0,
  }
  let error: string | null = null
  const strategyMemories: Partial<Record<PlayerId, AiStrategyMemory>> = {}

  for (let actionCount = 0; actionCount < maxActions; actionCount += 1) {
    if (state.status === 'finished') {
      return {
        state,
        actions: actionCount,
        logs,
        metrics,
        stuck: false,
        error,
      }
    }

    const controller = getActingPlayerId(state)
    const playerExperienceProfile = options.experienceProfileByPlayer?.[controller]
    const experienceProfile = playerExperienceProfile === undefined
      ? options.experienceProfile
      : playerExperienceProfile
    const decision = takeAiStep(state, controller, {
      level: options.levels?.[controller] ?? 2,
      seed: options.seed,
      memory: strategyMemories[controller],
      experienceProfile,
      searchNow: options.searchNow,
      valueModel: options.valueModelByPlayer?.[controller],
      valueModels: options.valueModelsByPlayer?.[controller],
      attackTempoPenalty: options.attackTempoPenaltyByPlayer?.[controller],
      nextTurnBreakThreat: options.nextTurnBreakThreatByPlayer?.[controller],
    })
    if (decision.reason?.strategyMemory) {
      strategyMemories[controller] = decision.reason.strategyMemory
    }
    logs.push(
      `#${actionCount + 1} T${state.turnNumber} ${decision.description}`,
    )
    if (decision.action === 'activate-skill') {
      metrics.skillActivations += 1
    } else if (decision.action === 'refresh') {
      metrics.refreshes += 1
    } else if (decision.action === 'replace-cookie') {
      metrics.replacements += 1
    }

    if (decision.action === 'error' || decision.state === state) {
      error =
        decision.error ??
        `AI 未推進狀態：${decision.description}`
      return {
        state,
        actions: actionCount + 1,
        logs: logs.slice(-20),
        metrics,
        stuck: true,
        error,
      }
    }
    state = decision.state
  }

  return {
    state,
    actions: maxActions,
    logs: logs.slice(-20),
    metrics,
    stuck: true,
    error: `超過最大行動數 ${maxActions}。`,
  }
}
