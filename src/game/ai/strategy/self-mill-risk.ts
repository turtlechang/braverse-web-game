import type { AttackCommand } from '../../commands'
import { getAttackDamageAgainst, isOpponentDamagePrevented } from '../../effects'
import { getCookieEffectiveHp, getCookieEffectiveLevel, getOpponentId } from '../../helpers'
import type { GameState, PlayerId } from '../../types'

/** Penalise an exposed mandatory self-mill at Break 9. This is conditional
 * attack risk: unknown FLIP/response/replacement effects are not settled.
 * Keep an attack that may already end the game before its Then resolves. */
export const mandatorySelfMillAttackRisk = (
  state: GameState, playerId: PlayerId, command: AttackCommand,
): number => {
  if (state.phase !== 'main' || command.playerId !== playerId) return 0
  const own = state.players[playerId], attacker = own.battleArea.find(entry =>
    entry.card.instanceId === command.attackerInstanceId)
  const first = attacker?.card.attackEffects?.[0]
  if (own.breakArea.reduce((sum, card) => sum + card.level, 0) < 9 || own.deck.length === 0 ||
      first?.kind !== 'deck-to-trash' || first.side !== 'self' || first.condition !== undefined ||
      first.amount < own.deck.length) return 0
  if (own.battleArea.some(cookie => cookie.card.skill?.trigger === 'passive' &&
    [...cookie.card.skill.effects, ...(cookie.card.skill.passiveEffects ?? [])].some(effect =>
      effect.kind === 'prevent-refresh-cookie-break'))) return 0
  const opponent = state.players[getOpponentId(playerId)], target = opponent.battleArea.find(entry =>
    entry.card.instanceId === command.targetInstanceId)
  const knockout = target && !isOpponentDamagePrevented(state, target.card.instanceId, playerId) &&
    getAttackDamageAgainst(state, command.attackerInstanceId, target.card.instanceId) >= getCookieEffectiveHp(target)
  if (knockout && (opponent.breakArea.reduce((sum, card) => sum + card.level, 0) + getCookieEffectiveLevel(target) >= 10 ||
      (opponent.battleArea.length === 1 && opponent.hand.length === 0))) return 0
  return 1000
}
