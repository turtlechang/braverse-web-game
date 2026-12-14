import { describe, expect, it } from 'vitest'
import { EFFECT_HANDLERS, executeCardEffect } from '../execute'
import { assertNeverEffect, createEffectDispatcher } from './registry'
import type { CardEffect, GameState } from '../../types'
import { createInitialTurnTrackers } from '../../turn-trackers'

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
    turnNumber: 1,
    phase: 'main',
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

describe('EffectHandlerMap registry', () => {
  it('registers a function handler for every CardEffect kind without silent fallthrough', () => {
    const entries = Object.entries(EFFECT_HANDLERS)
    expect(entries.length).toBeGreaterThanOrEqual(115)

    for (const [kind, handler] of entries) {
      expect(typeof handler, `handler for ${kind}`).toBe('function')
    }

    // Explicitly verify the previously fallthrough-only kind has a dedicated handler.
    expect(typeof EFFECT_HANDLERS['modify-damage-received']).toBe('function')
  })

  it('throws via assertNeverEffect when an unknown runtime effect kind is passed', () => {
    const dispatch = createEffectDispatcher(EFFECT_HANDLERS)
    const state = createMinimalState()
    const invalidEffect = { kind: 'non-existent-effect-kind' } as unknown as CardEffect

    expect(() =>
      dispatch(
        state,
        { sourcePlayerId: 'player-one', sourceInstanceId: 'source-1' },
        invalidEffect,
        [],
        (cards) => [...cards],
      ),
    ).toThrow('Unhandled CardEffect kind: non-existent-effect-kind')

    expect(() => assertNeverEffect(invalidEffect as never)).toThrow(
      'Unhandled CardEffect kind: non-existent-effect-kind',
    )
  })

  it('rejects executeCardEffect when state.status is not playing', () => {
    const finishedState: GameState = {
      ...createMinimalState(),
      status: 'finished',
    }
    expect(() =>
      executeCardEffect(
        finishedState,
        { sourcePlayerId: 'player-one', sourceInstanceId: 'source-1' },
        { kind: 'draw', amount: 1 },
        [],
      ),
    ).toThrow('只有進行中的遊戲可以執行卡牌效果。')
  })
})
