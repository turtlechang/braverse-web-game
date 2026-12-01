import type { PlayerActionCommand } from '../commands'
import { getAttackEnergyCostForState, getEnergyCostTotal, selectEnergyPayment } from '../energy'
import { getAttackDamageAgainst } from '../effects'
import { getOpponentId } from '../helpers'
import { maskGameStateForViewer } from '../masked-state'
import { hasBlockingPending } from '../pending'
import { getLegalTurnCommands } from '../legal-actions'
import { canActivateCookieSkill } from '../skills'
import type { GameState, PlayerId } from '../types'
import { hasKnownColorComposition } from './attack-allocation'
import { assessLv5Deployment } from './deployment-policy'

/** Additional tempo cost of an unready second body, not a rule or safety proof.
 * Call only for a Lv.5 actual MAIN root. Use resolved public attack costs and
 * retain every existing deployment exception; pending effects need resolution.
 */
export const purpleDeploymentOpportunityCost = (
  before: GameState,
  after: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
  confirmedCombo = false,
): number => {
  // Going first forbids attacks. With no usable existing Activate to
  // prioritize, an attack shortfall is not extra tempo lost this turn.
  if (before.turnNumber === 1 && before.firstPlayerId === playerId &&
      !before.players[playerId].battleArea.some(cookie =>
        canActivateCookieSkill(before, playerId, cookie.card.instanceId, 'activate'))) return 0
  if (before.phase !== 'main' || command.kind !== 'deploy-cookie' ||
      command.playerId !== playerId || command.specialPlayCookieInstanceIds?.length ||
      confirmedCombo || hasBlockingPending(after) ||
      !hasKnownColorComposition(before, playerId, 'purple')) return 0
  const card = before.players[playerId].hand.find(entry => entry.instanceId === command.instanceId)
  if (!card || card.type !== 'cookie' || card.skill || card.attackEffects?.length ||
      assessLv5Deployment(before, playerId, card).reason !== 'single-cookie-discipline' ||
      !after.players[playerId].battleArea.some(entry => entry.card.instanceId === card.instanceId)) return 0
  const own = before.players[playerId], incumbent = own.battleArea[0]
  if (!incumbent || own.battleArea.length !== 1) return 0
  const publicBefore = maskGameStateForViewer(before, playerId)
  // Treat each visible opposing body as a possible next-turn ordinary attack.
  // This deliberately overestimates readiness/payment; hidden responses and
  // effect damage remain outside this estimate.
  const pressure = publicBefore.players[getOpponentId(playerId)].battleArea
    .filter(enemy => !enemy.card.nonAttackable)
    .reduce((sum, enemy) => sum + Math.max(0,
      getAttackDamageAgainst(publicBefore, enemy.card.instanceId, incumbent.card.instanceId)), 0)
  if (incumbent.hpCards.length <= pressure) return 0
  const publicAfter = maskGameStateForViewer(after, playerId)
  const cost = getAttackEnergyCostForState(publicAfter, card.instanceId)
  const support = publicAfter.players[playerId].supportArea
  if (selectEnergyPayment(cost, support) !== null) return 0
  const shortfall = Math.max(1, getEnergyCostTotal(cost) - support.filter(entry => !entry.rested).length)
  return -shortfall * 6
}

/** Call only for a Lv.5 actual MAIN root. An exposed body that cannot act now
 * may give up its extra LV before contributing. Use the existing Break-value
 * scale, preserving deployment exceptions and available Activate skills.
 * Ordinary public damage is a bounded risk heuristic: future energy payment,
 * hidden responses and effect damage are not predicted here.
 */
export const purpleUnreadyDeploymentRisk = (
  before: GameState,
  after: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
  confirmedCombo: boolean,
): number => {
  if (command.kind !== 'deploy-cookie' || confirmedCombo || hasBlockingPending(after) ||
      !hasKnownColorComposition(before, playerId, 'purple')) return 0
  const card = before.players[playerId].hand.find(candidate => candidate.instanceId === command.instanceId)
  if (!card || card.type !== 'cookie' || card.level <= 1 ||
      card.skill?.trigger === 'on-play' || card.skill?.onPlayEffects?.length) return 0
  if (card.skill?.trigger === 'block' ||
      assessLv5Deployment(before, playerId, card, { confirmedCombo }).reason !== 'single-cookie-discipline') return 0
  const source = after.players[playerId].battleArea.find(cookie => cookie.card.instanceId === command.instanceId)
  if (!source || getLegalTurnCommands(after, playerId).some(option =>
    option.kind === 'attack' && option.attackerInstanceId === command.instanceId)) return 0
  const masked = maskGameStateForViewer(after, playerId)
  if (canActivateCookieSkill(masked, playerId, command.instanceId, 'activate')) return 0
  const exposed = masked.players[getOpponentId(playerId)].battleArea.some(enemy =>
    !enemy.card.nonAttackable &&
    getAttackDamageAgainst(masked, enemy.card.instanceId, source.card.instanceId) >= source.hpCards.length)
  return exposed ? -(card.level - 1) * 20 : 0
}
