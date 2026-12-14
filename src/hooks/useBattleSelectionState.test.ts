import { describe, expect, it } from 'vitest'
import {
  INITIAL_BATTLE_SELECTION_STATE,
  battleSelectionReducer,
} from './useBattleSelectionState'

describe('battleSelectionReducer', () => {
  it('atomically clears trap position cost ids when switching trap id, but preserves them on same id', () => {
    let state = battleSelectionReducer(INITIAL_BATTLE_SELECTION_STATE, {
      type: 'set-trap-id',
      trapId: 'trap-1',
    })
    state = battleSelectionReducer(state, {
      type: 'set-field',
      field: 'selectedTrapPositionCostIds',
      value: ['cookie-a'],
    })
    expect(state.selectedTrapPositionCostIds).toEqual(['cookie-a'])

    // Setting same trap id is a no-op
    const sameTrap = battleSelectionReducer(state, {
      type: 'set-trap-id',
      trapId: 'trap-1',
    })
    expect(sameTrap).toBe(state)
    expect(sameTrap.selectedTrapPositionCostIds).toEqual(['cookie-a'])

    // Switching to another trap clears position cost ids
    const switched = battleSelectionReducer(state, {
      type: 'set-trap-id',
      trapId: 'trap-2',
    })
    expect(switched.selectedTrapId).toBe('trap-2')
    expect(switched.selectedTrapPositionCostIds).toEqual([])
  })

  it('supports functional SetStateAction updaters and avoids state churn on Object.is equality', () => {
    const s1 = battleSelectionReducer(INITIAL_BATTLE_SELECTION_STATE, {
      type: 'set-field',
      field: 'selectedFaintTargetIds',
      value: (prev) => [...prev, 'target-1'],
    })
    expect(s1.selectedFaintTargetIds).toEqual(['target-1'])

    const same = battleSelectionReducer(s1, {
      type: 'set-field',
      field: 'selectedFaintTargetIds',
      value: (prev) => prev,
    })
    expect(same).toBe(s1)
  })

  it('performs scoped group resets without disturbing unrelated selection clusters', () => {
    let state = INITIAL_BATTLE_SELECTION_STATE
    state = battleSelectionReducer(state, {
      type: 'set-trap-id',
      trapId: 'trap-1',
    })
    state = battleSelectionReducer(state, {
      type: 'set-field',
      field: 'selectedTrapPaymentIds',
      value: ['sup-1'],
    })
    state = battleSelectionReducer(state, {
      type: 'set-field',
      field: 'selectedBlockerId',
      value: 'blk-1',
    })
    state = battleSelectionReducer(state, {
      type: 'set-field',
      field: 'selectedFaintTargetIds',
      value: ['faint-1'],
    })
    state = battleSelectionReducer(state, {
      type: 'set-field',
      field: 'selectedOpponentDiscardIds',
      value: ['disc-1'],
    })
    state = battleSelectionReducer(state, {
      type: 'set-field',
      field: 'selectedOpponentDiscardPlacementById',
      value: { 'disc-1': 'bottom' },
    })

    const afterTrapReset = battleSelectionReducer(state, { type: 'reset-trap' })
    expect(afterTrapReset.selectedTrapId).toBeNull()
    expect(afterTrapReset.selectedTrapPaymentIds).toEqual([])
    expect(afterTrapReset.selectedBlockerId).toBe('blk-1')
    expect(afterTrapReset.selectedFaintTargetIds).toEqual(['faint-1'])

    const afterOpponentReset = battleSelectionReducer(afterTrapReset, {
      type: 'reset-opponent-discard',
    })
    expect(afterOpponentReset.selectedOpponentDiscardIds).toEqual([])
    expect(afterOpponentReset.selectedOpponentDiscardPlacementById).toEqual({})
    expect(afterOpponentReset.selectedBlockerId).toBe('blk-1')

    const afterResetAll = battleSelectionReducer(afterOpponentReset, {
      type: 'reset-all',
    })
    expect(afterResetAll).toEqual(INITIAL_BATTLE_SELECTION_STATE)
  })
})
