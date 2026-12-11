import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameState, PlayerId } from '../game/core'
import type { DispatchGameCommand } from './useBattleActions'

export interface UseAutoPassDefenseParams {
  game: GameState
  viewerPlayerId: PlayerId
  disabled?: boolean
  dispatch: DispatchGameCommand
}

export const isViewerDefenseResponseWindow = (
  game: GameState,
  viewerPlayerId: PlayerId,
): boolean => {
  if (game.status !== 'playing') return false
  const battle = game.pendingBattle
  if (!battle || battle.stage !== 'trap') return false
  if (battle.defenderPlayerId !== viewerPlayerId) return false
  if (
    game.pendingRefresh ||
    game.pendingReplacement ||
    game.pendingAbilityEffect ||
    game.pendingInspectDeck ||
    game.pendingDrawUpTo ||
    game.pendingOpponentHandDiscard ||
    game.pendingEffectOrder ||
    game.pendingFaintEffects?.length ||
    game.pendingAfterDamageEffects?.length
  ) {
    return false
  }
  return true
}

/**
 * 本回合自動略過可選防禦回應（陷阱／Blocker／攻擊回應）。
 * 換回合（turnNumber 或 activePlayerId 變更）時自動關閉，不修改規則引擎，
 * 僅在防禦回應視窗開啟時自動派送既有 `skip-trap` 指令。
 */
export function useAutoPassDefense({
  game,
  viewerPlayerId,
  disabled = false,
  dispatch,
}: UseAutoPassDefenseParams) {
  const turnKey = `${game.turnNumber}:${game.activePlayerId}`
  const [toggleState, setToggleState] = useState<{
    enabled: boolean
    turnKey: string
  }>({ enabled: false, turnKey })

  const enabled = toggleState.enabled && toggleState.turnKey === turnKey
  const lastDispatchedWindowKeyRef = useRef<string | null>(null)

  const toggle = useCallback(() => {
    setToggleState((current) => {
      const currentlyEnabled = current.enabled && current.turnKey === turnKey
      return { enabled: !currentlyEnabled, turnKey }
    })
  }, [turnKey])

  const reset = useCallback(() => {
    lastDispatchedWindowKeyRef.current = null
    setToggleState({ enabled: false, turnKey })
  }, [turnKey])

  const inDefenseWindow = isViewerDefenseResponseWindow(game, viewerPlayerId)
  const windowKey = inDefenseWindow
    ? `${turnKey}:${game.commandLog?.length ?? 0}:${game.pendingBattle?.attackerInstanceId ?? ''}:${game.pendingBattle?.targetInstanceId ?? ''}`
    : null

  useEffect(() => {
    if (!enabled || disabled || !windowKey) return
    if (lastDispatchedWindowKeyRef.current === windowKey) return

    lastDispatchedWindowKeyRef.current = windowKey
    dispatch(
      { kind: 'skip-trap', playerId: viewerPlayerId },
      '已自動略過本回合防禦回應，進入傷害結算。',
    )
  }, [enabled, disabled, windowKey, dispatch, viewerPlayerId])

  return {
    enabled,
    toggle,
    reset,
  } as const
}
