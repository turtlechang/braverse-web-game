import type { GameState, PlayerId } from '../../types'
import { applyKnowledgeEvent, type KnowledgeState } from './knowledge-state'

/** A one-step observation expires on any intervening command, including a shuffle. */
export const expireInspectedTopKnowledge = (knowledge: KnowledgeState, state: GameState): KnowledgeState => {
  const log = state.commandLog
  const facts = knowledge.facts.filter(fact => !fact.source.untilNextCommand ||
    (log !== undefined && fact.source.commandLogIndex === log.length &&
      fact.source.commandLogId === log.at(-1)?.id))
  return facts.length === knowledge.facts.length ? knowledge : { ...knowledge, facts }
}

/** Only remember a single card explicitly inspected and returned to our own deck top.
 * This reads the authorised pending observation and command receipt, never the deck. */
export const rememberInspectedTop = (
  knowledge: KnowledgeState, before: GameState, after: GameState, playerId: PlayerId,
): KnowledgeState => {
  const pending = before.pendingInspectDeck
  const logBefore = before.commandLog
  const logAfter = after.commandLog
  if (!pending || pending.playerId !== playerId || (pending.deckPlayerId ?? playerId) !== playerId ||
      pending.pickCount !== 0 || pending.revealedCards.length !== 1 || !logBefore || !logAfter ||
      logAfter.length !== logBefore.length + 1 || after.pendingInspectDeck || after.pendingRefresh) return knowledge
  const entry = logAfter.at(-1)
  if (!entry || entry.commandKind !== 'resolve-inspect-deck' || entry.playerId !== playerId) return knowledge
  const payload = entry.payload
  const destination = pending.restDestination === 'top-or-bottom' ? payload.restDestination : pending.restDestination
  const card = pending.revealedCards[0]!
  if (destination !== 'top' || !Array.isArray(payload.pickedCardIds) || payload.pickedCardIds.length !== 0 ||
      !Array.isArray(payload.restOrder) || payload.restOrder.length !== 1 || payload.restOrder[0] !== card.instanceId) return knowledge
  return applyKnowledgeEvent(knowledge, {
    kind: 'observe-known-deck-card', visibility: 'self-private', playerId, cardId: card.id,
    instanceId: card.instanceId, position: 'deck-top',
    observedCard: { type: card.type, energyColor: card.energyColor, ...(card.type === 'cookie' ? { level: card.level } : {}) },
    source: { event: 'inspect', observer: playerId, commandLogIndex: logAfter.length, commandLogId: entry.id, untilNextCommand: true },
  })
}
