import type { PlayerView } from '../../player-view'
import type { PlayerActionCommand } from '../../commands'
import type { CardEffect } from '../../types'
import { selectEnergyPayment } from '../../energy'

/** Publicly payable single-target Then damage is another hit, possibly on
 * another defender. This remains an upper-bound risk estimate: each attacker
 * uses the public next-Active support independently, and no hidden hand is read. */
const publicThenDamage = (
  view: PlayerView,
  attacker: PlayerView['opponent']['battleArea'][number],
): number[] => {
  const support = view.opponent.supportArea.map(entry => ({ ...entry, rested: false }))
  const attackPayment = selectEnergyPayment(
    attacker.card.attackEnergyCost ?? { neutral: attacker.card.attackCost }, support,
  )
  if (!attackPayment) return []
  const remaining = support.map(entry => attackPayment.includes(entry.card.instanceId)
    ? { ...entry, rested: true } : entry)
  const damage = (effects: readonly CardEffect[]): number[] => effects.flatMap(effect => {
    if (effect.kind === 'optional-cost-attack') {
      if (!selectEnergyPayment(effect.cost.energy ?? {}, remaining)) return []
      // Opaque non-energy costs are possible threats, not assumed payments.
      return damage(effect.effects)
    }
    return effect.kind === 'damage' && effect.target?.side === 'opponent' && effect.amount > 0
      ? [effect.amount] : []
  })
  return damage(attacker.card.attackEffects ?? [])
}

const projectedExchange = (view: PlayerView, attacks: number[]): { survivors: number; breakGain: number } => {
  const outcomes: Array<{ hp: number[]; breakGain: number }> = [{ hp: view.self.battleArea.map(entry => entry.hpCount), breakGain: 0 }]
  for (const attack of attacks) {
    const branches = outcomes.splice(0)
    for (const branch of branches) {
      const targets = branch.hp.flatMap((hp, index) => hp > 0 ? [index] : [])
      if (!targets.length) { outcomes.push(branch); continue }
      for (const index of targets) {
        const hp = [...branch.hp]
        hp[index] = Math.max(0, hp[index]! - attack)
        outcomes.push({ hp, breakGain: branch.breakGain + (hp[index] === 0 ? view.self.battleArea[index]!.card.level : 0) })
      }
    }
  }
  return { survivors: Math.min(...outcomes.map(result => result.hp.filter(hp => hp > 0).length)),
    breakGain: Math.max(...outcomes.map(result => result.breakGain)) }
}

/**
 * An already paid EXTRA replacement can improve public survivability against
 * printed normal attacks and public single-target damage Then. This is a
 * relative risk estimate, not a guarantee: shared support budgets, other
 * effects, response cards and future hidden cards remain unresolved.
 */
export const improvesPublicExtraSurvival = (
  before: PlayerView,
  after: PlayerView,
  command: PlayerActionCommand,
): boolean => {
  if (command.kind !== 'play-extra-deck-cookie' || before.opponent.battleArea.length < 2) return false
  const removed = before.self.battleArea.filter(entry =>
    !after.self.battleArea.some(next => next.card.instanceId === entry.card.instanceId))
  const deployed = after.self.battleArea.find(entry => entry.card.instanceId === command.instanceId)
  if (removed.length !== 1 || !deployed || deployed.card.cardColor !== 'purple') return false
  const normalAttackBound = before.opponent.battleArea.reduce((total, entry) =>
    total + (entry.card.nonAttackable ? 0 : Math.max(0, entry.card.attack) +
      publicThenDamage(before, entry).reduce((sum, value) => sum + value, 0)), 0)
  const breakLevel = before.self.breakArea.reduce((total, card) => total + card.level, 0)
  if (breakLevel >= 8 && normalAttackBound > 0 && removed[0]!.hpCount <= normalAttackBound &&
    deployed.hpCount > normalAttackBound &&
    after.self.battleArea.every(entry => entry.hpCount > normalAttackBound)) return true

  // A narrower midgame exchange: replace a vulnerable LV1 material while
  // two currently active opponents have printed attacks, leaving both own
  // bodies above any one of those attacks. Combined attacks can still defeat
  // either body, so this is a relative estimate rather than a survival proof.
  const activeAttackers = before.opponent.battleArea.filter(entry =>
    !entry.rested && !entry.card.nonAttackable && entry.card.attack > 0)
  const largestAttack = Math.max(0, ...activeAttackers.map(entry => entry.card.attack +
    publicThenDamage(before, entry).reduce((sum, value) => sum + value, 0)))
  // Do not trade a material that could faint safely for an unready EXTRA
  // whose own faint would immediately reach the Break limit.
  if (breakLevel + removed[0]!.card.level < 10 && breakLevel + deployed.card.level >= 10) return false
  // Avoid a visible two-attack board wipe when the paid body forces the
  // opponent to leave at least one Cookie, without increasing worst-case
  // Break loss. Rested opponents may become active next turn; prevention
  // and publicly unaffordable activation-discard requirements exclude them.
  const nextAttackers = before.opponent.battleArea.filter(entry =>
    !entry.card.nonAttackable && entry.card.attack > 0 && (!entry.rested ||
      (!entry.nextActivePhasePrevented && !entry.activePhasePreventedBySkill &&
        (entry.nextActivePhaseDiscardToActivate === undefined || entry.nextActivePhaseDiscardToActivate <= before.opponent.handCount))))
  if (breakLevel >= 4 && removed[0]!.card.level <= 1 && nextAttackers.length === 2 &&
      before.self.battleArea.length === 2 && after.self.battleArea.length === 2) {
    const attacks = nextAttackers.flatMap(entry => [entry.card.attack, ...publicThenDamage(before, entry)])
    const prior = projectedExchange(before, attacks), paid = projectedExchange(after, attacks)
    // If the other body is already outside this total attack bound, adding
    // HP to the cheap material need not protect an endangered ally. Do not
    // call an equal-survivor exchange safer when it gives up more Break.
    const otherBodiesSafe = before.self.battleArea
      .filter(cookie => cookie.card.instanceId !== removed[0]!.card.instanceId)
      .every(cookie => cookie.hpCount > attacks.reduce((sum, damage) => sum + damage, 0))
    if (otherBodiesSafe && paid.survivors <= prior.survivors && paid.breakGain > prior.breakGain) return false
    if (prior.survivors === 0 && paid.survivors > 0 && paid.breakGain <= prior.breakGain) return true
  }
  return breakLevel >= 4 && activeAttackers.length >= 2 && removed[0]!.card.level <= 1 &&
    largestAttack > 0 && removed[0]!.hpCount <= largestAttack && deployed.hpCount > largestAttack &&
    after.self.battleArea.length === 2 && after.self.battleArea.every(entry => entry.hpCount > largestAttack)
}
