import { recordPresentationStep } from '../presentation'
import { collectAfterDamageEffectsFromIds } from '../afterDamage'
import { collectBreakEntryEffects } from '../break-effect-triggers'
import { GameRuleError } from '../errors'
import { getNonFaintAttachmentTrash, partitionDeckReturn } from '../card-destinations'
import { hiddenHandSlotId } from '../card-visibility'
import {
  defaultShuffle,
  getCookieEffectiveHp,
  getCookieEffectiveLevel,
  getOpponentId,
  recordArenaCookieDeckBottomEntries,
  updatePlayer,
} from '../helpers'
import {
  clearDepartedCookieModifiers,
  recordCookieDepartures,
} from '../replacement'
import { hasCookieOnPlayEffects, markSupportAreaDecreased } from '../skills'
import { getRefreshCandidates } from '../refresh'
import { getAwakenedFaintTrashCards } from '../extra-deck'
import type {
  CardEffect,
  CookieCard,
  CookieInBattle,
  EffectContext,
  EffectDamageTarget,
  GameCard,
  GameState,
  PlayerId,
  PlayerState,
  Shuffle,
} from '../types'
import {
  finishWithDefeat,
  getBreakAreaLevel,
  resolveBasicVictory,
  resolveBreakLevelVictory,
} from '../victory'
import {
  getBreakCount,
  getPlaceHandHpCandidates,
  getDamageAllCandidates,
  isEffectDamagePrevented,
  getBreakToBattleCandidates,
  getSupportToBattleCandidates,
  getBreakToHandBySumCandidates,
  getHandToBreakBySumCandidates,
  getEffectTargetCandidates,
  getEffectSelectionCandidates,
  getSupportEffectCandidates,
  getCookieOwnerId,
  getHandToBattleCandidates,
  getOpponentTrashToBreakCandidates,
  getTargetPlayerId,
  getTrashCookieCandidates,
  getTrashToBreakCandidates,
  getTrashToDeckCandidates,
  getTrashToHandCandidates,
  getTrashToSupportCandidates,
  isBlockedByOpponentEffectProtection,
  isOpponentBattleMovementPrevented,
  selectEffectTargets,
  validateBreakToTrashTargets,
} from './targeting'
import { getEffectDamageAmount } from './combat'
import { createEffectDispatcher, type EffectHandlerMap } from './handlers/registry'
import {
  assertCondition,
  beginEffectDamageSequence,
  checkWindsweptValleyTrigger,
  damagePlayerCookie,
  groupTargetsByOwner,
  markCookieHpReduced,
  placeHandCardOnHp,
  resolveDamageOutcome,
  resolveNonFaintDepartureOutcome,
} from './handlers/shared'
import { DRAW_AND_HAND_HANDLERS } from './handlers/draw-and-hand'
import { EXTRA_AND_DECK_HANDLERS } from './handlers/extra-and-deck'
import { MODIFIER_HANDLERS } from './handlers/modifiers'

export { beginEffectDamageSequence, placeHandCardOnHp, resolveDamageOutcome }

type RemainingCoreKind = Exclude<
  CardEffect['kind'],
  | keyof typeof DRAW_AND_HAND_HANDLERS
  | keyof typeof EXTRA_AND_DECK_HANDLERS
  | keyof typeof MODIFIER_HANDLERS
>

const executeRemainingCoreEffect = (
  state: GameState,
  effect: Extract<CardEffect, { kind: RemainingCoreKind }>,
  { context, selectedTargetIds, shuffle }: Parameters<EffectHandlerMap[RemainingCoreKind]>[2],
): GameState => {

  if (effect.kind === 'damage-all') {
    const targetPlayerId =
      effect.side === 'self'
        ? context.sourcePlayerId
        : getOpponentId(context.sourcePlayerId)
    const targetPlayer = state.players[targetPlayerId]
    const previousBattleAreaCount = targetPlayer.battleArea.length
    const baseDamageAmount = getEffectDamageAmount(state, context, effect.amount)
    // 官方裁定：即使不「選擇」目標的全場效果，仍屬對手效果，不能影響 BS3-115 保護餅乾。
    // BS3-082：prevent-effect-damage 保護的餅乾也不受效果傷害。
    const targets = targetPlayer.battleArea.filter(
      (cookie) =>
        !isBlockedByOpponentEffectProtection(
          cookie,
          targetPlayerId,
          context.sourcePlayerId,
        ) &&
        !isEffectDamagePrevented(state, cookie, targetPlayerId) &&
        (!effect.excludeSource || cookie.card.instanceId !== context.sourceInstanceId) &&
        (!effect.excludeCardName || cookie.card.name !== effect.excludeCardName) &&
        (effect.minRemainingHp === undefined ||
          getCookieEffectiveHp(cookie) >= effect.minRemainingHp),
    )

    if (effect.sequential) {
      if (!effect.target) throw new GameRuleError('Sequential damage requires a target selector.')
      const candidates = getDamageAllCandidates(state, context, effect)
      const selectedIds = [...new Set(selectedTargetIds)]
      if (selectedIds.length !== selectedTargetIds.length || selectedIds.length !== candidates.length ||
          selectedIds.some(id => !candidates.some(cookie => cookie.card.instanceId === id))) {
        throw new GameRuleError('Select every legal damage target exactly once, in resolution order.')
      }
      const orderedTargets = selectedIds.map(instanceId => ({
        playerId: getCookieOwnerId(state, instanceId)!,
        instanceId,
        damage: getEffectDamageAmount(state, context, effect.amount, instanceId),
      }))
      return beginEffectDamageSequence(state, context, orderedTargets, true) ?? state
    }
    if (effect.side === 'either') throw new GameRuleError('Cross-player all-Cookie damage requires ordered resolution.')

    const effectDamageTargets: EffectDamageTarget[] = targets.map((target) => ({
      playerId: targetPlayerId,
      instanceId: target.card.instanceId,
      damage: getEffectDamageAmount(
        state,
        context,
        effect.amount,
        target.card.instanceId,
      ),
    }))
    const pendingEffectDamage = beginEffectDamageSequence(
      state,
      context,
      effectDamageTargets,
    )
    if (pendingEffectDamage) return pendingEffectDamage

    const damagedPlayer = targets.reduce(
      (player, target) =>
        damagePlayerCookie(
          player,
          target.card.instanceId,
          effectDamageTargets.find(
            (entry) => entry.instanceId === target.card.instanceId,
          )?.damage ?? baseDamageAmount,
        ),
      targetPlayer,
    )
    const departedCount =
      previousBattleAreaCount - damagedPlayer.battleArea.length
    const departedCookieCards = targets
      .filter(
        (target) =>
          !damagedPlayer.battleArea.some(
            (cookie) => cookie.card.instanceId === target.card.instanceId,
          ),
      )
      .map((target) => target.card)

    let damageState = markCookieHpReduced(
      {
        ...state,
        players: {
          ...state.players,
          [targetPlayerId]: damagedPlayer,
        },
      },
      targetPlayerId,
      effectDamageTargets
        .filter(({ damage }) => damage > 0)
        .map(({ instanceId }) => instanceId),
    )
    const sourceCookie = state.players[context.sourcePlayerId].battleArea.find(
      (cookie) => cookie.card.instanceId === context.sourceInstanceId,
    )
    if (
      sourceCookie?.card.keywords?.includes('arena') &&
      effectDamageTargets.some(({ damage }) => damage > 0)
    ) {
      damageState = {
        ...damageState,
        arenaCookieDealtEffectDamageThisTurn: {
          ...(damageState.arenaCookieDealtEffectDamageThisTurn ?? {}),
          [context.sourcePlayerId]: true,
        },
      }
    }
    damageState = resolveDamageOutcome(
      damageState,
      targetPlayerId,
      departedCount,
      departedCookieCards,
    )
    const damagedInstanceIds = targets.map((t) => t.card.instanceId)
    return collectAfterDamageEffectsFromIds(damageState, damagedInstanceIds)
  }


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

  if (effect.kind === 'break-to-trash') {
    validateBreakToTrashTargets(
      state,
      context,
      effect,
      selectedTargetIds,
    )

    const sourcePlayer = state.players[context.sourcePlayerId]
    const selectedIds = new Set(selectedTargetIds)

    if (selectedIds.size === 0) {
      return { ...state }
    }

    const updatedPlayer: PlayerState = {
      ...sourcePlayer,
      breakArea: sourcePlayer.breakArea.filter(
        (card) => !selectedIds.has(card.instanceId),
      ),
      discardPile: [
        ...sourcePlayer.discardPile,
        ...sourcePlayer.breakArea.filter((card) =>
          selectedIds.has(card.instanceId),
        ),
      ],
    }

    const updatedState = updatePlayer(state, updatedPlayer)

    if (updatedState.status !== 'playing') {
      return updatedState
    }

    return resolveBasicVictory(updatedState)
  }

  if (effect.kind === 'trash-to-break') {
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length !== effect.amount) {
      throw new GameRuleError('選擇的棄牌區餅乾數量不合法。')
    }
    const candidates = getTrashToBreakCandidates(state, context, effect)
    const candidateIds = new Set(candidates.map((card) => card.instanceId))
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的棄牌區餅乾不合法。')
    }
    const player = state.players[context.sourcePlayerId]
    const selected = player.discardPile.filter((card) =>
      uniqueIds.includes(card.instanceId),
    ) as CookieCard[]
    const departingSource = effect.sourceToTrashFirst
      ? player.breakArea.find((card) => card.instanceId === context.sourceInstanceId)
      : undefined
    if (effect.sourceToTrashFirst && !departingSource) {
      throw new GameRuleError('來源餅乾必須仍在休息區，才能交換棄牌區餅乾。')
    }
    return updatePlayer(state, {
      ...player,
      discardPile: [
        ...player.discardPile.filter((card) => !uniqueIds.includes(card.instanceId)),
        ...(departingSource ? [departingSource] : []),
      ],
      breakArea: [
        ...player.breakArea.filter((card) => card !== departingSource),
        ...selected,
      ],
    })
  }

  if (effect.kind === 'gain-hp') {
    const divisor = effect.perBreakCard?.divisor ?? 1
    if (!Number.isInteger(divisor) || divisor < 1) throw new GameRuleError('補 HP 的休息區分組張數必須為正整數。')
    const gainedAmount = effect.perBreakCard
      ? Math.floor(getBreakCount(state, context.sourcePlayerId, {
          minBreakLevel: effect.perBreakCard.minLevel,
          exactBreakLevel: effect.perBreakCard.exactLevel,
          breakEnergyColor: effect.perBreakCard.energyColor,
          keyword: effect.perBreakCard.keyword,
        }) / divisor) *
        effect.amount
      : effect.amount
    if (gainedAmount === 0) return { ...state }
    const targetSelector = effect.target ?? { side: 'self' as const, min: 0, max: 1 }
    const targetPlayerId = getTargetPlayerId(
      context,
      targetSelector,
    )
    if (state.preventHpGainThisTurn?.[targetPlayerId]) {
      return state
    }
    const player = state.players[targetPlayerId]
    const isOptionalTarget =
      !targetSelector.sourceOnly && targetSelector.min === 0
    const targetInstanceIds = targetSelector.sourceOnly
      ? [context.sourceInstanceId]
      : effect.target !== undefined || selectedTargetIds.length > 0
        ? selectEffectTargets(state, context, targetSelector, selectedTargetIds).map(
            (target) => target.card.instanceId,
          )
        : [
            state.pendingBattle?.damageTargetInstanceId ??
              state.pendingBattle?.targetInstanceId,
          ].filter((instanceId): instanceId is string => Boolean(instanceId))
    if (targetSelector.allMatching) {
      const candidateIds = getEffectTargetCandidates(state, context, targetSelector)
        .map((candidate) => candidate.card.instanceId)
      const selectedIds = new Set(targetInstanceIds)
      if (
        selectedIds.size !== targetInstanceIds.length ||
        selectedIds.size !== candidateIds.length ||
        candidateIds.some((instanceId) => !selectedIds.has(instanceId))
      ) {
        throw new GameRuleError('必須選擇所有符合條件的餅乾。')
      }
    }
    if (targetInstanceIds.length === 0) {
      if (isOptionalTarget) return { ...state }
      throw new GameRuleError('增加 HP 需要明確目標餅乾。')
    }
    const targetIndexes = targetInstanceIds.map((targetInstanceId) =>
      player.battleArea.findIndex(
        (cookie) => cookie.card.instanceId === targetInstanceId,
      ),
    )
    if (targetIndexes.some((targetIndex) => targetIndex < 0)) {
      // A pending effect can outlive its source in a public zone. Its fixed
      // "this Cookie" recipient cannot gain HP after leaving the Battle Area.
      // Explicit mandatory selections must still be validated and rejected.
      if (isOptionalTarget || targetSelector.sourceOnly) return { ...state }
      throw new GameRuleError('增加 HP 的目標餅乾不在戰鬥區。')
    }
    const gainedCards = player.deck.slice(0, gainedAmount * targetInstanceIds.length)
    let nextCardIndex = 0
    const gainedCardsByTarget = new Map<string, GameCard[]>()
    const pendingHpGains: Array<{ targetInstanceId: string; amount: number }> = []
    for (const targetInstanceId of targetInstanceIds) {
      const targetCards = gainedCards.slice(nextCardIndex, nextCardIndex + gainedAmount)
      nextCardIndex += targetCards.length
      gainedCardsByTarget.set(targetInstanceId, targetCards)
      const remainingAmount = gainedAmount - targetCards.length
      if (remainingAmount > 0) {
        pendingHpGains.push({ targetInstanceId, amount: remainingAmount })
      }
    }
    const updatedState = updatePlayer(state, {
      ...player,
      deck: player.deck.slice(gainedCards.length),
      battleArea: player.battleArea.map((cookie) =>
        gainedCardsByTarget.has(cookie.card.instanceId)
          ? {
              ...cookie,
              hpCards: [
                ...cookie.hpCards,
                ...(gainedCardsByTarget.get(cookie.card.instanceId) ?? []),
              ],
            }
          : cookie,
      ),
    })
    const nextState: GameState = {
      ...updatedState,
      cookiesGainedHpThisTurn: {
        ...(updatedState.cookiesGainedHpThisTurn ?? {}),
        [context.sourcePlayerId]: true,
      },
    }
    if (nextState.players[targetPlayerId].deck.length > 0) return nextState
    if (getRefreshCandidates(nextState, targetPlayerId).length === 0) {
      return finishWithDefeat(nextState, targetPlayerId, 'refresh-unavailable')
    }
    return {
      ...nextState,
      pendingRefresh: {
        playerId: targetPlayerId,
        remainingDraws: 0,
        ...(pendingHpGains.length === 1
          ? {
              remainingHpGain: {
                ...pendingHpGains[0],
              },
            }
          : pendingHpGains.length > 1
            ? { remainingHpGains: pendingHpGains }
          : {}),
      },
    }
  }

  if (effect.kind === 'hand-to-break') {
    const player = state.players[context.sourcePlayerId]
    const revealedIds = effect.revealedCardOnly
      ? state.costRecord?.revealedHandSourceInstanceId === context.sourceInstanceId
        ? state.costRecord.revealedHandCardInstanceIds ?? []
        : []
      : undefined
    if (effect.revealedCardOnly && selectedTargetIds.length > 0) {
      throw new GameRuleError('展示後放入休息區不接受新的手牌選擇。')
    }
    if (effect.revealedCardOnly && (revealedIds?.length ?? 0) === 0) {
      throw new GameRuleError('沒有可放入休息區的展示手牌。')
    }
    const uniqueIds = [...new Set(revealedIds ?? selectedTargetIds)]
    const minimum = effect.optional ? 0 : effect.amount
    if (uniqueIds.length < minimum || uniqueIds.length > effect.amount) {
      throw new GameRuleError('Invalid hand target.')
    }
    const selected = player.hand.filter((card) => {
      if (!uniqueIds.includes(card.instanceId)) return false
      if (card.type !== 'cookie') return false
      if (effect.nonCookieOnly) return false
      if (effect.energyColor !== undefined && card.energyColor !== effect.energyColor) return false
      if (effect.keyword !== undefined && !card.keywords?.includes(effect.keyword)) return false
      if (effect.minLevel !== undefined && card.level < effect.minLevel) return false
      if (effect.maxLevel !== undefined && card.level > effect.maxLevel) return false
      return true
    })
    if (selected.length !== uniqueIds.length) {
      throw new GameRuleError('Invalid hand target.')
    }
    const updatedState = updatePlayer(state, {
      ...player,
      hand: player.hand.filter((card) => !uniqueIds.includes(card.instanceId)),
      breakArea: [...player.breakArea, ...(selected as CookieCard[])],
    })
    return updatedState
  }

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

  if (effect.kind === 'opponent-trash-to-break') {
    const opponentId = getOpponentId(context.sourcePlayerId)
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length > effect.max) {
      throw new GameRuleError(`最多只能選擇 ${effect.max} 張對手棄牌區卡牌。`)
    }
    if (uniqueIds.length === 0) return { ...state }
    const candidateIds = new Set(
      getOpponentTrashToBreakCandidates(state, context, effect).map(
        (card) => card.instanceId,
      ),
    )
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的卡牌不在對手棄牌區的合法範圍內。')
    }
    const opponent = state.players[opponentId]
    const selectedSet = new Set(uniqueIds)
    const moved = opponent.discardPile.filter((card) =>
      selectedSet.has(card.instanceId),
    ) as CookieCard[]
    // 進入休息區會推進對手的 break 等級，必須走與其他休息區移動相同的勝負判定。
    return resolveBreakLevelVictory(
      updatePlayer(state, {
        ...opponent,
        discardPile: opponent.discardPile.filter(
          (card) => !selectedSet.has(card.instanceId),
        ),
        breakArea: [...opponent.breakArea, ...moved],
      }),
    )
  }

  if (effect.kind === 'break-to-hand') {
    const player = state.players[context.sourcePlayerId]
    const uniqueIds = [...new Set(selectedTargetIds)]
    const minimum = effect.optional ? 0 : effect.amount
    if (uniqueIds.length < minimum || uniqueIds.length > effect.amount) {
      throw new GameRuleError('Invalid break target.')
    }
    const candidateIds = new Set(
      getEffectSelectionCandidates(state, context, effect).map(
        (card) => card.instanceId,
      ),
    )
    const selected = player.breakArea.filter(
      (card) =>
        uniqueIds.includes(card.instanceId) && candidateIds.has(card.instanceId),
    )
    if (selected.length !== uniqueIds.length) {
      throw new GameRuleError('Invalid break target.')
    }
    return updatePlayer(state, {
      ...player,
      breakArea: player.breakArea.filter((card) => !uniqueIds.includes(card.instanceId)),
      hand: [...player.hand, ...selected],
    })
  }

  if (effect.kind === 'hand-to-hp') {
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    if (state.preventHpGainThisTurn?.[targetPlayerId]) return state
    if (effect.selectTarget) {
      // 兩階段（BS4-044 千年寺）：第一階段只選目標餅乾，驗證合法後即結束；
      // 放置手牌由第二階段（pendingAbilityEffect.pendingPlace → placeHandCardOnHp）
      // 執行，未選目標則整個效果略過。
      const targetCandidates = getEffectTargetCandidates(
        state,
        context,
        effect.target,
      )
      const selectedTargets = targetCandidates.filter((cookie) =>
        selectedTargetIds.includes(cookie.card.instanceId),
      )
      if (
        selectedTargets.length > effect.target.max ||
        selectedTargets.length < effect.target.min ||
        selectedTargets.length !== selectedTargetIds.length
      ) {
        throw new GameRuleError('Invalid HP target.')
      }
      if (selectedTargets.length && effect.handPlacementRequired && getPlaceHandHpCandidates(state, context.sourcePlayerId, effect).length === 0) {
        throw new GameRuleError('沒有符合條件的手牌可放置 HP。')
      }
      return state
    }
    const handOwnerId = effect.handSide === 'opponent'
      ? getOpponentId(context.sourcePlayerId)
      : context.sourcePlayerId
    const player = state.players[handOwnerId]
    if (selectedTargetIds.length === 0 && effect.optional) return state
    if (selectedTargetIds.length !== 1) throw new GameRuleError('必須選擇 1 張手牌。')
    const selectedId = selectedTargetIds[0]
    const selected = player.hand.find((card, index) =>
      effect.handSide === 'opponent'
        ? hiddenHandSlotId(handOwnerId, index) === selectedId
        : card.instanceId === selectedId,
    )
    const targetId = effect.target.sourceOnly
      ? context.sourceInstanceId
      : state.pendingBattle?.targetInstanceId
    if (!selected || !targetId) {
      throw new GameRuleError('Invalid hand target.')
    }
    if (effect.energyColor !== undefined && selected.energyColor !== effect.energyColor) {
      throw new GameRuleError('Invalid hand target.')
    }
    const targetPlayer = state.players[targetPlayerId]
    if (!targetPlayer.battleArea.some((cookie) => cookie.card.instanceId === targetId)) {
      throw new GameRuleError('Invalid HP target.')
    }
    let nextState = updatePlayer(state, {
      ...player,
      hand: player.hand.filter((card) => card.instanceId !== selected.instanceId),
    })
    const targetPlayerAfterHand = nextState.players[targetPlayerId]
    nextState = updatePlayer(nextState, {
      ...targetPlayerAfterHand,
      battleArea: targetPlayerAfterHand.battleArea.map((cookie) =>
        cookie.card.instanceId === targetId
          ? {
              ...cookie,
              hpCards: effect.hpPlacement === 'bottom'
                ? [selected, ...cookie.hpCards]
                : [...cookie.hpCards, selected],
              ...(effect.faceUp ? { faceUpHpCardInstanceIds: [
                ...(cookie.faceUpHpCardInstanceIds ?? []), selected.instanceId,
              ] } : {}),
            }
          : cookie,
      ),
    })
    if (handOwnerId === targetPlayerId) return nextState
    const existing = nextState.foreignHpCardInstanceIds?.[targetId] ?? []
    return {
      ...nextState,
      foreignHpCardInstanceIds: {
        ...(nextState.foreignHpCardInstanceIds ?? {}),
        [targetId]: [...new Set([...existing, selected.instanceId])],
      },
    }
  }

  if (effect.kind === 'hp-to-hand') {
    const targets = selectEffectTargets(state, context, effect.target, selectedTargetIds)
    if (targets.length === 0) return { ...state }
    const target = targets[0]
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const player = state.players[targetPlayerId]
    const moved = target.hpCards.slice(-effect.amount)
    const remaining = target.hpCards.slice(0, Math.max(0, target.hpCards.length - moved.length))
    if (remaining.length === 0) {
      const updated = updatePlayer(state, {
        ...player,
        battleArea: player.battleArea.filter((cookie) => cookie.card.instanceId !== target.card.instanceId),
        breakArea: [...player.breakArea, target.card],
        hand: [...player.hand, ...moved],
      })
      return resolveDamageOutcome(updated, targetPlayerId, 1, [target.card])
    }
    return updatePlayer(state, {
      ...player,
      battleArea: player.battleArea.map((cookie) =>
        cookie.card.instanceId === target.card.instanceId
          ? { ...cookie, hpCards: remaining }
          : cookie,
      ),
      hand: [...player.hand, ...moved],
    })
  }

  if (effect.kind === 'cycle-hp') {
    const targetCandidates = getEffectTargetCandidates(
      state,
      context,
      effect.target,
    )
    const player = state.players[context.sourcePlayerId]
    const selectedTargets = targetCandidates.filter((cookie) =>
      selectedTargetIds.includes(cookie.card.instanceId),
    )
    if (
      selectedTargets.length > effect.target.max ||
      selectedTargets.length < effect.target.min ||
      selectedTargets.length !== selectedTargetIds.length
    ) {
      throw new GameRuleError('Invalid HP cycle target.')
    }
    // 第一階段「最多 1 個」：不選目標時整個技能直接結束（不進入第二階段）。
    if (selectedTargets.length === 0) return state

    const target = selectedTargets[0]
    const moved = target.hpCards.slice(-1)
    const remaining = target.hpCards.slice(0, -1)
    if (remaining.length === 0) {
      const updated = updatePlayer(state, {
        ...player,
        battleArea: player.battleArea.filter(
          (cookie) => cookie.card.instanceId !== target.card.instanceId,
        ),
        breakArea: [...player.breakArea, target.card],
        hand: [...player.hand, ...moved],
        discardPile: [...player.discardPile, ...(target.equippedCards ?? [])],
      })
      return resolveDamageOutcome(updated, context.sourcePlayerId, 1, [target.card])
    }

    return updatePlayer(state, {
      ...player,
      hand: [...player.hand, ...moved],
      battleArea: player.battleArea.map((cookie) =>
        cookie.card.instanceId === target.card.instanceId
          ? { ...cookie, hpCards: remaining }
          : cookie,
      ),
    })
  }

  if (effect.kind === 'transfer-hp') {
    // A Trap may steal an opponent Cookie's HP onto an explicitly selected
    // Cookie of its owner's side.  In that form selectedTargetIds carries the
    // donor first and the receiver second; the legacy form still uses the
    // effect source Cookie as its receiver.
    if (effect.receiverTarget) {
      const uniqueIds = [...new Set(selectedTargetIds)]
      if (uniqueIds.length !== selectedTargetIds.length) {
        throw new GameRuleError('HP 搬移不能重複選擇同一張餅乾。')
      }
      if (uniqueIds.length !== 0 && uniqueIds.length !== 2) {
        throw new GameRuleError('HP 搬移必須同時選擇供牌與接收牌，不能只選一張。')
      }
    }
    const donorTargetIds = effect.receiverTarget
      ? selectedTargetIds.slice(0, 1)
      : selectedTargetIds
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      donorTargetIds,
    )
    if (targets.length === 0) return { ...state }
    const target = targets[0]
    const sourceOwnerId = getCookieOwnerId(state, context.sourceInstanceId)
    const sourcePlayer = sourceOwnerId ? state.players[sourceOwnerId] : undefined
    const source = sourcePlayer?.battleArea.find(
      (cookie) => cookie.card.instanceId === context.sourceInstanceId,
    )
    const explicitReceiver = effect.receiverTarget
      ? selectEffectTargets(
          state,
          context,
          effect.receiverTarget,
          selectedTargetIds.slice(1, 2),
        )[0]
      : undefined
    if (!source && !explicitReceiver) return { ...state }
    const donor = effect.direction === 'to-source'
      ? target
      : (source ?? explicitReceiver!)
    const receiver = effect.direction === 'to-source'
      ? (explicitReceiver ?? source!)
      : target
    if (donor.card.instanceId === receiver.card.instanceId) {
      throw new GameRuleError('HP 搬移的供牌與接收牌必須是不同餅乾。')
    }
    const moved = donor.hpCards.slice(-effect.amount)
    if (moved.length === 0) return { ...state }
    const donorRemaining = donor.hpCards.slice(
      0,
      donor.hpCards.length - moved.length,
    )
    const donorFaints = donorRemaining.length === 0
    const donorOwnerId = getCookieOwnerId(state, donor.card.instanceId)
    const receiverOwnerId = getCookieOwnerId(state, receiver.card.instanceId)
    if (!donorOwnerId || !receiverOwnerId) return { ...state }
    if (state.preventHpGainThisTurn?.[receiverOwnerId]) return state
    let updated = state
    const updateOwner = (ownerId: PlayerId): void => {
      const owner = updated.players[ownerId]
      updated = updatePlayer(updated, {
        ...owner,
        battleArea: owner.battleArea.flatMap((cookie) => {
          if (cookie.card.instanceId === donor.card.instanceId) {
            return donorFaints ? [] : [{ ...cookie, hpCards: donorRemaining }]
          }
          if (cookie.card.instanceId === receiver.card.instanceId) {
            return [{
              ...cookie,
              hpCards: effect.hpPlacement === 'bottom'
                ? [...moved, ...cookie.hpCards]
                : [...cookie.hpCards, ...moved],
              ...(effect.faceUp ? { faceUpHpCardInstanceIds: [
                ...(cookie.faceUpHpCardInstanceIds ?? []), ...moved.map((card) => card.instanceId),
              ] } : {}),
            }]
          }
          return [cookie]
        }),
        breakArea:
          donorFaints && ownerId === donorOwnerId
            ? [...owner.breakArea, donor.card]
            : owner.breakArea,
      })
    }
    updateOwner(donorOwnerId)
    if (receiverOwnerId !== donorOwnerId) updateOwner(receiverOwnerId)
    const movedIds = new Set(moved.map((card) => card.instanceId))
    const foreignHp = Object.fromEntries(
      Object.entries(updated.foreignHpCardInstanceIds ?? {}).map(([cookieId, ids]) => [
        cookieId,
        ids.filter((id) => !movedIds.has(id)),
      ]),
    ) as Record<string, string[]>
    if (donorOwnerId !== receiverOwnerId) {
      foreignHp[receiver.card.instanceId] = [
        ...new Set([
          ...(foreignHp[receiver.card.instanceId] ?? []),
          ...movedIds,
        ]),
      ]
    }
    updated = { ...updated, foreignHpCardInstanceIds: foreignHp }
    return donorFaints
      ? resolveDamageOutcome(updated, donorOwnerId, 1, [donor.card])
      : updated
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

  if (effect.kind === 'trash-to-deck-all') {
    const playerIds = effect.side === 'both'
      ? [context.sourcePlayerId, getOpponentId(context.sourcePlayerId)]
      : [context.sourcePlayerId]
    let nextState = state
    for (const playerId of playerIds) {
      const player = nextState.players[playerId]
      if (player.discardPile.length === 0) continue
      const returned = partitionDeckReturn(player.discardPile)
      nextState = updatePlayer(nextState, {
        ...player,
        discardPile: [],
        deck: shuffle([...player.deck, ...returned.mainDeck]),
        extraDeck: [...(player.extraDeck ?? []), ...returned.extraDeck],
      })
    }
    for (const thenEffect of effect.thenEffects ?? []) {
      nextState = executeCardEffect(
        nextState,
        context,
        thenEffect,
        selectedTargetIds,
        shuffle,
      )
      if (nextState.status !== 'playing') break
    }
    return nextState
  }

  if (effect.kind === 'support-to-hp') {
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    if (state.preventHpGainThisTurn?.[targetPlayerId]) return state
    if (effect.selectTarget) {
      const player = state.players[context.sourcePlayerId]
      const supportCandidates = player.supportArea.filter(
        (support) =>
          effect.energyColor === undefined ||
          support.card.energyColor === effect.energyColor,
      )
      const targetCandidates = getEffectTargetCandidates(
        state,
        context,
        effect.target,
      )
      const selectedSupports = supportCandidates.filter((support) =>
        selectedTargetIds.includes(support.card.instanceId),
      )
      const selectedTargets = targetCandidates.filter((cookie) =>
        selectedTargetIds.includes(cookie.card.instanceId),
      )
      if (
        selectedSupports.length !== 1 ||
        selectedTargets.length !== 1 ||
        selectedSupports.length + selectedTargets.length !== selectedTargetIds.length
      ) {
        if (effect.optional && selectedTargetIds.length === 0) return state
        throw new GameRuleError('Invalid support or HP target.')
      }
      const support = selectedSupports[0]
      const target = selectedTargets[0]
      return updatePlayer(state, {
        ...player,
        supportArea: player.supportArea.filter(
          (entry) => entry.card.instanceId !== support.card.instanceId,
        ),
        battleArea: player.battleArea.map((cookie) =>
          cookie.card.instanceId === target.card.instanceId
            ? { ...cookie, hpCards: [...cookie.hpCards, support.card] }
            : cookie,
        ),
      })
    }
    const player = state.players[context.sourcePlayerId]
    const selectedId = selectedTargetIds[0]
    const support = player.supportArea.find((entry) => entry.card.instanceId === selectedId)
    const targetId = effect.target.sourceOnly
      ? context.sourceInstanceId
      : selectedTargetIds[1]
    if (!support || !targetId) {
      if (effect.optional) return { ...state }
      throw new GameRuleError('Invalid support target.')
    }
    if (effect.energyColor !== undefined && support.card.energyColor !== effect.energyColor) {
      throw new GameRuleError('Invalid support target.')
    }
    const target = player.battleArea.find((cookie) => cookie.card.instanceId === targetId)
    if (!target) throw new GameRuleError('Invalid HP target.')
    return updatePlayer(state, {
      ...player,
      supportArea: player.supportArea.filter((entry) => entry.card.instanceId !== selectedId),
      battleArea: player.battleArea.map((cookie) =>
        cookie.card.instanceId === targetId
          ? { ...cookie, hpCards: [...cookie.hpCards, support.card] }
          : cookie,
      ),
    })
  }

  if (effect.kind === 'battle-to-deck-top') {
    if (isOpponentBattleMovementPrevented(state, context.sourcePlayerId)) {
      return { ...state }
    }
    const targets = selectEffectTargets(state, context, effect.target, selectedTargetIds).filter(
      (cookie) =>
        !isOpponentBattleMovementPrevented(
          state,
          context.sourcePlayerId,
          cookie.card.instanceId,
        ),
    )
    if (targets.length === 0) return { ...state }
    let nextState = state
    for (const [ownerId, ownedTargets] of groupTargetsByOwner(state, targets)) {
      const player = nextState.players[ownerId]
      const movedIds = new Set(ownedTargets.map((target) => target.card.instanceId))
      const returned = partitionDeckReturn(ownedTargets.map((target) => target.card))
      const hpCards = ownedTargets.flatMap(getNonFaintAttachmentTrash)
      const updated = updatePlayer(nextState, {
        ...player,
        battleArea: player.battleArea.filter((cookie) => !movedIds.has(cookie.card.instanceId)),
        deck: [...returned.mainDeck, ...player.deck],
        extraDeck: [...(player.extraDeck ?? []), ...returned.extraDeck],
        discardPile: [...player.discardPile, ...hpCards],
      })
      nextState = resolveNonFaintDepartureOutcome(
        updated,
        ownerId,
        ownedTargets.length,
      )
      if (returned.mainDeck.length > 0) nextState = {
        ...nextState,
        cookiesPlacedFromBattleToDeckThisTurn: {
          ...(nextState.cookiesPlacedFromBattleToDeckThisTurn ?? {}),
          [ownerId]: true,
        },
      }
      if (nextState.status !== 'playing') break
    }
    return nextState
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

  if (effect.kind === 'rest-support-and-damage') {
    const supportPlayerId =
      effect.supportSide === 'opponent'
        ? getOpponentId(context.sourcePlayerId)
        : context.sourcePlayerId
    const supportPlayer = state.players[supportPlayerId]
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const targetPlayer = state.players[targetPlayerId]
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length > effect.supportAmount + effect.target.max) {
      throw new GameRuleError('Invalid support or damage target.')
    }

    const selectedSupports = supportPlayer.supportArea.filter(
      (support) =>
        uniqueIds.includes(support.card.instanceId) &&
        (!effect.activeOnly || !support.rested) &&
        (effect.supportEnergyColor === undefined ||
          support.card.energyColor === effect.supportEnergyColor),
    )
    const selectedTargets = targetPlayer.battleArea.filter((cookie) =>
      uniqueIds.includes(cookie.card.instanceId),
    )
    if (
      selectedSupports.length + selectedTargets.length !== uniqueIds.length ||
      selectedSupports.length > effect.supportAmount ||
      selectedTargets.length > effect.target.max ||
      selectedTargets.length < effect.target.min
    ) {
      throw new GameRuleError('Invalid support or damage target.')
    }

    let nextState = updatePlayer(state, {
      ...supportPlayer,
      supportArea: supportPlayer.supportArea.map((support) =>
        selectedSupports.some(
          (selected) => selected.card.instanceId === support.card.instanceId,
        )
          ? { ...support, rested: true }
          : support,
      ),
    })
    if (selectedTargets.length === 0 || selectedSupports.length === 0) {
      return nextState
    }

    const currentTarget = nextState.players[targetPlayerId].battleArea.find(
      (cookie) => cookie.card.instanceId === selectedTargets[0].card.instanceId,
    )
    if (!currentTarget) return nextState
    const amount = getEffectDamageAmount(
      nextState,
      context,
      selectedSupports.length,
      currentTarget.card.instanceId,
    )
    if (isEffectDamagePrevented(nextState, currentTarget, targetPlayerId)) {
      return nextState
    }
    const pendingEffectDamage = beginEffectDamageSequence(
      nextState,
      context,
      [
        {
          playerId: targetPlayerId,
          instanceId: currentTarget.card.instanceId,
          damage: amount,
        },
      ],
    )
    if (pendingEffectDamage) return pendingEffectDamage

    const previousBattleAreaCount = nextState.players[targetPlayerId].battleArea.length
    const damagedPlayer = damagePlayerCookie(
      nextState.players[targetPlayerId],
      currentTarget.card.instanceId,
      amount,
    )
    const departedCount = previousBattleAreaCount - damagedPlayer.battleArea.length
    const departedCards = damagedPlayer.battleArea.some(
      (cookie) => cookie.card.instanceId === currentTarget.card.instanceId,
    )
      ? []
      : [currentTarget.card]
    nextState = {
      ...nextState,
      players: {
        ...nextState.players,
        [targetPlayerId]: damagedPlayer,
      },
    }
    const damageState = resolveDamageOutcome(
      nextState,
      targetPlayerId,
      departedCount,
      departedCards,
    )
    return collectAfterDamageEffectsFromIds(
      damageState,
      [currentTarget.card.instanceId],
    )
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

  if (effect.kind === 'opponent-battle-to-trash') {
    if (isOpponentBattleMovementPrevented(state, context.sourcePlayerId)) {
      return { ...state }
    }
    const targetPlayerId = getOpponentId(context.sourcePlayerId)
    const targetPlayer = state.players[targetPlayerId]
    const candidates = targetPlayer.battleArea.filter((cookie) => {
      if (
        isOpponentBattleMovementPrevented(
          state,
          context.sourcePlayerId,
          cookie.card.instanceId,
        )
      ) {
        return false
      }
      if (
        isBlockedByOpponentEffectProtection(
          cookie,
          targetPlayerId,
          context.sourcePlayerId,
        )
      ) {
        return false
      }
      if (effect.maxLevel !== undefined && getCookieEffectiveLevel(cookie) > effect.maxLevel) return false
      if (effect.minLevel !== undefined && getCookieEffectiveLevel(cookie) < effect.minLevel) return false
      if (effect.remainingHp !== undefined && cookie.hpCards.length > effect.remainingHp) return false
      return true
    })
    const min = effect.min ?? 1
    if (candidates.length === 0 && selectedTargetIds.length === 0) {
      return { ...state }
    }
    if (
      selectedTargetIds.length < min ||
      selectedTargetIds.length > 1 ||
      new Set(selectedTargetIds).size !== selectedTargetIds.length
    ) {
      throw new GameRuleError('選擇的效果目標數量不合法。')
    }

    const selectedIds = new Set(selectedTargetIds)
    const selected = candidates.filter((c) => selectedIds.has(c.card.instanceId))
    if (selectedTargetIds.length === 0 && min === 0) return { ...state }
    if (selected.length === 0) throw new GameRuleError('選擇的卡牌不是合法目標。')

    const movedIds = new Set(selected.map((c) => c.card.instanceId))
    const movedCards = selected.map((c) => c.card)
    const hpCards = selected.flatMap((c) => c.hpCards)
    const toBreak = effect.destination === 'break'
    const updatedPlayer: PlayerState = {
      ...targetPlayer,
      battleArea: targetPlayer.battleArea.filter((c) => !movedIds.has(c.card.instanceId)),
      ...(toBreak
        ? { breakArea: [...targetPlayer.breakArea, ...movedCards] }
        : {}),
      discardPile: [...targetPlayer.discardPile, ...(toBreak ? hpCards : [...movedCards, ...hpCards])],
    }
    const nextState = updatePlayer(state, updatedPlayer)
    const departedCount = selected.length
    const afterDeparture = resolveNonFaintDepartureOutcome(
      nextState,
      targetPlayerId,
      departedCount,
      toBreak ? [] : movedCards,
    )
    return checkWindsweptValleyTrigger(
      afterDeparture,
      targetPlayerId,
    )
  }

  if (effect.kind === 'make-faint') {
    const candidates = getEffectTargetCandidates(state, context, effect.target)
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length !== selectedTargetIds.length) {
      throw new GameRuleError('選擇的效果目標數量不合法。')
    }
    const min = effect.target.min
    const max = effect.target.max
    if (uniqueIds.length < min || uniqueIds.length > max) {
      throw new GameRuleError('選擇的效果目標數量不合法。')
    }
    if (uniqueIds.length === 0) {
      return { ...state }
    }
    const selectedCookies = uniqueIds.map((instanceId) =>
      candidates.find((cookie) => cookie.card.instanceId === instanceId),
    )
    if (selectedCookies.some((cookie) => !cookie)) {
      throw new GameRuleError('選擇的卡牌不是此效果的合法目標。')
    }
    const targets = selectedCookies as CookieInBattle[]

    let nextState = state
    for (const [ownerId, group] of groupTargetsByOwner(nextState, targets)) {
      const player = nextState.players[ownerId]
      const movedIds = new Set(group.map((c) => c.card.instanceId))
      const departedCards = group.map((c) => c.card)
      const faintTrashCards = group.flatMap((cookie) =>
        getAwakenedFaintTrashCards(cookie, true),
      )
      const updatedPlayer: PlayerState = {
        ...player,
        battleArea: player.battleArea.filter(
          (c) => !movedIds.has(c.card.instanceId),
        ),
        breakArea: [...player.breakArea, ...departedCards],
        discardPile: [
          ...player.discardPile,
          ...faintTrashCards,
        ],
      }
      const updatedState = updatePlayer(nextState, updatedPlayer)
      const faintState = resolveDamageOutcome(
        updatedState,
        ownerId,
        group.length,
        departedCards,
      )
      nextState = checkWindsweptValleyTrigger(faintState, ownerId)
    }
    return nextState
  }

  if (effect.kind === 'field-to-trash') {
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const targetPlayer = state.players[targetPlayerId]

    const stageOnly = effect.stageOnly ?? false
    const battleCandidates =
      stageOnly
        ? []
        : targetPlayer.battleArea.filter((cookie) => {
      const battleMovementPrevented =
        !effect.target.sourceOnly &&
        isOpponentBattleMovementPrevented(
          state,
          context.sourcePlayerId,
          cookie.card.instanceId,
        )
      if (battleMovementPrevented) return false
      if (
        effect.target.sourceOnly &&
        cookie.card.instanceId !== context.sourceInstanceId
      ) {
        return false
      }
      if (
        isBlockedByOpponentEffectProtection(
          cookie,
          targetPlayerId,
          context.sourcePlayerId,
          {
            attackTargetOnly: effect.target.attackTargetOnly,
            attackTargetInstanceId: state.pendingBattle?.targetInstanceId,
          },
        )
      ) {
        return false
      }
      if (
        effect.target.attackTargetOnly &&
        cookie.card.instanceId !== state.pendingBattle?.targetInstanceId
      ) {
        return false
      }
      if (
        effect.target.excludeAttackTarget &&
        cookie.card.instanceId === state.pendingBattle?.targetInstanceId
      ) {
        return false
      }
      if (effect.target.maxLevel !== undefined && getCookieEffectiveLevel(cookie) > effect.target.maxLevel) return false
      if (effect.target.minLevel !== undefined && getCookieEffectiveLevel(cookie) < effect.target.minLevel) return false
      if (
        effect.target.energyColor !== undefined &&
        cookie.card.energyColor !== effect.target.energyColor
      ) return false
      if (
        effect.target.remainingHp !== undefined &&
        cookie.hpCards.length > effect.target.remainingHp
      ) return false
      if (
        effect.target.maxRemainingHp !== undefined &&
        cookie.hpCards.length > effect.target.maxRemainingHp
      ) return false
      return true
    })

    const hasStageOption =
      !effect.target.sourceOnly &&
      (effect.allowStage || stageOnly) &&
      targetPlayer.stage !== null
    const hasBattleOption = battleCandidates.length > 0

    const effectiveTargetIds =
      effect.target.sourceOnly &&
      effect.target.min > 0 &&
      selectedTargetIds.length === 0 &&
      hasBattleOption
        ? [context.sourceInstanceId]
        : effect.autoSelect &&
            selectedTargetIds.length === 0 &&
            (hasBattleOption || hasStageOption)
          ? [
              hasStageOption
                ? targetPlayer.stage!.card.instanceId
                : battleCandidates[0].card.instanceId,
            ]
          : selectedTargetIds

    if (!hasBattleOption && !hasStageOption && effectiveTargetIds.length === 0) {
      return { ...state }
    }
    const uniqueIds = new Set(effectiveTargetIds)
    if (
      uniqueIds.size !== effectiveTargetIds.length ||
      effectiveTargetIds.length < effect.target.min ||
      effectiveTargetIds.length > effect.target.max
    ) {
      throw new GameRuleError('選擇的效果目標數量不合法。')
    }

    if (effectiveTargetIds.length === 0) {
      return { ...state }
    }

    const selectedId = effectiveTargetIds[0]
    const isStageTarget =
      selectedId !== undefined &&
      targetPlayer.stage !== null &&
      selectedId === targetPlayer.stage.card.instanceId

    if (isStageTarget) {
      if (!hasStageOption) throw new GameRuleError('對手沒有場景卡可移除。')
      const stageCard = targetPlayer.stage!.card
      const updatedPlayer: PlayerState = {
        ...targetPlayer,
        stage: null,
        discardPile: [...targetPlayer.discardPile, stageCard],
      }
      return updatePlayer(state, updatedPlayer)
    }

    if (stageOnly) {
      throw new GameRuleError('此效果只能選擇場景卡。')
    }

    const selectedCookie = battleCandidates.find((c) => c.card.instanceId === selectedId)
    if (!selectedCookie) throw new GameRuleError('選擇的卡牌不是合法目標。')
    if (
      isOpponentBattleMovementPrevented(
        state,
        context.sourcePlayerId,
        selectedCookie.card.instanceId,
      )
    ) {
      return { ...state }
    }

    const movedIds = new Set([selectedCookie.card.instanceId])
    const hpCards = getNonFaintAttachmentTrash(selectedCookie)
    const updatedPlayer: PlayerState = {
      ...targetPlayer,
      battleArea: targetPlayer.battleArea.filter((c) => !movedIds.has(c.card.instanceId)),
      discardPile: [...targetPlayer.discardPile, selectedCookie.card, ...hpCards],
    }
    const nextState = updatePlayer(state, updatedPlayer)
    const afterDeparture = resolveNonFaintDepartureOutcome(
      nextState,
      targetPlayerId,
      1,
      [selectedCookie.card],
    )
    return checkWindsweptValleyTrigger(
      afterDeparture,
      targetPlayerId,
    )
  }

  if (effect.kind === 'field-to-trash-all') {
    if (isOpponentBattleMovementPrevented(state, context.sourcePlayerId)) {
      return { ...state }
    }
    const playerIds: PlayerId[] = ['player-one', 'player-two']
    let nextState = state
    for (const playerId of playerIds) {
      const player = nextState.players[playerId]
      const matching = player.battleArea.filter((cookie) => {
        if (
          isOpponentBattleMovementPrevented(
            nextState,
            context.sourcePlayerId,
            cookie.card.instanceId,
          )
        ) {
          return false
        }
        if (
          isBlockedByOpponentEffectProtection(
            cookie,
            playerId,
            context.sourcePlayerId,
          )
        ) {
          return false
        }
        if (effect.maxLevel !== undefined && getCookieEffectiveLevel(cookie) > effect.maxLevel) return false
        if (effect.minLevel !== undefined && getCookieEffectiveLevel(cookie) < effect.minLevel) return false
        return true
      })
      if (matching.length === 0) continue
      const movedIds = new Set(matching.map((c) => c.card.instanceId))
      const hpCards = matching.flatMap(getNonFaintAttachmentTrash)
      const updatedPlayer: PlayerState = {
        ...player,
        battleArea: player.battleArea.filter((c) => !movedIds.has(c.card.instanceId)),
        discardPile: [
          ...player.discardPile,
          ...matching.map((c) => c.card),
          ...hpCards,
        ],
      }
      nextState = updatePlayer(nextState, updatedPlayer)
      nextState = resolveNonFaintDepartureOutcome(
        nextState,
        playerId,
        matching.length,
        matching.map((cookie) => cookie.card),
      )
      nextState = checkWindsweptValleyTrigger(nextState, playerId)
    }
    return nextState
  }

  if (effect.kind === 'field-to-deck-bottom-all') {
    if (isOpponentBattleMovementPrevented(state, context.sourcePlayerId)) {
      return { ...state }
    }
    const playerIds: PlayerId[] = ['player-one', 'player-two']
    let nextState = state
    for (const playerId of playerIds) {
      const player = nextState.players[playerId]
      const matching = player.battleArea.filter((cookie) => {
        if (
          isOpponentBattleMovementPrevented(
            nextState,
            context.sourcePlayerId,
            cookie.card.instanceId,
          )
        ) {
          return false
        }
        if (
          isBlockedByOpponentEffectProtection(
            cookie,
            playerId,
            context.sourcePlayerId,
          )
        ) {
          return false
        }
        if (effect.maxLevel !== undefined && getCookieEffectiveLevel(cookie) > effect.maxLevel) return false
        if (effect.minLevel !== undefined && getCookieEffectiveLevel(cookie) < effect.minLevel) return false
        return true
      })
      if (matching.length === 0) continue
      const movedIds = new Set(matching.map((cookie) => cookie.card.instanceId))
      const returned = partitionDeckReturn(matching.map(cookie => cookie.card))
      nextState = updatePlayer(nextState, {
        ...player,
        battleArea: player.battleArea.filter(
          (cookie) => !movedIds.has(cookie.card.instanceId),
        ),
        deck: [...player.deck, ...returned.mainDeck],
        extraDeck: [...(player.extraDeck ?? []), ...returned.extraDeck],
        discardPile: [
          ...player.discardPile,
          ...matching.flatMap(getNonFaintAttachmentTrash),
        ],
      })
      nextState = resolveNonFaintDepartureOutcome(nextState, playerId, matching.length)
      nextState = recordArenaCookieDeckBottomEntries(nextState, playerId, matching)
      nextState = checkWindsweptValleyTrigger(nextState, playerId)
    }
    return nextState
  }

  if (effect.kind === 'trash-to-hand') {
    if (new Set(selectedTargetIds).size !== selectedTargetIds.length) {
      throw new GameRuleError('不可重複選擇棄牌區的同一張卡。')
    }
    const player = state.players[context.sourcePlayerId]
    const candidates = getTrashToHandCandidates(state, context, effect)
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length > effect.max) {
      throw new GameRuleError(`最多只能選擇 ${effect.max} 張棄牌區卡牌。`)
    }
    if (uniqueIds.length === 0) {
      return { ...state }
    }
    const candidateIds = new Set(candidates.map((card) => card.instanceId))
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的卡牌不在棄牌區的合法範圍內。')
    }
    const selectedSet = new Set(uniqueIds)
    const selected = player.discardPile.filter((card) =>
      selectedSet.has(card.instanceId),
    )
    return updatePlayer(state, {
      ...player,
      discardPile: player.discardPile.filter(
        (card) => !selectedSet.has(card.instanceId),
      ),
      hand: [...player.hand, ...selected],
    })
  }

  if (effect.kind === 'equipped-to-hp') {
    if (new Set(selectedTargetIds).size !== selectedTargetIds.length) {
      throw new GameRuleError('不可重複選擇同一張已裝備卡。')
    }
    if (selectedTargetIds.length > effect.max) {
      throw new GameRuleError(`最多只能選擇 ${effect.max} 張已裝備卡。`)
    }
    if (selectedTargetIds.length === 0) return { ...state }

    const playerId = effect.side === 'opponent'
      ? getOpponentId(context.sourcePlayerId)
      : context.sourcePlayerId
    const player = state.players[playerId]
    const selected = new Set(selectedTargetIds)
    const candidateIds = new Set(
      getEffectSelectionCandidates(state, context, effect).map((card) => card.instanceId),
    )
    if (selectedTargetIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的已裝備卡不在合法範圍內。')
    }

    return updatePlayer(state, {
      ...player,
      battleArea: player.battleArea.map((cookie) => {
        const moved = (cookie.equippedCards ?? []).filter((card) =>
          selected.has(card.instanceId),
        )
        if (moved.length === 0) return cookie
        return {
          ...cookie,
          hpCards: [...cookie.hpCards, ...moved],
          equippedCards: (cookie.equippedCards ?? []).filter((card) =>
            !selected.has(card.instanceId),
          ),
          ...(effect.faceUp ? {
            faceUpHpCardInstanceIds: [
              ...(cookie.faceUpHpCardInstanceIds ?? []),
              ...moved.map((card) => card.instanceId),
            ],
          } : {}),
        }
      }),
    })
  }

  if (effect.kind === 'trash-to-deck') {
    const player = state.players[context.sourcePlayerId]
    const candidates = getTrashToDeckCandidates(state, context, effect)
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length > effect.max) {
      throw new GameRuleError(`最多只能選擇 ${effect.max} 張棄牌區卡牌。`)
    }
    if (uniqueIds.length < (effect.min ?? 0)) {
      throw new GameRuleError(`至少必須選擇 ${effect.min ?? 0} 張棄牌區卡牌。`)
    }
    if (uniqueIds.length === 0) {
      return { ...state }
    }
    const candidateIds = new Set(candidates.map((card) => card.instanceId))
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的卡牌不在棄牌區的合法範圍內。')
    }
    const selectedSet = new Set(uniqueIds)
    const selected = effect.destination === 'bottom'
      ? uniqueIds.map((id) =>
          player.discardPile.find((card) => card.instanceId === id)!,
        )
      : player.discardPile.filter((card) =>
          selectedSet.has(card.instanceId),
        )
    const returned = partitionDeckReturn(selected)
    return updatePlayer(state, {
      ...player,
      discardPile: player.discardPile.filter(
        (card) => !selectedSet.has(card.instanceId),
      ),
      deck:
        effect.destination === 'bottom'
          ? [...player.deck, ...returned.mainDeck]
          : shuffle([...player.deck, ...returned.mainDeck]),
      extraDeck: [...(player.extraDeck ?? []), ...returned.extraDeck],
    })
  }

  if (effect.kind === 'hp-to-support') {
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    if (targets.length === 0) {
      return { ...state }
    }
    const target = targets[0]
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const player = state.players[targetPlayerId]
    const targetIndex = player.battleArea.findIndex(
      (cookie) => cookie.card.instanceId === target.card.instanceId,
    )
    const removeCount = Math.min(effect.amount, target.hpCards.length)
    if (removeCount === 0) {
      return { ...state }
    }
    const removedHpCards = target.hpCards.slice(-removeCount)
    const remainingHpCards = target.hpCards.slice(
      0,
      Math.max(0, target.hpCards.length - removeCount),
    )

    if (remainingHpCards.length === 0) {
      const updatedPlayer: PlayerState = {
        ...player,
        battleArea: player.battleArea.filter(
          (_, index) => index !== targetIndex,
        ),
        breakArea: [...player.breakArea, target.card],
        supportArea: [
          ...player.supportArea,
          ...removedHpCards.map((card) => ({ card, rested: effect.rested ?? false })),
        ],
      }
      return resolveDamageOutcome(
        markCookieHpReduced(
          updatePlayer(state, updatedPlayer),
          targetPlayerId,
          [target.card.instanceId],
        ),
        targetPlayerId,
        1,
        [target.card],
      )
    }

    const updatedPlayer: PlayerState = {
      ...player,
      battleArea: player.battleArea.map((cookie, index) =>
        index === targetIndex
          ? { ...cookie, hpCards: remainingHpCards }
          : cookie,
      ),
      supportArea: [
        ...player.supportArea,
        ...removedHpCards.map((card) => ({ card, rested: effect.rested ?? false })),
      ],
    }
    return markCookieHpReduced(
      updatePlayer(state, updatedPlayer),
      targetPlayerId,
      [target.card.instanceId],
    )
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

  if (effect.kind === 'stage-source-to-deck') {
    const player = state.players[context.sourcePlayerId]
    const sourceStage = player.stage
    if (!sourceStage || sourceStage.card.instanceId !== context.sourceInstanceId) {
      throw new GameRuleError('來源場景卡不在場景區中。')
    }
    return updatePlayer(state, {
      ...player,
      stage: null,
      deck:
        effect.destination === 'top'
          ? [sourceStage.card, ...player.deck]
          : [...player.deck, sourceStage.card],
    })
  }

  if (effect.kind === 'stage-source-to-trash') {
    const player = state.players[context.sourcePlayerId]
    const sourceStage = player.stage
    if (!sourceStage || sourceStage.card.instanceId !== context.sourceInstanceId) {
      throw new GameRuleError('來源場景卡不在場景區中。')
    }
    return updatePlayer(state, {
      ...player,
      stage: null,
      discardPile: [...player.discardPile, sourceStage.card],
    })
  }

  if (effect.kind === 'battle-to-break') {
    if (isOpponentBattleMovementPrevented(state, context.sourcePlayerId)) {
      return { ...state }
    }
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    ).filter(
      (cookie) =>
        !isOpponentBattleMovementPrevented(
          state,
          context.sourcePlayerId,
          cookie.card.instanceId,
        ),
    )
    if (targets.length === 0) {
      return { ...state }
    }
    let nextState = state
    for (const [ownerId, ownedTargets] of groupTargetsByOwner(state, targets)) {
      const player = nextState.players[ownerId]
      const movedIds = new Set(
        ownedTargets.map((target) => target.card.instanceId),
      )
      const hpCards = ownedTargets.flatMap((target) => [
        ...target.hpCards,
        ...(target.equippedCards ?? []),
        ...(target.awakenedUnderlay ?? []),
      ])
      const updatedPlayer: PlayerState = {
        ...player,
        battleArea: player.battleArea.filter(
          (cookie) => !movedIds.has(cookie.card.instanceId),
        ),
        breakArea: [
          ...player.breakArea,
          ...ownedTargets.map((target) => target.card),
        ],
        discardPile: [...player.discardPile, ...hpCards],
      }
      nextState = resolveNonFaintDepartureOutcome(
        updatePlayer(nextState, updatedPlayer),
        ownerId,
        ownedTargets.length,
      )
      if (nextState.status !== 'playing') break
    }
    return nextState
  }

  if (effect.kind === 'break-to-hand-by-level-sum') {
    const player = state.players[context.sourcePlayerId]
    const candidates = getBreakToHandBySumCandidates(state, context, effect)
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length !== selectedTargetIds.length) {
      throw new GameRuleError('同一張休息區餅乾不能重複選擇。')
    }
    if (uniqueIds.length === 0) {
      if (effect.cardCount === undefined) return { ...state }
      throw new GameRuleError(`必須選擇 ${effect.cardCount} 張休息區餅乾。`)
    }
    const candidateIds = new Set(candidates.map((card) => card.instanceId))
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的卡牌不在 break 區的合法範圍內。')
    }
    const selectedSet = new Set(uniqueIds)
    const selected = candidates.filter((card) => selectedSet.has(card.instanceId))
    if (
      effect.cardCount !== undefined &&
      selected.length !== effect.cardCount
    ) {
      throw new GameRuleError(`必須選擇 ${effect.cardCount} 張休息區餅乾。`)
    }
    const levelSum = selected.reduce((sum, card) => sum + card.level, 0)
    const validSum = effect.targetSumMode === 'at-most'
      ? levelSum <= effect.targetSum
      : levelSum === effect.targetSum
    if (!validSum) {
      throw new GameRuleError(
        effect.targetSumMode === 'at-most'
          ? `選擇的餅乾等級總和不得超過 ${effect.targetSum}。`
          : `選擇的餅乾等級總和必須恰好為 ${effect.targetSum}。`,
      )
    }
    return updatePlayer(state, {
      ...player,
      breakArea: player.breakArea.filter(
        (card) => !selectedSet.has(card.instanceId),
      ),
      hand: [...player.hand, ...selected],
    })
  }

  if (effect.kind === 'hand-to-break-by-level-sum') {
    const player = state.players[context.sourcePlayerId]
    const candidates = getHandToBreakBySumCandidates(state, context, effect)
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length === 0) {
      return { ...state }
    }
    const candidateIds = new Set(candidates.map((card) => card.instanceId))
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的卡牌不在手牌的合法範圍內。')
    }
    const selectedSet = new Set(uniqueIds)
    const selected = candidates.filter((card) => selectedSet.has(card.instanceId)) as CookieCard[]
    const levelSum = selected.reduce((sum, card) => sum + card.level, 0)
    if (levelSum !== effect.targetSum) {
      throw new GameRuleError(`選擇的餅乾等級總和必須恰好為 ${effect.targetSum}。`)
    }
    return updatePlayer(state, {
      ...player,
      hand: player.hand.filter((card) => !selectedSet.has(card.instanceId)),
      breakArea: [...player.breakArea, ...selected],
    })
  }

  if (effect.kind === 'hp-to-trash') {
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    const amounts = effect.amountByTargetIndex
    const selectableMin = effect.selectableAmount?.min ?? 0
    if (
      !Number.isInteger(effect.amount) || effect.amount < 0 ||
      (amounts && (
        amounts.length !== targets.length ||
        amounts.some((amount) =>
          !Number.isInteger(amount) ||
          amount < selectableMin ||
          amount > effect.amount,
        )
      ))
    ) {
      throw new GameRuleError('HP 移除數量必須符合每個已選目標的順序與上限。')
    }
    if (targets.length === 0) {
      return { ...state }
    }
    if (targets.length > 1) {
      let nextState = state
      for (const [index, target] of targets.entries()) {
        nextState = executeCardEffect(
          nextState,
          context,
          {
            ...effect,
            amount: amounts?.[index] ?? effect.amount,
            amountByTargetIndex: undefined,
            target: { ...effect.target, min: 1, max: 1 },
          },
          [target.card.instanceId],
          shuffle,
        )
        if (nextState.status !== 'playing') break
      }
      return nextState
    }
    const target = targets[0]
    const amount = amounts?.[0] ?? effect.amount
    // slice(-0) selects the entire HP pile. Choosing zero must not move cards
    // or trigger fainting, HP-reduction listeners, or replacements.
    if (amount === 0) return { ...state }
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const player = state.players[targetPlayerId]
    const targetIndex = player.battleArea.findIndex(
      (cookie) => cookie.card.instanceId === target.card.instanceId,
    )

    // 官方裁定（BS3-100 vs ST3-020）：prevent-knockout 保護的是「這次戰鬥中 HP
    // 不會變 0」，戰鬥還沒結束前即使是非傷害的 HP 移除（如攻擊後續效果的
    // hp-to-trash）也受它保護，不是只擋一般傷害。保護生效且只剩最後 1 張時
    // 直接不移除，不能靠 removeCount 算成 0 再走原本的 slice(-removeCount)
    // ——JS 的 slice(-0) 等同 slice(0)，會整疊當成被移除，導致卡片同時留在
    // hpCards 又被複製進棄牌區。
    const protectedFromKnockout =
      state.pendingBattle?.preventKnockoutTargetIds.includes(
        target.card.instanceId,
      ) && target.hpCards.length <= amount
    if (protectedFromKnockout) {
      return { ...state }
    }
    const removeCount = Math.min(amount, target.hpCards.length)
    if (removeCount === 0) return { ...state }
    const removedHpCards = target.hpCards.slice(-removeCount)
    const remainingHpCards = target.hpCards.slice(
      0,
      Math.max(0, target.hpCards.length - removeCount),
    )

    let updatedPlayer: PlayerState
    let departedCount = 0

    if (remainingHpCards.length === 0) {
      departedCount = 1
      updatedPlayer = {
        ...player,
        battleArea: player.battleArea.filter(
          (_, index) => index !== targetIndex,
        ),
        breakArea: [...player.breakArea, target.card],
        discardPile: [
          ...player.discardPile,
          ...removedHpCards,
          ...getAwakenedFaintTrashCards(target, false),
        ],
      }
    } else {
      updatedPlayer = {
        ...player,
        battleArea: player.battleArea.map((cookie, index) =>
          index === targetIndex
            ? { ...cookie, hpCards: remainingHpCards }
            : cookie,
        ),
        discardPile: [...player.discardPile, ...removedHpCards],
      }
    }

    const nextState: GameState = markCookieHpReduced({
      ...state,
      players: {
        ...state.players,
        [targetPlayerId]: updatedPlayer,
      },
    }, targetPlayerId, [target.card.instanceId])

    if (departedCount > 0) {
      return resolveDamageOutcome(nextState, targetPlayerId, departedCount, [
        target.card,
      ])
    }

    return nextState
  }

  if (effect.kind === 'return-to-hand') {
    const candidates = getEffectTargetCandidates(state, context, effect.target).filter(
      (cookie) =>
        !isOpponentBattleMovementPrevented(
          state,
          context.sourcePlayerId,
          cookie.card.instanceId,
        ),
    )
    // 昏厥技能（When this Cookie faints）的「Return this Cookie to your
    // hand」：來源已離場躺在休息區，戰鬥區沒有候選，直接從休息區返回手牌
    // （BS5-026 DJ Cookie 的第二個昏厥效果）。
    if (
      effect.target.sourceOnly &&
      candidates.length === 0 &&
      context.sourceInstanceId
    ) {
      const player = state.players[context.sourcePlayerId]
      const breakSource = player.breakArea.find(
        (card) => card.instanceId === context.sourceInstanceId,
      )
      if (breakSource) {
        return updatePlayer(state, {
          ...player,
          breakArea: player.breakArea.filter(
            (card) => card.instanceId !== context.sourceInstanceId,
          ),
          hand: [...player.hand, breakSource],
        })
      }
    }
    if (isOpponentBattleMovementPrevented(state, context.sourcePlayerId)) {
      return { ...state }
    }
    if (candidates.length < effect.target.min && selectedTargetIds.length === 0) {
      return { ...state }
    }
    const selected = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    if (
      selected.some((cookie) =>
        isOpponentBattleMovementPrevented(
          state,
          context.sourcePlayerId,
          cookie.card.instanceId,
        ),
      )
    ) {
      return { ...state }
    }
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const targetPlayer = state.players[targetPlayerId]
    if (targetPlayer.battleArea.length - selected.length < 1) {
      throw new GameRuleError('返回手牌後，戰鬥區必須至少保留 1 張餅乾。')
    }
    const selectedIds = new Set(selected.map((cookie) => cookie.card.instanceId))
    const updatedState = updatePlayer(state, {
      ...targetPlayer,
      battleArea: targetPlayer.battleArea.filter(
        (cookie) => !selectedIds.has(cookie.card.instanceId),
      ),
      hand: [...targetPlayer.hand, ...selected.map((cookie) => cookie.card)],
      discardPile: [
        ...targetPlayer.discardPile,
        ...selected.flatMap(getNonFaintAttachmentTrash),
      ],
    })
    return clearDepartedCookieModifiers(updatedState)
  }

  if (effect.kind === 'return-to-deck-bottom') {
    if (isOpponentBattleMovementPrevented(state, context.sourcePlayerId)) {
      return { ...state }
    }
    const candidates = getEffectTargetCandidates(state, context, effect.target).filter(
      (cookie) =>
        !isOpponentBattleMovementPrevented(
          state,
          context.sourcePlayerId,
          cookie.card.instanceId,
        ),
    )
    if (candidates.length < effect.target.min && selectedTargetIds.length === 0) {
      return { ...state }
    }
    const selected = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    if (
      selected.some((cookie) =>
        isOpponentBattleMovementPrevented(
          state,
          context.sourcePlayerId,
          cookie.card.instanceId,
        ),
      )
    ) {
      return { ...state }
    }
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const targetPlayer = state.players[targetPlayerId]
    if (targetPlayer.battleArea.length - selected.length < 1) {
      // 自我返回（BS5-051 Beet Cookie 的回合結束效果）：若自己是最後一張
      // 餅乾，官方規則下應觸發補位流程，但引擎維持「戰鬥區至少 1 張」的
      // 既有約束，這種情況直接略過效果；對手的返回目標維持拋錯。
      if (effect.target.sourceOnly) {
        return { ...state }
      }
      throw new GameRuleError('返回牌庫底後，戰鬥區必須至少保留 1 張餅乾。')
    }
    const selectedIds = new Set(selected.map((cookie) => cookie.card.instanceId))
    const returned = partitionDeckReturn(selected.map((cookie) => cookie.card))
    const hpCardsToDiscard = selected.flatMap(getNonFaintAttachmentTrash)
    const updatedState = updatePlayer(state, {
      ...targetPlayer,
      battleArea: targetPlayer.battleArea.filter(
        (cookie) => !selectedIds.has(cookie.card.instanceId),
      ),
      deck: [...targetPlayer.deck, ...returned.mainDeck],
      extraDeck: [...(targetPlayer.extraDeck ?? []), ...returned.extraDeck],
      discardPile: [
        ...targetPlayer.discardPile,
        ...hpCardsToDiscard,
      ],
    })
    return recordArenaCookieDeckBottomEntries(updatedState, targetPlayerId, selected)
  }

  if (effect.kind === 'field-to-deck-bottom') {
    const candidates = getEffectSelectionCandidates(state, context, effect)
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (uniqueIds.length !== selectedTargetIds.length) {
      throw new GameRuleError('Invalid field target.')
    }
    if (uniqueIds.length === 0 && effect.target.min === 0) {
      return state
    }
    if (uniqueIds.length < effect.target.min) {
      if (candidates.length === 0) return state
      throw new GameRuleError('Invalid field target.')
    }
    if (uniqueIds.length > effect.target.max || uniqueIds.length !== 1) {
      throw new GameRuleError('Invalid field target.')
    }
    const selectedId = uniqueIds[0]
    if (!candidates.some((card) => card.instanceId === selectedId)) {
      throw new GameRuleError('Invalid field target.')
    }

    for (const ownerId of ['player-one', 'player-two'] as PlayerId[]) {
      const owner = state.players[ownerId]
      if (owner.stage?.card.instanceId === selectedId) {
        return updatePlayer(state, {
          ...owner,
          stage: null,
          deck: [...owner.deck, owner.stage.card],
        })
      }
      const target = owner.battleArea.find(
        (cookie) => cookie.card.instanceId === selectedId,
      )
      if (target) {
        if (
          !effect.hpOnly &&
          isOpponentBattleMovementPrevented(
            state,
            context.sourcePlayerId,
            target.card.instanceId,
          )
        ) {
          return { ...state }
        }
        if (effect.hpOnly) {
          const movedHpCard = target.hpCards.at(-1)
          if (!movedHpCard) {
            throw new GameRuleError('Invalid field target.')
          }
          const remainingHpCards = target.hpCards.slice(0, -1)
          const faceUpHpCardInstanceIds = (target.faceUpHpCardInstanceIds ?? [])
            .filter((instanceId) => instanceId !== movedHpCard.instanceId)
          if (remainingHpCards.length === 0) {
            const faintedState = updatePlayer(state, {
              ...owner,
              battleArea: owner.battleArea.filter(
                (cookie) => cookie.card.instanceId !== selectedId,
              ),
              breakArea: [...owner.breakArea, target.card],
              deck: [...owner.deck, movedHpCard],
              discardPile: [
                ...owner.discardPile,
                ...(target.equippedCards ?? []),
                ...getAwakenedFaintTrashCards(target, false),
              ],
            })
            return resolveDamageOutcome(faintedState, ownerId, 1, [target.card])
          }
          return updatePlayer(state, {
            ...owner,
            battleArea: owner.battleArea.map((cookie) =>
              cookie.card.instanceId === selectedId
                ? {
                    ...cookie,
                    hpCards: remainingHpCards,
                    ...(faceUpHpCardInstanceIds.length > 0
                      ? { faceUpHpCardInstanceIds }
                      : { faceUpHpCardInstanceIds: undefined }),
                  }
                : cookie,
            ),
            deck: [...owner.deck, movedHpCard],
          })
        }
        const returned = partitionDeckReturn([target.card])
        const updated = updatePlayer(state, {
          ...owner,
          battleArea: owner.battleArea.filter(
            (cookie) => cookie.card.instanceId !== selectedId,
          ),
          deck: [...owner.deck, ...returned.mainDeck],
          extraDeck: [...(owner.extraDeck ?? []), ...returned.extraDeck],
          discardPile: [
            ...owner.discardPile,
            ...getNonFaintAttachmentTrash(target),
          ],
        })
        return recordArenaCookieDeckBottomEntries(checkWindsweptValleyTrigger(
          {
            ...resolveNonFaintDepartureOutcome(updated, ownerId, 1),
            cookiesPlacedFromBattleToDeckThisTurn: returned.mainDeck.length > 0 ? {
              ...(state.cookiesPlacedFromBattleToDeckThisTurn ?? {}),
              [ownerId]: true,
            } : state.cookiesPlacedFromBattleToDeckThisTurn,
          },
          ownerId,
        ), ownerId, [target])
      }
    }
    throw new GameRuleError('Invalid field target.')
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


  if (effect.kind === 'hp-to-trash-all') {
    // Keep the legacy no-selector path byte-for-byte equivalent in terms of
    // candidates: older cards intentionally processed every Cookie in the
    // selected side, including cards protected from a newly introduced
    // selector-based effect.  New cards may opt into the shared selector
    // pipeline (for example BS11-053's minRemainingHp: 5).
    const hasExplicitTarget = effect.target !== undefined
    const targetSelector = effect.target ?? {
      side: effect.side,
      min: 0,
      max: 4,
    }
    const targetIds = hasExplicitTarget
      ? getEffectTargetCandidates(state, context, targetSelector).map(
          (cookie) => cookie.card.instanceId,
        )
      : state.players[
          effect.side === 'self'
            ? context.sourcePlayerId
            : getOpponentId(context.sourcePlayerId)
        ].battleArea.map((cookie) => cookie.card.instanceId)
    const singleTargetSelector = hasExplicitTarget
      ? {
          ...targetSelector,
          min: 1,
          max: 1,
          allMatching: false,
          countPerPlayer: undefined,
        }
      : { side: effect.side, min: 1, max: 1 }
    let nextState = state
    for (const targetId of targetIds) {
      nextState = executeCardEffect(
        nextState,
        context,
        {
          kind: 'hp-to-trash',
          amount: effect.amount,
          target: singleTargetSelector,
        },
        [targetId],
        shuffle,
      )
      if (nextState.status !== 'playing') break
    }
    return nextState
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

  if (effect.kind === 'break-source-to-trash') {
    const player = state.players[context.sourcePlayerId]
    const source = player.breakArea.find(
      (card) => card.instanceId === context.sourceInstanceId,
    )
    if (!source) return state
    return updatePlayer(state, {
      ...player,
      battleArea: player.battleArea.filter(
        (cookie) => cookie.card.instanceId !== context.sourceInstanceId,
      ),
      breakArea: player.breakArea.filter(
        (card) => card.instanceId !== context.sourceInstanceId,
      ),
      discardPile: [...player.discardPile, source],
    })
  }


  if (!('target' in effect)) {
    throw new GameRuleError('此效果需要目標。')
  }

  if (
    effect.kind === 'battle-to-support' &&
    isOpponentBattleMovementPrevented(state, context.sourcePlayerId)
  ) {
    return { ...state }
  }

  const targets = selectEffectTargets(
    state,
    context,
    effect.target,
    selectedTargetIds,
  )
  // `either` selectors can contain Cookies owned by both players.  Keep the
  // owner on each selected target for damage sequencing; all other effects
  // still resolve against one target player as before.
  const targetPlayerId = effect.target.side === 'either'
    ? undefined
    : getTargetPlayerId(context, effect.target)


  if (
    effect.kind === 'damage' ||
    effect.kind === 'damage-by-break-count' ||
    effect.kind === 'damage-by-break-level-difference'
  ) {
    if (effect.kind === 'damage-by-break-count' && (!Number.isInteger(effect.groupSize ?? 1) || (effect.groupSize ?? 1) < 1)) {
      throw new GameRuleError('休息區傷害分組必須是正整數。')
    }
    const baseAmount =
      effect.kind === 'damage'
        ? effect.amount
        : effect.kind === 'damage-by-break-count'
          ? Math.floor(getBreakCount(state, context.sourcePlayerId, effect) / (effect.groupSize ?? 1)) *
            effect.perCount
          : Math.max(
              0,
              getBreakAreaLevel(state, context.sourcePlayerId) -
              getBreakAreaLevel(state, getOpponentId(context.sourcePlayerId)),
            )
    const getDamageAmount = (targetInstanceId: string): number =>
      getEffectDamageAmount(state, context, baseAmount, targetInstanceId)

    if (effect.target.side === 'either') {
      if (effect.kind !== 'damage') {
        throw new GameRuleError('此傷害效果目前不支援跨雙方計算。')
      }
      const protectedTargets = targets.filter((target) => {
        const ownerId = getCookieOwnerId(state, target.card.instanceId)
        return ownerId !== null && !isEffectDamagePrevented(state, target, ownerId)
      })
      const effectDamageTargets: EffectDamageTarget[] = protectedTargets.flatMap(
        (target) => {
          const ownerId = getCookieOwnerId(state, target.card.instanceId)
          return ownerId
            ? [{
                playerId: ownerId,
                instanceId: target.card.instanceId,
                damage: getDamageAmount(target.card.instanceId),
              }]
            : []
        },
      )
      const pendingEffectDamage = beginEffectDamageSequence(
        state,
        context,
        effectDamageTargets,
      )
      if (pendingEffectDamage) return pendingEffectDamage

      let damageState = state
      const damagedInstanceIds: string[] = []
      for (const [ownerId, ownedTargets] of groupTargetsByOwner(
        state,
        protectedTargets,
      )) {
        const previousBattleAreaCount =
          damageState.players[ownerId].battleArea.length
        const damagedPlayer = ownedTargets.reduce(
          (player, target) =>
            damagePlayerCookie(
              player,
              target.card.instanceId,
              getDamageAmount(target.card.instanceId),
            ),
          damageState.players[ownerId],
        )
        const departedCount =
          previousBattleAreaCount - damagedPlayer.battleArea.length
        const departedCookieCards = ownedTargets
          .filter(
            (target) =>
              !damagedPlayer.battleArea.some(
                (cookie) => cookie.card.instanceId === target.card.instanceId,
              ),
          )
          .map((target) => target.card)
        damageState = resolveDamageOutcome(
          markCookieHpReduced(
            {
              ...damageState,
              players: {
                ...damageState.players,
                [ownerId]: damagedPlayer,
              },
            },
            ownerId,
            ownedTargets
              .filter((target) => getDamageAmount(target.card.instanceId) > 0)
              .map((target) => target.card.instanceId),
          ),
          ownerId,
          departedCount,
          departedCookieCards,
        )
        damagedInstanceIds.push(
          ...ownedTargets.map((target) => target.card.instanceId),
        )
        if (damageState.status !== 'playing') break
      }
      if (
        context.sourcePlayerId in damageState.players &&
        damageState.players[context.sourcePlayerId].battleArea.some(
          (cookie) => cookie.card.instanceId === context.sourceInstanceId,
        ) &&
        protectedTargets.some(
          (target) => getDamageAmount(target.card.instanceId) > 0,
        )
      ) {
        const sourceCookie = damageState.players[context.sourcePlayerId].battleArea.find(
          (cookie) => cookie.card.instanceId === context.sourceInstanceId,
        )
        if (sourceCookie?.card.keywords?.includes('arena')) {
          damageState = {
            ...damageState,
            arenaCookieDealtEffectDamageThisTurn: {
              ...(damageState.arenaCookieDealtEffectDamageThisTurn ?? {}),
              [context.sourcePlayerId]: true,
            },
          }
        }
      }
      return collectAfterDamageEffectsFromIds(damageState, damagedInstanceIds)
    }

    if (!targetPlayerId) {
      throw new GameRuleError('傷害效果缺少目標玩家。')
    }
    const previousBattleAreaCount =
      state.players[targetPlayerId].battleArea.length
    const protectedTargets = targets.filter(
      (target) => !isEffectDamagePrevented(state, target, targetPlayerId),
    )
    const effectDamageTargets: EffectDamageTarget[] = protectedTargets.map(
      (target) => ({
        playerId: targetPlayerId,
        instanceId: target.card.instanceId,
        damage: getDamageAmount(target.card.instanceId),
      }),
    )
    const pendingEffectDamage = beginEffectDamageSequence(
      state,
      context,
      effectDamageTargets,
    )
    if (pendingEffectDamage) return pendingEffectDamage

    const damagedPlayer = protectedTargets.reduce(
      (player, target) =>
        damagePlayerCookie(
          player,
          target.card.instanceId,
          getDamageAmount(target.card.instanceId),
        ),
      state.players[targetPlayerId],
    )

    const departedCount = previousBattleAreaCount - damagedPlayer.battleArea.length
    const departedCookieCards = protectedTargets
      .filter((target) => !damagedPlayer.battleArea.some(
        (cookie) => cookie.card.instanceId === target.card.instanceId,
      ))
      .map((target) => target.card)

    const damageState = resolveDamageOutcome(
      markCookieHpReduced(
        {
        ...state,
        players: {
          ...state.players,
          [targetPlayerId]: damagedPlayer,
        },
        },
        targetPlayerId,
        protectedTargets
          .filter((target) => getDamageAmount(target.card.instanceId) > 0)
          .map((target) => target.card.instanceId),
      ),
      targetPlayerId,
      departedCount,
      departedCookieCards,
    )
    const damagedInstanceIds = protectedTargets.map((t) => t.card.instanceId)
    return collectAfterDamageEffectsFromIds(damageState, damagedInstanceIds)
  }

  if (!targetPlayerId) {
    throw new GameRuleError('效果缺少單一目標玩家。')
  }

  if (effect.kind === 'split-damage') {
    const previousBattleAreaCount =
      state.players[targetPlayerId].battleArea.length
    let damagedPlayer = state.players[targetPlayerId]

    // 保護篩掉的目標直接跳過，不重新編號——primary/secondary 傷害量是綁在
    // 玩家選擇的第一/第二個目標上，若把被保護者濾掉後重新從 0 編號，會讓
    // 原本該拿 secondaryAmount 的第二目標錯拿成 primaryAmount。
    const appliedTargets = [
      targets[0] && !isEffectDamagePrevented(state, targets[0], targetPlayerId)
        ? targets[0]
        : undefined,
      targets[1] && !isEffectDamagePrevented(state, targets[1], targetPlayerId)
        ? targets[1]
        : undefined,
    ] as const
    const amounts = [
      targets[0]
        ? getEffectDamageAmount(
            state,
            context,
            effect.primaryAmount,
            targets[0].card.instanceId,
          )
        : 0,
      targets[1]
        ? getEffectDamageAmount(
            state,
            context,
            effect.secondaryAmount,
            targets[1].card.instanceId,
          )
        : 0,
    ] as const
    const appliedList = appliedTargets.flatMap((target, index) =>
      target ? [{ target, amount: amounts[index] }] : [],
    )
    const effectDamageTargets: EffectDamageTarget[] = appliedList.map(
      ({ target, amount }) => ({
        playerId: targetPlayerId,
        instanceId: target.card.instanceId,
        damage: amount,
      }),
    )
    const pendingEffectDamage = beginEffectDamageSequence(
      state,
      context,
      effectDamageTargets,
    )
    if (pendingEffectDamage) return pendingEffectDamage

    for (const { target, amount } of appliedList) {
      damagedPlayer = damagePlayerCookie(
        damagedPlayer,
        target.card.instanceId,
        amount,
      )
    }

    const departedCount = previousBattleAreaCount - damagedPlayer.battleArea.length
    const departedCookieCards = appliedList
      .map(({ target }) => target)
      .filter((target) => !damagedPlayer.battleArea.some(
        (cookie) => cookie.card.instanceId === target.card.instanceId,
      ))
      .map((target) => target.card)

    const damageState = resolveDamageOutcome(
      markCookieHpReduced(
        {
          ...state,
          players: {
            ...state.players,
            [targetPlayerId]: damagedPlayer,
          },
        },
        targetPlayerId,
        appliedList
          .filter(({ amount }) => amount > 0)
          .map(({ target }) => target.card.instanceId),
      ),
      targetPlayerId,
      departedCount,
      departedCookieCards,
    )
    const damagedInstanceIds = appliedList.map(({ target }) => target.card.instanceId)
    return collectAfterDamageEffectsFromIds(damageState, damagedInstanceIds)
  }

  if (effect.kind === 'battle-to-support') {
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
  throw new Error(`Unhandled core effect: ${String((exhaustive as { kind?: unknown })?.kind)}`)
}

const remainingCoreKinds = [
  'damage-all',
  'place-source-to-support',
  'break-to-trash',
  'trash-to-break',
  'gain-hp',
  'hand-to-break',
  'hand-to-battle',
  'opponent-trash-to-break',
  'break-to-hand',
  'hand-to-hp',
  'hp-to-hand',
  'cycle-hp',
  'transfer-hp',
  'set-cookie-active',
  'trash-to-deck-all',
  'support-to-hp',
  'battle-to-deck-top',
  'rest-support',
  'rest-support-and-damage',
  'equip-source',
  'support-to-trash',
  'support-to-hand',
  'hand-to-support',
  'trash-to-battle',
  'trash-to-support',
  'opponent-rests-support',
  'opponent-battle-to-trash',
  'make-faint',
  'field-to-trash',
  'field-to-trash-all',
  'field-to-deck-bottom-all',
  'trash-to-hand',
  'equipped-to-hp',
  'trash-to-deck',
  'hp-to-support',
  'break-to-battle',
  'support-to-battle',
  'break-source-to-battle',
  'stage-source-to-deck',
  'stage-source-to-trash',
  'battle-to-break',
  'break-to-hand-by-level-sum',
  'hand-to-break-by-level-sum',
  'hp-to-trash',
  'return-to-hand',
  'return-to-deck-bottom',
  'field-to-deck-bottom',
  'set-active',
  'hp-to-trash-all',
  'rest-cookie',
  'break-source-to-trash',
  'damage',
  'damage-by-break-count',
  'damage-by-break-level-difference',
  'split-damage',
  'battle-to-support',
] as const satisfies readonly RemainingCoreKind[]

const REMAINING_CORE_HANDLERS = Object.fromEntries(
  remainingCoreKinds.map((kind) => [
    kind,
    (state: GameState, effect: Extract<CardEffect, { kind: RemainingCoreKind }>, exec: Parameters<EffectHandlerMap[RemainingCoreKind]>[2]) =>
      executeRemainingCoreEffect(state, effect, exec),
  ]),
) as Pick<EffectHandlerMap, RemainingCoreKind>

export const EFFECT_HANDLERS: EffectHandlerMap = {
  ...DRAW_AND_HAND_HANDLERS,
  ...EXTRA_AND_DECK_HANDLERS,
  ...MODIFIER_HANDLERS,
  ...REMAINING_CORE_HANDLERS,
}

const dispatchCardEffect = createEffectDispatcher(EFFECT_HANDLERS, {
  beforeExecute: (state, context, effect) => {
    if (state.status !== 'playing') {
      throw new GameRuleError('只有進行中的遊戲可以執行卡牌效果。')
    }
    assertCondition(state, context, effect)
  },
  afterExecute: (beforeState, afterState, context, effect) =>
    recordPresentationStep(
      beforeState,
      collectBreakEntryEffects(beforeState, afterState, context, effect),
    ),
})

export const executeCardEffect = (
  state: GameState,
  context: EffectContext,
  effect: CardEffect,
  selectedTargetIds: string[],
  shuffle: Shuffle = defaultShuffle,
): GameState =>
  dispatchCardEffect(state, context, effect, selectedTargetIds, shuffle)
