import { GameRuleError } from '../../errors'
import { updatePlayer } from '../../helpers'
import { getRefreshCandidates } from '../../refresh'
import { hasCookieOnPlayEffects } from '../../skills'
import type { CardEffect, CookieCard, GameState } from '../../types'
import { finishWithDefeat } from '../../victory'
import {
  getBreakToBattleCandidates,
  getHandToBattleCandidates,
  getSupportToBattleCandidates,
  getTrashCookieCandidates,
} from '../targeting'
import type { EffectHandlerMap } from './registry'

type PlayAndSummonKind =
  | 'hand-to-battle'
  | 'trash-to-battle'
  | 'break-to-battle'
  | 'support-to-battle'
  | 'break-source-to-battle'

const executePlayAndSummonEffect = (
  state: GameState,
  effect: Extract<CardEffect, { kind: PlayAndSummonKind }>,
  { context, selectedTargetIds }: Parameters<EffectHandlerMap[PlayAndSummonKind]>[2],
): GameState => {
  if (effect.kind === 'hand-to-battle') {
    const player = state.players[context.sourcePlayerId]
    const uniqueIds = [...new Set(selectedTargetIds)]
    const minimum = effect.optional ? 0 : effect.amount
    if (uniqueIds.length < minimum || uniqueIds.length > effect.amount) {
      throw new GameRuleError('選擇的手牌數量不合法。')
    }
    if (uniqueIds.length === 0) return { ...state }
    const candidateIds = new Set(
      getHandToBattleCandidates(state, context, effect).map(
        (card) => card.instanceId,
      ),
    )
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的手牌無法登場。')
    }
    const cookie = player.hand.find(
      (card) => card.instanceId === uniqueIds[0],
    ) as CookieCard
    // 登場的 HP 卡取自牌庫頂，gainHp 是官方文字「Then, that Cookie gains +N HP」的額外補牌。
    const hpCount = cookie.hp + (effect.gainHp ?? 0)
    const hpCards = player.deck.slice(0, hpCount)
    const updated = updatePlayer(state, {
      ...player,
      hand: player.hand.filter((card) => card.instanceId !== cookie.instanceId),
      deck: player.deck.slice(hpCards.length),
      battleArea: [
        ...player.battleArea,
        {
          card: cookie,
          hpCards,
          rested: false,
          battleEntryId: `${cookie.instanceId}:battle:${state.nextBattleEntrySequence}`,
          enteredFrom: 'hand',
          enteredTurn: state.turnNumber,
        },
      ],
    })
    const exhausted = updated.players[context.sourcePlayerId].deck.length === 0
    if (
      exhausted &&
      getRefreshCandidates(updated, context.sourcePlayerId).length === 0
    ) {
      return finishWithDefeat(
        updated,
        context.sourcePlayerId,
        'refresh-unavailable',
      )
    }
    return {
      ...updated,
      nextBattleEntrySequence: state.nextBattleEntrySequence + 1,
      pendingOnPlay:
        hasCookieOnPlayEffects(cookie)
          ? {
              playerId: context.sourcePlayerId,
              sourceInstanceId: cookie.instanceId,
              origin: 'hand',
            }
          : null,
      pendingRefresh: exhausted
        ? {
            playerId: context.sourcePlayerId,
            remainingDraws: 0,
            ...(hpCount > hpCards.length
              ? {
                  remainingHpSetup: [{
                    targetInstanceId: cookie.instanceId,
                    amount: hpCount - hpCards.length,
                  }],
                }
              : {}),
          }
        : updated.pendingRefresh,
    }
  }


  if (effect.kind === 'trash-to-battle') {
    const candidates = getTrashCookieCandidates(state, context, effect)
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length !== selectedTargetIds.length) {
      throw new GameRuleError('不能重複選擇同一張棄牌區餅乾。')
    }
    if (
      uniqueIds.length !== effect.amount &&
      !(effect.optional && uniqueIds.length === 0)
    ) {
      throw new GameRuleError(`必須選擇 ${effect.amount} 張棄牌區餅乾。`)
    }
    if (uniqueIds.length === 0) {
      return { ...state }
    }
    const selected = uniqueIds.map((id) =>
      candidates.find((card) => card.instanceId === id),
    )
    if (selected.some((card) => !card)) {
      throw new GameRuleError('選擇的餅乾無法從棄牌區登場。')
    }
    const player = state.players[context.sourcePlayerId]
    const cookie = selected[0]!
    const availableHpCards = player.deck.slice(0, cookie.hp)
    const updated = updatePlayer(state, {
      ...player,
      deck: player.deck.slice(cookie.hp),
      discardPile: player.discardPile.filter(
        (card) => card.instanceId !== cookie.instanceId,
      ),
      battleArea: [
        ...player.battleArea,
        {
          card: cookie,
          hpCards: availableHpCards,
          rested: false,
          battleEntryId:
            `${cookie.instanceId}:battle:${state.nextBattleEntrySequence}`,
          enteredFrom: 'trash',
          enteredTurn: state.turnNumber,
        },
      ],
    })
    const exhausted =
      updated.players[context.sourcePlayerId].deck.length === 0
    if (
      exhausted &&
      getRefreshCandidates(updated, context.sourcePlayerId).length === 0
    ) {
      return finishWithDefeat(
        updated,
        context.sourcePlayerId,
        'refresh-unavailable',
      )
    }
    return {
      ...updated,
      cookiesPlayedFromTrashThisTurn: {
        ...(updated.cookiesPlayedFromTrashThisTurn ?? {}),
        [context.sourcePlayerId]: true,
      },
      nextBattleEntrySequence: state.nextBattleEntrySequence + 1,
      pendingOnPlay: hasCookieOnPlayEffects(cookie)
          ? {
              playerId: context.sourcePlayerId,
              sourceInstanceId: cookie.instanceId,
              origin: 'trash',
            }
        : null,
      pendingRefresh:
        exhausted
          ? {
              playerId: context.sourcePlayerId,
              remainingDraws: 0,
              ...(cookie.hp > availableHpCards.length
                ? {
                    remainingHpSetup: [{
                      targetInstanceId: cookie.instanceId,
                      amount: cookie.hp - availableHpCards.length,
                    }],
                  }
                : {}),
            }
          : updated.pendingRefresh,
    }
  }


  if (effect.kind === 'break-to-battle') {
    if (new Set(selectedTargetIds).size !== selectedTargetIds.length) {
      throw new GameRuleError('不可重複選擇休息區的同一張餅乾。')
    }
    const player = state.players[context.sourcePlayerId]
    const candidates = getBreakToBattleCandidates(state, context, effect)
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length > effect.amount) {
      throw new GameRuleError(`最多只能選擇 ${effect.amount} 張 break 區餅乾。`)
    }
    if (uniqueIds.length === 0) {
      return { ...state }
    }
    const candidateIds = new Set(candidates.map((card) => card.instanceId))
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的餅乾不符合 break 區登場條件。')
    }
    const cookie = candidates.find((card) => card.instanceId === uniqueIds[0])!
    const hpCount = effect.hpCount ?? cookie.hp
    const availableHpCards = player.deck.slice(0, hpCount)
    const updated = updatePlayer(state, {
      ...player,
      deck: player.deck.slice(hpCount),
      breakArea: player.breakArea.filter(
        (card) => card.instanceId !== cookie.instanceId,
      ),
      battleArea: [
        ...player.battleArea,
        {
          card: cookie,
          hpCards: availableHpCards,
          rested: false,
          battleEntryId: `${cookie.instanceId}:battle:${state.nextBattleEntrySequence}`,
          enteredFrom: 'break',
          enteredTurn: state.turnNumber,
        },
      ],
    })
    const exhausted = updated.players[context.sourcePlayerId].deck.length === 0
    if (
      exhausted &&
      getRefreshCandidates(updated, context.sourcePlayerId).length === 0
    ) {
      return finishWithDefeat(updated, context.sourcePlayerId, 'refresh-unavailable')
    }
    return {
      ...updated,
      cookiesPlayedFromBreakThisTurn: {
        ...updated.cookiesPlayedFromBreakThisTurn,
        [context.sourcePlayerId]: true,
      },
      cookieLevelsPlayedFromBreakThisTurn: {
        ...updated.cookieLevelsPlayedFromBreakThisTurn,
        [context.sourcePlayerId]: [
          ...(updated.cookieLevelsPlayedFromBreakThisTurn?.[context.sourcePlayerId] ?? []),
          cookie.level,
        ],
      },
      nextBattleEntrySequence: state.nextBattleEntrySequence + 1,
      pendingOnPlay:
        hasCookieOnPlayEffects(cookie)
          ? {
              playerId: context.sourcePlayerId,
              sourceInstanceId: cookie.instanceId,
              origin: 'break',
            }
          : null,
      pendingRefresh: exhausted
        ? {
            playerId: context.sourcePlayerId,
            remainingDraws: 0,
            ...(hpCount > availableHpCards.length
              ? {
                  remainingHpSetup: [{
                    targetInstanceId: cookie.instanceId,
                    amount: hpCount - availableHpCards.length,
                  }],
                }
              : {}),
          }
        : updated.pendingRefresh,
    }
  }


  if (effect.kind === 'support-to-battle') {
    const player = state.players[context.sourcePlayerId]
    const candidates = getSupportToBattleCandidates(state, context, effect)
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length !== selectedTargetIds.length) {
      throw new GameRuleError('不可重複選擇同一張支援區餅乾。')
    }
    if (uniqueIds.length > effect.amount) {
      throw new GameRuleError(`最多只能選擇 ${effect.amount} 張支援區餅乾。`)
    }
    if (uniqueIds.length === 0) {
      return { ...state }
    }
    const candidateIds = new Set(candidates.map((card) => card.instanceId))
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的餅乾不符合支援區登場條件。')
    }
    const cookie = candidates.find((card) => card.instanceId === uniqueIds[0])!
    const availableHpCards = player.deck.slice(0, cookie.hp)
    const updated = updatePlayer(state, {
      ...player,
      deck: player.deck.slice(cookie.hp),
      supportArea: player.supportArea.filter(
        (support) => support.card.instanceId !== cookie.instanceId,
      ),
      battleArea: [
        ...player.battleArea,
        {
          card: cookie,
          hpCards: availableHpCards,
          rested: false,
          battleEntryId: `${cookie.instanceId}:battle:${state.nextBattleEntrySequence}`,
          enteredFrom: 'support',
          enteredTurn: state.turnNumber,
        },
      ],
    })
    const exhausted = updated.players[context.sourcePlayerId].deck.length === 0
    if (
      exhausted &&
      getRefreshCandidates(updated, context.sourcePlayerId).length === 0
    ) {
      return finishWithDefeat(updated, context.sourcePlayerId, 'refresh-unavailable')
    }
    return {
      ...updated,
      cookiesPlayedFromSupportThisTurn: {
        ...updated.cookiesPlayedFromSupportThisTurn,
        [context.sourcePlayerId]: true,
      },
      nextBattleEntrySequence: state.nextBattleEntrySequence + 1,
      pendingOnPlay:
        hasCookieOnPlayEffects(cookie)
          ? {
              playerId: context.sourcePlayerId,
              sourceInstanceId: cookie.instanceId,
              origin: 'support',
            }
          : null,
      pendingRefresh: exhausted
        ? {
            playerId: context.sourcePlayerId,
            remainingDraws: 0,
            ...(cookie.hp > availableHpCards.length
              ? {
                  remainingHpSetup: [{
                    targetInstanceId: cookie.instanceId,
                    amount: cookie.hp - availableHpCards.length,
                  }],
                }
              : {}),
          }
        : updated.pendingRefresh,
    }
  }


  if (effect.kind === 'break-source-to-battle') {
    const player = state.players[context.sourcePlayerId]
    const sourceInBreak = player.breakArea.find(
      (card) => card.instanceId === context.sourceInstanceId,
    )
    if (!sourceInBreak) {
      throw new GameRuleError('來源餅乾不在休息區中。')
    }
    if (sourceInBreak.extraDeckOrigin) {
      throw new GameRuleError('EXTRA 餅乾只能從 EXTRA Deck 登場。')
    }
    if (player.battleArea.length >= 2) {
      throw new GameRuleError('戰鬥區已滿。')
    }
    const hpCount = Math.min(effect.hpCount, player.deck.length)
    const availableHpCards = player.deck.slice(0, hpCount)
    const updated = updatePlayer(state, {
      ...player,
      deck: player.deck.slice(hpCount),
      breakArea: player.breakArea.filter(
        (card) => card.instanceId !== sourceInBreak.instanceId,
      ),
      battleArea: [
        ...player.battleArea,
        {
          card: sourceInBreak,
          hpCards: availableHpCards,
          rested: false,
          battleEntryId: `${sourceInBreak.instanceId}:battle:${state.nextBattleEntrySequence}`,
          enteredFrom: 'break',
          enteredTurn: state.turnNumber,
        },
      ],
    })
    const exhausted = updated.players[context.sourcePlayerId].deck.length === 0
    if (
      exhausted &&
      getRefreshCandidates(updated, context.sourcePlayerId).length === 0
    ) {
      return finishWithDefeat(updated, context.sourcePlayerId, 'refresh-unavailable')
    }
    return {
      ...updated,
      cookiesPlayedFromBreakThisTurn: {
        ...updated.cookiesPlayedFromBreakThisTurn,
        [context.sourcePlayerId]: true,
      },
      cookieLevelsPlayedFromBreakThisTurn: {
        ...updated.cookieLevelsPlayedFromBreakThisTurn,
        [context.sourcePlayerId]: [
          ...(updated.cookieLevelsPlayedFromBreakThisTurn?.[context.sourcePlayerId] ?? []),
          sourceInBreak.level,
        ],
      },
      nextBattleEntrySequence: state.nextBattleEntrySequence + 1,
      pendingOnPlay:
        hasCookieOnPlayEffects(sourceInBreak)
          ? {
              playerId: context.sourcePlayerId,
              sourceInstanceId: sourceInBreak.instanceId,
              origin: 'break',
            }
          : null,
      pendingRefresh: exhausted
        ? {
            playerId: context.sourcePlayerId,
            remainingDraws: 0,
            ...(effect.hpCount > availableHpCards.length
              ? {
                  remainingHpSetup: [{
                    targetInstanceId: sourceInBreak.instanceId,
                    amount: effect.hpCount - availableHpCards.length,
                  }],
                }
              : {}),
          }
        : updated.pendingRefresh,
    }
  }


  const exhaustive: never = effect
  throw new Error(`Unhandled play-and-summon effect: ${String((exhaustive as { kind?: unknown })?.kind)}`)
}

const playAndSummonKinds = [
  'hand-to-battle',
  'trash-to-battle',
  'break-to-battle',
  'support-to-battle',
  'break-source-to-battle',
] as const satisfies readonly PlayAndSummonKind[]

export const PLAY_AND_SUMMON_HANDLERS = Object.fromEntries(
  playAndSummonKinds.map((kind) => [
    kind,
    (state: GameState, effect: Extract<CardEffect, { kind: PlayAndSummonKind }>, exec: Parameters<EffectHandlerMap[PlayAndSummonKind]>[2]) =>
      executePlayAndSummonEffect(state, effect, exec),
  ]),
) as Pick<EffectHandlerMap, PlayAndSummonKind>
