import { getOpponentId } from './helpers'
import type { GameState, PlayerId } from './types'

export type TurnScopedStateFields = Pick<
  GameState,
  | 'supportPlacedThisTurn'
  | 'extraDeckPlayUsedThisTurn'
  | 'skillUsesThisTurn'
  | 'cookiesSetActiveByEffectThisTurn'
  | 'preventHpGainThisTurn'
  | 'cookiesFaintedThisTurn'
  | 'cookiesFaintedThisTurnDetails'
  | 'supportCardsTrashedThisTurn'
  | 'arenaCookiesPlacedInBreakThisTurn'
  | 'itemsActivatedThisTurn'
  | 'cookiesHpReducedThisTurn'
  | 'arenaCookieDealtEffectDamageThisTurn'
  | 'cookiesPlayedFromTrashThisTurn'
  | 'cookiesPlayedFromSupportThisTurn'
  | 'cookiesPlayedFromBreakThisTurn'
  | 'cookieLevelsPlayedFromBreakThisTurn'
  | 'cookiesPlayedViaSpecialPlayThisTurn'
  | 'cookiesPlacedFromBattleToDeckThisTurn'
  | 'cookiesPlacedFromBattleToDeckBottomThisTurn'
  | 'arenaCookiesPlacedFromBattleToDeckBottomThisTurn'
  | 'supportAreaDecreasedThisTurn'
  | 'cookiesGainedHpThisTurn'
  | 'costRecord'
>

export type UntilTurnStateFields = Pick<
  GameState,
  | 'attackModifiers'
  | 'damageReceivedModifiers'
  | 'attackCostModifiers'
  | 'flipDisabledUntilTurn'
  | 'effectDamagePreventedUntilTurn'
  | 'attackDisabledUntilTurn'
  | 'blockDisabledUntilTurn'
  | 'onPlayDisabledUntilTurn'
  | 'onPlayDisabledMinLevelUntilTurn'
  | 'onPlayReplacementUntilTurn'
  | 'cookieActivateDiscardRequirements'
  | 'cookieAttackDiscardRequirements'
>

export const TURN_SCOPED_STATE_KEYS = [
  'supportPlacedThisTurn',
  'extraDeckPlayUsedThisTurn',
  'skillUsesThisTurn',
  'cookiesSetActiveByEffectThisTurn',
  'preventHpGainThisTurn',
  'cookiesFaintedThisTurn',
  'cookiesFaintedThisTurnDetails',
  'supportCardsTrashedThisTurn',
  'arenaCookiesPlacedInBreakThisTurn',
  'itemsActivatedThisTurn',
  'cookiesHpReducedThisTurn',
  'arenaCookieDealtEffectDamageThisTurn',
  'cookiesPlayedFromTrashThisTurn',
  'cookiesPlayedFromSupportThisTurn',
  'cookiesPlayedFromBreakThisTurn',
  'cookieLevelsPlayedFromBreakThisTurn',
  'cookiesPlayedViaSpecialPlayThisTurn',
  'cookiesPlacedFromBattleToDeckThisTurn',
  'cookiesPlacedFromBattleToDeckBottomThisTurn',
  'arenaCookiesPlacedFromBattleToDeckBottomThisTurn',
  'supportAreaDecreasedThisTurn',
  'cookiesGainedHpThisTurn',
  'costRecord',
] as const satisfies readonly (keyof TurnScopedStateFields)[]

export const UNTIL_TURN_STATE_KEYS = [
  'attackModifiers',
  'damageReceivedModifiers',
  'attackCostModifiers',
  'flipDisabledUntilTurn',
  'effectDamagePreventedUntilTurn',
  'attackDisabledUntilTurn',
  'blockDisabledUntilTurn',
  'onPlayDisabledUntilTurn',
  'onPlayDisabledMinLevelUntilTurn',
  'onPlayReplacementUntilTurn',
  'cookieActivateDiscardRequirements',
  'cookieAttackDiscardRequirements',
] as const satisfies readonly (keyof UntilTurnStateFields)[]

/**
 * Initial turn-scoped and time-bounded tracker fields for a newly created match.
 * Preserves the exact top-level GameState shape expected by setup, tests, and replays.
 */
export const createInitialTurnTrackers = () => ({
  supportPlacedThisTurn: false,
  extraDeckPlayUsedThisTurn: false,
  cookiesPlacedFromBattleToDeckBottomThisTurn: {},
  skillUsesThisTurn: [] as string[],
  attackModifiers: [] as GameState['attackModifiers'],
  attackCostModifiers: [] as NonNullable<GameState['attackCostModifiers']>,
  damageReceivedModifiers: [] as GameState['damageReceivedModifiers'],
  flipDisabledUntilTurn: {} as NonNullable<GameState['flipDisabledUntilTurn']>,
  attackDisabledUntilTurn: {} as NonNullable<GameState['attackDisabledUntilTurn']>,
})

/**
 * Turn-start tracker reset applied during Active Phase (`activateCurrentPlayer`).
 * Kept separate from `resetTurnEndTrackers()` so `case 'end'` can snapshot
 * `cookiesFaintedThisTurnDetails` into `cookiesFaintedDuringOpponentPreviousTurn`
 * before Active Phase clears per-turn faint counters.
 */
export const resetTurnStartTrackers = (
  state: GameState,
  activePlayerId: PlayerId,
): Partial<TurnScopedStateFields> => ({
  cookiesFaintedThisTurn: {
    ...(state.cookiesFaintedThisTurn ?? {}),
    [activePlayerId]: 0,
    [getOpponentId(activePlayerId)]: 0,
  } as Record<PlayerId, number>,
  cookiesFaintedThisTurnDetails: {},
  supportCardsTrashedThisTurn: {},
  arenaCookiesPlacedInBreakThisTurn: {},
  itemsActivatedThisTurn: {},
  cookiesHpReducedThisTurn: {},
  cookiesSetActiveByEffectThisTurn: {},
  arenaCookieDealtEffectDamageThisTurn: {},
  cookiesPlayedFromTrashThisTurn: {},
  cookiesPlayedFromSupportThisTurn: {},
  cookiesPlayedFromBreakThisTurn: {},
  cookieLevelsPlayedFromBreakThisTurn: {},
  cookiesPlayedViaSpecialPlayThisTurn: {},
  cookiesPlacedFromBattleToDeckThisTurn: {},
  cookiesPlacedFromBattleToDeckBottomThisTurn: {},
  arenaCookiesPlacedFromBattleToDeckBottomThisTurn: {},
  extraDeckPlayUsedThisTurn: false,
  costRecord: undefined,
})

/**
 * Turn-end tracker reset applied when transitioning out of `phase === 'end'`.
 */
export const resetTurnEndTrackers = (): Partial<TurnScopedStateFields> => ({
  supportPlacedThisTurn: false,
  supportAreaDecreasedThisTurn: {},
  cookiesGainedHpThisTurn: {},
  preventHpGainThisTurn: {},
  cookiesPlayedFromTrashThisTurn: {},
  cookiesPlayedFromSupportThisTurn: {},
  cookiesPlayedFromBreakThisTurn: {},
  cookieLevelsPlayedFromBreakThisTurn: {},
  cookiesPlayedViaSpecialPlayThisTurn: {},
  cookiesPlacedFromBattleToDeckThisTurn: {},
  cookiesPlacedFromBattleToDeckBottomThisTurn: {},
  arenaCookiesPlacedFromBattleToDeckBottomThisTurn: {},
  skillUsesThisTurn: [],
  cookiesSetActiveByEffectThisTurn: {},
  costRecord: undefined,
})

/**
 * Prunes all expired `*UntilTurn` and turn-bounded modifier collections
 * when completing `completedTurnNumber`.
 */
export const pruneExpiredUntilTurnTrackers = (
  state: GameState,
  completedTurnNumber: number,
): UntilTurnStateFields => ({
  attackModifiers: state.attackModifiers.filter(
    (modifier) =>
      modifier.expiresAfterTurn === null ||
      modifier.expiresAfterTurn > completedTurnNumber,
  ),
  damageReceivedModifiers: state.damageReceivedModifiers.filter(
    (modifier) =>
      modifier.expiresAfterTurn === null ||
      modifier.expiresAfterTurn > completedTurnNumber,
  ),
  attackCostModifiers: (state.attackCostModifiers ?? []).filter(
    (modifier) =>
      modifier.expiresAfterTurn === null ||
      modifier.expiresAfterTurn > completedTurnNumber,
  ),
  flipDisabledUntilTurn: Object.fromEntries(
    Object.entries(state.flipDisabledUntilTurn ?? {}).filter(
      ([, turn]) => turn > completedTurnNumber,
    ),
  ),
  effectDamagePreventedUntilTurn: Object.fromEntries(
    Object.entries(state.effectDamagePreventedUntilTurn ?? {}).filter(
      ([, turn]) => turn > completedTurnNumber,
    ),
  ),
  attackDisabledUntilTurn: Object.fromEntries(
    Object.entries(state.attackDisabledUntilTurn ?? {}).filter(
      ([, turn]) => turn > completedTurnNumber,
    ),
  ),
  blockDisabledUntilTurn: Object.fromEntries(
    Object.entries(state.blockDisabledUntilTurn ?? {}).filter(
      ([, turn]) => turn > completedTurnNumber,
    ),
  ),
  onPlayDisabledUntilTurn: Object.fromEntries(
    Object.entries(state.onPlayDisabledUntilTurn ?? {}).filter(
      ([, turn]) => turn > completedTurnNumber,
    ),
  ),
  onPlayDisabledMinLevelUntilTurn: Object.fromEntries(
    Object.entries(state.onPlayDisabledMinLevelUntilTurn ?? {}).filter(
      ([, restriction]) => restriction.turn > completedTurnNumber,
    ),
  ),
  onPlayReplacementUntilTurn: Object.fromEntries(
    Object.entries(state.onPlayReplacementUntilTurn ?? {}).filter(
      ([, replacement]) => replacement.turn > completedTurnNumber,
    ),
  ),
  cookieActivateDiscardRequirements: Object.fromEntries(
    Object.entries(state.cookieActivateDiscardRequirements ?? {})
      .map(([playerId, requirements]) => [
        playerId,
        requirements.filter(
          (requirement) => requirement.expiresAfterTurn > completedTurnNumber,
        ),
      ])
      .filter(([, requirements]) => requirements.length > 0),
  ),
  cookieAttackDiscardRequirements: Object.fromEntries(
    Object.entries(state.cookieAttackDiscardRequirements ?? {})
      .map(([playerId, requirements]) => [
        playerId,
        requirements.filter(
          (requirement) => requirement.expiresAfterTurn > completedTurnNumber,
        ),
      ])
      .filter(([, requirements]) => requirements.length > 0),
  ),
})
