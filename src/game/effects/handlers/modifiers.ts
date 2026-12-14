import { GameRuleError } from '../../errors'
import {
  getCookieEffectiveHp,
  getCookieEffectiveLevel,
  getOpponentId,
  updatePlayer,
} from '../../helpers'
import type { CardEffect, GameState } from '../../types'
import { getBreakAreaLevel } from '../../victory'
import { getEffectDamageAmount } from '../combat'
import {
  getBreakCount,
  getSupportEffectCandidates,
  getTargetPlayerId,
  isBlockedByOpponentEffectProtection,
  isEffectConditionMet,
  selectEffectTargets,
} from '../targeting'
import type { EffectHandlerMap } from './registry'
import {
  beginEffectDamageSequence,
  getExpirationTurn,
  groupTargetsByOwner,
} from './shared'

type ModifierAndRestrictionKind =
  | 'redirect-attack'
  | 'flip-to-support'
  | 'flip-to-break'
  | 'flip-to-hand'
  | 'choose-one'
  | 'prevent-opponent-damage'
  | 'prevent-cookie-active-next-phase'
  | 'require-cookie-activate-discard-hand'
  | 'require-item-activate-discard-hand'
  | 'require-cookie-attack-discard-hand'
  | 'prevent-support-active-next-phase'
  | 'modify-all-attack'
  | 'deferred-end-of-turn'
  | 'disable-attack'
  | 'prevent-refresh-cookie-break'
  | 'refresh-cookie-break-count'
  | 'prevent-effect-damage'
  | 'optional-cost-attack'
  | 'disable-block'
  | 'disable-traps'
  | 'multiply-attack-damage'
  | 'prevent-opponent-on-play'
  | 'replace-opponent-on-play'
  | 'prevent-opponent-hp-gain'
  | 'modify-all-effect-damage'
  | 'set-cookie-level'
  | 'prevent-knockout'
  | 'view-hp'
  | 'disable-flip'
  | 'modify-attack-cost'
  | 'modify-attack'
  | 'modify-attack-by-break-count'
  | 'modify-damage-received'
  | 'prevent-opponent-battle-movement'
  | 'prevent-source-active-phase'
  | 'require-opponent-attack-discard-hand'
  | 'activate-discarded-flip'
  | 'opponent-break-to-trash-then-battle-to-break'
  | 'reorder-hp'

const executeModifierEffect = (
  state: GameState,
  effect: Extract<CardEffect, { kind: ModifierAndRestrictionKind }>,
  { context, selectedTargetIds, executeNested }: Parameters<EffectHandlerMap[ModifierAndRestrictionKind]>[2],
): GameState => {
  if (effect.kind === 'redirect-attack') {
    return { ...state }
  }


  if (effect.kind === 'flip-to-support') {
    return { ...state }
  }


  if (effect.kind === 'flip-to-break' || effect.kind === 'flip-to-hand') {
    // Revealed-card disposition is owned by resolveFlip, not the HP bearer.
    return { ...state }
  }

  if (effect.kind === 'choose-one') {
    // 選擇一項必須先由 expandChooseOne 換成選定模式，執行到這裡代表某條路徑漏了展開。
    throw new GameRuleError(
      '「選擇一項」必須先展開成選定的模式才能執行。',
    )
  }


  if (effect.kind === 'prevent-opponent-damage') {
    return { ...state }
  }


  if (effect.kind === 'prevent-cookie-active-next-phase') {
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    if (targets.length === 0) return { ...state }
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    if (effect.discardHandToSetActive !== undefined) {
      const existing = state.conditionalCookieActivePreventions?.[targetPlayerId] ?? []
      const selectedIds = new Set(targets.map((target) => target.card.instanceId))
      const sourceCardName =
        context.sourceCardName ??
        state.players[context.sourcePlayerId].battleArea.find(
          (cookie) => cookie.card.instanceId === context.sourceInstanceId,
        )?.card.name ??
        'Unknown'
      const retained = existing.filter(
        (entry) => !selectedIds.has(entry.cookieInstanceId),
      )
      return {
        ...state,
        conditionalCookieActivePreventions: {
          ...(state.conditionalCookieActivePreventions ?? {}),
          [targetPlayerId]: [
            ...retained,
            ...targets.map((target) => ({
              cookieInstanceId: target.card.instanceId,
              discardHandToSetActive: effect.discardHandToSetActive!,
              sourcePlayerId: context.sourcePlayerId,
              sourceInstanceId: context.sourceInstanceId,
              sourceCardName,
              effectText:
                'During your next Active Phase, discard cards from your hand to set the selected Cookie as active.',
            })),
          ],
        },
      }
    }
    const existing = state.preventCookieActiveNextPhase?.[targetPlayerId] ?? []
    return {
      ...state,
      preventCookieActiveNextPhase: {
        ...(state.preventCookieActiveNextPhase ?? {}),
        [targetPlayerId]: [
          ...new Set([
            ...existing,
            ...targets.map((target) => target.card.instanceId),
          ]),
        ],
      },
    }
  }


  if (effect.kind === 'require-cookie-activate-discard-hand') {
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    if (targets.length === 0) return { ...state }
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const existing = state.cookieActivateDiscardRequirements?.[targetPlayerId] ?? []
    const selectedIds = new Set(targets.map((target) => target.card.instanceId))
    const sourceCardName =
      context.sourceCardName ??
      state.players[context.sourcePlayerId].battleArea.find(
        (cookie) => cookie.card.instanceId === context.sourceInstanceId,
      )?.card.name ??
      'Unknown'
    const effectText =
      `Until the end of your opponent's next turn, that Cookie's Activate cannot be activated unless your opponent discards ${effect.count} cards from their hand.`
    const retained = existing.filter(
      (entry) => !selectedIds.has(entry.cookieInstanceId),
    )
    return {
      ...state,
      cookieActivateDiscardRequirements: {
        ...(state.cookieActivateDiscardRequirements ?? {}),
        [targetPlayerId]: [
          ...retained,
          ...targets.map((target) => ({
            cookieInstanceId: target.card.instanceId,
            count: effect.count,
            expiresAfterTurn: state.turnNumber + 1,
            sourcePlayerId: context.sourcePlayerId,
            sourceInstanceId: context.sourceInstanceId,
            sourceCardName,
            effectText,
          })),
        ],
      },
    }
  }

  // This is a continuous restriction read by the Item cost rules, not a
  // one-time effect that consumes or marks the source Cookie.

  if (effect.kind === 'require-item-activate-discard-hand') return { ...state }


  if (effect.kind === 'require-cookie-attack-discard-hand') {
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    if (targets.length === 0) return { ...state }
    const targetPlayerId = getTargetPlayerId(context, effect.target)
    const existing = state.cookieAttackDiscardRequirements?.[targetPlayerId] ?? []
    const selectedIds = new Set(targets.map((target) => target.card.instanceId))
    const sourceCardName =
      context.sourceCardName ??
      state.players[context.sourcePlayerId].battleArea.find(
        (cookie) => cookie.card.instanceId === context.sourceInstanceId,
      )?.card.name ??
      'Unknown'
    const effectText =
      `Until the end of your opponent's next turn, that Cookie cannot attack unless your opponent discards ${effect.count} cards from their hand.`
    const retained = existing.filter(
      (entry) => !selectedIds.has(entry.cookieInstanceId),
    )
    return {
      ...state,
      cookieAttackDiscardRequirements: {
        ...(state.cookieAttackDiscardRequirements ?? {}),
        [targetPlayerId]: [
          ...retained,
          ...targets.map((target) => ({
            cookieInstanceId: target.card.instanceId,
            count: effect.count,
            expiresAfterTurn: state.turnNumber + 1,
            sourcePlayerId: context.sourcePlayerId,
            sourceInstanceId: context.sourceInstanceId,
            sourceCardName,
            effectText,
          })),
        ],
      },
    }
  }


  if (effect.kind === 'prevent-support-active-next-phase') {
    const targetSide = effect.target.side === 'opponent' ? 'opponent' : 'self'
    const targetPlayerId =
      targetSide === 'opponent'
        ? getOpponentId(context.sourcePlayerId)
        : context.sourcePlayerId
    const candidates = getSupportEffectCandidates(state, context, {
      side: targetSide,
      activeOnly: effect.target.activeOnly,
      cardType: effect.target.cardType,
      energyColor: effect.target.energyColor,
      maxLevel: effect.target.maxLevel,
      keyword: effect.target.keyword,
    }).filter((support) =>
      effect.target.cardName === undefined ||
      support.card.name === effect.target.cardName,
    )
    const uniqueIds = [...new Set(selectedTargetIds)]
    if (
      uniqueIds.length !== selectedTargetIds.length ||
      uniqueIds.length < effect.target.min ||
      uniqueIds.length > effect.target.max
    ) {
      throw new GameRuleError('選擇的支援卡目標數量不合法。')
    }
    const candidateIds = new Set(candidates.map((support) => support.card.instanceId))
    if (uniqueIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的卡片不是合法支援卡目標。')
    }
    if (uniqueIds.length === 0) return { ...state }
    const existing = state.preventSupportActiveNextPhase?.[targetPlayerId] ?? []
    return {
      ...state,
      preventSupportActiveNextPhase: {
        ...(state.preventSupportActiveNextPhase ?? {}),
        [targetPlayerId]: [...new Set([...existing, ...uniqueIds])],
      },
    }
  }


  if (effect.kind === 'modify-all-attack') {
    const playerId =
      effect.side === 'self'
        ? context.sourcePlayerId
        : getOpponentId(context.sourcePlayerId)
    const modifiers = state.players[playerId].battleArea
      .filter(
        (cookie) =>
          !isBlockedByOpponentEffectProtection(
            cookie,
            playerId,
            context.sourcePlayerId,
          ) &&
          (!effect.energyColor || cookie.card.energyColor === effect.energyColor) &&
          (!effect.minLevel || getCookieEffectiveLevel(cookie) >= effect.minLevel),
      )
      .map((cookie) => ({
        sourceInstanceId: context.sourceInstanceId,
        targetInstanceId: cookie.card.instanceId,
        amount: effect.amount,
        expiresAfterTurn: getExpirationTurn(state, effect.duration, context.sourcePlayerId),
      }))
    return {
      ...state,
      attackModifiers: [...state.attackModifiers, ...modifiers],
    }
  }


  if (effect.kind === 'deferred-end-of-turn') {
    // 「Then, when your turn ends, ...」：現在只排隊，回合結束階段才結算。
    return {
      ...state,
      pendingEndOfTurnEffects: [
        ...(state.pendingEndOfTurnEffects ?? []),
        {
          playerId: context.sourcePlayerId,
          sourcePlayerId: context.sourcePlayerId,
          sourceInstanceId: context.sourceInstanceId,
          sourceCardName: context.sourceCardName ??
            state.players[context.sourcePlayerId].battleArea.find(
              (c) => c.card.instanceId === context.sourceInstanceId,
            )?.card.name ?? 'Unknown',
          effects: effect.effects,
          effectIndex: 0,
        },
      ],
    }
  }


  if (effect.kind === 'disable-attack') {
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    if (targets.length === 0) {
      return { ...state }
    }
    const expirationTurn = getExpirationTurn(state, effect.duration, context.sourcePlayerId) ?? state.turnNumber
    return {
      ...state,
      attackDisabledUntilTurn: {
        ...(state.attackDisabledUntilTurn ?? {}),
        ...Object.fromEntries(
          targets.map((target) => [target.card.instanceId, expirationTurn]),
        ),
      },
    }
  }


  if (effect.kind === 'prevent-refresh-cookie-break' || effect.kind === 'refresh-cookie-break-count') {
    return state
  }


  if (effect.kind === 'prevent-effect-damage') {
    const targets = selectEffectTargets(
      state,
      context,
      effect.target,
      selectedTargetIds,
    )
    const expirationTurn =
      effect.duration === 'until-source-next-turn'
        ? state.turnNumber + 1
        : state.turnNumber
    return {
      ...state,
      effectDamagePreventedUntilTurn: {
        ...(state.effectDamagePreventedUntilTurn ?? {}),
        ...Object.fromEntries(
          targets.map((target) => [target.card.instanceId, expirationTurn]),
        ),
      },
    }
  }


  if (
    effect.kind === 'optional-cost-attack' ||
    effect.kind === 'disable-block' ||
    effect.kind === 'disable-traps' ||
    effect.kind === 'multiply-attack-damage'
  ) {
    if (effect.kind === 'disable-block') {
      const opponentId = context.sourcePlayerId === 'player-one' ? 'player-two' : 'player-one'
      return {
        ...state,
        blockDisabledUntilTurn: {
          ...(state.blockDisabledUntilTurn ?? {}),
          [opponentId]: state.turnNumber,
        },
      }
    }
    if (effect.kind === 'disable-traps' && state.pendingBattle) {
      return {
        ...state,
        pendingBattle: {
          ...state.pendingBattle,
          trapsDisabled: true,
        },
      }
    }
    return state
  }

  if (effect.kind === 'prevent-opponent-on-play') {
    const targetPlayerId = getOpponentId(context.sourcePlayerId)
    if (effect.minLevel !== undefined) {
      const previous = state.onPlayDisabledMinLevelUntilTurn?.[targetPlayerId]
      const minLevel = previous?.turn === state.turnNumber
        ? Math.min(previous.minLevel, effect.minLevel)
        : effect.minLevel
      return {
        ...state,
        onPlayDisabledMinLevelUntilTurn: {
          ...(state.onPlayDisabledMinLevelUntilTurn ?? {}),
          [targetPlayerId]: { turn: state.turnNumber, minLevel },
        },
      }
    }
    return {
      ...state,
      onPlayDisabledUntilTurn: {
        ...(state.onPlayDisabledUntilTurn ?? {}),
        [targetPlayerId]: state.turnNumber,
      },
    }
  }


  if (effect.kind === 'replace-opponent-on-play') {
    const targetPlayerId = getOpponentId(context.sourcePlayerId)
    return {
      ...state,
      onPlayReplacementUntilTurn: {
        ...(state.onPlayReplacementUntilTurn ?? {}),
        [targetPlayerId]: {
          turn: state.turnNumber,
          cost: effect.cost,
          effects: effect.effects,
          effectText: effect.effectText,
        },
      },
    }
  }


  if (effect.kind === 'prevent-opponent-hp-gain') {
    const targetPlayerId = getOpponentId(context.sourcePlayerId)
    return {
      ...state,
      preventHpGainThisTurn: {
        ...(state.preventHpGainThisTurn ?? {}),
        [targetPlayerId]: true,
      },
    }
  }


  if (effect.kind === 'modify-all-effect-damage') {
    return state
  }

  if (
    effect.kind === 'prevent-opponent-battle-movement' ||
    effect.kind === 'prevent-source-active-phase' ||
    effect.kind === 'require-opponent-attack-discard-hand' ||
    effect.kind === 'activate-discarded-flip' ||
    effect.kind === 'opponent-break-to-trash-then-battle-to-break'
  ) {
    throw new GameRuleError('此效果需要目標。')
  }

  const targets = selectEffectTargets(
    state,
    context,
    effect.target,
    selectedTargetIds,
  )

  if (effect.kind === 'set-cookie-level') {
    if (targets.length === 0) return state

    let nextState = state
    for (const [ownerId, ownedTargets] of groupTargetsByOwner(state, targets)) {
      const selectedIds = new Set(
        ownedTargets.map((target) => target.card.instanceId),
      )
      nextState = updatePlayer(nextState, {
        ...nextState.players[ownerId],
        battleArea: nextState.players[ownerId].battleArea.map((cookie) =>
          selectedIds.has(cookie.card.instanceId)
            ? { ...cookie, levelOverride: effect.level }
            : cookie,
        ),
      })
    }
    return nextState
  }

  if (effect.kind === 'reorder-hp') {
    return state
  }

  if (effect.kind === 'prevent-knockout') {
    throw new GameRuleError('防止昏厥效果必須在陷阱戰鬥流程中執行。')
  }

  if (effect.kind === 'view-hp') {
    if (targets.length === 0) return { ...state }
    const viewerId = context.sourcePlayerId
    return {
      ...state,
      hpInspectionResults: {
        ...state.hpInspectionResults,
        [viewerId]: {
          sequence: (state.hpInspectionResults?.[viewerId]?.sequence ?? 0) + 1,
          sourceInstanceId: context.sourceInstanceId,
          piles: targets.map((target) => ({
            targetInstanceId: target.card.instanceId,
            targetCardName: target.card.name,
            cards: [...target.hpCards],
          })),
        },
      },
    }
  }

  if (effect.kind === 'disable-flip') {
    const nextState: GameState = {
      ...state,
      flipDisabledUntilTurn: {
        ...(state.flipDisabledUntilTurn ?? {}),
        ...Object.fromEntries(
          targets.map((target) => [
            target.card.instanceId,
            state.turnNumber,
          ]),
        ),
      },
    }
    if (
      effect.trashSourceIfTargetLevel !== undefined &&
      targets.some((target) => getCookieEffectiveLevel(target) === effect.trashSourceIfTargetLevel)
    ) {
      const sourcePlayer = nextState.players[context.sourcePlayerId]
      const sourceStage = sourcePlayer.stage
      if (sourceStage?.card.instanceId === context.sourceInstanceId) {
        return updatePlayer(nextState, {
          ...sourcePlayer,
          stage: null,
          discardPile: [...sourcePlayer.discardPile, sourceStage.card],
        })
      }
    }
    return nextState
  }


  const modifiers = targets.map((target) => ({
    sourceInstanceId: context.sourceInstanceId,
    targetInstanceId: target.card.instanceId,
    amount:
      effect.kind === 'modify-attack-by-break-count'
        ? Math.floor(
            (effect.countMode === 'break-level'
              ? getBreakAreaLevel(state, context.sourcePlayerId)
              : getBreakCount(state, context.sourcePlayerId, effect)) /
              (effect.groupSize ?? 1),
          ) * effect.perCount
        : effect.kind === 'modify-attack' || effect.kind === 'modify-damage-received'
          ? effect.amount
          : 0,
    expiresAfterTurn: 'duration' in effect ? getExpirationTurn(state, effect.duration, context.sourcePlayerId) : null,
    minimumDamage:
      effect.kind === 'modify-damage-received'
        ? effect.minimumDamage
        : undefined,
    setDamageTo:
      effect.kind === 'modify-damage-received'
        ? effect.setDamageTo
        : undefined,
    ...(effect.kind === 'modify-damage-received' && effect.damageType
      ? { damageType: effect.damageType }
      : {}),
  }))

  if (effect.kind === 'modify-attack-cost') {
    return {
      ...state,
      attackCostModifiers: [
        ...(state.attackCostModifiers ?? []),
        ...targets.map((target) => ({
          sourceInstanceId: context.sourceInstanceId,
          targetInstanceId: target.card.instanceId,
          energyCost: { ...effect.energyCost },
          ...(effect.operation ? { operation: effect.operation } : {}),
          expiresAfterTurn: getExpirationTurn(state, effect.duration, context.sourcePlayerId),
        })),
      ],
    }
  }

  if (
    effect.kind === 'modify-attack' ||
    effect.kind === 'modify-attack-by-break-count'
  ) {
    const updatedState: GameState = {
      ...state,
      attackModifiers: [...state.attackModifiers, ...modifiers],
    }
    if (
      effect.kind === 'modify-attack' &&
      effect.thenDrawUpToIfTargetRemainingHp &&
      targets.some(
        (target) =>
          getCookieEffectiveHp(target) ===
          effect.thenDrawUpToIfTargetRemainingHp!.remainingHp,
      )
    ) {
      return {
        ...updatedState,
        pendingDrawUpTo: {
          playerId: context.sourcePlayerId,
          max: effect.thenDrawUpToIfTargetRemainingHp.max,
          sourcePlayerId: context.sourcePlayerId,
          sourceInstanceId: context.sourceInstanceId,
          sourceCardName: context.sourceCardName ?? 'Unknown',
        },
      }
    }
    if (effect.kind === 'modify-attack' && effect.thenEffects?.length) {
      let chainedState = updatedState
      for (const thenEffect of effect.thenEffects) {
        // A Then clause may carry its own condition (for example BS9-117's
        // opponent-trash threshold).  Immediate trap/ability execution has no
        // pending queue to re-filter this nested effect, so skip an unmet
        // branch here just as the queued command path does.
        if (!isEffectConditionMet(chainedState, context, thenEffect)) continue
        // 攻擊／陷阱中的「that Cookie」必須沿用前一段已選目標，並把後續
        // 傷害交回同一場戰鬥的 damage state machine；若直接走一般效果傷害
        // 路徑，會立即改 HP，卻遺失 pendingBattle 的 damageTargetInstanceId。
        if (thenEffect.kind === 'damage' && chainedState.pendingBattle) {
          const chainedTargets = selectEffectTargets(
            chainedState,
            context,
            thenEffect.target,
            selectedTargetIds,
          )
          if (chainedTargets.length === 0) continue
          const chainedTarget = chainedTargets[0]
          const chainedTargetPlayerId = getTargetPlayerId(
            context,
            thenEffect.target,
          )
          const chainedAmount = getEffectDamageAmount(
            chainedState,
            context,
            thenEffect.amount,
            chainedTarget.card.instanceId,
          )
          const queuedFlipDamage = beginEffectDamageSequence(
            chainedState,
            context,
            [{
              playerId: chainedTargetPlayerId,
              instanceId: chainedTarget.card.instanceId,
              damage: chainedAmount,
            }],
          )
          if (queuedFlipDamage) {
            chainedState = queuedFlipDamage
          } else {
            chainedState = {
              ...chainedState,
              pendingBattle: {
                ...chainedState.pendingBattle,
                stage: 'damage',
                remainingDamage: chainedAmount,
                damagePlayerId: chainedTargetPlayerId,
                damageTargetInstanceId: chainedTarget.card.instanceId,
                suspendedAttackDamage:
                  chainedState.pendingBattle.declaredDamage,
              },
            }
          }
          continue
        }
        chainedState = executeNested(
          chainedState,

          thenEffect,
          selectedTargetIds,

        )
        if (chainedState.status !== 'playing') break
      }
      return chainedState
    }
    return updatedState
  }

  if (effect.kind === 'modify-damage-received') {
    return {
      ...state,
      damageReceivedModifiers: [
        ...state.damageReceivedModifiers,
        ...modifiers,
      ],
    }
  }

  const exhaustive: never = effect
  throw new Error(`Unhandled modifier effect: ${String((exhaustive as { kind?: unknown })?.kind)}`)
}

const modKinds = [
  'redirect-attack',
  'flip-to-support',
  'flip-to-break',
  'flip-to-hand',
  'choose-one',
  'prevent-opponent-damage',
  'prevent-cookie-active-next-phase',
  'require-cookie-activate-discard-hand',
  'require-item-activate-discard-hand',
  'require-cookie-attack-discard-hand',
  'prevent-support-active-next-phase',
  'modify-all-attack',
  'deferred-end-of-turn',
  'disable-attack',
  'prevent-refresh-cookie-break',
  'refresh-cookie-break-count',
  'prevent-effect-damage',
  'optional-cost-attack',
  'disable-block',
  'disable-traps',
  'multiply-attack-damage',
  'prevent-opponent-on-play',
  'replace-opponent-on-play',
  'prevent-opponent-hp-gain',
  'modify-all-effect-damage',
  'set-cookie-level',
  'prevent-knockout',
  'view-hp',
  'disable-flip',
  'modify-attack-cost',
  'modify-attack',
  'modify-attack-by-break-count',
  'modify-damage-received',
  'prevent-opponent-battle-movement',
  'prevent-source-active-phase',
  'require-opponent-attack-discard-hand',
  'activate-discarded-flip',
  'opponent-break-to-trash-then-battle-to-break',
  'reorder-hp',
] as const satisfies readonly ModifierAndRestrictionKind[]

export const MODIFIER_HANDLERS = Object.fromEntries(
  modKinds.map((kind) => [
    kind,
    (state: GameState, effect: Extract<CardEffect, { kind: ModifierAndRestrictionKind }>, exec: Parameters<EffectHandlerMap[ModifierAndRestrictionKind]>[2]) =>
      executeModifierEffect(state, effect, exec),
  ]),
) as Pick<EffectHandlerMap, ModifierAndRestrictionKind>
