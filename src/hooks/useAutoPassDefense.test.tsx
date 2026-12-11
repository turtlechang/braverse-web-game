/// @vitest-environment jsdom

import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDemoGame, type GameState } from '../game'
import { useAutoPassDefense } from './useAutoPassDefense'
import type { DispatchGameCommand } from './useBattleActions'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let captured: ReturnType<typeof useAutoPassDefense> | null = null

function Harness(props: {
  game: GameState
  disabled?: boolean
  dispatch: DispatchGameCommand
}) {
  const state = useAutoPassDefense({
    game: props.game,
    viewerPlayerId: 'player-one',
    disabled: props.disabled,
    dispatch: props.dispatch,
  })
  useEffect(() => {
    captured = state
  }, [state])
  return null
}

afterEach(async () => {
  if (root) {
    await act(() => {
      root?.unmount()
    })
    root = null
  }
  captured = null
})

describe('useAutoPassDefense', () => {
  it('auto-dispatches skip-trap when enabled and defender enters trap window, and resets on turn change', async () => {
    const base = createDemoGame(1)
    const dispatch = vi.fn<DispatchGameCommand>()
    const container = document.createElement('div')
    root = createRoot(container)

    await act(() => {
      root?.render(<Harness game={base} dispatch={dispatch} />)
    })
    expect(captured?.enabled).toBe(false)

    // Enable auto-pass for current turn
    await act(() => {
      captured?.toggle()
    })
    expect(captured?.enabled).toBe(true)
    expect(dispatch).not.toHaveBeenCalled()

    // Defender enters trap window -> automatically skips trap once
    const trapWindowGame: GameState = {
      ...base,
      pendingBattle: {
        attackerPlayerId: 'player-two',
        defenderPlayerId: 'player-one',
        attackerInstanceId: 'opp-atk',
        targetInstanceId: 'own-def',
        declaredDamage: 2,
        remainingDamage: 2,
        stage: 'trap',
        trapUsed: false,
        revealedHpCard: null,
        preventKnockoutTargetIds: [],
        faintedColors: [],
        attackEffects: [],
        attackEffectIndex: 0,
      },
    }

    await act(() => {
      root?.render(<Harness game={trapWindowGame} dispatch={dispatch} />)
    })
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(dispatch).toHaveBeenCalledWith(
      { kind: 'skip-trap', playerId: 'player-one' },
      expect.stringContaining('自動略過'),
    )

    // Turn advances -> auto-pass automatically resets to false
    const nextTurnGame: GameState = {
      ...base,
      turnNumber: base.turnNumber + 1,
      activePlayerId: 'player-two',
    }
    await act(() => {
      root?.render(<Harness game={nextTurnGame} dispatch={dispatch} />)
    })
    expect(captured?.enabled).toBe(false)
  })

  it('does not auto-dispatch when disabled (e.g. player started drafting a trap/blocker)', async () => {
    const base = createDemoGame(1)
    const dispatch = vi.fn<DispatchGameCommand>()
    const container = document.createElement('div')
    root = createRoot(container)

    await act(() => {
      root?.render(<Harness game={base} disabled dispatch={dispatch} />)
    })
    await act(() => {
      captured?.toggle()
    })
    expect(captured?.enabled).toBe(true)

    const trapWindowGame: GameState = {
      ...base,
      pendingBattle: {
        attackerPlayerId: 'player-two',
        defenderPlayerId: 'player-one',
        attackerInstanceId: 'opp-atk',
        targetInstanceId: 'own-def',
        declaredDamage: 2,
        remainingDamage: 2,
        stage: 'trap',
        trapUsed: false,
        revealedHpCard: null,
        preventKnockoutTargetIds: [],
        faintedColors: [],
        attackEffects: [],
        attackEffectIndex: 0,
      },
    }

    await act(() => {
      root?.render(<Harness game={trapWindowGame} disabled dispatch={dispatch} />)
    })
    expect(dispatch).not.toHaveBeenCalled()
  })
})
