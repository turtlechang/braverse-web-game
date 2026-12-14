import { GameRuleError } from '../../errors'
import { getNonFaintAttachmentTrash } from '../../card-destinations'
import { getCookieEffectiveHp, getOpponentId, updatePlayer } from '../../helpers'
import {
  clearDepartedCookieModifiers,
  recordCookieDepartures,
} from '../../replacement'
import { markSupportAreaDecreased } from '../../skills'
import type { CardEffect, GameCard, GameState } from '../../types'
import {
  getCookieOwnerId,
  getSupportEffectCandidates,
  getTargetPlayerId,
  getTrashToSupportCandidates,
  isOpponentBattleMovementPrevented,
  selectEffectTargets,
} from '../targeting'
import type { EffectHandlerMap } from './registry'
import { groupTargetsByOwner } from './shared'

type SupportAndPositionKind =
  | 'place-source-to-support'
  | 'set-cookie-active'
  | 'rest-support'
  | 'equip-source'
  | 'support-to-trash'
  | 'support-to-hand'
  | 'hand-to-support'
  | 'trash-to-support'
  | 'opponent-rests-support'
  | 'set-active'
  | 'rest-cookie'
  | 'battle-to-support'

const executeSupportAndPositionEffect = (
  state: GameState,
  effect: Extract<CardEffect, { kind: SupportAndPositionKind }>,
  { context, selectedTargetIds }: Parameters<EffectHandlerMap[SupportAndPositionKind]>[2],
): GameState => {
  if (effect.kind === 'place-source-to-support') {
    const player = state.players[context.sourcePlayerId]
    const sourceFromBattle = player.battleArea.find(
      (cookie) => cookie.card.instanceId === context.sourceInstanceId,
    )
    if (
      sourceFromBattle &&
      isOpponentBattleMovementPrevented(
        state,
        context.sourcePlayerId,
        context.sourceInstanceId,
      )
    ) {
      return { ...state }
    }
    const sourceFromDiscard = player.discardPile.find(
      (card) => card.instanceId === context.sourceInstanceId,
    )
    const sourceFromHand = player.hand.find(
      (card) => card.instanceId === context.sourceInstanceId,
    )
    const source = sourceFromBattle?.card ?? sourceFromDiscard ?? sourceFromHand
    const battleHpCards = sourceFromBattle?.hpCards ?? []
    const battleEquippedCards = sourceFromBattle?.equippedCards ?? []
    // A Cookie moved out of battle takes its HP/equipment cards to the trash.
    if (!source) {
      throw new GameRuleError('找不到可放入支援區的來源卡。')
    }
    return updatePlayer(state, {
      ...player,
      battleArea: player.battleArea.filter(
        (cookie) => cookie.card.instanceId !== context.sourceInstanceId,
      ),
      hand: player.hand.filter(
        (card) => card.instanceId !== context.sourceInstanceId,
      ),
      discardPile: [
        ...player.discardPile.filter(
          (card) => card.instanceId !== context.sourceInstanceId,
        ),
        ...battleHpCards,
        ...battleEquippedCards,
      ],
      supportArea: [
        ...player.supportArea,
        { card: source, rested: effect.rested ?? false },
      ],
    })
  }


  if (effect.kind === 'set-cookie-active') {
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    if (targets.length === 0) return { ...state }
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const player = state.players[targetPlayerId]
    const activatedIds = new Set(
      targets.map((target) => target.card.instanceId),
    )
    const activatedState = updatePlayer(state, {
      ...player,
      battleArea: player.battleArea.map((cookie) =>
        activatedIds.has(cookie.card.instanceId)
          ? { ...cookie, rested: false }
          : cookie,
      ),
    })
    return { ...activatedState, cookiesSetActiveByEffectThisTurn: {
      ...state.cookiesSetActiveByEffectThisTurn,
      ...Object.fromEntries(targets.map(cookie => [cookie.battleEntryId ?? cookie.card.instanceId, true as const])),
    } }
  }


  if (effect.kind === 'rest-support') {
    const targetPlayerId = effect.side === 'opponent'
      ? getOpponentId(context.sourcePlayerId)
      : context.sourcePlayerId
    const player = state.players[targetPlayerId]
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length !== selectedTargetIds.length) {
      throw new GameRuleError('支援區目標不能重複選擇。')
    }
    const minimum = effect.optional ? 0 : effect.amount
    if (uniqueIds.length < minimum || uniqueIds.length > effect.amount) {
      throw new GameRuleError('Invalid support target.')
    }
    const selected = player.supportArea.filter((support) =>
      uniqueIds.includes(support.card.instanceId) &&
      (!effect.activeOnly || !support.rested) &&
      (effect.energyColor === undefined ||
        support.card.energyColor === effect.energyColor),
    )
    if (selected.length !== uniqueIds.length) throw new GameRuleError('Invalid support target.')
    return updatePlayer(state, {
      ...player,
      supportArea: player.supportArea.map((support) =>
        uniqueIds.includes(support.card.instanceId)
          ? { ...support, rested: true }
          : support,
      ),
    })
  }


  if (effect.kind === 'equip-source') {
    if (effect.sourceZone === 'battle' &&
      (effect.battleSourceDisposition?.hp !== 'trash' || effect.battleSourceDisposition.replacement !== 'none')) {
      throw new GameRuleError('餅乾裝備的來源 HP 與替補裁定尚未確認，暫不可結算。')
    }
    const targets = selectEffectTargets(state, context, effect.target, selectedTargetIds)
    if (targets.length === 0) return { ...state }
    const target = targets[0]
    if (
      (effect.requiredCookieId !== undefined &&
        target.card.id !== effect.requiredCookieId) ||
      (effect.requiredKeyword !== undefined &&
        !target.card.keywords?.includes(effect.requiredKeyword)) ||
      (effect.maxRemainingHp !== undefined &&
        getCookieEffectiveHp(target) > effect.maxRemainingHp)
    ) {
      throw new GameRuleError('Invalid Equip target.')
    }
    const player = state.players[context.sourcePlayerId]
    const battleSource = effect.sourceZone === 'battle' ? player.battleArea.find(
      cookie => cookie.card.instanceId === context.sourceInstanceId,
    ) : undefined
    const source = battleSource?.card ?? (effect.sourceZone === 'battle' ? undefined : player.discardPile.find(
      (card) => card.instanceId === context.sourceInstanceId,
    ))
    if (!source || source.instanceId === target.card.instanceId) throw new GameRuleError('Invalid Equip source or self target.')
    const previousEquip = target.equippedCards ?? []
    const targetId = target.card.instanceId
    const targetIndex = player.battleArea.findIndex(
      (cookie) => cookie.card.instanceId === targetId,
    )
    const targetOwnerId = getCookieOwnerId(state, target.card.instanceId)
    if (targetIndex < 0) throw new GameRuleError('Equip target must be in your battle area.')
    const gainedHp = effect.gainHp && !(
      targetOwnerId && state.preventHpGainThisTurn?.[targetOwnerId]
    )
      ? player.deck.slice(0, effect.gainHp)
      : []
    let updatedState = updatePlayer(state, {
      ...player,
      deck: gainedHp.length > 0 ? player.deck.slice(gainedHp.length) : player.deck,
      discardPile: [
        ...player.discardPile.filter((card) => card.instanceId !== source.instanceId),
        ...(battleSource ? getNonFaintAttachmentTrash(battleSource) : []),
        ...previousEquip,
      ],
      battleArea: player.battleArea.filter(cookie => !battleSource || cookie.card.instanceId !== source.instanceId).map((cookie) =>
        cookie.card.instanceId === targetId
          ? {
              ...cookie,
              hpCards: [...cookie.hpCards, ...gainedHp],
              equippedCards: [source],
            }
          : cookie,
      ),
    })
    // This attachment clears the former Cookie's modifiers but creates no departure/replacement task.
    if (battleSource) updatedState = clearDepartedCookieModifiers(updatedState)
    const attackModifier = effect.attackBonus !== undefined
      ? {
          sourceInstanceId: source.instanceId,
          targetInstanceId: targetId,
          amount: effect.attackBonus,
          expiresAfterTurn: null,
          ...(effect.bonusMaxRemainingHp === undefined
            ? {}
            : { maxTargetRemainingHp: effect.bonusMaxRemainingHp }),
          ...(effect.bonusCondition ? { condition: effect.bonusCondition } : {}),
        }
      : undefined
    const damageReceivedModifier = effect.damageReceivedReduction !== undefined
      ? {
          sourceInstanceId: source.instanceId,
          targetInstanceId: targetId,
          amount: -effect.damageReceivedReduction,
          expiresAfterTurn: null,
          ...(effect.bonusMaxRemainingHp === undefined
            ? {}
            : { maxTargetRemainingHp: effect.bonusMaxRemainingHp }),
          ...(effect.bonusCondition ? { condition: effect.bonusCondition } : {}),
        }
      : undefined
    return {
      ...updatedState,
      attackModifiers: attackModifier
        ? [...updatedState.attackModifiers, attackModifier]
        : updatedState.attackModifiers,
      damageReceivedModifiers: damageReceivedModifier
        ? [...updatedState.damageReceivedModifiers, damageReceivedModifier]
        : updatedState.damageReceivedModifiers,
    }
  }


  if (effect.kind === 'support-to-trash') {
    const targetPlayerId =
      effect.side === 'opponent'
        ? getOpponentId(context.sourcePlayerId)
        : context.sourcePlayerId
    const player = state.players[targetPlayerId]
    const uniqueIds = [...new Set(selectedTargetIds)]
    const minimum = effect.optional ? 0 : effect.amount
    if (uniqueIds.length < minimum || uniqueIds.length > effect.amount) {
      throw new GameRuleError(
        `必須選擇 ${effect.amount} 張支援卡送入棄牌區。`,
      )
    }
    const candidateIds = new Set(
      getSupportEffectCandidates(state, context, {
        side: effect.side,
        activeOnly: effect.activeOnly,
        keyword: effect.keyword,
      }).map((support) => support.card.instanceId),
    )
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('Invalid support target.')
    }
    const selected = player.supportArea.filter((support) =>
      uniqueIds.includes(support.card.instanceId),
    )
    if (selected.length !== uniqueIds.length) {
      throw new GameRuleError('只能選擇自己的支援區卡牌。')
    }
    return markSupportAreaDecreased(updatePlayer(state, {
      ...player,
      supportArea: player.supportArea.filter(
        (support) => !uniqueIds.includes(support.card.instanceId),
      ),
      discardPile: [
        ...player.discardPile,
        ...selected.map((support) => support.card),
      ],
    }), targetPlayerId, {
      triggerSkill: selected.length > 0,
      trashedCount: effect.side === 'self' ? selected.length : 0,
    })
  }


  if (effect.kind === 'support-to-hand') {
    const playerId = effect.side === 'opponent' ? getOpponentId(context.sourcePlayerId) : context.sourcePlayerId
    const player = state.players[playerId]
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length !== selectedTargetIds.length) {
      throw new GameRuleError('不能重複選擇同一張支援卡返回手牌。')
    }
    const minimum = effect.keepCount ?? (effect.optional ? 0 : effect.amount)
    const maximum = effect.keepCount ?? (effect.anyNumber ? Number.MAX_SAFE_INTEGER : effect.amount)
    if (uniqueIds.length < minimum || uniqueIds.length > maximum) {
      throw new GameRuleError(
        effect.anyNumber
          ? '只能選擇支援區中的合法卡牌。'
          : effect.optional
            ? `最多選擇 ${effect.amount} 張支援卡。`
          : `必須選擇 ${effect.amount} 張支援卡。`,
      )
    }
    const selected = player.supportArea.filter(
      (support) =>
        uniqueIds.includes(support.card.instanceId) &&
        (effect.cardType === undefined ||
          support.card.type === effect.cardType) &&
        (effect.energyColor === undefined ||
          support.card.energyColor === effect.energyColor) &&
        (effect.maxLevel === undefined ||
          (support.card.type === 'cookie' &&
            support.card.level <= effect.maxLevel)),
    )
    if (selected.length !== uniqueIds.length) {
      throw new GameRuleError('選擇的卡片不在支援區。')
    }
    if (effect.keepCount !== undefined) {
      const returned = player.supportArea.filter(
        (support) => !uniqueIds.includes(support.card.instanceId),
      )
      if (returned.length === 0) return state
      return markSupportAreaDecreased(updatePlayer(state, {
        ...player,
        supportArea: selected,
        hand: [...player.hand, ...returned.map((support) => support.card)],
      }), playerId)
    }
    if (selected.length === 0) return state
    return markSupportAreaDecreased(updatePlayer(state, {
      ...player,
      supportArea: player.supportArea.filter(
        (support) => !uniqueIds.includes(support.card.instanceId),
      ),
      hand: [...player.hand, ...selected.map((support) => support.card)],
    }), playerId)
  }


  if (effect.kind === 'hand-to-support') {
    const player = state.players[context.sourcePlayerId]
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length !== selectedTargetIds.length) {
      throw new GameRuleError('不能重複選擇同一張手牌放入支援區。')
    }
    const minimum = effect.optional ? 0 : effect.amount
    if (uniqueIds.length < minimum || uniqueIds.length > effect.amount) {
      throw new GameRuleError(
        effect.optional
          ? `最多選擇 ${effect.amount} 張手牌。`
          : `必須選擇 ${effect.amount} 張手牌。`,
      )
    }
    const selected = player.hand.filter(
      (card) =>
        card.instanceId !== context.sourceInstanceId &&
        uniqueIds.includes(card.instanceId) &&
        (effect.energyColor === undefined ||
          card.energyColor === effect.energyColor) &&
        (effect.keyword === undefined ||
          card.keywords?.includes(effect.keyword)),
    )
    if (selected.length !== uniqueIds.length) {
      throw new GameRuleError('選擇的卡片不在手牌中。')
    }
    if (selected.length === 0) return state
    return updatePlayer(state, {
      ...player,
      hand: player.hand.filter(
        (card) => !uniqueIds.includes(card.instanceId),
      ),
      supportArea: [
        ...player.supportArea,
        ...selected.map((card) => ({ card, rested: effect.rested ?? true })),
      ],
    })
  }


  if (effect.kind === 'trash-to-support') {
    const player = state.players[context.sourcePlayerId]
    const candidates = getTrashToSupportCandidates(state, context, effect)
    const label = effect.cookieOnly === false ? '卡牌' : '餅乾'
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length !== selectedTargetIds.length) {
      throw new GameRuleError('不能重複選擇同一張棄牌區卡牌放入支援區。')
    }
    const min = effect.optional ? 0 : effect.amount
    if (uniqueIds.length < min || uniqueIds.length > effect.amount) {
      throw new GameRuleError(
        effect.optional
          ? `最多選擇 ${effect.amount} 張棄牌區${label}。`
          : `必須選擇 ${effect.amount} 張棄牌區${label}。`,
      )
    }
    const selected = uniqueIds.map((id) =>
      candidates.find((card) => card.instanceId === id),
    )
    if (selected.some((card) => !card)) {
      throw new GameRuleError(`選擇的${label}不是合法的棄牌區候選。`)
    }
    const selectedIds = new Set(uniqueIds)
    const cards = selected as GameCard[]
    const updated = updatePlayer(state, {
      ...player,
      discardPile: player.discardPile.filter(
        (card) => !selectedIds.has(card.instanceId),
      ),
      supportArea: [
        ...player.supportArea,
        ...cards.map((card) => ({
          card,
          rested: effect.rested ?? false,
        })),
      ],
    })
    return updated
  }


  if (effect.kind === 'opponent-rests-support') {
    const targetPlayerId = getOpponentId(context.sourcePlayerId)
    const targetPlayer = state.players[targetPlayerId]
    const candidates = targetPlayer.supportArea.filter(
      (support) => !effect.activeOnly || !support.rested,
    )
    if (candidates.length < effect.amount) {
      return { ...state }
    }
    return {
      ...state,
      pendingOpponentRestSupport: {
        playerId: targetPlayerId,
        count: effect.amount,
        activeOnly: effect.activeOnly,
        sourcePlayerId: context.sourcePlayerId,
        sourceInstanceId: context.sourceInstanceId,
        sourceCardName: context.sourceCardName ??
          state.players[context.sourcePlayerId].battleArea.find(
            (c) => c.card.instanceId === context.sourceInstanceId,
          )?.card.name ?? 'Unknown',
        effectText: effect.kind,
      },
    }
  }


  if (effect.kind === 'set-active') {
    const player = state.players[context.sourcePlayerId]
    if (effect.selectable) {
      const selectedIds = new Set(selectedTargetIds)
      if (
        selectedIds.size !== selectedTargetIds.length ||
        selectedIds.size > effect.supportCount ||
        (effect.optional === false && selectedIds.size !== effect.supportCount)
      ) {
        throw new GameRuleError('Invalid support target.')
      }
      const selected = player.supportArea.filter(
        (support) =>
          (effect.restedOnly === false || support.rested) &&
          (effect.energyColor === undefined ||
            support.card.energyColor === effect.energyColor) &&
          selectedIds.has(support.card.instanceId),
      )
      if (selected.length !== selectedIds.size) {
        throw new GameRuleError('Invalid support target.')
      }
      return {
        ...state,
        players: {
          ...state.players,
          [context.sourcePlayerId]: {
            ...player,
            supportArea: player.supportArea.map((support) =>
              selectedIds.has(support.card.instanceId)
                ? { ...support, rested: false }
                : support,
            ),
          },
        },
      }
    }
    let unRested = 0
    return {
      ...state,
      players: {
        ...state.players,
        [context.sourcePlayerId]: {
          ...player,
          battleArea: player.battleArea.map((b) =>
            b.card.instanceId === context.sourceInstanceId
              ? { ...b, rested: false }
              : b,
          ),
          supportArea: player.supportArea.map((s) => {
            if (
              s.rested &&
              (effect.energyColor === undefined ||
                s.card.energyColor === effect.energyColor) &&
              unRested < effect.supportCount
            ) {
              unRested++
              return { ...s, rested: false }
            }
            return s
          }),
        },
      },
      cookiesSetActiveByEffectThisTurn: {
        ...state.cookiesSetActiveByEffectThisTurn,
        ...Object.fromEntries(player.battleArea.filter(cookie => cookie.card.instanceId === context.sourceInstanceId)
          .map(cookie => [cookie.battleEntryId ?? cookie.card.instanceId, true as const])),
      },
    }
  }



  if (effect.kind === 'rest-cookie') {
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    if (targets.length === 0) return state
    let nextState = state
    for (const [ownerId, ownedTargets] of groupTargetsByOwner(state, targets)) {
      const targetIds = new Set(
        ownedTargets.map((target) => target.card.instanceId),
      )
      nextState = updatePlayer(nextState, {
        ...nextState.players[ownerId],
        battleArea: nextState.players[ownerId].battleArea.map((cookie) =>
          targetIds.has(cookie.card.instanceId)
            ? { ...cookie, rested: true }
            : cookie,
        ),
      })
    }
    return nextState
  }


  if (effect.kind === 'battle-to-support') {
    if (isOpponentBattleMovementPrevented(state, context.sourcePlayerId)) {
      return { ...state }
    }
    const targets = selectEffectTargets(state, context, effect.target, selectedTargetIds)
    const targetPlayerId = getTargetPlayerId(context, effect.target)
      const player = state.players[targetPlayerId]
      const selectedIds = new Set(
        targets.map((target) => target.card.instanceId),
      )
      const movedCards = targets.map((target) => target.card)
      const hpCards = targets.flatMap((target) => target.hpCards)
      const nextState = updatePlayer(state, {
        ...player,
        battleArea: player.battleArea.filter(
          (cookie) => !selectedIds.has(cookie.card.instanceId),
        ),
        supportArea: [
          ...player.supportArea,
          ...movedCards.map((card) => ({ card, rested: effect.rested ?? false })),
        ],
        discardPile: [...player.discardPile, ...hpCards],
      })
      return recordCookieDepartures(
        nextState,
        targetPlayerId,
        movedCards.length,
      )
  }

  const exhaustive: never = effect
  throw new Error(`Unhandled support-and-position effect: ${String((exhaustive as { kind?: unknown })?.kind)}`)
}

const supportAndPositionKinds = [
  'place-source-to-support',
  'set-cookie-active',
  'rest-support',
  'equip-source',
  'support-to-trash',
  'support-to-hand',
  'hand-to-support',
  'trash-to-support',
  'opponent-rests-support',
  'set-active',
  'rest-cookie',
  'battle-to-support',
] as const satisfies readonly SupportAndPositionKind[]

export const SUPPORT_AND_POSITION_HANDLERS = Object.fromEntries(
  supportAndPositionKinds.map((kind) => [
    kind,
    (state: GameState, effect: Extract<CardEffect, { kind: SupportAndPositionKind }>, exec: Parameters<EffectHandlerMap[SupportAndPositionKind]>[2]) =>
      executeSupportAndPositionEffect(state, effect, exec),
  ]),
) as Pick<EffectHandlerMap, SupportAndPositionKind>
