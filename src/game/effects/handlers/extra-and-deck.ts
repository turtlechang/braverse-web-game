import { GameRuleError } from '../../errors'
import { getOpponentId, updatePlayer } from '../../helpers'
import { getRefreshCandidates } from '../../refresh'
import { hasCookieOnPlayEffects } from '../../skills'
import {
  getExtraDeckAttackCandidates,
  getExtraDeckPlayCandidates,
  getExtraDeckSkillCandidates,
} from '../../extra-deck'
import type { CardEffect, GameState, PlayerState } from '../../types'
import { finishWithDefeat } from '../../victory'
import { executeDeckToTrash } from '../deck-to-trash'
import type { EffectHandlerMap } from './registry'

type ExtraAndDeckKind =
  | 'deck-to-support'
  | 'deck-to-trash'
  | 'reveal-bottom-deck'
  | 'play-revealed-bottom-cookie'
  | 'reveal-top-deck'
  | 'play-extra-deck-cookie'
  | 'activate-extra-deck-attack'
  | 'activate-extra-deck-skill'
  | 'inspect-deck'

const executeExtraAndDeckEffect = (
  state: GameState,
  effect: Extract<CardEffect, { kind: ExtraAndDeckKind }>,
  { context, selectedTargetIds }: Parameters<EffectHandlerMap[ExtraAndDeckKind]>[2],
): GameState => {
  if (effect.kind === 'deck-to-support') {
    // Explicitly choosing zero must not move cards or open Refresh on an empty deck.
    if (effect.amount <= 0) return state
    const player = state.players[context.sourcePlayerId]
    const takeAmount = Math.min(player.deck.length, effect.amount)
    const takenCards = player.deck.slice(0, takeAmount)
    const updatedPlayer: PlayerState = {
      ...player,
      deck: player.deck.slice(takeAmount),
      supportArea: [
        ...player.supportArea,
        ...takenCards.map((card) => ({
          card,
          rested: effect.rested ?? false,
        })),
      ],
    }
    const updatedState = updatePlayer(state, updatedPlayer)

    if (
      updatedState.players[context.sourcePlayerId].deck.length > 0
    ) {
      return updatedState
    }

    if (
      getRefreshCandidates(
        updatedState,
        context.sourcePlayerId,
      ).length === 0
    ) {
      return finishWithDefeat(
        updatedState,
        context.sourcePlayerId,
        'refresh-unavailable',
      )
    }

    return {
      ...updatedState,
      pendingRefresh: {
        playerId: context.sourcePlayerId,
        remainingDraws: 0,
      },
    }
  }


  if (effect.kind === 'deck-to-trash') {
    return executeDeckToTrash(state, context, effect)
  }


  if (effect.kind === 'reveal-bottom-deck') {
    const player = state.players[context.sourcePlayerId]
    const bottomCard = player.deck[player.deck.length - 1]
    if (!bottomCard) {
      if (effect.requireCard) throw new GameRuleError('牌庫沒有卡牌，無法展示恰好一張牌庫底卡。')
      return { ...state }
    }
    if (effect.match) {
      const matched = bottomCard.type === effect.match.type &&
        (effect.match.level === undefined || bottomCard.type === 'cookie' && bottomCard.level === effect.match.level) &&
        (effect.match.keyword === undefined || Boolean(bottomCard.keywords?.includes(effect.match.keyword))) &&
        (effect.match.excludeCardName === undefined || bottomCard.name !== effect.match.excludeCardName)
      return { ...state, pendingRevealTopDeck: {
        playerId: context.sourcePlayerId, sourceInstanceId: context.sourceInstanceId,
        sourceCardName: context.sourceCardName ?? 'Unknown', revealedCard: bottomCard, matched,
        deckPosition: 'bottom', addMatchedToHand: effect.addMatchedToHand,
        playMatchedAfterSourceTrash: effect.playMatchedAfterSourceTrash,
        ...(effect.playMatchedAfterSourceTrash ? { sourceBattleEntryId: player.battleArea.find(cookie => cookie.card.instanceId === context.sourceInstanceId)?.battleEntryId } : {}),
        nestedEffects: matched ? effect.effects ?? [] : [],
      } }
    }
    if (!effect.cookieDestination || !effect.otherwiseDestination) throw new GameRuleError('牌庫底展示效果缺少去向。')
    const remaining = player.deck.slice(0, player.deck.length - 1)
    const destination =
      bottomCard.type === 'cookie'
        ? effect.cookieDestination
        : effect.otherwiseDestination
    return updatePlayer(
      state,
      destination === 'hand'
        ? { ...player, deck: remaining, hand: [...player.hand, bottomCard] }
        : { ...player, deck: [bottomCard, ...remaining] },
    )
  }


  if (effect.kind === 'play-revealed-bottom-cookie') {
    const player = state.players[context.sourcePlayerId]
    if (player.battleArea.some(source => source.card.instanceId === context.sourceInstanceId) ||
      !player.discardPile.some(card => card.instanceId === context.sourceInstanceId)) {
      throw new GameRuleError('必須先支付原來源餅乾進棄牌區的代價，才能讓展示底牌登場。')
    }
    const cookie = player.deck.at(-1)
    if (!cookie || cookie.instanceId !== effect.revealedInstanceId || cookie.type !== 'cookie' ||
      cookie.level !== 2 || !cookie.keywords?.includes('arena')) {
      throw new GameRuleError('只能讓先前展示的同一張 LV.2 Arena 牌庫底餅乾登場。')
    }
    if (selectedTargetIds.length > 0) throw new GameRuleError('此效果不接受其他登場目標。')
    if (player.battleArea.length >= 2) throw new GameRuleError('戰鬥區沒有可登場的空位。')
    const remainingDeck = player.deck.slice(0, -1)
    const hpCards = remainingDeck.slice(0, cookie.hp)
    const updated = updatePlayer(state, { ...player,
      deck: remainingDeck.slice(hpCards.length),
      battleArea: [...player.battleArea, { card: cookie, hpCards, rested: false,
        battleEntryId: `${cookie.instanceId}:battle:${state.nextBattleEntrySequence}`,
        enteredFrom: 'deck', enteredTurn: state.turnNumber }],
    })
    const exhausted = updated.players[context.sourcePlayerId].deck.length === 0
    if (exhausted && getRefreshCandidates(updated, context.sourcePlayerId).length === 0) {
      return finishWithDefeat(updated, context.sourcePlayerId, 'refresh-unavailable')
    }
    return { ...updated, nextBattleEntrySequence: state.nextBattleEntrySequence + 1,
      pendingOnPlay: hasCookieOnPlayEffects(cookie) ? {
        playerId: context.sourcePlayerId, sourceInstanceId: cookie.instanceId, origin: 'deck',
      } : null,
      pendingRefresh: exhausted ? { playerId: context.sourcePlayerId, remainingDraws: 0,
        ...(cookie.hp > hpCards.length ? { remainingHpSetup: [{
          targetInstanceId: cookie.instanceId, amount: cookie.hp - hpCards.length,
        }] } : {}),
      } : updated.pendingRefresh,
    }
  }


  if (effect.kind === 'reveal-top-deck') {
    const player = state.players[context.sourcePlayerId]
    const topCard = player.deck[0]
    if (!topCard) return { ...state }

    const matched =
      (effect.match.type === undefined || topCard.type === effect.match.type) &&
      (effect.match.energyColor === undefined ||
        topCard.energyColor === effect.match.energyColor) &&
      (effect.match.level === undefined ||
        (topCard.type === 'cookie' && topCard.level === effect.match.level)) &&
      (effect.match.hasFlip === undefined ||
        (topCard.type === 'cookie' && Boolean(topCard.flip) === effect.match.hasFlip))

    const sourceCardName =
      context.sourceCardName ??
      player.battleArea.find(
        (c) => c.card.instanceId === context.sourceInstanceId,
      )?.card.name ??
      'Unknown'

    return {
      ...state,
      pendingRevealTopDeck: {
        playerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName,
        revealedCard: topCard,
        matched,
        nestedEffects: matched ? effect.effects : (effect.otherwiseEffects ?? []),
      },
    }
  }


  if (effect.kind === 'play-extra-deck-cookie') {
    const player = state.players[context.sourcePlayerId]
    const candidates = getExtraDeckPlayCandidates(
      state,
      context.sourcePlayerId,
      effect.cardName,
    )
    if (candidates.length === 0) return state
    const sourceCardName =
      context.sourceCardName ??
      player.battleArea.find(
        (cookie) => cookie.card.instanceId === context.sourceInstanceId,
      )?.card.name ??
      'Unknown'
    return {
      ...state,
      pendingExtraDeckAttack: {
        playerId: context.sourcePlayerId,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName,
        cardName: effect.cardName,
        candidateIds: candidates.map((card) => card.instanceId),
        optional: effect.optional === true,
        resolution: 'play',
        ...(effect.ignorePlayRequirements
          ? { ignorePlayRequirements: true }
          : {}),
        ...(effect.gainHp !== undefined ? { extraHp: effect.gainHp } : {}),
        ...(state.pendingBattle
          ? { battleContinuation: 'attack-effect' as const }
          : {}),
      },
    }
  }


  if (effect.kind === 'activate-extra-deck-attack') {
    const player = state.players[context.sourcePlayerId]
    const candidates = getExtraDeckAttackCandidates(
      state,
      context.sourcePlayerId,
      effect.cardName,
    )
    if (candidates.length === 0) return state
    const sourceCardName =
      context.sourceCardName ??
      player.battleArea.find(
        (cookie) => cookie.card.instanceId === context.sourceInstanceId,
      )?.card.name ??
      'Unknown'
    // Keep the choice explicit even when this effect is reached outside the
    // ordinary battle resolver.  The attack resolver handles the same shape
    // before executing the effect so it can preserve its attack continuation.
    return {
      ...state,
      pendingExtraDeckAttack: {
        playerId: context.sourcePlayerId,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName,
        cardName: effect.cardName,
        candidateIds: candidates.map((card) => card.instanceId),
        optional: effect.optional !== false,
        ...(state.pendingBattle ? { battleContinuation: 'attack-effect' as const } : {}),
      },
    }
  }


  if (effect.kind === 'activate-extra-deck-skill') {
    const player = state.players[context.sourcePlayerId]
    const candidates = getExtraDeckSkillCandidates(
      state,
      context.sourcePlayerId,
      effect.cardName,
      effect.skillTrigger,
    )
    if (candidates.length === 0) return state
    const sourceCardName =
      context.sourceCardName ??
      player.battleArea.find(
        (cookie) => cookie.card.instanceId === context.sourceInstanceId,
      )?.card.name ??
      'Unknown'
    return {
      ...state,
      pendingExtraDeckAttack: {
        playerId: context.sourcePlayerId,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName,
        cardName: effect.cardName,
        candidateIds: candidates.map((card) => card.instanceId),
        optional: effect.optional !== false,
        resolution: 'skill',
        skillTrigger: effect.skillTrigger,
        ...(state.pendingBattle
          ? { battleContinuation: 'attack-effect' as const }
          : {}),
      },
    }
  }


  if (effect.kind === 'inspect-deck') {
    const deckPlayerId =
      effect.side === 'opponent'
        ? getOpponentId(context.sourcePlayerId)
        : context.sourcePlayerId
    const player = state.players[deckPlayerId]
    const deckCards = player.deck.slice(0, effect.lookCount)
    const remainingDeck = player.deck.slice(effect.lookCount)
    const updatedPlayer = { ...player, deck: remainingDeck }
    const nextState = {
      ...updatePlayer(state, updatedPlayer),
      players: {
        ...state.players,
        [deckPlayerId]: updatedPlayer,
      },
    }
    const sourceCardName =
      context.sourceCardName ??
      state.players[context.sourcePlayerId].battleArea.find(
        (c) => c.card.instanceId === context.sourceInstanceId,
      )?.card.name ??
      'Unknown'

    if (deckCards.length < effect.lookCount && !nextState.pendingRefresh) {
      const candidates = getRefreshCandidates(nextState, deckPlayerId)
      if (candidates.length === 0) {
        return finishWithDefeat(nextState, deckPlayerId, 'refresh-unavailable')
      }
      return {
        ...nextState,
        pendingRefresh: { playerId: deckPlayerId, remainingDraws: 0 },
        pendingInspectDeck: {
          playerId: context.sourcePlayerId,
          ...(deckPlayerId !== context.sourcePlayerId ? { deckPlayerId } : {}),
          sourceInstanceId: context.sourceInstanceId,
          sourceCardName,
          revealedCards: deckCards,
          lookCount: effect.lookCount,
          pickCount: effect.pickCount,
          restDestination: effect.restDestination,
          pickDestination: effect.pickDestination,
          pickSupportRested: effect.pickSupportRested,
          filterColor: effect.filterColor,
          filterType: effect.filterType,
          filterKeyword: effect.filterKeyword,
          filterHasSpecialPlay: effect.filterHasSpecialPlay,
          optionalPick: effect.optionalPick,
          ...(effect.revealPicked !== undefined ? { revealPicked: effect.revealPicked } : {}),
          extraHp: effect.extraHp,
        },
      }
    }

    return {
      ...nextState,
      pendingInspectDeck: {
        playerId: context.sourcePlayerId,
        ...(deckPlayerId !== context.sourcePlayerId ? { deckPlayerId } : {}),
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName,
        revealedCards: deckCards,
        lookCount: effect.lookCount,
        pickCount: effect.pickCount,
        restDestination: effect.restDestination,
        pickDestination: effect.pickDestination,
        pickSupportRested: effect.pickSupportRested,
        filterColor: effect.filterColor,
        filterType: effect.filterType,
        filterKeyword: effect.filterKeyword,
        filterHasSpecialPlay: effect.filterHasSpecialPlay,
        optionalPick: effect.optionalPick,
        ...(effect.revealPicked !== undefined ? { revealPicked: effect.revealPicked } : {}),
        extraHp: effect.extraHp,
      },
    }
  }


  const exhaustive: never = effect
  throw new Error(`Unhandled extra-and-deck effect: ${String((exhaustive as { kind?: unknown })?.kind)}`)
}

export const EXTRA_AND_DECK_HANDLERS: Pick<EffectHandlerMap, ExtraAndDeckKind> = {
  'deck-to-support': (state, effect, exec) => executeExtraAndDeckEffect(state, effect, exec),
  'deck-to-trash': (state, effect, exec) => executeExtraAndDeckEffect(state, effect, exec),
  'reveal-bottom-deck': (state, effect, exec) => executeExtraAndDeckEffect(state, effect, exec),
  'play-revealed-bottom-cookie': (state, effect, exec) => executeExtraAndDeckEffect(state, effect, exec),
  'reveal-top-deck': (state, effect, exec) => executeExtraAndDeckEffect(state, effect, exec),
  'play-extra-deck-cookie': (state, effect, exec) => executeExtraAndDeckEffect(state, effect, exec),
  'activate-extra-deck-attack': (state, effect, exec) => executeExtraAndDeckEffect(state, effect, exec),
  'activate-extra-deck-skill': (state, effect, exec) => executeExtraAndDeckEffect(state, effect, exec),
  'inspect-deck': (state, effect, exec) => executeExtraAndDeckEffect(state, effect, exec),
}
