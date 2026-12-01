import { getAttackEnergyCostForState, getEnergyCostTotal, selectEnergyPayment } from '../../energy'
import { getOpponentId } from '../../helpers'
import { getAttackDamageAgainst } from '../../effects/combat'
import { getSkillUseKey } from '../../skills'
import { maskGameStateForViewer } from '../../masked-state'
import type { PlayerActionCommand } from '../../commands'
import type { GameState, PlayerId } from '../../types'
import type { KnowledgeState } from './knowledge-state'

/** A modest opportunity cost for replacing a healthy recurring
 * damage source with an Awakened Cookie that cannot attack this turn.
 * Only public battle information and known deck facts are consulted. */
export const unreadyAwakenOpportunityCost = (
  before: GameState,
  after: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
  knowledge?: KnowledgeState,
): number => {
  if (before.phase !== 'main' || command.kind !== 'play-extra-deck-cookie') return 0
  const own = before.players[playerId]
  const extra = own.extraDeck?.find(card => card.instanceId === command.instanceId)
  if (!extra || extra.level === undefined || extra.cardColor !== 'blue' || extra.extraDeckPlayMode !== 'awaken' || extra.awakenHpBonus !== 0 ||
      own.battleArea.length !== 2) return 0
  const extraRewardsKnownTop = extra.skill?.trigger === 'on-play' && extra.skill.effects.some(effect =>
    effect.kind === 'reveal-top-deck' && effect.match.type === 'cookie' &&
    effect.match.energyColor === 'blue' && effect.match.level === 2 && effect.effects.length > 0)
  if (extraRewardsKnownTop && knowledge?.facts.some(fact => fact.playerId === playerId && fact.position === 'deck-top' &&
      fact.certainty !== 'inferred' && fact.deckSequenceVersion === knowledge.deckSequenceVersion[playerId] &&
      fact.observedCard?.type === 'cookie' && fact.observedCard.energyColor === 'blue' && fact.observedCard.level === 2)) return 0
  const deployed = after.players[playerId].battleArea.find(entry => entry.card.instanceId === command.instanceId)
  if (!deployed || selectEnergyPayment(getAttackEnergyCostForState(after, command.instanceId),
      after.players[playerId].supportArea)) return 0
  const removed = own.battleArea.filter(entry =>
    !after.players[playerId].battleArea.some(next => next.card.instanceId === entry.card.instanceId))
  if (removed.length !== 1) return 0
  const opponents = before.players[getOpponentId(playerId)].battleArea.filter(entry =>
    !entry.card.nonAttackable && entry.card.attack > 0)
  if (extra.attack !== undefined && extra.level === removed[0]!.card.level && removed[0]!.card.skill?.trigger === 'on-play' &&
      removed[0]!.card.attack >= extra.attack) {
    const previousCost = getAttackEnergyCostForState(before, removed[0]!.card.instanceId)
    const awakenedCost = getAttackEnergyCostForState(after, command.instanceId)
    // If neither ally is outside the combined public attack pressure, an
    // equal-damage upgrade with cheaper energy can contribute sooner. Keep
    // the existing waiting policy when a healthy ally can hold the board.
    const improvesCostWithoutDamageLoss = extra.attack >= removed[0]!.card.attack &&
      getEnergyCostTotal(awakenedCost) < getEnergyCostTotal(previousCost) &&
      Object.entries(awakenedCost).every(([color, amount]) =>
        (amount ?? 0) <= (previousCost[color as keyof typeof previousCost] ?? 0))
    const publicState = maskGameStateForViewer(before, playerId)
    const exposedBoard = own.battleArea.every(cookie => cookie.hpCards.length <=
      opponents.reduce((damage, opponent) => damage + Math.max(0,
        getAttackDamageAgainst(publicState, opponent.card.instanceId, cookie.card.instanceId)), 0))
    if (improvesCostWithoutDamageLoss && exposedBoard) return 0
    const vulnerableRestedOpponent = opponents.some(entry => entry.rested && entry.hpCards.length === 1)
    return vulnerableRestedOpponent ? 0 : 200
  }
  if (extra.level <= removed[0]!.card.level) return 0
  const skill = removed[0]!.card.skill
  if (!skill || skill.trigger !== 'activate' || !skill.oncePerTurn ||
      !skill.effects.some(effect => effect.kind === 'reveal-top-deck' &&
        effect.effects.some(nested => nested.kind === 'damage-all' && nested.side === 'opponent'))) return 0
  if (opponents.length < 2) return 0
  const largestAttack = Math.max(...opponents.map(entry => entry.card.attack))
  // A threatened ally does not make this source safe to preserve. Awaken
  // retains its HP, so only count the recurring source's future opportunity
  // when it can survive the same visible single attack itself.
  const recurringSourceSurvives = opponents.every(opponent => removed[0]!.hpCards.length >
    getAttackDamageAgainst(before, opponent.card.instanceId, removed[0]!.card.instanceId))
  const ownBreak = own.breakArea.reduce((sum, card) => sum + card.level, 0)
  // In the existing endgame window, an already used Once skill has no
  // further activation this turn to forgo. Its retained HP is
  // already in afterView; do not let this extra future-value surcharge
  // prevent considering a free Awaken On Play opportunity.
  if (ownBreak >= 6 && before.skillUsesThisTurn.includes(getSkillUseKey(removed[0]!))) return 0
  const threatenedAlly = own.battleArea.some(entry => entry.card.instanceId !== removed[0]!.card.instanceId &&
    entry.rested && ownBreak > 0 && ownBreak + entry.card.level >= 7 && entry.hpCards.length <= largestAttack)
  if (ownBreak > 0 && ownBreak < 6 && !threatenedAlly && opponents.some(entry => entry.hpCards.length === 1)) return 0
  if (ownBreak > 0 && ownBreak < 6 && removed[0]!.rested && !threatenedAlly &&
      own.battleArea.some(entry => entry.card.instanceId !== removed[0]!.card.instanceId && !entry.rested) &&
      opponents.every(entry => entry.hpCards.length > 1)) return 0
  const healthyBoard = own.battleArea.every(entry => entry.hpCards.length > largestAttack)
  const unreadyAgainstHeavyAttack = !own.supportArea.some(entry => !entry.rested) && largestAttack >= 4 &&
    removed[0]!.hpCards.length >= largestAttack
  const earlyBoardDamage = own.breakArea.length === 0 && removed[0]!.hpCards.length > largestAttack &&
    opponents.some(entry => entry.hpCards.length === 1)
  const earlyHeavyAttack = ownBreak === 0 && largestAttack >= 4 && removed[0]!.hpCards.length >= largestAttack
  const lateUnready = ownBreak >= 9 && removed[0]!.rested && opponents.every(entry => entry.hpCards.length > 1)
  return (ownBreak < 7 && (healthyBoard || unreadyAgainstHeavyAttack || earlyBoardDamage || earlyHeavyAttack ||
    (threatenedAlly && recurringSourceSurvives))) || lateUnready ? 200 : 0
}

/** Keep the same opportunity cost at every node of a main-phase search.
 * A search rooted in support must not use later main-phase penalties to
 * choose which hand card becomes support. */
export const searchAwakenOpportunityCost = (
  rootPhase: GameState['phase'], before: GameState, after: GameState,
  playerId: PlayerId, command: PlayerActionCommand, knowledge?: KnowledgeState,
): number => rootPhase === 'main'
  ? unreadyAwakenOpportunityCost(before, after, playerId, command, knowledge)
  : 0
