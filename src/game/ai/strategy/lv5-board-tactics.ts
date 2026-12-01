import { getAttackEnergyCost, selectEnergyPayment } from '../../energy'
import type { PlayerView } from '../../player-view'
import { getSupportsAfterNextActive } from '../next-active-pressure'
import { hasPayableTrap, hasReadyBlocker } from './defensive-reserve'
import { evaluatePublicMinimaxCounterplay, type Lv5MinimaxWeights } from './lv5-minimax'
import { scoreNextTurnBreakThreat, type NextTurnBreakThreatMode } from './next-turn-break-threat'

const sumBreakLevel = (cards: readonly { level: number }[]): number =>
  cards.reduce((sum, card) => sum + card.level, 0)

/**
 * 估算對手下一回合在 Active 階段重置後，僅依公開資訊能發動的
 * 最大普通攻擊火力與最高單體攻擊力。不讀取對手隱藏手牌或牌庫。
 */
const estimateOpponentNextTurnAttack = (
  view: PlayerView,
): { totalAttack: number; maxSingleAttack: number } => {
  const readyAttackers = view.opponent.battleArea
    .filter((cookie) =>
      !cookie.card.nonAttackable &&
      cookie.card.attack > 0 &&
      !cookie.card.skill?.cannotAttackCondition &&
      (!cookie.rested || (!cookie.nextActivePhasePrevented && !cookie.activePhasePreventedBySkill &&
        cookie.nextActivePhaseDiscardToActivate === undefined)),
    )
    .sort((left, right) => right.card.attack - left.card.attack)

  if (readyAttackers.length === 0) {
    return { totalAttack: 0, maxSingleAttack: 0 }
  }

  let availableSupports = getSupportsAfterNextActive(view.opponent)
  let totalAttack = 0
  let maxSingleAttack = 0

  for (const attacker of readyAttackers) {
    const paymentIds = selectEnergyPayment(getAttackEnergyCost(attacker.card), availableSupports)
    if (!paymentIds) continue
    const paidSet = new Set(paymentIds)
    availableSupports = availableSupports.map((support) =>
      paidSet.has(support.card.instanceId) ? { ...support, rested: true } : support,
    )
    totalAttack += attacker.card.attack
    if (attacker.card.attack > maxSingleAttack) {
      maxSingleAttack = attacker.card.attack
    }
  }

  return { totalAttack, maxSingleAttack }
}

/**
 * Lv.5 專用公開盤面戰術評估（僅使用 PlayerView 公開欄位）：
 * 1. 納入對手下回合公開 Break-10 威脅檢查。
 * 2. 評估我方戰場在對手下回合公開火力下的存活餘裕。
 * 3. 在進入後半局 Break race 時提高推升對手休息區與控制戰線的邊際價值。
 */
export const scoreLv5PublicBoardTactics = (
  view: PlayerView,
  nextTurnBreakThreatMode: NextTurnBreakThreatMode = 'pressure',
  minimaxWeights?: Readonly<Lv5MinimaxWeights>,
): number => {
  if (view.status !== 'playing') return 0

  let score = scoreNextTurnBreakThreat(view, nextTurnBreakThreatMode)

  const selfBreak = sumBreakLevel(view.self.breakArea)
  const opponentBreak = sumBreakLevel(view.opponent.breakArea)

  // Break race 後半段（>= 6）：領先與推升對手 Break 的邊際價值提高，避免過度拖延。
  if (opponentBreak >= 6) {
    score += (opponentBreak - 5) * 14
  }
  if (selfBreak >= 6) {
    score -= (selfBreak - 5) * 10
  }

  // 戰線穩固度：當對手場上有餅乾且我方有 2 隻以上餅乾時，較不易因單次擊倒而空場崩盤。
  const selfCount = view.self.battleArea.length
  const opponentCount = view.opponent.battleArea.length
  if (opponentCount >= 2 && selfCount >= 2) {
    score += 36
  } else if (opponentCount >= 1 && selfCount === 1 && view.self.handCount >= 2) {
    // 若我方只剩 1 隻餅乾且極易被對手下回合公開單體攻擊擊倒，視為高暴露風險。
    const onlyCookie = view.self.battleArea[0]!
    const { totalAttack } = estimateOpponentNextTurnAttack(view)
    const hasDefense = hasPayableTrap(view) || hasReadyBlocker(view)
    if (totalAttack >= onlyCookie.hpCount) {
      score -= hasDefense ? 12 : 28
    }
  }

  // 極小化極大演算法（Minimax）評估對手下一回合最佳反擊序列與我方公開防守減損。
  // 僅在面臨公開致死威脅時採高權重，其餘維持平衡權重以免過度保守而錯失搶攻節奏。
  if (selfCount > 0 && opponentCount > 0) {
    const minimax = evaluatePublicMinimaxCounterplay(view, minimaxWeights)
    const scale = minimax.projectedLethal
      ? 0.55
      : opponentBreak >= 7
        ? 0.2
        : selfBreak >= 5
          ? 0.35
          : 0.25
    score += Math.round(minimax.worstCaseScore * scale)
  }

  return score
}
