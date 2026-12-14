import { GameRuleError } from '../../errors'
import { getNonFaintAttachmentTrash, partitionDeckReturn } from '../../card-destinations'
import {
  getCookieEffectiveLevel,
  getOpponentId,
  recordArenaCookieDeckBottomEntries,
  updatePlayer,
} from '../../helpers'
import { clearDepartedCookieModifiers } from '../../replacement'
import { getAwakenedFaintTrashCards } from '../../extra-deck'
import type {
  CardEffect,
  CookieCard,
  GameState,
  PlayerId,
  PlayerState,
} from '../../types'
import { resolveBasicVictory, resolveBreakLevelVictory } from '../../victory'
import {
  getBreakToHandBySumCandidates,
  getEffectSelectionCandidates,
  getEffectTargetCandidates,
  getHandToBreakBySumCandidates,
  getOpponentTrashToBreakCandidates,
  getTargetPlayerId,
  getTrashToBreakCandidates,
  getTrashToDeckCandidates,
  getTrashToHandCandidates,
  isBlockedByOpponentEffectProtection,
  isOpponentBattleMovementPrevented,
  selectEffectTargets,
  validateBreakToTrashTargets,
} from '../targeting'
import type { EffectHandlerMap } from './registry'
import {
  checkWindsweptValleyTrigger,
  groupTargetsByOwner,
  resolveDamageOutcome,
  resolveNonFaintDepartureOutcome,
} from './shared'

type ZoneMoveKind =
  | 'break-to-trash'
  | 'trash-to-break'
  | 'hand-to-break'
  | 'opponent-trash-to-break'
  | 'break-to-hand'
  | 'trash-to-deck-all'
  | 'battle-to-deck-top'
  | 'opponent-battle-to-trash'
  | 'field-to-trash'
  | 'field-to-trash-all'
  | 'field-to-deck-bottom-all'
  | 'trash-to-hand'
  | 'trash-to-deck'
  | 'stage-source-to-deck'
  | 'stage-source-to-trash'
  | 'battle-to-break'
  | 'break-to-hand-by-level-sum'
  | 'hand-to-break-by-level-sum'
  | 'return-to-hand'
  | 'return-to-deck-bottom'
  | 'field-to-deck-bottom'
  | 'break-source-to-trash'

const executeZoneMoveEffect = (
  state: GameState,
  effect: Extract<CardEffect, { kind: ZoneMoveKind }>,
  { context, selectedTargetIds, shuffle, executeNested }: Parameters<EffectHandlerMap[ZoneMoveKind]>[2],
): GameState => {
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
      nextState = executeNested(nextState, thenEffect, selectedTargetIds)
      if (nextState.status !== 'playing') break
    }
    return nextState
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



  const exhaustive: never = effect
  throw new Error(`Unhandled zone-move effect: ${String((exhaustive as { kind?: unknown })?.kind)}`)
}

const zoneMoveKinds = [
  'break-to-trash',
  'trash-to-break',
  'hand-to-break',
  'opponent-trash-to-break',
  'break-to-hand',
  'trash-to-deck-all',
  'battle-to-deck-top',
  'opponent-battle-to-trash',
  'field-to-trash',
  'field-to-trash-all',
  'field-to-deck-bottom-all',
  'trash-to-hand',
  'trash-to-deck',
  'stage-source-to-deck',
  'stage-source-to-trash',
  'battle-to-break',
  'break-to-hand-by-level-sum',
  'hand-to-break-by-level-sum',
  'return-to-hand',
  'return-to-deck-bottom',
  'field-to-deck-bottom',
  'break-source-to-trash',
] as const satisfies readonly ZoneMoveKind[]

export const ZONE_MOVE_HANDLERS = Object.fromEntries(
  zoneMoveKinds.map((kind) => [
    kind,
    (state: GameState, effect: Extract<CardEffect, { kind: ZoneMoveKind }>, exec: Parameters<EffectHandlerMap[ZoneMoveKind]>[2]) =>
      executeZoneMoveEffect(state, effect, exec),
  ]),
) as Pick<EffectHandlerMap, ZoneMoveKind>
