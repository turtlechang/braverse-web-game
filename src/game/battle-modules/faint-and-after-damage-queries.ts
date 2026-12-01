import { isFaintListenerSourceAvailable } from '../friendly-faint-triggers'
import {
  getEffectSelectionCandidates,
  getEffectSelectionLimits,
  getEffectTargetCandidates,
  isEffectConditionMet,
  requiresEffectCardSelection,
} from '../effects'
import { getRefreshCandidates } from '../refresh'
import type {
  CardEffect,
  CookieCard,
  CookieInBattle,
  GameCard,
  GameState,
} from '../types'

export const getFaintEffectCandidates = (
  state: GameState,
): CookieInBattle[] => {
  const faint = state.pendingFaintEffects?.[0]
  if (
    !faint ||
    (faint.cost?.deckToTrash?.amount ?? 0) > 0 ||
    (faint.effect.kind !== 'damage' &&
      faint.effect.kind !== 'modify-attack' &&
      faint.effect.kind !== 'modify-damage-received')
  ) {
    return []
  }
  return getEffectTargetCandidates(state, faint.context, faint.effect.target)
}

/**
 * Label the non-battle cards shown by a faint-effect prompt.
 *
 * Faint effects share the same target-selection modal as Cookie targets, but
 * effects such as BS3-061's support sacrifice select from another zone. Keep
 * the wording derived from the pending effect so the UI cannot call a support
 * card an opponent Cookie.
 */
export const getFaintEffectCandidateLabel = (state: GameState): string => {
  const effect = state.pendingFaintEffects?.[0]?.effect
  if (!effect) return '目標'

  switch (effect.kind) {
    case 'support-to-battle':
      return '自己的支援區餅乾'
    case 'support-to-trash':
    case 'support-to-hand':
    case 'rest-support':
    case 'set-active':
      return '支援區卡'
    case 'hand-to-support':
    case 'hand-to-break':
    case 'hand-to-break-by-level-sum':
    case 'hand-to-battle':
      return '手牌卡'
    case 'break-to-hand':
    case 'break-to-hand-by-level-sum':
      return '休息區卡'
    case 'break-to-trash':
      return `自己的休息區${effect.exactLevel === undefined ? '' : ` LV.${effect.exactLevel}`} 餅乾`
    case 'trash-to-battle':
    case 'trash-to-break':
    case 'opponent-trash-to-break':
    case 'trash-to-deck':
      return '棄牌區卡'
    case 'trash-to-hand':
      return effect.blockerOnly
        ? `自己的棄牌區 Blocker 餅乾${effect.excludeCardName ? `（排除 ${effect.excludeCardName}）` : ''}`
        : '自己的棄牌區卡'
    default:
      return '目標'
  }
}

/**
 * 回傳昏厥效果需要從非戰鬥區選取的卡牌候選。
 * 傷害類效果沿用戰鬥區目標選擇，其他需要卡牌選擇的效果則共用一般效果候選。
 */
export const getFaintEffectCardCandidates = (state: GameState): GameCard[] => {
  const faint = state.pendingFaintEffects?.[0]
  if (!faint || (faint.cost?.deckToTrash?.amount ?? 0) > 0) return []

  if (
    faint.effect.kind === 'damage' ||
    faint.effect.kind === 'modify-attack' ||
    faint.effect.kind === 'modify-damage-received'
  ) {
    return []
  }

  if (
    !requiresEffectCardSelection(faint.effect) ||
    getEffectSelectionLimits(faint.effect) === null
  ) {
    return []
  }

  return getEffectSelectionCandidates(
    state,
    faint.context,
    faint.effect,
  )
}

export const getFaintEffectMinMax = (
  state: GameState,
  effect: CardEffect,
): { min: number; max: number } => {
  if ((state.pendingFaintEffects?.[0].cost?.deckToTrash?.amount ?? 0) > 0) {
    return { min: 0, max: 0 }
  }
  // 昏厥技能（When this Cookie faints）的「Return this Cookie to your hand」：
  // 來源在休息區、戰鬥區沒有候選，由 executeCardEffect 自動把休息區的來源
  // 返回手牌，不需要玩家選目標（BS5-026 DJ Cookie）。
  if (effect.kind === 'return-to-hand' && effect.target.sourceOnly) {
    const faint = state.pendingFaintEffects?.[0]
    if (
      faint &&
      state.players[faint.sourcePlayerId].breakArea.some(
        (card) => card.instanceId === faint.sourceInstanceId,
      )
    ) {
      return { min: 0, max: 0 }
    }
  }
  return getEffectSelectionLimits(effect) ?? { min: 0, max: 0 }
}

export const skipUnmetPendingFaintEffects = (state: GameState): GameState => {
  const pending = state.pendingFaintEffects
  if (!pending || pending.length === 0) return state

  let firstApplicableIndex = 0
  while (firstApplicableIndex < pending.length) {
    const entry = pending[firstApplicableIndex]
    if (isFaintListenerSourceAvailable(state, entry) && isEffectConditionMet(state, entry.context, entry.effect)) break
    firstApplicableIndex += 1
  }

  if (firstApplicableIndex === 0) return state
  return {
    ...state,
    pendingFaintEffects:
      firstApplicableIndex < pending.length
        ? pending.slice(firstApplicableIndex)
        : undefined,
  }
}

/**
 * 略過可選的昏厥技能時，必須跳過同一次觸發拆出的所有效果；
 * 不能只移除支援區代價，否則 BS3-061 仍會繼續結算後面的全場傷害。
 */
export const skipOptionalFaintTrigger = (
  state: GameState,
  sourceInstanceId: string,
): GameState => {
  const pending = state.pendingFaintEffects ?? []
  let consumed = 0
  while (
    consumed < pending.length &&
    pending[consumed].sourceInstanceId === sourceInstanceId
  ) {
    consumed += 1
  }
  return {
    ...state,
    pendingFaintEffects:
      consumed < pending.length ? pending.slice(consumed) : undefined,
  }
}

/** 共用來源代價合法性與原因；不讀取未揭示的牌庫卡面。 */
export const getFaintSourceCostUnavailableReason = (state: GameState): string | null => {
  const faint = state.pendingFaintEffects?.[0]
  if (!faint) return null
  if (!isFaintListenerSourceAvailable(state, faint)) return '昏厥觸發來源已不在戰鬥區，效果未執行。'
  const amount = faint.cost?.deckToTrash?.amount ?? 0
  if (amount > state.players[faint.sourcePlayerId].deck.length &&
    getRefreshCandidates(state, faint.sourcePlayerId).length === 0) {
    return `牌庫不足 ${amount} 張且無法 Refresh，無法支付牌庫頂代價，後續效果未執行。`
  }
  return faint?.effect.kind === 'break-source-to-trash' && faint.effect.asCost &&
    !state.players[faint.sourcePlayerId].breakArea.some((card) => card.instanceId === faint.sourceInstanceId)
    ? `「${faint.sourceCardName}」已不在休息區，無法支付來源代價，後續效果未執行。`
    : null
}

/** A faint trigger pays its existing costs before selecting an effect mode. */
export const hasPendingFaintModeCost = (state: GameState): boolean => {
  const faint = state.pendingFaintEffects?.[0]
  return faint?.effect.kind === 'choose-one' && (
    (faint.cost?.discardHand ?? 0) > 0 || (faint.cost?.supportToTrash ?? 0) > 0 ||
    (faint.cost?.supportToHand ?? 0) > 0 || (faint.cost?.deckToTrash?.amount ?? 0) > 0 ||
    Object.values(faint.sourceEnergy ?? {}).some(amount => (amount ?? 0) > 0)
  )
}


/** A standby source can keep resolving after moving to another public zone. */
export const getAfterDamageEffectSourceCard = (state: GameState): CookieCard | null => {
  const pending = state.pendingAfterDamageEffects?.[0]
  if (!pending) return null
  for (const player of Object.values(state.players)) {
    const cards: GameCard[] = [...player.breakArea, ...player.battleArea.map(entry => entry.card)]
    if (pending.triggerReason === 'break-by-arena-effect') {
      cards.push(...player.discardPile, ...player.supportArea.map(entry => entry.card),
        ...player.battleArea.flatMap(entry => [
          ...(entry.equippedCards ?? []), ...(entry.awakenedUnderlay ?? []),
          ...entry.hpCards.filter(card => entry.faceUpHpCardInstanceIds?.includes(card.instanceId)),
        ]))
    }
    const source = cards.find(card => card.instanceId === pending.sourceInstanceId)
    if (source?.type === 'cookie') return source
  }
  return null
}

export const getAfterDamageEffectCandidates = (
  state: GameState,
): CookieInBattle[] => {
  const pending = state.pendingAfterDamageEffects?.[0]
  if (pending?.triggerReason === 'break-by-arena-effect' && pending.effect.kind === 'gain-hp' && pending.effect.target) {
    return getEffectTargetCandidates(state, pending.context, pending.effect.target)
  }
  if (
    !pending ||
    (pending.effect.kind !== 'damage' &&
      pending.effect.kind !== 'modify-attack' &&
      pending.effect.kind !== 'modify-damage-received')
  ) {
    return []
  }
  return getEffectTargetCandidates(state, pending.context, pending.effect.target)
}

export const getAfterDamageEffectMinMax = (
  effect: CardEffect,
): { min: number; max: number } => {
  if (effect.kind === 'gain-hp' && effect.target) return { min: effect.target.min ?? 0, max: effect.target.max ?? 1 }
  if (
    effect.kind === 'damage' ||
    effect.kind === 'modify-attack' ||
    effect.kind === 'modify-damage-received'
  ) {
    return { min: effect.target.min ?? 0, max: effect.target.max ?? 1 }
  }
  return { min: 0, max: 0 }
}

