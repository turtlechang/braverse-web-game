import { useMemo, useReducer, type SetStateAction } from 'react'

export type PendingResponseMode = 'trap' | 'blocker' | 'attack-response' | null

export interface BattleSelectionState {
  // Trap
  selectedTrapId: string | null
  selectedTrapPositionCostIds: string[]
  selectedTrapPaymentIds: string[]
  selectedTrapCostOptionIndex: number
  selectedTrapTrashCookieToBreakAreaIds: string[]
  selectedTrapHandToBreakIds: string[]
  selectedTrapDiscardIds: string[]
  selectedTrapTrashBattleCookieIds: string[]
  trapSelectNoTarget: boolean
  selectedTrapTargetId: string | null
  selectedTrapEffectTargets: string[][]
  selectedTrapSelfTargetId: string | null
  selectedTrapSupportToHandIds: string[]
  selectedTrapSupportTrashIds: string[]
  selectedTrapHandToSupportIds: string[]
  selectedTrapTrashToDeckIds: string[]
  // Response mode & Blocker
  pendingResponseMode: PendingResponseMode
  selectedBlockerId: string | null
  selectedBlockerPaymentIds: string[]
  selectedBlockerDiscardIds: string[]
  // Attack response skill
  selectedAttackResponseId: string | null
  selectedAttackResponseSupportToTrashIds: string[]
  selectedAttackResponseTrashToDeckIds: string[]
  selectedAttackResponseDiscardIds: string[]
  // FLIP / Faint / After-damage / Opponent choices
  selectedFlipDiscardIds: string[]
  selectedFaintTargetIds: string[]
  selectedFaintPaymentIds: string[]
  selectedFaintCostHandIds: string[]
  selectedFaintCostSupportIds: string[]
  selectedFaintCostSupportToHandIds: string[]
  selectedAfterDamageTargetIds: string[]
  selectedOpponentDiscardIds: string[]
  selectedOpponentDiscardPlacementById: Record<string, 'top' | 'bottom'>
  selectedOpponentRestSupportIds: string[]
  selectedPlaceHandHpId: string | undefined
}

export const INITIAL_BATTLE_SELECTION_STATE: BattleSelectionState = {
  selectedTrapId: null,
  selectedTrapPositionCostIds: [],
  selectedTrapPaymentIds: [],
  selectedTrapCostOptionIndex: 0,
  selectedTrapTrashCookieToBreakAreaIds: [],
  selectedTrapHandToBreakIds: [],
  selectedTrapDiscardIds: [],
  selectedTrapTrashBattleCookieIds: [],
  trapSelectNoTarget: false,
  selectedTrapTargetId: null,
  selectedTrapEffectTargets: [],
  selectedTrapSelfTargetId: null,
  selectedTrapSupportToHandIds: [],
  selectedTrapSupportTrashIds: [],
  selectedTrapHandToSupportIds: [],
  selectedTrapTrashToDeckIds: [],
  pendingResponseMode: null,
  selectedBlockerId: null,
  selectedBlockerPaymentIds: [],
  selectedBlockerDiscardIds: [],
  selectedAttackResponseId: null,
  selectedAttackResponseSupportToTrashIds: [],
  selectedAttackResponseTrashToDeckIds: [],
  selectedAttackResponseDiscardIds: [],
  selectedFlipDiscardIds: [],
  selectedFaintTargetIds: [],
  selectedFaintPaymentIds: [],
  selectedFaintCostHandIds: [],
  selectedFaintCostSupportIds: [],
  selectedFaintCostSupportToHandIds: [],
  selectedAfterDamageTargetIds: [],
  selectedOpponentDiscardIds: [],
  selectedOpponentDiscardPlacementById: {},
  selectedOpponentRestSupportIds: [],
  selectedPlaceHandHpId: undefined,
}

type SetFieldAction = {
  [K in keyof BattleSelectionState]: {
    type: 'set-field'
    field: K
    value: SetStateAction<BattleSelectionState[K]>
  }
}[keyof BattleSelectionState]

export type BattleSelectionAction =
  | SetFieldAction
  | { type: 'set-trap-id'; trapId: string | null }
  | { type: 'reset-all' }
  | { type: 'reset-trap' }
  | { type: 'reset-blocker' }
  | { type: 'reset-attack-response' }
  | { type: 'reset-faint' }
  | { type: 'reset-opponent-discard' }

const resolveSetStateAction = <T,>(action: SetStateAction<T>, current: T): T =>
  typeof action === 'function'
    ? (action as (prev: T) => T)(current)
    : action

export function battleSelectionReducer(
  state: BattleSelectionState,
  action: BattleSelectionAction,
): BattleSelectionState {
  switch (action.type) {
    case 'set-trap-id': {
      if (action.trapId === state.selectedTrapId) return state
      return {
        ...state,
        selectedTrapId: action.trapId,
        selectedTrapPositionCostIds: [],
      }
    }
    case 'set-field': {
      const nextValue = resolveSetStateAction(
        action.value as SetStateAction<unknown>,
        state[action.field],
      )
      if (Object.is(nextValue, state[action.field])) return state
      return {
        ...state,
        [action.field]: nextValue,
      }
    }
    case 'reset-all':
      return INITIAL_BATTLE_SELECTION_STATE
    case 'reset-trap':
      return {
        ...state,
        selectedTrapId: null,
        selectedTrapPositionCostIds: [],
        selectedTrapPaymentIds: [],
        selectedTrapCostOptionIndex: 0,
        selectedTrapTrashCookieToBreakAreaIds: [],
        selectedTrapHandToBreakIds: [],
        selectedTrapDiscardIds: [],
        selectedTrapTrashBattleCookieIds: [],
        trapSelectNoTarget: false,
        selectedTrapTargetId: null,
        selectedTrapEffectTargets: [],
        selectedTrapSelfTargetId: null,
        selectedTrapSupportToHandIds: [],
        selectedTrapSupportTrashIds: [],
        selectedTrapHandToSupportIds: [],
        selectedTrapTrashToDeckIds: [],
      }
    case 'reset-blocker':
      return {
        ...state,
        selectedBlockerId: null,
        selectedBlockerPaymentIds: [],
        selectedBlockerDiscardIds: [],
      }
    case 'reset-attack-response':
      return {
        ...state,
        selectedAttackResponseId: null,
        selectedAttackResponseSupportToTrashIds: [],
        selectedAttackResponseTrashToDeckIds: [],
        selectedAttackResponseDiscardIds: [],
      }
    case 'reset-faint':
      return {
        ...state,
        selectedFaintTargetIds: [],
        selectedFaintPaymentIds: [],
        selectedFaintCostHandIds: [],
        selectedFaintCostSupportIds: [],
        selectedFaintCostSupportToHandIds: [],
      }
    case 'reset-opponent-discard':
      return {
        ...state,
        selectedOpponentDiscardIds: [],
        selectedOpponentDiscardPlacementById: {},
      }
  }
}

/**
 * 統一管理本機 (`useMatchController`) 與線上 (`useOnlineMatchController`)
 * 共用的 35 組戰鬥回應／代價／目標選取草稿狀態，以單一 `useReducer` 提供
 * 原子重置與穩定 setter 參考，完整相容 `BattleUiMatchLike` 契約。
 */
export function useBattleSelectionState() {
  const [state, dispatch] = useReducer(
    battleSelectionReducer,
    INITIAL_BATTLE_SELECTION_STATE,
  )

  const actions = useMemo(() => {
    const makeSetter = <K extends keyof BattleSelectionState>(field: K) => {
      return (value: SetStateAction<BattleSelectionState[K]>) => {
        dispatch({ type: 'set-field', field, value } as SetFieldAction)
      }
    }

    return {
      setSelectedTrapId: (trapId: string | null) =>
        dispatch({ type: 'set-trap-id', trapId }),
      setSelectedTrapPositionCostIds: makeSetter('selectedTrapPositionCostIds'),
      setSelectedTrapPaymentIds: makeSetter('selectedTrapPaymentIds'),
      setSelectedTrapCostOptionIndex: makeSetter('selectedTrapCostOptionIndex'),
      setSelectedTrapTrashCookieToBreakAreaIds: makeSetter(
        'selectedTrapTrashCookieToBreakAreaIds',
      ),
      setSelectedTrapHandToBreakIds: makeSetter('selectedTrapHandToBreakIds'),
      setSelectedTrapDiscardIds: makeSetter('selectedTrapDiscardIds'),
      setSelectedTrapTrashBattleCookieIds: makeSetter(
        'selectedTrapTrashBattleCookieIds',
      ),
      setTrapSelectNoTarget: makeSetter('trapSelectNoTarget'),
      setSelectedTrapTargetId: makeSetter('selectedTrapTargetId'),
      setSelectedTrapEffectTargets: makeSetter('selectedTrapEffectTargets'),
      setSelectedTrapSelfTargetId: makeSetter('selectedTrapSelfTargetId'),
      setPendingResponseMode: makeSetter('pendingResponseMode'),
      setSelectedTrapSupportToHandIds: makeSetter(
        'selectedTrapSupportToHandIds',
      ),
      setSelectedTrapSupportTrashIds: makeSetter('selectedTrapSupportTrashIds'),
      setSelectedTrapHandToSupportIds: makeSetter(
        'selectedTrapHandToSupportIds',
      ),
      setSelectedTrapTrashToDeckIds: makeSetter('selectedTrapTrashToDeckIds'),
      setSelectedBlockerId: makeSetter('selectedBlockerId'),
      setSelectedBlockerPaymentIds: makeSetter('selectedBlockerPaymentIds'),
      setSelectedBlockerDiscardIds: makeSetter('selectedBlockerDiscardIds'),
      setSelectedAttackResponseId: makeSetter('selectedAttackResponseId'),
      setSelectedAttackResponseSupportToTrashIds: makeSetter(
        'selectedAttackResponseSupportToTrashIds',
      ),
      setSelectedAttackResponseTrashToDeckIds: makeSetter(
        'selectedAttackResponseTrashToDeckIds',
      ),
      setSelectedAttackResponseDiscardIds: makeSetter(
        'selectedAttackResponseDiscardIds',
      ),
      setSelectedFlipDiscardIds: makeSetter('selectedFlipDiscardIds'),
      setSelectedFaintTargetIds: makeSetter('selectedFaintTargetIds'),
      setSelectedFaintPaymentIds: makeSetter('selectedFaintPaymentIds'),
      setSelectedFaintCostHandIds: makeSetter('selectedFaintCostHandIds'),
      setSelectedFaintCostSupportIds: makeSetter('selectedFaintCostSupportIds'),
      setSelectedFaintCostSupportToHandIds: makeSetter(
        'selectedFaintCostSupportToHandIds',
      ),
      setSelectedAfterDamageTargetIds: makeSetter(
        'selectedAfterDamageTargetIds',
      ),
      setSelectedOpponentDiscardIds: makeSetter('selectedOpponentDiscardIds'),
      setSelectedOpponentDiscardPlacementById: makeSetter(
        'selectedOpponentDiscardPlacementById',
      ),
      setSelectedOpponentRestSupportIds: makeSetter(
        'selectedOpponentRestSupportIds',
      ),
      setSelectedPlaceHandHpId: makeSetter('selectedPlaceHandHpId'),
      resetAllSelections: () => dispatch({ type: 'reset-all' }),
      resetTrapSelection: () => dispatch({ type: 'reset-trap' }),
      resetBlockerSelection: () => dispatch({ type: 'reset-blocker' }),
      resetAttackResponseSelection: () =>
        dispatch({ type: 'reset-attack-response' }),
      resetFaintSelection: () => dispatch({ type: 'reset-faint' }),
      resetOpponentDiscardSelection: () =>
        dispatch({ type: 'reset-opponent-discard' }),
    }
  }, [])

  return {
    ...state,
    ...actions,
  }
}
