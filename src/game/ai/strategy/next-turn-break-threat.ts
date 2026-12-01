import { getAttackEnergyCost, selectEnergyPayment } from '../../energy'
import type { PlayerView } from '../../player-view'
import type { SupportCard } from '../../types'
import { getSupportsAfterNextActive } from '../next-active-pressure'
import { hasPayableTrap, hasReadyBlocker } from './defensive-reserve'

const BREAK_LIMIT = 10
const MAX_PROJECTED_COOKIES = 4

export type NextTurnBreakThreatMode = 'pressure' | 'uncovered'

/** Nominal next-turn Break risk from existing public normal attacks alone. */
export const hasNextTurnBreakThreat = (view: PlayerView): boolean => {
  const breakLevel = view.self.breakArea.reduce((sum, card) => sum + card.level, 0)
  if (view.status !== 'playing' || breakLevel < 6 || breakLevel >= BREAK_LIMIT) return false

  const defenders = view.self.battleArea.map((cookie) => ({
    hp: cookie.hpCount,
    level: cookie.printedLevel ?? cookie.card.level,
  }))
  if (defenders.length === 0 || defenders.length > MAX_PROJECTED_COOKIES) return false
  const attackers = view.opponent.battleArea.filter((cookie) =>
    !cookie.card.nonAttackable && cookie.card.attack > 0 &&
    !cookie.card.skill?.cannotAttackCondition &&
    (!cookie.rested || (!cookie.nextActivePhasePrevented && !cookie.activePhasePreventedBySkill &&
      cookie.nextActivePhaseDiscardToActivate === undefined)),
  )
  if (attackers.length === 0 || attackers.length > MAX_PROJECTED_COOKIES) return false
  let visitsLeft = 96
  const search = (used: number, hp: readonly number[], levelNeeded: number, supports: SupportCard[]): boolean => {
    if (levelNeeded <= 0) return true
    if (visitsLeft-- <= 0) return false

    for (const [index, attacker] of attackers.entries()) {
      const bit = 1 << index
      if (used & bit) continue
      const ids = selectEnergyPayment(getAttackEnergyCost(attacker.card), supports)
      if (!ids) continue
      const paid = new Set(ids)
      const remaining = supports.map((entry) => paid.has(entry.card.instanceId)
        ? { ...entry, rested: true } : entry)

      for (const [targetIndex, targetHp] of hp.entries()) {
        if (targetHp <= 0) continue
        const remainingHp = Math.max(0, targetHp - attacker.card.attack)
        const nextHp = [...hp]
        nextHp[targetIndex] = remainingHp
        const breakGain = remainingHp === 0 ? defenders[targetIndex]!.level : 0
        if (search(used | bit, nextHp, levelNeeded - breakGain, remaining)) return true
      }
    }
    return false
  }

  return search(0, defenders.map(({ hp }) => hp), BREAK_LIMIT - breakLevel, getSupportsAfterNextActive(view.opponent))
}

export const scoreNextTurnBreakThreat = (view: PlayerView, mode: NextTurnBreakThreatMode = 'pressure'): number => {
  if (!hasNextTurnBreakThreat(view)) return 0
  // Existing defensive options reduce the estimate. Hidden or future cards,
  // effect attacks, passive damage modifiers and replacements are not resolved.
  if (!hasPayableTrap(view) && !hasReadyBlocker(view)) return -160
  return mode === 'uncovered' ? 0 : -80
}
