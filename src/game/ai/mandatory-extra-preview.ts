import { getAttackEnergyCostForState, getEnergyCostTotal, selectEnergyPayment } from '../energy'
import { maskGameStateForViewer } from '../masked-state'
import { createPlayerView, type PlayerView } from '../player-view'
import type { GameState, PlayerId } from '../types'
import { handleAiPendingDecision } from './pending-handler'
import type { KnowledgeState } from './strategy/knowledge-state'

/**
 * Preview a simple mandatory hand-discard or battle-Cookie EXTRA entry. Use
 * the actual AI payment chooser and rule command on a masked copy; stop before
 * On Play or other pending effects. Unrecognised costs and refresh paths remain
 * unknown.
 */
export const previewMandatoryExtraState = (
  state: GameState,
  playerId: PlayerId,
  knowledgeState?: KnowledgeState,
  options: { requireAttackPayment?: boolean } = {},
): GameState | null => {
  const pending = state.pendingOptionalCostAttack
  if (!pending || pending.playerId !== playerId || !pending.mandatory ||
      !pending.extraDeckPlayInstanceId || getEnergyCostTotal(pending.cost.energy ?? {}) !== 0) return null
  const discardCount = pending.cost.discardHand ?? 0
  const battleCount = pending.cost.trashBattleCookie?.count ?? 0
  const handOnly = discardCount > 0 && battleCount === 0 && Object.entries(pending.cost).every(([key, value]) =>
    value === undefined || value === false || value === 0 ||
    ['energy', 'discardHand', 'discardHandColor', 'discardHandType', 'discardHandHasFlip'].includes(key))
  const battleOnly = battleCount > 0 && discardCount === 0 && Object.entries(pending.cost).every(([key, value]) =>
    value === undefined || value === false || value === 0 || ['energy', 'trashBattleCookie'].includes(key))
  if (!handOnly && !battleOnly) return null
  const extra = state.players[playerId].extraDeck?.find(card => card.instanceId === pending.extraDeckPlayInstanceId)
  if (!extra || state.players[playerId].deck.length < (extra.hp ?? 0)) return null
  const masked = maskGameStateForViewer(state, playerId)
  const result = handleAiPendingDecision(masked, playerId, { level: 5, knowledgeState })
  if (!result || result.action !== 'resolve-optional-cost-attack' ||
      result.state.players[playerId].hand.length !== state.players[playerId].hand.length - discardCount ||
      result.state.players[playerId].battleArea.length !== state.players[playerId].battleArea.length - battleCount + 1 ||
      !result.state.players[playerId].battleArea.some(cookie => cookie.card.instanceId === pending.extraDeckPlayInstanceId)) return null
  if (options.requireAttackPayment && !selectEnergyPayment(
    getAttackEnergyCostForState(result.state, pending.extraDeckPlayInstanceId),
    result.state.players[playerId].supportArea,
  )) return null
  return result.state
}

export const previewMandatoryExtraPlay = (
  state: GameState,
  playerId: PlayerId,
  knowledgeState?: KnowledgeState,
  options: { requireAttackPayment?: boolean } = {},
): PlayerView | null => {
  const paid = previewMandatoryExtraState(state, playerId, knowledgeState, options)
  return paid ? createPlayerView(paid, playerId) : null
}
