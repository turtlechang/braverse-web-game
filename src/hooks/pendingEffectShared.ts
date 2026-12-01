import type {
  CardEffect,
  EffectTargetSelector,
  GameCard,
  GameState,
  PlayerId,
} from '../game/core'
import { isEffectUntargeted } from '../game/core'

export interface HpPileInfo {
  title: string
  cards: GameCard[]
}

export const findCardInPlayerZones = (
  player: GameState['players'][PlayerId],
  instanceId: string,
  includeDeck = true,
): GameCard | undefined => {
  const battleCard = player.battleArea.find(
    (cookie) => cookie.card.instanceId === instanceId,
  )?.card
  if (battleCard) return battleCard
  const handCard = player.hand.find((card) => card.instanceId === instanceId)
  if (handCard) return handCard
  const breakCard = player.breakArea.find(
    (card) => card.instanceId === instanceId,
  )
  if (breakCard) return breakCard
  const discardCard = player.discardPile.find(
    (card) => card.instanceId === instanceId,
  )
  if (discardCard) return discardCard
  const supportCard = player.supportArea.find(
    (support) => support.card.instanceId === instanceId,
  )?.card
  if (supportCard) return supportCard
  if (player.stage?.card.instanceId === instanceId) return player.stage.card
  if (includeDeck) {
    return player.deck.find((card) => card.instanceId === instanceId)
  }
  return undefined
}

export const findPublicCardByInstanceId = (
  game: GameState,
  instanceId: string,
): GameCard | undefined => {
  for (const player of Object.values(game.players)) {
    const found = findCardInPlayerZones(player, instanceId, false)
    if (found) return found
  }
  // A public effect source can enter a hidden deck during Refresh. Its
  // already public command receipt preserves identity without inspecting
  // private deck cards.
  return game.commandLog
    ?.slice()
    .reverse()
    .find((entry) => entry.card?.instanceId === instanceId)?.card
}

export const getUiEffectTargetSelector = (
  effect: CardEffect | null,
  options: {
    hasPendingOpponentBreakToTrashThenBattleToBreak?: boolean
    mode?: 'local' | 'online'
  } = {},
): EffectTargetSelector | null => {
  if (!effect) return null
  const mode = options.mode ?? 'local'

  if (
    mode === 'local' &&
    effect.kind === 'opponent-break-to-trash-then-battle-to-break'
  ) {
    return {
      side: 'opponent',
      min: options.hasPendingOpponentBreakToTrashThenBattleToBreak ? 0 : 1,
      max: 1,
    }
  }
  if (effect.kind === 'damage-all' && effect.sequential) {
    return effect.target ?? null
  }
  if (effect.kind === 'gain-hp') {
    if (
      effect.target?.sourceOnly ||
      (mode === 'local' && effect.target?.previousEffectTargetOnly)
    ) {
      return null
    }
    return effect.target ?? null
  }
  if (effect.kind === 'field-to-trash' && effect.target.sourceOnly) {
    return null
  }

  if (mode === 'online') {
    if (
      effect.kind === 'break-to-battle' ||
      effect.kind === 'support-to-battle' ||
      effect.kind === 'trash-to-battle' ||
      effect.kind === 'support-to-trash' ||
      effect.kind === 'hand-to-break' ||
      effect.kind === 'break-to-hand' ||
      effect.kind === 'hand-to-hp' ||
      effect.kind === 'rest-support' ||
      effect.kind === 'prevent-support-active-next-phase' ||
      effect.kind === 'support-to-hp' ||
      effect.kind === 'cycle-hp' ||
      effect.kind === 'rest-support-and-damage' ||
      effect.kind === 'field-to-deck-bottom' ||
      effect.kind === 'hand-to-battle' ||
      effect.kind === 'opponent-trash-to-break' ||
      effect.kind === 'trash-to-break' ||
      effect.kind === 'trash-to-deck' ||
      (effect.kind === 'set-active' && effect.selectable)
    ) {
      return null
    }
  }

  if (isEffectUntargeted(effect)) return null

  if (effect.kind === 'opponent-battle-to-trash') {
    return {
      side: 'opponent',
      min: effect.min ?? 1,
      max: 1,
      ...(effect.maxLevel !== undefined ? { maxLevel: effect.maxLevel } : {}),
      ...(effect.minLevel !== undefined ? { minLevel: effect.minLevel } : {}),
      ...(effect.remainingHp !== undefined
        ? { remainingHp: effect.remainingHp }
        : {}),
    }
  }

  if (
    mode === 'local' &&
    (effect.kind === 'break-to-trash' ||
      effect.kind === 'trash-to-break' ||
      effect.kind === 'support-to-trash' ||
      effect.kind === 'support-to-hand' ||
      effect.kind === 'hand-to-support' ||
      effect.kind === 'trash-to-battle' ||
      effect.kind === 'trash-to-support' ||
      effect.kind === 'trash-to-hand' ||
      effect.kind === 'trash-to-deck' ||
      effect.kind === 'flip-to-support' ||
      effect.kind === 'hand-to-battle' ||
      effect.kind === 'opponent-trash-to-break' ||
      effect.kind === 'rest-support' ||
      effect.kind === 'hand-to-hp' ||
      effect.kind === 'support-to-hp' ||
      effect.kind === 'cycle-hp' ||
      effect.kind === 'rest-support-and-damage' ||
      effect.kind === 'field-to-deck-bottom' ||
      effect.kind === 'inspect-deck' ||
      effect.kind === 'optional-cost-attack' ||
      effect.kind === 'disable-block')
  ) {
    return null
  }

  return 'target' in effect ? (effect.target ?? null) : null
}
