import {
  getCookieEffectiveHp,
  getCookieEffectiveLevel,
  getOpponentId,
} from '../../helpers'
import { getEnergyCostTotal, selectEnergyPayment } from '../../energy'
import { getAttackDiscardRequirement } from '../../battle'
import { getAttackDamageAgainst, isEffectConditionMet } from '../../effects'
import { getLegalTurnCommands } from '../../legal-actions'
import { YELLOW_SAFE_DEFENSE_EXPERIMENT } from '../yellow-safe-defense-experiment'
import { YELLOW_TRAP_CONDITION_EXPERIMENT } from '../yellow-trap-condition-experiment'
import { BLUE_SAFE_DEFENSE_EXPERIMENT } from '../blue-safe-defense-experiment'
import { getDiscardHandCostCandidates } from '../../skills'
import type { PlayerActionCommand } from '../../commands'
import { createPlayerView } from '../../player-view'
import { maskGameStateForViewer } from '../../masked-state'
import type { PlayerView } from '../../player-view'
import type { AbilityCost, EffectContext, GameState, PlayerId, TurnPhase } from '../../types'
import { getBreakAreaLevel } from '../../victory'

export type DefensiveReserveReason =
  | 'none'
  | 'trap-in-hand'
  | 'trap-retention'
  | 'blocker-ready'
  | 'on-play-energy'

export interface DefensiveReserveAssessment {
  reason: DefensiveReserveReason
  reserveRequired: number
  activeSupportBefore: number
  activeSupportAfter: number
  shortage: number
  /** 攻擊消耗防守資源的扣分，或結束階段保留資源的加分。 */
  adjustment: number
  detail: string
}

const activeSupportCount = (view: PlayerView): number =>
  view.self.supportArea.filter((support) => !support.rested).length

const hasKnownComposition = (view: PlayerView, color: 'yellow' | 'blue' | 'red' | 'purple' | 'black'): boolean => {
  const own = view.self
  const known = [...view.hand, ...own.battleArea.map(cookie => cookie.card),
    ...own.supportArea.map(support => support.card), ...own.breakArea,
    ...own.discardPile, ...(own.stage ? [own.stage.card] : [])]
  const colored = known.filter(card => (card.cardColor ?? card.energyColor) !== undefined)
  return colored.length >= 3 && colored.filter(card =>
    (card.cardColor ?? card.energyColor) === color).length / colored.length >= 0.6
}
const hasKnownPublicBlackOpponent = (view: PlayerView): boolean => {
  const side = view.opponent
  const known = [...side.battleArea.map(cookie => cookie.card), ...side.supportArea.map(support => support.card),
    ...side.breakArea, ...side.discardPile, ...(side.stage ? [side.stage.card] : [])]
  const colored = known.filter(card => (card.cardColor ?? card.energyColor) !== undefined)
  return colored.length >= 3 && colored.filter(card => (card.cardColor ?? card.energyColor) === 'black').length / colored.length >= .6
}
const hasKnownYellowComposition = (view: PlayerView): boolean => hasKnownComposition(view, 'yellow')

export const hasLv5OpponentAttackThreat = (view: PlayerView): boolean =>
  view.opponent.battleArea.some(
    (cookie) => !cookie.rested && !cookie.card.nonAttackable && cookie.card.attack > 0,
  )

export const canPayEnergy = (
  cost: AbilityCost | undefined,
  view: PlayerView,
): boolean =>
  !cost || selectEnergyPayment(cost.energy ?? cost, view.self.supportArea) !== null

const getOnPlayEnergyRequirement = (view: PlayerView): number => {
  const costs = view.hand.flatMap((card) => {
    if (card.type === 'cookie' && card.skill) {
      const hasOnPlay = card.skill.trigger === 'on-play' ||
        Boolean(card.skill.onPlayEffects?.length)
      if (hasOnPlay) {
        const cost = card.skill.onPlayCost ?? card.skill.cost
        return canPayEnergy(cost, view) ? [getEnergyCostTotal(cost.energy ?? cost)] : []
      }
    }
    if (card.type === 'stage' && card.stageAbility) {
      return canPayEnergy(card.stageAbility.cost, view)
        ? [getEnergyCostTotal(card.stageAbility.cost.energy ?? card.stageAbility.cost)]
        : []
    }
    if (card.type === 'item' && card.item) {
      return canPayEnergy(card.item.cost, view)
        ? [getEnergyCostTotal(card.item.cost.energy ?? card.item.cost)]
        : []
    }
    return []
  })
  return costs.length === 0 ? 0 : Math.max(...costs)
}

interface DefensePayment {
  sourceInstanceId: string
  cost: AbilityCost
}

const canPayDefense = (payment: DefensePayment, view: PlayerView): boolean =>
  canPayEnergy(payment.cost, view) &&
  getDiscardHandCostCandidates(payment.cost, view.hand, payment.sourceInstanceId).length >=
    (payment.cost.discardHand ?? 0)

const payableTrapCosts = (view: PlayerView, allowConditionExperiment = true): DefensePayment[] =>
  view.hand.flatMap((card) => {
    if (card.type !== 'trap' || !card.trap) return []
    const condition = card.trap.condition
    // Only filter a currently unmet public Break condition. Unknown future
    // battle conditions keep the existing conservative reservation behavior.
    if (allowConditionExperiment && YELLOW_TRAP_CONDITION_EXPERIMENT && view.phase === 'main' && hasKnownYellowComposition(view) &&
      condition?.kind === 'break-area-card-count-at-least' &&
      view.self.breakArea.filter(breakCard =>
        (condition.color === undefined || breakCard.energyColor === condition.color) &&
        (condition.keyword === undefined || breakCard.keywords?.includes(condition.keyword)),
      ).length < condition.count) return []
    return [card.trap.cost, ...(card.trap.alternativeCosts ?? [])]
      .map(cost => ({ sourceInstanceId: card.instanceId, cost }))
      .filter(payment => canPayDefense(payment, view))
  })

const payableBlockerCosts = (view: PlayerView): DefensePayment[] =>
  view.self.battleArea.flatMap((cookie) => {
    const skill = cookie.card.skill
    if (skill?.trigger !== 'block' || (skill.restSource && cookie.rested)) return []
    const payment = { sourceInstanceId: cookie.card.instanceId, cost: skill.cost }
    return canPayDefense(payment, view) ? [payment] : []
  })

export const hasPayableTrap = (view: PlayerView): boolean => payableTrapCosts(view).length > 0

export const hasReadyBlocker = (view: PlayerView): boolean =>
  payableBlockerCosts(view).length > 0

/**
 * 評估 Lv.5 是否應在攻擊時保留活躍支援：
 * - 手牌有可支付陷阱；
 * - 戰鬥區有可支付 Blocker；
 * - 手牌有可支付 OnPlay／Stage／Item 能量需求。
 *
 * 所有輸入均為 PlayerView；未知對手手牌只透過對手公開戰鬥區威脅觸發，
 * 不會猜測具體陷阱或餅乾卡面。`beforeState` 只提供階段與當前規則狀態，
 * 供「結束主要階段的保留加分」判斷時機，不參與任何隱藏資訊推導。
 */
export const assessLv5DefensiveReserve = (
  beforeView: PlayerView,
  afterView: PlayerView,
  command: PlayerActionCommand,
  beforeState: GameState,
  searchRootPhase: TurnPhase = beforeView.phase,
  isActualRoot: boolean = true,
): DefensiveReserveAssessment => {
  const activeSupportBefore = activeSupportCount(beforeView)
  const activeSupportAfter = activeSupportCount(afterView)
  const trapPayments = payableTrapCosts(beforeView, searchRootPhase === 'main')
  const blockerPayments = payableBlockerCosts(beforeView)
  const onPlayEnergy = getOnPlayEnergyRequirement(beforeView)
  const opponentThreat = hasLv5OpponentAttackThreat(beforeView)

  // A trap moved to support is no longer available for the next attack
  // response. This must be checked before payable-cost logic: a trap whose
  // cost is not payable this instant can still be the only defensive card in
  // hand, and spending it as support is exactly the failure mode observed in
  // the Lv.5 replay.
  const placedUniqueTrap =
    command.kind === 'place-support' &&
    opponentThreat &&
    beforeView.hand.filter((card) => card.type === 'trap' && card.trap).length === 1 &&
    beforeView.hand.some(
      (card) =>
        card.instanceId === command.instanceId &&
        card.type === 'trap' &&
        Boolean(card.trap),
    )
  if (placedUniqueTrap) {
    return {
      reason: 'trap-retention',
      reserveRequired: 1,
      activeSupportBefore,
      activeSupportAfter,
      shortage: 0,
      adjustment: -72,
      detail: '對手戰鬥區有可攻擊餅乾；這會把手上唯一防守陷阱移入支援區，應保留在手牌。',
    }
  }

  if (command.kind === 'place-support' && opponentThreat &&
    blockerPayments.length > 0 && !hasReadyBlocker(afterView)) {
    return {
      reason: 'blocker-ready', reserveRequired: 0,
      activeSupportBefore, activeSupportAfter, shortage: 1, adjustment: -36,
      detail: '此支援放置消耗了 Blocker 唯一合格的手牌代價；支援能量不能代替指定手牌。',
    }
  }

  let reason: DefensiveReserveReason = 'none'
  let reserveRequired = 0
  let defensePayments: DefensePayment[] = []
  if (trapPayments.length > 0 && opponentThreat) {
    reason = 'trap-in-hand'
    defensePayments = trapPayments
  } else if (blockerPayments.length > 0 && opponentThreat) {
    reason = 'blocker-ready'
    defensePayments = blockerPayments
  } else if (onPlayEnergy > 0) {
    reason = 'on-play-energy'
    reserveRequired = onPlayEnergy
  }
  if (defensePayments.length > 0) {
    reserveRequired = Math.min(...defensePayments.map(payment =>
      getEnergyCostTotal(payment.cost.energy ?? payment.cost)))
  }

  if (reserveRequired === 0) {
    return {
      reason,
      reserveRequired: 0,
      activeSupportBefore,
      activeSupportAfter,
      shortage: 0,
      adjustment: 0,
      detail: '沒有公開可證明的防守或下一步能量保留需求。',
    }
  }

  // Enough supports of the wrong color cannot pay a defensive response.
  // Check all previously payable alternatives, not a single greedy payment.
  const defenseStillPayable = defensePayments.length === 0 ||
    defensePayments.some(payment => canPayDefense(payment, afterView))
  const shortage = Math.max(defenseStillPayable ? 0 : 1, reserveRequired - activeSupportAfter)
  if (command.kind === 'attack' && shortage > 0) {
    // Public lethal knockout (especially Break-10 win) takes priority over
    // holding a defensive trap/blocker in hand.
    const target = beforeView.opponent.battleArea.find(
      (cookie) => cookie.card.instanceId === command.targetInstanceId,
    )
    if (target) {
      const publicState = maskGameStateForViewer(beforeState, command.playerId)
      const damage = getAttackDamageAgainst(publicState, command.attackerInstanceId, command.targetInstanceId)
      if (damage >= target.hpCount) {
        const oppBreak = beforeView.opponent.breakArea.reduce((sum, card) => sum + card.level, 0)
        const targetLevel = target.printedLevel ?? target.card.level
        if (oppBreak + targetLevel >= 10) {
          return {
            reason,
            reserveRequired,
            activeSupportBefore,
            activeSupportAfter,
            shortage,
            adjustment: 0,
            detail: '公開 Break 10 致勝攻擊優先於保留被動防守支援。',
          }
        }
      }
    }
    // A previously payable defense is lost once. Two dead energy units do
    // not lose more trap opportunities than one; board scoring values energy
    // separately. Keep non-yellow and OnPlay reservation weights unchanged.
    const unavailableYellowDefense = hasKnownYellowComposition(beforeView) &&
      defensePayments.length > 0 && !defenseStillPayable
    return {
      reason,
      reserveRequired,
      activeSupportBefore,
      activeSupportAfter,
      shortage,
      adjustment: -(unavailableYellowDefense ? 1 : shortage) * 24,
      detail:
        `Lv.5 保留 ${reserveRequired} 張活躍支援；此攻擊後只剩 ${activeSupportAfter} 張，` +
        `不足 ${shortage} 張（${reason}）。` +
        (unavailableYellowDefense ? '黃色以失去可支付的防守選項計價一次。' : ''),
    }
  }

  // 只有「主要階段、面對公開攻擊威脅的防守性保留」可以獲得結束階段的
  // 有限加分。支援階段的 advance-phase 與 OnPlay 能量需求不給加分，避免
  // Lv.5 為了收集加分而跳過放支援或無故結束主要階段。
  if (
    command.kind === 'advance-phase' &&
    beforeState.phase === 'main' &&
    (reason === 'trap-in-hand' || reason === 'blocker-ready') &&
    activeSupportBefore >= reserveRequired && defenseStillPayable
  ) {
    // Only affect the actual root's option to end. Skills, items and stages
    // keep their original root scores and simulated continuations are unchanged.
    if (isActualRoot && searchRootPhase === 'main' && defensePayments.length > 0 &&
        hasKnownComposition(beforeView, 'blue') && hasKnownPublicBlackOpponent(beforeView)) {
      const publicState = maskGameStateForViewer(beforeState, command.playerId)
      const attacks = getLegalTurnCommands(publicState, command.playerId).filter(option => option.kind === 'attack')
      const singleAttacker = new Set(attacks.map(option => option.attackerInstanceId)).size === 1
      const hasNominalKnockout = attacks.some(option => {
        const target = beforeView.opponent.battleArea.find(cookie => cookie.card.instanceId === option.targetInstanceId)
        return target !== undefined && getAttackDamageAgainst(publicState, option.attackerInstanceId, option.targetInstanceId) >= target.hpCount
      })
      const canAttackWithDefense = (singleAttacker || hasKnownComposition(beforeView, 'blue')) && !hasNominalKnockout && attacks.some(attack => {
        const attacker = beforeView.self.battleArea.find(cookie => cookie.card.instanceId === attack.attackerInstanceId)
        const target = beforeView.opponent.battleArea.find(cookie => cookie.card.instanceId === attack.targetInstanceId)
        const damage = getAttackDamageAgainst(publicState, attack.attackerInstanceId, attack.targetInstanceId)
        if (!attacker || attacker.hpCount < 2 || !target || damage < 2 || damage >= target.hpCount ||
            getAttackDiscardRequirement(publicState, command.playerId, attack.attackerInstanceId)) return false
        const paymentIds = new Set(attack.supportPaymentIds)
        const afterAttack: PlayerView = { ...beforeView, self: { ...beforeView.self,
          supportArea: beforeView.self.supportArea.map(support => paymentIds.has(support.card.instanceId) ? { ...support, rested: true } : support),
          battleArea: beforeView.self.battleArea.map(cookie => cookie.card.instanceId === attack.attackerInstanceId ? { ...cookie, rested: true } : cookie),
        } }
        return reason === 'trap-in-hand'
          ? defensePayments.some(payment => canPayDefense(payment, afterAttack))
          : reason === 'blocker-ready' && payableBlockerCosts(afterAttack).length > 0
      })
      if (canAttackWithDefense) return { reason, reserveRequired, activeSupportBefore, activeSupportAfter, shortage: 0, adjustment: 0,
        detail: '有符合條件且仍可防守的攻擊，不對實際根節點的結束階段另給預留加分。' }
    }
    if (isActualRoot && searchRootPhase === 'main') {
      const publicState = maskGameStateForViewer(beforeState, command.playerId)
      const oppBreak = beforeView.opponent.breakArea.reduce((sum, card) => sum + card.level, 0)
      const legalAttacks = getLegalTurnCommands(publicState, command.playerId).filter(
        (option) => option.kind === 'attack',
      )
      const hasBreak10Lethal = legalAttacks.some((attack) => {
        const target = beforeView.opponent.battleArea.find(
          (cookie) => cookie.card.instanceId === attack.targetInstanceId,
        )
        if (!target) return false
        const dmg = getAttackDamageAgainst(publicState, attack.attackerInstanceId, attack.targetInstanceId)
        return dmg >= target.hpCount && oppBreak + (target.printedLevel ?? target.card.level) >= 10
      })
      if (hasBreak10Lethal) {
        return {
          reason, reserveRequired, activeSupportBefore, activeSupportAfter,
          shortage: 0, adjustment: 0,
          detail: '存在公開 Break 10 致勝攻擊；不獎勵直接結束主要階段。',
        }
      }
      const safeAttack = legalAttacks.some(attack => {
        if (getAttackDiscardRequirement(publicState, command.playerId, attack.attackerInstanceId)) return false
        const attacker = beforeView.self.battleArea.find(cookie => cookie.card.instanceId === attack.attackerInstanceId)
        const target = beforeView.opponent.battleArea.find(cookie => cookie.card.instanceId === attack.targetInstanceId)
        if (attacker && (attacker.card.attackEffects?.length ?? 0) === 0 &&
          getAttackDamageAgainst(publicState, attack.attackerInstanceId, attack.targetInstanceId) === 0) return false
        const ownBreak = beforeView.self.breakArea.reduce((sum, card) => sum + card.level, 0)
        const exposedAndBehind = ownBreak >= 5 && ownBreak >= oppBreak + 3 &&
          attacker?.hpCount === 1 && target !== undefined &&
          getAttackDamageAgainst(publicState, attack.attackerInstanceId, attack.targetInstanceId) < target.hpCount &&
          beforeView.opponent.handCount > 0 && beforeView.opponent.supportArea.some(support => !support.rested)
        if (exposedAndBehind) return false
        const paymentIds = new Set(attack.supportPaymentIds)
        const postAttackView: PlayerView = {
          ...beforeView,
          self: {
            ...beforeView.self,
            supportArea: beforeView.self.supportArea.map(support =>
              paymentIds.has(support.card.instanceId) ? { ...support, rested: true } : support),
            battleArea: beforeView.self.battleArea.map(cookie =>
              cookie.card.instanceId === attack.attackerInstanceId ? { ...cookie, rested: true } : cookie),
          },
        }
        return reason === 'trap-in-hand'
          ? defensePayments.some(payment => canPayDefense(payment, postAttackView))
          : payableBlockerCosts(postAttackView).length > 0
      })
      if (safeAttack) {
        return {
          reason, reserveRequired, activeSupportBefore, activeSupportAfter,
          shortage: 0, adjustment: 0,
          detail: '存在合法攻擊，支付後仍保留可支付的防守選項；不額外獎勵直接結束階段。',
        }
      }
      const ownBreak = beforeView.self.breakArea.reduce((sum, card) => sum + card.level, 0)
      const hasKnockoutAttack = legalAttacks.some((attack) => {
        const target = beforeView.opponent.battleArea.find(
          (cookie) => cookie.card.instanceId === attack.targetInstanceId,
        )
        return target !== undefined &&
          getAttackDamageAgainst(publicState, attack.attackerInstanceId, attack.targetInstanceId) >= target.hpCount
      })
      const hasStrongAttack = legalAttacks.some((attack) => {
        const dmg = getAttackDamageAgainst(publicState, attack.attackerInstanceId, attack.targetInstanceId)
        return dmg >= 2 && !getAttackDiscardRequirement(publicState, command.playerId, attack.attackerInstanceId)
      })
      if (hasKnockoutAttack || (hasStrongAttack && (ownBreak >= oppBreak + 2 || oppBreak >= 6 || ownBreak >= 6))) {
        return {
          reason, reserveRequired, activeSupportBefore, activeSupportAfter,
          shortage: 0, adjustment: 8,
          detail: '存在擊倒或高傷害合法攻擊；降低被動結束主要階段的保留加分以避免錯失節奏。',
        }
      }
    }
    if ((YELLOW_SAFE_DEFENSE_EXPERIMENT && hasKnownYellowComposition(beforeView)) ||
        (BLUE_SAFE_DEFENSE_EXPERIMENT && searchRootPhase === 'main' && hasKnownComposition(beforeView, 'blue'))) {
      const safeAttack = getLegalTurnCommands(beforeState, command.playerId).some(attack => {
        if (attack.kind !== 'attack' || getAttackDiscardRequirement(beforeState, command.playerId, attack.attackerInstanceId)) return false
        const attacker = beforeView.self.battleArea.find(cookie => cookie.card.instanceId === attack.attackerInstanceId)
        const target = beforeView.opponent.battleArea.find(cookie => cookie.card.instanceId === attack.targetInstanceId)
        // Public damage modifiers can neutralize an attack completely. Do not
        // discard the defense bonus for an attack with neither damage nor an
        // attached attack effect; attacks with effects still need evaluation.
        if (attacker && (attacker.card.attackEffects?.length ?? 0) === 0 &&
          getAttackDamageAgainst(beforeState, attack.attackerInstanceId, attack.targetInstanceId) === 0) return false
        const ownBreak = beforeView.self.breakArea.reduce((sum, card) => sum + card.level, 0)
        const opponentBreak = beforeView.opponent.breakArea.reduce((sum, card) => sum + card.level, 0)
        const exposedAndBehind = ownBreak >= 5 && ownBreak >= opponentBreak + 3 &&
          attacker?.hpCount === 1 && target !== undefined &&
          getAttackDamageAgainst(beforeState, attack.attackerInstanceId, attack.targetInstanceId) < target.hpCount &&
          beforeView.opponent.handCount > 0 && beforeView.opponent.supportArea.some(support => !support.rested)
        if (exposedAndBehind) return false
        const paymentIds = new Set(attack.supportPaymentIds)
        const postAttackView: PlayerView = {
          ...beforeView,
          self: {
            ...beforeView.self,
            supportArea: beforeView.self.supportArea.map(support =>
              paymentIds.has(support.card.instanceId) ? { ...support, rested: true } : support),
            battleArea: beforeView.self.battleArea.map(cookie =>
              cookie.card.instanceId === attack.attackerInstanceId ? { ...cookie, rested: true } : cookie),
          },
        }
        return reason === 'trap-in-hand'
          ? defensePayments.some(payment => canPayDefense(payment, postAttackView))
          : payableBlockerCosts(postAttackView).length > 0
      })
      if (safeAttack) {
        return {
          reason, reserveRequired, activeSupportBefore, activeSupportAfter,
          shortage: 0, adjustment: 0,
          detail: '存在合法攻擊，支付後仍保留可支付的防守選項；不額外獎勵直接結束階段。',
        }
      }
    }
    return {
      reason,
      reserveRequired,
      activeSupportBefore,
      activeSupportAfter,
      shortage: 0,
      adjustment: 42,
      detail: `公開 ${reason} 需求成立，保留 ${activeSupportBefore} 張活躍支援供防守／下一步使用。`,
    }
  }

  // Score only the actual root attack; a later simulated attack must not
  // change the preceding support, skill, or item decision.
  if (isActualRoot && command.kind === 'attack' && beforeState.phase === 'main' && searchRootPhase === 'main' &&
      (hasKnownComposition(beforeView, 'red') || hasKnownComposition(beforeView, 'blue')) &&
      shortage === 0 && defensePayments.length > 0) {
    const publicState = maskGameStateForViewer(beforeState, command.playerId)
    const attacker = beforeView.self.battleArea.find(cookie => cookie.card.instanceId === command.attackerInstanceId)
    const target = beforeView.opponent.battleArea.find(cookie => cookie.card.instanceId === command.targetInstanceId)
    const damage = getAttackDamageAgainst(publicState, command.attackerInstanceId, command.targetInstanceId)
    const stillPayable = reason === 'trap-in-hand'
      ? defensePayments.some(payment => afterView.hand.some(card => card.instanceId === payment.sourceInstanceId) && canPayDefense(payment, afterView))
      : reason === 'blocker-ready' && payableBlockerCosts(afterView).length > 0
    if (attacker && attacker.hpCount >= 2 && target && damage >= 2 && damage < target.hpCount && stillPayable &&
        !getAttackDiscardRequirement(publicState, command.playerId, command.attackerInstanceId)) {
      const legalAttacks = getLegalTurnCommands(publicState, command.playerId).filter(option => option.kind === 'attack')
      const singleAttacker = new Set(legalAttacks.map(option => option.attackerInstanceId)).size === 1
      const hasNominalKnockout = legalAttacks.some(option => {
        const defender = beforeView.opponent.battleArea.find(cookie => cookie.card.instanceId === option.targetInstanceId)
        return defender !== undefined && getAttackDamageAgainst(publicState, option.attackerInstanceId, option.targetInstanceId) >= defender.hpCount
      })
      if (singleAttacker && !hasNominalKnockout) return {
        reason, reserveRequired, activeSupportBefore, activeSupportAfter, shortage: 0, adjustment: 42,
        detail: '唯一可攻擊餅乾造成至少兩點公開普通傷害，且付款後仍可防守。',
      }
    }
  }

  return {
    reason,
    reserveRequired,
    activeSupportBefore,
    activeSupportAfter,
    shortage,
    adjustment: 0,
    detail: `目前活躍支援足以覆蓋 ${reason} 的公開能量保留需求。`,
  }
}

export interface OptionalCostDefenseAssessment {
  preserve: boolean
  onlyDefenseTrapConsumed: boolean
  immediateWin: boolean
  defenseTrapCountBefore: number
  defenseTrapCountAfter: number
  detail: string
}

type PendingOptionalCostAttack = NonNullable<GameState['pendingOptionalCostAttack']>

const defenseTrapCount = (view: PlayerView): number =>
  view.hand.filter((card) => card.type === 'trap' && card.trap).length +
  view.self.supportArea.filter(
    (support) => !support.rested && support.card.type === 'trap',
  ).length

const opponentBattleCookie = (state: GameState, playerId: PlayerId, instanceId: string) =>
  state.players[getOpponentId(playerId)].battleArea.find(
    (cookie) => cookie.card.instanceId === instanceId,
  )

const selectedOpponentTargetIds = (
  state: GameState,
  playerId: PlayerId,
  targetIds: readonly string[],
): string[] => targetIds.filter((instanceId) =>
  Boolean(opponentBattleCookie(state, playerId, instanceId)),
)

/**
 * 只把可由目前公開目標與條件證明的直接傷害／昏厥視為「立即勝利」。
 * 未知目標、choose-one 或需要推測翻牌結果的效果不會解除陷阱保留，
 * 以免把「可能斬殺」誤當成確定斬殺。
 */
const canImmediatelyWin = (
  state: GameState,
  playerId: PlayerId,
  pending: PendingOptionalCostAttack,
  targetIds: readonly string[],
): boolean => {
  const opponentId = getOpponentId(playerId)
  const context: EffectContext = {
    sourcePlayerId: playerId,
    sourceInstanceId: pending.sourceInstanceId,
  }
  const damageByTarget = new Map<string, number>()
  const faintTargets = new Set<string>()

  for (const effect of pending.effects) {
    if (!isEffectConditionMet(state, context, effect)) continue

    if (effect.kind === 'damage') {
      if (effect.target.side !== 'opponent') continue
      for (const instanceId of selectedOpponentTargetIds(state, playerId, targetIds)) {
        damageByTarget.set(
          instanceId,
          (damageByTarget.get(instanceId) ?? 0) + effect.amount,
        )
      }
      continue
    }

    if (effect.kind === 'damage-all') {
      if (effect.side !== 'opponent') continue
      const ids = effect.target
        ? selectedOpponentTargetIds(state, playerId, targetIds)
        : state.players[opponentId].battleArea.map((cookie) => cookie.card.instanceId)
      for (const instanceId of ids) {
        damageByTarget.set(
          instanceId,
          (damageByTarget.get(instanceId) ?? 0) + effect.amount,
        )
      }
      continue
    }

    if (effect.kind === 'make-faint') {
      if (effect.target.side !== 'opponent') continue
      for (const instanceId of selectedOpponentTargetIds(state, playerId, targetIds)) {
        faintTargets.add(instanceId)
      }
    }
  }

  const lethalTargets = new Set<string>(faintTargets)
  for (const [instanceId, damage] of damageByTarget) {
    const cookie = opponentBattleCookie(state, playerId, instanceId)
    if (cookie && damage >= getCookieEffectiveHp(cookie)) {
      lethalTargets.add(instanceId)
    }
  }

  const breakGain = state.players[opponentId].battleArea
    .filter((cookie) => lethalTargets.has(cookie.card.instanceId))
    .reduce((total, cookie) => total + getCookieEffectiveLevel(cookie), 0)
  return lethalTargets.size > 0 && getBreakAreaLevel(state, opponentId) + breakGain >= 10
}

/**
 * 可選攻擊後效果的支付保護。支援區的 Trap 雖然是能量，也保留為公開的
 * 防守資源訊號；當它是唯一資源且對手仍有可攻擊餅乾時，除非這次效果已
 * 被公開證明會直接勝利，Lv.5 應改為 skip。
 */
export const assessLv5OptionalCostDefense = (
  state: GameState,
  playerId: PlayerId,
  pending: PendingOptionalCostAttack,
  paymentIds: readonly string[],
  targetIds: readonly string[],
): OptionalCostDefenseAssessment => {
  // The resource count is derived from the public projection so this helper
  // cannot accidentally start depending on the opponent's hidden cards.
  const view = createPlayerView(state, playerId)
  const before = defenseTrapCount(view)
  const paidTrapIds = new Set(
    state.players[playerId].supportArea
      .filter((support) => !support.rested && support.card.type === 'trap')
      .map((support) => support.card.instanceId),
  )
  const paidTrapCount = paymentIds.filter((instanceId) => paidTrapIds.has(instanceId)).length
  const after = Math.max(0, before - paidTrapCount)
  const onlyDefenseTrapConsumed = before === 1 && after === 0
  const immediateWin = canImmediatelyWin(state, playerId, pending, targetIds)
  const preserve =
    onlyDefenseTrapConsumed &&
    hasLv5OpponentAttackThreat(view) &&
    !immediateWin

  return {
    preserve,
    onlyDefenseTrapConsumed,
    immediateWin,
    defenseTrapCountBefore: before,
    defenseTrapCountAfter: after,
    detail: preserve
      ? '略過攻擊後續可選代價，保留唯一防守陷阱；目前效果未被公開證明為立即勝利。'
      : immediateWin
        ? '可選效果已由公開目標與傷害證明會立即達成勝利，允許支付防守陷阱。'
        : '可選代價未消耗唯一公開防守陷阱，或目前沒有公開攻擊威脅。',
  }
}
