import type { PlayerView } from '../../player-view'
import type { CookieInBattle, GameState, PlayerId } from '../../types'
import { getLegalTurnCommands } from '../../legal-actions'
import { getActivatableSkillSources, getTrashBattleCookieCostCandidates } from '../../skills'
import { getAttackDamageAgainst, isOpponentDamagePrevented } from '../../effects'
import { getCookieEffectiveHp, getOpponentId } from '../../helpers'

/** A paid EXTRA can replace a ready low-damage material when it adds a
 * public normal knockout unavailable to any current attack. Optional Then
 * on the removed attacker is deliberately excluded from this comparison. */
export const addsPaidExtraKnockout = (before: GameState, paid: GameState, playerId: PlayerId, extraId: string): boolean => {
  const remaining = new Set(paid.players[playerId].battleArea.map(entry => entry.card.instanceId))
  const removed = before.players[playerId].battleArea.filter(entry => !remaining.has(entry.card.instanceId))
  if (removed.length !== 1 || removed.some(entry => entry.card.attackEffects?.length ||
      entry.card.skill?.faintEffects?.length)) return false
  const knockout = (state: GameState, attackerId: string, targetId: string): boolean => {
    const target = state.players[getOpponentId(playerId)].battleArea.find(entry => entry.card.instanceId === targetId)
    return Boolean(target && !isOpponentDamagePrevented(state, targetId, playerId) &&
      getAttackDamageAgainst(state, attackerId, targetId) >= getCookieEffectiveHp(target))
  }
  if (getLegalTurnCommands(before, playerId).some(command => command.kind === 'attack' &&
      knockout(before, command.attackerInstanceId, command.targetInstanceId))) return false
  return getLegalTurnCommands(paid, playerId).some(command => command.kind === 'attack' &&
    command.attackerInstanceId === extraId && knockout(paid, extraId, command.targetInstanceId))
}

/** Compare the actual paid state: a surviving, still-payable skill is not
 * an opportunity sacrificed by EXTRA payment. */
export const losesAvailableSkill = (
  before: GameState, paid: GameState, playerId: PlayerId,
  available: (state: GameState, source: CookieInBattle) => boolean,
): boolean => getActivatableSkillSources(before.players[playerId]).some(source => {
  if (!available(before, source)) return false
  const retained = getActivatableSkillSources(paid.players[playerId])
    .find(candidate => candidate.card.instanceId === source.card.instanceId)
  return !retained || !available(paid, retained)
})

/** The paid replacement removes a Cookie that can attack now. */
export const losesReadyAttacker = (before: GameState, after: PlayerView, playerId: PlayerId): boolean => {
  const remaining = new Set(after.self.battleArea.map(entry => entry.card.instanceId))
  return getLegalTurnCommands(before, playerId).some(command =>
    command.kind === 'attack' && !remaining.has(command.attackerInstanceId))
}

/** True only when paying the previewed EXTRA would remove the last legal
 * material for a currently legal allied attack's optional battle-Cookie cost.
 * This preserves the opportunity; it does not assume the Then will succeed or
 * simulate the opponent's response. */
export const losesAvailableAttackCost = (
  before: GameState,
  after: PlayerView,
  playerId: PlayerId,
): boolean => {
  const battle = before.players[playerId].battleArea
  const remaining = new Set(after.self.battleArea.map(entry => entry.card.instanceId))
  const attackers = new Set(getLegalTurnCommands(before, playerId)
    .filter(command => command.kind === 'attack').map(command => command.attackerInstanceId))
  return battle.some(source => {
    if (!attackers.has(source.card.instanceId) || !remaining.has(source.card.instanceId)) return false
    return (source.card.attackEffects ?? []).some(effect => {
      if (effect.kind !== 'optional-cost-attack' || effect.resolution === 'ability' ||
          !effect.cost.trashBattleCookie || effect.effects.length === 0 ||
          Object.values(effect.cost.energy ?? {}).some(value => (value ?? 0) !== 0) ||
          Object.entries(effect.cost).some(([key, value]) =>
            value !== undefined && value !== false && value !== 0 && !['energy', 'trashBattleCookie'].includes(key))) return false
      const candidates = getTrashBattleCookieCostCandidates(effect.cost, battle, source.card.instanceId)
      const count = effect.cost.trashBattleCookie.count
      return candidates.length >= count && candidates.filter(entry => remaining.has(entry.card.instanceId)).length < count
    })
  })
}

/** Do not suppress an EXTRA that may itself close the game by visible normal
 * damage. The actual attack, modifiers, traps and FLIP remain authoritative. */
export const extraMayReachBreakLimit = (view: PlayerView, instanceId: string): boolean => {
  const attacker = view.self.battleArea.find(entry => entry.card.instanceId === instanceId)
  if (!attacker) return false
  const breakLevel = view.opponent.breakArea.reduce((total, card) => total + card.level, 0)
  return view.opponent.battleArea.some(target =>
    breakLevel + target.card.level >= 10 && target.hpCount <= attacker.card.attack)
}
