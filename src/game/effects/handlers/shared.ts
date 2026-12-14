import { recordFaintPresentation } from '../../presentation'
import { collectFriendlyFaintEffects } from '../../friendly-faint-triggers'
import { isArenaEffectSource } from '../../break-effect-triggers'
import { GameRuleError } from '../../errors'
import {
  getOpponentId,
  updatePlayer,
} from '../../helpers'
import {
  clearDepartedCookieModifiers,
  recordCookieDepartures,
} from '../../replacement'
import {
  getFaintTriggeredCost,
  resolveDepartureSkillTriggers,
} from '../../skills'
import {
  getAwakenedFaintTrashCards,
} from '../../extra-deck'
import type {
  CardEffect,
  CookieCard,
  CookieInBattle,
  EffectContext,
  EffectDuration,
  EffectDamageContinuation,
  EffectDamageTarget,
  GameState,
  HandToHpEffect,
  PendingBattle,
  PlayerId,
  PlayerState,
} from '../../types'
import { resolveBreakLevelVictory } from '../../victory'
import {
  getPlaceHandHpCandidates,
  getEffectTargetCandidates,
  getEffectSelectionCandidates,
  getEffectSelectionLimits,
  getCookieOwnerId,
  isEffectConditionMet,
  requiresEffectCardSelection,
} from '../targeting'

export const checkWindsweptValleyTrigger = (
  state: GameState,
  cookieOwnerId: PlayerId,
): GameState => {
  if (state.pendingStageTrigger) return state
  const stageOwnerId = getOpponentId(cookieOwnerId)
  const stageOwner = state.players[stageOwnerId]
  const stage = stageOwner.stage
  if (!stage) return state
  if (stage.card.id !== 'ST5-022') return state
  if (stage.rested) return state
  return {
    ...state,
    pendingStageTrigger: {
      playerId: stageOwnerId,
      sourceInstanceId: stage.card.instanceId,
      sourceCardName: stage.card.name,
      effectText: 'When your opponent places a Cookie from their battle area into the trash by effect, rest this card. You can draw 1 card from your deck.',
    },
  }
}

export const assertCondition = (
  state: GameState,
  context: EffectContext,
  effect: CardEffect,
) => {
  if (!isEffectConditionMet(state, context, effect)) {
    throw new GameRuleError('尚未滿足卡牌效果的發動條件。')
  }
}

export const markCookieHpReduced = (
  state: GameState,
  playerId: PlayerId,
  instanceIds: readonly string[],
): GameState => {
  if (instanceIds.length === 0) return state
  const previous = state.cookiesHpReducedThisTurn?.[playerId] ?? {}
  return {
    ...state,
    cookiesHpReducedThisTurn: {
      ...(state.cookiesHpReducedThisTurn ?? {}),
      [playerId]: {
        ...previous,
        ...Object.fromEntries(instanceIds.map((instanceId) => [instanceId, true])),
      },
    },
  }
}

export const damagePlayerCookie = (
  player: PlayerState,
  targetInstanceId: string,
  damage: number,
): PlayerState => {
  const targetIndex = player.battleArea.findIndex(
    (cookie) => cookie.card.instanceId === targetInstanceId,
  )
  const target = player.battleArea[targetIndex]

  if (!target) {
    throw new GameRuleError('找不到傷害效果的目標。')
  }

  const damageAmount = Math.min(
    Math.max(damage, 0),
    target.hpCards.length,
  )
  const remainingHpCount = target.hpCards.length - damageAmount
  const damagedCards = target.hpCards.slice(remainingHpCount)
  const remainingHpCards = target.hpCards.slice(0, remainingHpCount)

  if (remainingHpCards.length === 0) {
    return {
      ...player,
      battleArea: player.battleArea.filter(
        (_, index) => index !== targetIndex,
      ),
      breakArea: [...player.breakArea, target.card],
      discardPile: [
        ...player.discardPile,
        ...damagedCards,
        ...getAwakenedFaintTrashCards(target, false),
      ],
    }
  }

  return {
    ...player,
    battleArea: player.battleArea.map((cookie, index) =>
      index === targetIndex
        ? { ...cookie, hpCards: remainingHpCards }
        : cookie,
    ),
    discardPile: [...player.discardPile, ...damagedCards],
  }
}

/** Apply one or more Cookie departures and the shared faint aftermath queue. */
export const resolveDamageOutcome = (
  state: GameState,
  damagedPlayerId: PlayerId,
  departedCount: number,
  departedCookieCards: CookieCard[],
): GameState => {
  const updatedState = recordCookieDepartures(
    clearDepartedCookieModifiers(state),
    damagedPlayerId,
    departedCount,
  )

  const departedCookies = departedCookieCards

  // Effect damage can remove a Cookie immediately when none of its HP cards
  // are FLIP cards, so it does not pass through battle.ts's
  // removeFaintedCookie path.  A Cookie fainted by an ability, item, stage,
  // or attack-after effect still counts toward same-turn conditions such as
  // BS8-005's EXTRA entry requirement.
  const faintedCookiesThisTurn: Record<PlayerId, number> = {
    'player-one': updatedState.cookiesFaintedThisTurn?.['player-one'] ?? 0,
    'player-two': updatedState.cookiesFaintedThisTurn?.['player-two'] ?? 0,
  }
  faintedCookiesThisTurn[damagedPlayerId] += departedCookies.length
  const faintedState =
    departedCookies.length === 0
      ? updatedState
      : {
          ...updatedState,
          cookiesFaintedThisTurn: faintedCookiesThisTurn,
          cookiesFaintedThisTurnDetails: {
            ...(updatedState.cookiesFaintedThisTurnDetails ?? {}),
            [damagedPlayerId]: [
              ...(updatedState.cookiesFaintedThisTurnDetails?.[damagedPlayerId] ?? []),
              ...departedCookies.map((cookie) => ({
                energyColor: cookie.energyColor,
                level: cookie.level,
              })),
            ],
          },
        }

  let faintState = faintedState
  for (const cookie of departedCookies) {
    faintState = recordFaintPresentation(faintState, damagedPlayerId, cookie)
    const faintSkill = cookie.skill
    if (faintSkill?.faint && (!faintSkill.yourTurn || state.activePlayerId === damagedPlayerId)) {
      const faintCost = getFaintTriggeredCost(faintSkill)
      let faintCostAttached = false
      let sourceEnergyAttached = false
      let faintOptionalAttached = false
      for (const effect of faintSkill.faintEffects ?? faintSkill.effects) {
        const context = {
          sourcePlayerId: damagedPlayerId,
          sourceInstanceId: cookie.instanceId,
          sourceCardName: cookie.name,
        }
        // A faint trigger is queued only while its condition is true.  The
        // condition is checked again when the queued effect resolves because
        // an earlier effect in the same trigger may change the game state
        // (for example, BS3-061 sacrifices support before checking 5+).
        if (!isEffectConditionMet(faintState, context, effect)) continue
        if (
          effect.kind === 'damage' ||
          effect.kind === 'modify-attack' ||
          effect.kind === 'modify-damage-received'
        ) {
          const candidates = getEffectTargetCandidates(
            faintState,
            context,
            effect.target,
          )
          if (candidates.length > 0) {
            faintState = {
              ...faintState,
              pendingFaintEffects: [
                ...(faintState.pendingFaintEffects ?? []),
                {
                  sourcePlayerId: damagedPlayerId,
                  sourceInstanceId: cookie.instanceId,
                  sourceCardName: cookie.name,
                  ...(faintSkill.faintOptional && !faintOptionalAttached
                    ? { optional: true }
                    : {}),
                  effect,
                  context,
                  ...(faintSkill.sourceEnergy && !sourceEnergyAttached
                    ? { sourceEnergy: faintSkill.sourceEnergy }
                    : {}),
                  ...(faintCost && !faintCostAttached
                    ? { cost: faintCost }
                    : {}),
                },
              ],
            }
            faintCostAttached = true
            sourceEnergyAttached = true
            faintOptionalAttached = true
          }
        } else {
          const selectionLimits = getEffectSelectionLimits(effect)
          if (
            requiresEffectCardSelection(effect) &&
            selectionLimits &&
            getEffectSelectionCandidates(faintState, context, effect).length <
              selectionLimits.min
          ) {
            // A mandatory card cost/selection with no legal cards cannot be
            // paid.  Do not leave an impossible faint decision on screen and
            // lock the match; the effect simply has no legal resolution.
            continue
          }
          faintState = {
            ...faintState,
            pendingFaintEffects: [
              ...(faintState.pendingFaintEffects ?? []),
              {
                sourcePlayerId: damagedPlayerId,
                sourceInstanceId: cookie.instanceId,
                sourceCardName: cookie.name,
                ...(faintSkill.faintOptional && !faintOptionalAttached
                  ? { optional: true }
                  : {}),
                effect,
                context,
                ...(faintSkill.sourceEnergy && !sourceEnergyAttached
                  ? { sourceEnergy: faintSkill.sourceEnergy }
                  : {}),
                ...(faintCost && !faintCostAttached
                  ? { cost: faintCost }
                  : {}),
              },
            ],
          }
          faintCostAttached = true
          sourceEnergyAttached = true
          faintOptionalAttached = true
        }
      }
    }
  }

  faintState = collectFriendlyFaintEffects(faintState, damagedPlayerId, departedCookies.length)
  return faintState.pendingFaintEffects && faintState.pendingFaintEffects.length > 0
    ? faintState
    : resolveBreakLevelVictory(faintState)
}

export const resolveNonFaintDepartureOutcome = (
  state: GameState,
  playerId: PlayerId,
  departedCount: number,
  departedCookieCards: CookieCard[] = [],
): GameState => {
  let nextState = recordCookieDepartures(
    clearDepartedCookieModifiers(state),
    playerId,
    departedCount,
  )
  nextState = resolveDepartureSkillTriggers(nextState, playerId, departedCookieCards)

  return resolveBreakLevelVictory(nextState)
}

/**
 * `either` 目標可能同時包含雙方的餅乾，離場結算必須依擁有者分別套用，
 * 因此先依擁有者分組再逐一處理。
 */
export const groupTargetsByOwner = (
  state: GameState,
  targets: CookieInBattle[],
): [PlayerId, CookieInBattle[]][] => {
  const byOwner = new Map<PlayerId, CookieInBattle[]>()
  for (const target of targets) {
    const ownerId = getCookieOwnerId(state, target.card.instanceId)
    if (!ownerId) continue
    byOwner.set(ownerId, [...(byOwner.get(ownerId) ?? []), target])
  }
  return [...byOwner]
}

export const getExpirationTurn = (
  state: GameState,
  duration: EffectDuration,
  sourcePlayerId: PlayerId,
): number | null => {
  if (duration === 'persistent') {
    return null
  }

  if (duration === 'own-next-turn') {
    return state.turnNumber + (state.activePlayerId === sourcePlayerId ? 2 : 1)
  }

  return duration === 'this-turn'
    ? state.turnNumber
    : state.turnNumber + 1
}

/**
 * 效果傷害必須沿用戰鬥的逐點傷害流程，才能在每一張 HP 卡翻開時觸發
 * FLIP。沒有可翻開的 FLIP 卡時仍可沿用原本的同步路徑，避免讓不需要玩家
 * 決策的效果平白多出一個戰鬥視窗。
 */
const hasEffectDamageFlip = (
  state: GameState,
  targets: readonly EffectDamageTarget[],
): boolean =>
  targets.some(({ playerId, instanceId, damage }) => {
    if (damage <= 0) return false
    const cookie = state.players[playerId].battleArea.find(
      (candidate) => candidate.card.instanceId === instanceId,
    )
    if (!cookie) return false
    const firstRemovedIndex = Math.max(0, cookie.hpCards.length - damage)
    return cookie.hpCards
      .slice(firstRemovedIndex)
      // Attached-HP FLIPs store their recovery separately from effects, but
      // must still offer payment before the damaged Cookie can faint.
      .some((card) => Boolean(card.flip && (
        card.flip.effects.length > 0 || (card.flip.attachedHpBonus ?? 0) > 0
      )))
  })

const getEffectDamageContinuation = (
  state: GameState,
): EffectDamageContinuation => {
  if (state.pendingAbilityEffect) return 'ability-effect'
  if (state.pendingBattle?.stage === 'attack-effect') {
    return 'attack-effect'
  }
  if (state.pendingBattle?.stage === 'trap') return 'after-trap'
  return 'finish-battle'
}

/**
 * 建立效果傷害的 PendingBattle。這個 helper 只負責把傷害交給既有的
 * resolveNextDamage／resolveFlip state machine；非傷害 HP 移動不會經過這裡。
 */
export const beginEffectDamageSequence = (
  state: GameState,
  context: EffectContext,
  targets: readonly EffectDamageTarget[],
  forceSequence = false,
): GameState | null => {
  const normalizedTargets = targets.filter((target) => target.damage > 0)
  if (
    normalizedTargets.length === 0 ||
    (!forceSequence && !hasEffectDamageFlip(state, normalizedTargets))
  ) {
    return null
  }

  const [first, ...remainingTargets] = normalizedTargets
  const existingBattle = state.pendingBattle
  const continuation = getEffectDamageContinuation(state)
  const pendingBattle: PendingBattle = existingBattle
    ? {
        ...existingBattle,
        targetInstanceId: first.instanceId,
        declaredDamage: first.damage,
        remainingDamage: first.damage,
        stage: 'damage',
        revealedHpCard: null,
        damagePlayerId: first.playerId,
        damageTargetInstanceId: first.instanceId,
        damagedInstanceIds: [],
      }
    : {
        attackerPlayerId: context.sourcePlayerId,
        defenderPlayerId: first.playerId,
        attackerInstanceId: context.sourceInstanceId,
        targetInstanceId: first.instanceId,
        declaredDamage: first.damage,
        remainingDamage: first.damage,
        stage: 'damage',
        trapUsed: true,
        revealedHpCard: null,
        preventKnockoutTargetIds: [],
        faintedColors: [],
        attackEffects: [],
        attackEffectIndex: 0,
        damagePlayerId: first.playerId,
        damageTargetInstanceId: first.instanceId,
        damagedInstanceIds: [],
      }

  return {
    ...state,
    pendingBattle: {
      ...pendingBattle,
      effectDamageSequence: {
        remainingTargetInstanceIds: remainingTargets.map(
          (target) => target.instanceId,
        ),
        damageSourcePlayerId: context.sourcePlayerId,
        ...(isArenaEffectSource(state, context) ? { arenaBreakEntryContext: { ...context } } : {}),
        damage: first.damage,
        originalAttackTargetInstanceId: existingBattle?.targetInstanceId,
        remainingTargets: remainingTargets.map((target) => ({ ...target })),
        continuation,
        ...(continuation === 'ability-effect' && state.pendingAbilityEffect
          ? { continuationSourceInstanceId: state.pendingAbilityEffect.sourceInstanceId }
          : {}),
        resumeBattleAfterAbility:
          continuation === 'ability-effect' && Boolean(existingBattle),
      },
    },
  }
}

/**
 * 兩階段選擇的第二階段（cycle-hp BS4-030 / hand-to-hp BS4-044）：把最多
 * 1 張手牌放回目標餅乾 HP 最上方。目標在第一階段昏厥離場時不允許呼叫
 * （引擎不會建立該決策），`handCardInstanceId` 省略時視為略過放置。
 */
export const placeHandCardOnHp = (
  state: GameState,
  context: EffectContext,
  targetInstanceId: string,
  handCardInstanceId?: string,
  effect?: HandToHpEffect,
): GameState => {
  if (state.status !== 'playing') {
    throw new GameRuleError('只有進行中的遊戲可以執行卡牌效果。')
  }
  const player = state.players[context.sourcePlayerId]
  const target = player.battleArea.find(
    (cookie) => cookie.card.instanceId === targetInstanceId,
  )
  if (!target) {
    throw new GameRuleError('目標餅乾已不在戰鬥區，無法放置 HP。')
  }
  if (state.preventHpGainThisTurn?.[context.sourcePlayerId]) return state
  if (effect?.handPlacementRequired && !handCardInstanceId) throw new GameRuleError('選定餅乾後必須放置 1 張符合條件的手牌。')
  const selectedCard = handCardInstanceId
    ? getPlaceHandHpCandidates(state, context.sourcePlayerId, effect).find((card) => card.instanceId === handCardInstanceId)
    : undefined
  if (handCardInstanceId && !selectedCard) {
    throw new GameRuleError('手牌中沒有這張卡。')
  }
  return updatePlayer(state, {
    ...player,
    hand: selectedCard
      ? player.hand.filter(
          (card) => card.instanceId !== selectedCard.instanceId,
        )
      : player.hand,
    battleArea: player.battleArea.map((cookie) =>
      cookie.card.instanceId === targetInstanceId
        ? {
            ...cookie,
            hpCards: selectedCard
              ? effect?.hpPlacement === 'bottom' ? [selectedCard, ...cookie.hpCards] : [...cookie.hpCards, selectedCard]
              : cookie.hpCards,
            ...(selectedCard && effect?.faceUp ? { faceUpHpCardInstanceIds: [...(cookie.faceUpHpCardInstanceIds ?? []), selectedCard.instanceId] } : {}),
          }
        : cookie,
    ),
  })
}
