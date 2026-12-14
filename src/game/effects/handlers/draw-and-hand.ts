import { GameRuleError } from '../../errors'
import { partitionDeckReturn } from '../../card-destinations'
import {
  drawCards,
  getCookieEffectiveLevel,
  getOpponentId,
  updatePlayer,
} from '../../helpers'
import { getRefreshCandidates } from '../../refresh'
import type { CardEffect, EffectContext, GameState } from '../../types'
import { finishWithDefeat, resolveBasicVictory } from '../../victory'
import {
  getEffectSelectionCandidates,
  requiresEffectCardSelection,
} from '../targeting'
import type { EffectHandlerMap } from './registry'

type DrawAndHandKind =
  | 'draw'
  | 'draw-until-hand-equals-opponent'
  | 'draw-up-to'
  | 'draw-up-to-battle-cookie-count'
  | 'draw-up-to-break-cookie-count'
  | 'draw-up-to-then-discard'
  | 'draw-up-to-opponent-fainted-this-turn'
  | 'hand-to-deck-and-draw'
  | 'opponent-discard-hand'
  | 'discard-hand'
  | 'discard-hand-then-draw-same'
  | 'discard-hand-all'
  | 'opponent-random-discard'
  | 'reveal-hand'
  | 'shadow-milk-discard-trigger'
  | 'hand-to-trash-trigger'

const executeDrawAndHandEffect = (
  state: GameState,
  effect: Extract<CardEffect, { kind: DrawAndHandKind }>,
  { context, selectedTargetIds, shuffle, executeNested }: Parameters<EffectHandlerMap[DrawAndHandKind]>[2],
): GameState => {
  if (effect.kind === 'draw') {
    const targetPlayerId =
      effect.side === 'opponent'
        ? context.sourcePlayerId === 'player-one'
          ? 'player-two'
          : 'player-one'
        : context.sourcePlayerId
    const player = state.players[targetPlayerId]
    const drawAmount = Math.min(player.deck.length, effect.amount)
    const updatedState = updatePlayer(
      state,
      drawCards(player, drawAmount),
    )
    const remainingDraws = effect.amount - drawAmount

    if (
      updatedState.players[targetPlayerId].deck.length > 0
    ) {
      let chainedState = updatedState
      for (const thenEffect of effect.thenEffects ?? []) {
        chainedState = executeNested(chainedState, thenEffect, [])
      }
      return chainedState
    }

    if (
      getRefreshCandidates(
        updatedState,
        targetPlayerId,
      ).length === 0
    ) {
      return finishWithDefeat(
        updatedState,
        targetPlayerId,
        'refresh-unavailable',
      )
    }

    return {
      ...updatedState,
      pendingRefresh: {
        playerId: targetPlayerId,
        remainingDraws,
      },
    }
  }


  if (effect.kind === 'draw-until-hand-equals-opponent') {
    const playerId = context.sourcePlayerId
    const opponentId = getOpponentId(playerId)
    const player = state.players[playerId]
    const opponent = state.players[opponentId]
    const needed = Math.max(0, opponent.hand.length - player.hand.length)
    if (needed === 0) return state

    const drawAmount = Math.min(player.deck.length, needed)
    const updatedState = updatePlayer(
      state,
      drawCards(player, drawAmount),
    )
    const remainingDraws = needed - drawAmount
    if (remainingDraws <= 0) return updatedState
    if (updatedState.players[playerId].deck.length > 0) {
      return updatedState
    }
    if (getRefreshCandidates(updatedState, playerId).length === 0) {
      return finishWithDefeat(updatedState, playerId, 'refresh-unavailable')
    }
    return {
      ...updatedState,
      pendingRefresh: {
        playerId,
        remainingDraws,
      },
    }
  }


  if (effect.kind === 'draw-up-to') {
    const sourcePlayer = state.players[context.sourcePlayerId]
    const battleCard = sourcePlayer.battleArea.find(
      (cookie) => cookie.card.instanceId === context.sourceInstanceId,
    )
    const handCard = sourcePlayer.hand.find(
      (card) => card.instanceId === context.sourceInstanceId,
    )
    const discardCard = sourcePlayer.discardPile.find(
      (card) => card.instanceId === context.sourceInstanceId,
    )
    const supportCard = sourcePlayer.supportArea.find(
      (card) => card.card.instanceId === context.sourceInstanceId,
    )
    const breakCard = sourcePlayer.breakArea.find(card => card.instanceId === context.sourceInstanceId)
    const stageCard = sourcePlayer.stage?.card.instanceId === context.sourceInstanceId
      ? sourcePlayer.stage.card : undefined
    const sourceCard = battleCard?.card ?? handCard ?? discardCard ?? supportCard?.card ?? breakCard ?? stageCard
    const effectText =
      sourceCard && 'effectText' in sourceCard
        ? sourceCard.effectText
        : breakCard?.skill?.text
    const itemText =
      sourceCard && 'item' in sourceCard && sourceCard.item
        ? sourceCard.item.text
        : undefined
    const sourceCardName =
      context.sourceCardName ??
      battleCard?.card.name ?? handCard?.name ?? discardCard?.name ?? supportCard?.card.name ?? 'Unknown'
    const effectiveMax =
      effect.untilHandSize === undefined
        ? effect.max
        : Math.min(
            effect.max,
            Math.max(0, effect.untilHandSize - sourcePlayer.hand.length),
          )
    if (effectiveMax <= 0) return state
    return {
      ...state,
      pendingDrawUpTo: {
        playerId: context.sourcePlayerId,
        max: effectiveMax,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName,
        sourceCardId: sourceCard?.id,
        effectText: effectText ?? itemText ?? stageCard?.stageAbility?.text,
        condition: effect.condition,
      },
    }
  }


  if (effect.kind === 'draw-up-to-battle-cookie-count') {
    const sourcePlayer = state.players[context.sourcePlayerId]
    const opponentId = getOpponentId(context.sourcePlayerId)
    const matchingCookies = [
      ...sourcePlayer.battleArea,
      ...state.players[opponentId].battleArea,
    ].filter((cookie) => getCookieEffectiveLevel(cookie) === effect.level).length
    const max = matchingCookies * effect.amountPerCookie
    if (max === 0) return { ...state }
    const supportCard = sourcePlayer.supportArea.find(
      (support) => support.card.instanceId === context.sourceInstanceId,
    )
    const sourceCard =
      sourcePlayer.battleArea.find(
        (cookie) => cookie.card.instanceId === context.sourceInstanceId,
      )?.card ??
      sourcePlayer.hand.find(
        (card) => card.instanceId === context.sourceInstanceId,
      ) ??
      sourcePlayer.discardPile.find(
        (card) => card.instanceId === context.sourceInstanceId,
      ) ??
      supportCard?.card
    return {
      ...state,
      pendingDrawUpTo: {
        playerId: context.sourcePlayerId,
        max,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName: context.sourceCardName ?? sourceCard?.name ?? 'Unknown',
        sourceCardId: sourceCard?.id,
        effectText:
          sourceCard && 'item' in sourceCard && sourceCard.item
            ? sourceCard.item.text
            : undefined,
      },
    }
  }


  if (effect.kind === 'draw-up-to-break-cookie-count') {
    const sourcePlayer = state.players[context.sourcePlayerId]
    const matchingCookies = sourcePlayer.breakArea.filter(
      (cookie) =>
        effect.minLevel === undefined || cookie.level >= effect.minLevel,
    ).length
    const max = matchingCookies * effect.amountPerCookie
    if (max === 0) return { ...state }
    const supportCard = sourcePlayer.supportArea.find(
      (support) => support.card.instanceId === context.sourceInstanceId,
    )
    const sourceCard =
      sourcePlayer.battleArea.find(
        (cookie) => cookie.card.instanceId === context.sourceInstanceId,
      )?.card ??
      sourcePlayer.hand.find(
        (card) => card.instanceId === context.sourceInstanceId,
      ) ??
      sourcePlayer.discardPile.find(
        (card) => card.instanceId === context.sourceInstanceId,
      ) ??
      supportCard?.card
    return {
      ...state,
      pendingDrawUpTo: {
        playerId: context.sourcePlayerId,
        max,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName: context.sourceCardName ?? sourceCard?.name ?? 'Unknown',
        sourceCardId: sourceCard?.id,
        effectText:
          sourceCard && 'item' in sourceCard && sourceCard.item
            ? sourceCard.item.text
            : undefined,
      },
    }
  }


  if (effect.kind === 'draw-up-to-then-discard') {
    const sourcePlayer = state.players[context.sourcePlayerId]
    const battleCard = sourcePlayer.battleArea.find(
      (cookie) => cookie.card.instanceId === context.sourceInstanceId,
    )
    const handCard = sourcePlayer.hand.find(
      (card) => card.instanceId === context.sourceInstanceId,
    )
    const discardCard = sourcePlayer.discardPile.find(
      (card) => card.instanceId === context.sourceInstanceId,
    )
    const supportCard = sourcePlayer.supportArea.find(
      (card) => card.card.instanceId === context.sourceInstanceId,
    )
    const sourceCard = battleCard?.card ?? handCard ?? discardCard ?? supportCard?.card
    const effectText =
      sourceCard && 'effectText' in sourceCard
        ? sourceCard.effectText
        : undefined
    const itemText =
      sourceCard && 'item' in sourceCard && sourceCard.item
        ? sourceCard.item.text
        : undefined
    const sourceCardName =
      context.sourceCardName ??
      battleCard?.card.name ?? handCard?.name ?? discardCard?.name ?? supportCard?.card.name ?? 'Unknown'
    return {
      ...state,
      pendingDrawUpTo: {
        playerId: context.sourcePlayerId,
        max: effect.max,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName,
        sourceCardId: sourceCard?.id,
        effectText: effectText ?? itemText,
        condition: effect.condition,
        afterEffects: [
          {
            kind: 'discard-hand',
            count: effect.discardCount,
            destination: effect.handDestination,
          },
        ],
        afterEffectContext: context,
        afterEffectsRequireDraw: true,
      },
    }
  }


  if (effect.kind === 'hand-to-deck-and-draw') {
    const playerId = context.sourcePlayerId
    const player = state.players[playerId]
    const drawCount = player.hand.length
    const returned = partitionDeckReturn(player.hand)
    const shuffledDeck = shuffle([...player.deck, ...returned.mainDeck])
    const updatedState = updatePlayer(state, {
      ...player,
      hand: shuffledDeck.slice(0, drawCount),
      deck: shuffledDeck.slice(drawCount),
      extraDeck: [...(player.extraDeck ?? []), ...returned.extraDeck],
    })

    if (updatedState.players[playerId].deck.length > 0) {
      return resolveBasicVictory(updatedState)
    }
    if (getRefreshCandidates(updatedState, playerId).length === 0) {
      return finishWithDefeat(updatedState, playerId, 'refresh-unavailable')
    }
    return {
      ...updatedState,
      pendingRefresh: { playerId, remainingDraws: 0 },
    }
  }


  if (effect.kind === 'opponent-discard-hand') {
    const targetPlayerId = getOpponentId(context.sourcePlayerId)
    const targetPlayer = state.players[targetPlayerId]
    if (targetPlayer.hand.length < effect.count) {
      return { ...state }
    }
    const sourceCard = state.players[context.sourcePlayerId].battleArea.find(
      cookie => cookie.card.instanceId === context.sourceInstanceId,
    )?.card
    const attackText = state.pendingBattle?.stage === 'attack-effect' &&
      state.pendingBattle.attackerInstanceId === context.sourceInstanceId && sourceCard?.type === 'cookie'
      ? sourceCard.attackText : undefined
    return {
      ...state,
      pendingOpponentHandDiscard: {
        playerId: targetPlayerId,
        count: effect.count,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName: context.sourceCardName ??
          state.players[context.sourcePlayerId].battleArea.find(
            (c) => c.card.instanceId === context.sourceInstanceId,
          )?.card.name ?? 'Unknown',
        effectText: attackText ?? effect.kind,
        destination: effect.destination,
        handDiscardOrigin: 'effect',
      },
    }
  }


  if (effect.kind === 'discard-hand') {
    const player = state.players[context.sourcePlayerId]
    const candidates = player.hand.filter(
      (card) =>
        (!effect.cookieOnly || card.type === 'cookie') &&
        (!effect.hasFlip || Boolean(card.flip)),
    )
    if (candidates.length < effect.count) {
      return { ...state }
    }
    return {
      ...state,
      pendingOpponentHandDiscard: {
        playerId: context.sourcePlayerId,
        count: effect.count,
        ...(effect.atLeast ? { atLeast: true } : {}),
        ...(effect.cookieOnly ? { cookieOnly: true } : {}),
        ...(effect.hasFlip ? { hasFlip: true } : {}),
        destination: effect.destination,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName: context.sourceCardName ??
          player.battleArea.find(
            (c) => c.card.instanceId === context.sourceInstanceId,
          )?.card.name ?? 'Unknown',
        effectText: effect.kind,
        handDiscardOrigin: 'effect',
      },
    }
  }


  if (effect.kind === 'discard-hand-then-draw-same') {
    const player = state.players[context.sourcePlayerId]
    return {
      ...state,
      pendingOpponentHandDiscard: {
        playerId: context.sourcePlayerId,
        count: 0,
        atLeast: true,
        ...(effect.energyColor ? { energyColor: effect.energyColor } : {}),
        drawEqualDiscarded: true,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName: context.sourceCardName ??
          player.stage?.card.name ??
          player.battleArea.find(
            (c) => c.card.instanceId === context.sourceInstanceId,
          )?.card.name ?? 'Unknown',
        effectText: effect.kind,
      },
    }
  }


  if (effect.kind === 'discard-hand-all') {
    const player = state.players[context.sourcePlayerId]
    if (player.hand.length === 0) return state
    return updatePlayer(state, {
      ...player,
      hand: [],
      discardPile: [...player.discardPile, ...player.hand],
    })
  }


  if (effect.kind === 'opponent-random-discard') {
    const targetPlayerId = getOpponentId(context.sourcePlayerId)
    const targetHand = state.players[targetPlayerId].hand
    if (targetHand.length === 0) return { ...state }
    const discardCount = Math.min(effect.count, targetHand.length)
    const shuffled = shuffle([...targetHand])
    const discarded = shuffled.slice(0, discardCount)
    const discardedIds = new Set(discarded.map((card) => card.instanceId))
    const remaining = targetHand.filter(
      (card) => !discardedIds.has(card.instanceId),
    )
    return {
      ...state,
      players: {
        ...state.players,
        [targetPlayerId]: {
          ...state.players[targetPlayerId],
          hand: remaining,
          discardPile: [
            ...state.players[targetPlayerId].discardPile,
            ...discarded,
          ],
        },
      },
    }
  }


  if (effect.kind === 'shadow-milk-discard-trigger' || effect.kind === 'hand-to-trash-trigger') {
    if (effect.effects.length === 0) return state
    const triggerContext: EffectContext = {
      ...context,
      sourceCardName: context.sourceCardName ??
        (effect.kind === 'hand-to-trash-trigger' ? effect.sourceCardName : 'Chess Piece Cookie'),
    }
    const requiresSelection = effect.effects.some(requiresEffectCardSelection)
    if (requiresSelection) {
      return {
        ...state,
        pendingAbilityEffect: {
          playerId: context.sourcePlayerId,
          sourcePlayerId: context.sourcePlayerId,
          sourceInstanceId: context.sourceInstanceId,
          sourceCardName: triggerContext.sourceCardName,
          sourceKind: 'skill',
          effects: effect.effects,
          effectIndex: 0,
        },
      }
    }
    let nextState = state
    for (const nested of effect.effects) {
      nextState = executeNested(nextState, nested, [], triggerContext)
      if (nextState.status !== 'playing') break
    }
    return nextState
  }


  if (effect.kind === 'draw-up-to-opponent-fainted-this-turn') {
    const opponentId = getOpponentId(context.sourcePlayerId)
    const faintedCount = state.cookiesFaintedThisTurn?.[opponentId] ?? 0
    const drawMax = faintedCount * effect.amountPerFainted
    if (drawMax <= 0) {
      return state
    }
    return {
      ...state,
      pendingDrawUpTo: {
        playerId: context.sourcePlayerId,
        max: drawMax,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName: context.sourceCardName ?? 'Unknown',
        condition: effect.condition,
      },
    }
  }


  if (effect.kind === 'reveal-hand') {
    const candidates = getEffectSelectionCandidates(state, context, effect)
    if (!effect.selectCard) {
      if (effect.viewAll && effect.side === 'opponent') {
        const viewerId = context.sourcePlayerId
        const targetPlayerId = getOpponentId(viewerId)
        return {
          ...state,
          handInspectionResults: {
            ...state.handInspectionResults,
            [viewerId]: {
              sequence: (state.handInspectionResults?.[viewerId]?.sequence ?? 0) + 1,
              sourceInstanceId: context.sourceInstanceId,
              targetPlayerId,
              cards: [...candidates],
            },
          },
        }
      }
      return state
    }
    const selectedIds = [...new Set(selectedTargetIds)]
    const minAmount = effect.minAmount ?? effect.amount
    const maxAmount = effect.maxAmount ?? effect.amount
    const selectedCards = selectedIds.map((instanceId) =>
      candidates.find((card) => card.instanceId === instanceId),
    )
    if (
      selectedIds.length < minAmount ||
      selectedIds.length > maxAmount ||
      selectedIds.length !== selectedTargetIds.length ||
      selectedCards.some((card) => card === undefined) ||
      (effect.levelSum !== undefined && (
        selectedCards.some((card) => card?.type !== 'cookie') ||
        selectedCards.reduce(
          (sum, card) => sum + (card?.type === 'cookie' ? card.level : 0),
          0,
        ) !== effect.levelSum
      ))
    ) {
      throw new GameRuleError('展示的手牌不符合卡牌效果條件。')
    }
    return {
      ...state,
      costRecord: {
        ...state.costRecord,
        revealedHandCardInstanceIds: selectedIds,
        revealedHandSourceInstanceId: context.sourceInstanceId,
      },
    }
  }

  const exhaustive: never = effect
  throw new Error(`Unhandled draw-and-hand effect: ${String((exhaustive as { kind?: unknown })?.kind)}`)
}

export const DRAW_AND_HAND_HANDLERS: Pick<EffectHandlerMap, DrawAndHandKind> = {
  draw: (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'draw-until-hand-equals-opponent': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'draw-up-to': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'draw-up-to-battle-cookie-count': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'draw-up-to-break-cookie-count': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'draw-up-to-then-discard': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'draw-up-to-opponent-fainted-this-turn': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'hand-to-deck-and-draw': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'opponent-discard-hand': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'discard-hand': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'discard-hand-then-draw-same': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'discard-hand-all': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'opponent-random-discard': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'reveal-hand': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'shadow-milk-discard-trigger': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
  'hand-to-trash-trigger': (state, effect, exec) => executeDrawAndHandEffect(state, effect, exec),
}
