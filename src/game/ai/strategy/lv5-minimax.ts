import { getAttackEnergyCost, selectEnergyPayment } from '../../energy'
import type { PlayerView, CookieInBattleView } from '../../player-view'
import type { EnergyCost } from '../../types'
import { getSupportsAfterNextActive } from '../next-active-pressure'
import { hasPayableTrap, hasReadyBlocker } from './defensive-reserve'

export interface Lv5MinimaxWeights {
  /** 對手最佳反擊造成我方 Break 推升的懲罰權重（每點 Break Level）。 */
  breakLossWeight: number
  /** 對手最佳反擊擊倒我方戰場餅乾的額外價值損失係數。 */
  cookieValueLossWeight: number
  /** 對手無法擊倒但造成 HP 損耗的每點傷害懲罰。 */
  chipDamageWeight: number
  /** 我方持有可支付防守（Trap / Blocker）時的減傷比例（0..1）。 */
  defenseMitigationRatio: number
  /** 敵方無法透過一般攻擊達 Break 10 時的安全餘裕加權；若可達 Break 10 則扣致命分。 */
  lethalBreakPenalty: number
  /** 我方戰場可能被對手下回合公開攻擊全滅且手牌稀少時的額外空場風險懲罰。 */
  emptyBoardPenalty: number
}

export const DEFAULT_LV5_MINIMAX_WEIGHTS: Readonly<Lv5MinimaxWeights> = {
  breakLossWeight: 22,
  cookieValueLossWeight: 0.45,
  chipDamageWeight: 10,
  defenseMitigationRatio: 0.35,
  lethalBreakPenalty: 140,
  emptyBoardPenalty: 85,
}

const MAX_MINIMAX_ATTACKERS = 4
const MAX_MINIMAX_DEFENDERS = 4
const MAX_MINIMAX_NODES = 96

const cookiePresenceValue = (cookie: CookieInBattleView): number =>
  40 + cookie.card.level * 10 + (cookie.card.attack ?? 0) * 3

const sumBreakLevel = (cards: readonly { level: number }[]): number =>
  cards.reduce((sum, card) => sum + card.level, 0)

export interface MinimaxCounterplayResult {
  /** 對手在公開資訊下可造成的最佳反擊代價（<= 0，越負代表我方越危險）。 */
  worstCaseScore: number
  /** 對手最佳反擊後預期對我方造成的 Break Level 增量。 */
  projectedBreakGain: number
  /** 是否面臨對手下回合公開直接 Break 10 的風險。 */
  projectedLethal: boolean
  /** 搜尋節點數。 */
  nodesVisited: number
}

/**
 * Lv.5 極小化極大演算法（Minimax / Alpha-Beta 剪枝）：
 * 站在我方交出回合後的公開盤面，模擬對手下一回合（MIN 節點）
 * 在可用支援能量與可攻擊餅乾限制下，能選出的最痛公開攻擊序列，
 * 並計入我方公開防守資源（MAX 節點反制減損）。
 *
 * 純函式、確定性、只讀 PlayerView 公開欄位，絕不偷看對手隱藏手牌或牌庫。
 */
export const evaluatePublicMinimaxCounterplay = (
  view: PlayerView,
  weights: Readonly<Lv5MinimaxWeights> = DEFAULT_LV5_MINIMAX_WEIGHTS,
): MinimaxCounterplayResult => {
  if (view.status !== 'playing') {
    return {
      worstCaseScore: 0,
      projectedBreakGain: 0,
      projectedLethal: false,
      nodesVisited: 0,
    }
  }

  const defenders = view.self.battleArea.slice(0, MAX_MINIMAX_DEFENDERS)
  const attackers = view.opponent.battleArea
    .filter((cookie) =>
      !cookie.card.nonAttackable &&
      cookie.card.attack > 0 &&
      !cookie.card.skill?.cannotAttackCondition &&
      (!cookie.rested || (!cookie.nextActivePhasePrevented && !cookie.activePhasePreventedBySkill &&
        cookie.nextActivePhaseDiscardToActivate === undefined)),
    )
    .sort((left, right) => right.card.attack - left.card.attack)
    .slice(0, MAX_MINIMAX_ATTACKERS)

  if (defenders.length === 0 || attackers.length === 0) {
    return {
      worstCaseScore: 0,
      projectedBreakGain: 0,
      projectedLethal: false,
      nodesVisited: 0,
    }
  }

  const selfBreakBefore = sumBreakLevel(view.self.breakArea)
  const initialSupports = getSupportsAfterNextActive(view.opponent)
  const attackCosts = attackers.map(({ card }) => getAttackEnergyCost(card))
  const payableCosts = new Map<number, EnergyCost | null>([[0, {}]])
  const initialHps = defenders.map((cookie) => cookie.hpCount)
  const defenderValues = defenders.map(cookiePresenceValue)
  const defenderLevels = defenders.map((cookie) => cookie.printedLevel ?? cookie.card.level)

  let nodesVisited = 0
  let bestOpponentDamageScore = 0
  let bestBreakGain = 0
  let bestLethal = false
  let bestBoardWiped = false

  // Alpha-Beta / Bounded Minimax：對手（MIN 層，最大化對我方的傷害）依攻擊者序號決定攻擊哪個目標或跳過。
  const searchOpponentTurn = (
    attackerIndex: number,
    hps: number[],
    paidAttacks: number,
    breakGain: number,
    valueLost: number,
    chipDamage: number,
    alpha: number,
  ): void => {
    if (nodesVisited >= MAX_MINIMAX_NODES) return
    nodesVisited += 1

    const isLethal = selfBreakBefore + breakGain >= 10
    const isBoardWiped = hps.every((hp) => hp <= 0)
    const emptyBoardExtra = isBoardWiped && view.self.handCount <= 1 ? weights.emptyBoardPenalty : 0
    const currentScore =
      breakGain * weights.breakLossWeight +
      valueLost * weights.cookieValueLossWeight +
      chipDamage * weights.chipDamageWeight +
      (isLethal ? weights.lethalBreakPenalty : 0) +
      emptyBoardExtra

    if (currentScore > bestOpponentDamageScore) {
      bestOpponentDamageScore = currentScore
      bestBreakGain = breakGain
      bestLethal = isLethal
      bestBoardWiped = isBoardWiped
    }

    if (isLethal || attackerIndex >= attackers.length) return

    // 上界剪枝（Upper Bound）：若剩餘所有攻擊者即使全部打滿也無法超過現有最佳值 alpha，提前剪枝。
    let remainingMaxAttack = 0
    for (let i = attackerIndex; i < attackers.length; i += 1) {
      remainingMaxAttack += attackers[i]!.card.attack
    }
    const optimisticMaxGain =
      currentScore +
      remainingMaxAttack * (weights.chipDamageWeight + weights.breakLossWeight * 0.5) +
      weights.lethalBreakPenalty +
      (view.self.handCount <= 1 ? weights.emptyBoardPenalty : 0)
    if (optimisticMaxGain <= alpha) return

    const attacker = attackers[attackerIndex]!
    const nextPaidAttacks = paidAttacks | (1 << attackerIndex)
    if (!payableCosts.has(nextPaidAttacks)) {
      // Ordinary attacks in this model only spend support. A legal payment for
      // their combined cost can be split into disjoint payments for each attack.
      const cost = { ...payableCosts.get(paidAttacks) }
      const attackCost = attackCosts[attackerIndex]!
      for (const color of Object.keys(attackCost) as (keyof EnergyCost)[]) {
        cost[color] = (cost[color] ?? 0) + (attackCost[color] ?? 0)
      }
      payableCosts.set(nextPaidAttacks, selectEnergyPayment(cost, initialSupports) ? cost : null)
    }

    if (payableCosts.get(nextPaidAttacks)) {
      // 依擊倒優先與殘血目標優先排序（Move Ordering 提升剪枝效率）
      const targetIndices = hps
        .map((hp, index) => ({ hp, index }))
        .filter((entry) => entry.hp > 0)
        .sort((left, right) => {
          const leftKills = attacker.card.attack >= left.hp ? 1 : 0
          const rightKills = attacker.card.attack >= right.hp ? 1 : 0
          if (leftKills !== rightKills) return rightKills - leftKills
          return left.hp - right.hp
        })

      for (const { hp, index } of targetIndices) {
        const dealt = Math.min(hp, attacker.card.attack)
        const nextHp = hp - dealt
        const nextHps = [...hps]
        nextHps[index] = nextHp
        const knockedOut = nextHp === 0
        searchOpponentTurn(
          attackerIndex + 1,
          nextHps,
          nextPaidAttacks,
          breakGain + (knockedOut ? defenderLevels[index]! : 0),
          valueLost + (knockedOut ? defenderValues[index]! : 0),
          chipDamage + dealt,
          Math.max(alpha, bestOpponentDamageScore),
        )
      }
    }

    // 也允許對手不支付這個攻擊者而留給後續更高效益攻擊者
    searchOpponentTurn(
      attackerIndex + 1,
      hps,
      paidAttacks,
      breakGain,
      valueLost,
      chipDamage,
      Math.max(alpha, bestOpponentDamageScore),
    )
  }

  searchOpponentTurn(0, initialHps, 0, 0, 0, 0, 0)

  // MAX 層反制：若我方持有公開可支付 Trap 或 Ready Blocker，按減傷比例緩和最壞損失。
  const hasDefense = hasPayableTrap(view) || hasReadyBlocker(view)
  const mitigation = hasDefense ? 1 - weights.defenseMitigationRatio : 1
  const worstCaseScore = -Math.round(bestOpponentDamageScore * mitigation)
  void bestBoardWiped

  return {
    worstCaseScore,
    projectedBreakGain: bestBreakGain,
    projectedLethal: bestLethal,
    nodesVisited,
  }
}
