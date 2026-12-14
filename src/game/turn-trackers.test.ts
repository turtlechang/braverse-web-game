import { describe, expect, it } from 'vitest'
import {
  TURN_SCOPED_STATE_KEYS,
  UNTIL_TURN_STATE_KEYS,
  createInitialTurnTrackers,
  pruneExpiredUntilTurnTrackers,
  resetTurnEndTrackers,
  resetTurnStartTrackers,
} from './turn-trackers'
import type { GameState } from './types'

const createMinimalState = (): GameState => {
  const emptyPlayer = (id: 'player-one' | 'player-two') => ({
    id,
    name: id,
    deck: [],
    hand: [],
    battleArea: [],
    supportArea: [],
    breakArea: [],
    discardPile: [],
    stage: null,
    hasMulliganed: true,
    startingCookieSelected: true,
  })

  return {
    players: {
      'player-one': emptyPlayer('player-one'),
      'player-two': emptyPlayer('player-two'),
    },
    firstPlayerId: 'player-one',
    activePlayerId: 'player-one',
    turnNumber: 3,
    phase: 'end',
    status: 'playing',
    result: null,
    ...createInitialTurnTrackers(),
    nextBattleEntrySequence: 1,
    pendingReplacement: null,
    departedCookieCounts: { 'player-one': 0, 'player-two': 0 },
    pendingOnPlay: null,
    pendingRefresh: null,
    pendingBattle: null,
  }
}

describe('turn-trackers', () => {
  it('covers every TURN_SCOPED_STATE_KEYS entry across turn-start and turn-end resets', () => {
    const state = createMinimalState()
    const combinedReset = {
      ...resetTurnEndTrackers(),
      ...resetTurnStartTrackers(state, 'player-one'),
    }

    for (const key of TURN_SCOPED_STATE_KEYS) {
      expect(Object.prototype.hasOwnProperty.call(combinedReset, key)).toBe(true)
    }
  })

  it('prunes expired entries and preserves active/permanent entries for every UNTIL_TURN_STATE_KEYS field', () => {
    const state: GameState = {
      ...createMinimalState(),
      attackModifiers: [
        {
          sourceInstanceId: 's1',
          targetInstanceId: 't1',
          amount: 1,
          expiresAfterTurn: 2,
        },
        {
          sourceInstanceId: 's2',
          targetInstanceId: 't2',
          amount: 2,
          expiresAfterTurn: 3,
        },
        {
          sourceInstanceId: 's3',
          targetInstanceId: 't3',
          amount: 3,
          expiresAfterTurn: 4,
        },
        {
          sourceInstanceId: 's4',
          targetInstanceId: 't4',
          amount: 4,
          expiresAfterTurn: null,
        },
      ],
      damageReceivedModifiers: [
        {
          sourceInstanceId: 's1',
          targetInstanceId: 't1',
          amount: -1,
          expiresAfterTurn: 3,
        },
        {
          sourceInstanceId: 's2',
          targetInstanceId: 't2',
          amount: -2,
          expiresAfterTurn: 4,
        },
      ],
      attackCostModifiers: [
        {
          sourceInstanceId: 's1',
          targetInstanceId: 't1',
          energyCost: { red: 1 },
          expiresAfterTurn: 3,
        },
        {
          sourceInstanceId: 's2',
          targetInstanceId: 't2',
          energyCost: { blue: 1 },
          expiresAfterTurn: 5,
        },
      ],
      flipDisabledUntilTurn: { expired: 3, active: 4 },
      effectDamagePreventedUntilTurn: { expired: 2, boundary: 3, active: 4 },
      attackDisabledUntilTurn: { expired: 3, active: 4 },
      blockDisabledUntilTurn: { 'player-one': 3, 'player-two': 4 },
      onPlayDisabledUntilTurn: { 'player-one': 3, 'player-two': 4 },
      onPlayDisabledMinLevelUntilTurn: {
        'player-one': { turn: 3, minLevel: 2 },
        'player-two': { turn: 4, minLevel: 3 },
      },
      onPlayReplacementUntilTurn: {
        'player-one': {
          turn: 3,
          cost: {},
          effects: [],
          effectText: 'expired',
        },
        'player-two': {
          turn: 4,
          cost: {},
          effects: [],
          effectText: 'active',
        },
      },
      cookieActivateDiscardRequirements: {
        'player-one': [
          {
            cookieInstanceId: 't1',
            count: 1,
            expiresAfterTurn: 3,
            sourcePlayerId: 'player-two',
            sourceInstanceId: 'a',
            sourceCardName: 'Source A',
            effectText: 'expired',
          },
        ],
        'player-two': [
          {
            cookieInstanceId: 't2',
            count: 1,
            expiresAfterTurn: 4,
            sourcePlayerId: 'player-one',
            sourceInstanceId: 'b',
            sourceCardName: 'Source B',
            effectText: 'active',
          },
        ],
      },
      cookieAttackDiscardRequirements: {
        'player-one': [
          {
            cookieInstanceId: 't1',
            count: 1,
            expiresAfterTurn: 3,
            sourcePlayerId: 'player-two',
            sourceInstanceId: 'a',
            sourceCardName: 'Source A',
            effectText: 'expired',
          },
        ],
        'player-two': [
          {
            cookieInstanceId: 't2',
            count: 1,
            expiresAfterTurn: 4,
            sourcePlayerId: 'player-one',
            sourceInstanceId: 'b',
            sourceCardName: 'Source B',
            effectText: 'active',
          },
        ],
      },
    }

    const pruned = pruneExpiredUntilTurnTrackers(state, 3)

    for (const key of UNTIL_TURN_STATE_KEYS) {
      expect(Object.prototype.hasOwnProperty.call(pruned, key)).toBe(true)
    }

    expect(pruned.attackModifiers.map((m) => m.targetInstanceId)).toEqual(['t3', 't4'])
    expect(pruned.damageReceivedModifiers.map((m) => m.targetInstanceId)).toEqual(['t2'])
    expect(pruned.attackCostModifiers?.map((m) => m.targetInstanceId)).toEqual(['t2'])
    expect(pruned.flipDisabledUntilTurn).toEqual({ active: 4 })
    expect(pruned.effectDamagePreventedUntilTurn).toEqual({ active: 4 })
    expect(pruned.attackDisabledUntilTurn).toEqual({ active: 4 })
    expect(pruned.blockDisabledUntilTurn).toEqual({ 'player-two': 4 })
    expect(pruned.onPlayDisabledUntilTurn).toEqual({ 'player-two': 4 })
    expect(pruned.onPlayDisabledMinLevelUntilTurn).toEqual({
      'player-two': { turn: 4, minLevel: 3 },
    })
    expect(Object.keys(pruned.onPlayReplacementUntilTurn ?? {})).toEqual(['player-two'])
    expect(Object.keys(pruned.cookieActivateDiscardRequirements ?? {})).toEqual(['player-two'])
    expect(Object.keys(pruned.cookieAttackDiscardRequirements ?? {})).toEqual(['player-two'])
  })
})
