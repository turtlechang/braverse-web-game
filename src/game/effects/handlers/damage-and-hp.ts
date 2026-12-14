import { collectAfterDamageEffectsFromIds } from '../../afterDamage'
import { GameRuleError } from '../../errors'
import { hiddenHandSlotId } from '../../card-visibility'
import { getCookieEffectiveHp, getOpponentId, updatePlayer } from '../../helpers'
import { getRefreshCandidates } from '../../refresh'
import { getAwakenedFaintTrashCards } from '../../extra-deck'
import type {
  CardEffect,
  CookieInBattle,
  EffectDamageTarget,
  GameCard,
  GameState,
  PlayerId,
  PlayerState,
} from '../../types'
import { finishWithDefeat, getBreakAreaLevel } from '../../victory'
import {
  getBreakCount,
  getCookieOwnerId,
  getDamageAllCandidates,
  getEffectSelectionCandidates,
  getEffectTargetCandidates,
  getPlaceHandHpCandidates,
  getTargetPlayerId,
  isBlockedByOpponentEffectProtection,
  isEffectDamagePrevented,
  selectEffectTargets,
} from '../targeting'
import { getEffectDamageAmount } from '../combat'
import type { EffectHandlerMap } from './registry'
import {
  beginEffectDamageSequence,
  checkWindsweptValleyTrigger,
  damagePlayerCookie,
  groupTargetsByOwner,
  markCookieHpReduced,
  resolveDamageOutcome,
} from './shared'

type DamageAndHpKind =
  | 'damage-all'
  | 'gain-hp'
  | 'hand-to-hp'
  | 'hp-to-hand'
  | 'cycle-hp'
  | 'transfer-hp'
  | 'support-to-hp'
  | 'rest-support-and-damage'
  | 'make-faint'
  | 'equipped-to-hp'
  | 'hp-to-support'
  | 'hp-to-trash'
  | 'hp-to-trash-all'
  | 'damage'
  | 'damage-by-break-count'
  | 'damage-by-break-level-difference'
  | 'split-damage'

const executeDamageAndHpEffect = (
  state: GameState,
  effect: Extract<CardEffect, { kind: DamageAndHpKind }>,
  { context, selectedTargetIds, executeNested }: Parameters<EffectHandlerMap[DamageAndHpKind]>[2],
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
        nextState = executeNested(
          nextState,
          {
            ...effect,
            amount: amounts?.[index] ?? effect.amount,
            amountByTargetIndex: undefined,
            target: { ...effect.target, min: 1, max: 1 },
          },
          [target.card.instanceId],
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
      nextState = executeNested(
        nextState,
        {
          kind: 'hp-to-trash',
          amount: effect.amount,
          target: singleTargetSelector,
        },
        [targetId],
      )
      if (nextState.status !== 'playing') break
    }
    return nextState
  }


  const targets = selectEffectTargets(
    state,
    context,
    effect.target,
    selectedTargetIds,
  )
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


  const exhaustive: never = effect
  throw new Error(`Unhandled damage-and-hp effect: ${String((exhaustive as { kind?: unknown })?.kind)}`)
}

const damageAndHpKinds = [
  'damage-all',
  'gain-hp',
  'hand-to-hp',
  'hp-to-hand',
  'cycle-hp',
  'transfer-hp',
  'support-to-hp',
  'rest-support-and-damage',
  'make-faint',
  'equipped-to-hp',
  'hp-to-support',
  'hp-to-trash',
  'hp-to-trash-all',
  'damage',
  'damage-by-break-count',
  'damage-by-break-level-difference',
  'split-damage',
] as const satisfies readonly DamageAndHpKind[]

export const DAMAGE_AND_HP_HANDLERS = Object.fromEntries(
  damageAndHpKinds.map((kind) => [
    kind,
    (state: GameState, effect: Extract<CardEffect, { kind: DamageAndHpKind }>, exec: Parameters<EffectHandlerMap[DamageAndHpKind]>[2]) =>
      executeDamageAndHpEffect(state, effect, exec),
  ]),
) as Pick<EffectHandlerMap, DamageAndHpKind>
