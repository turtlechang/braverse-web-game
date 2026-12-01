import type {
  CookieCard,
  CookieInBattle,
  EnergyCost,
  GameCard,
  GameState,
  PendingFaintEffect,
  PlayerId,
  PlayerState,
  ReplacementTask,
} from '../game/core'
import {
  getDiscardHandCostCandidates,
  getEnergyCostTotal,
  getFaintEffectCandidates,
  getFaintEffectCardCandidates,
  getFaintEffectMinMax,
  getPendingDecision,
  getSupportEffectCandidates,
  hasPendingCardResolution,
  isEnergyColorCompatibleWithCost,
  isSupportToHandCostCandidate,
  validateEnergyPayment,
} from '../game/core'

export const opponentOfId = (playerId: PlayerId): PlayerId =>
  playerId === 'player-one' ? 'player-two' : 'player-one'

export const getPendingChoicePlayerId = (
  game: GameState,
  replacementTask: ReplacementTask | null,
): PlayerId | undefined => {
  if (game.pendingRefresh) return game.pendingRefresh.playerId
  if (game.pendingOnPlay) return undefined

  const pendingDecision = getPendingDecision(game)
  if (!replacementTask) return undefined

  // Effects have priority over replacement. Keep the replacement player
  // hidden until the entire card-resolution chain is empty.
  if (hasPendingCardResolution(game)) return undefined

  return !pendingDecision ||
    pendingDecision.kind === 'faint-effect' ||
    pendingDecision.kind === 'effect-order'
    ? replacementTask.playerId
    : undefined
}

export const findPendingFaintSourceCard = (
  game: GameState,
  pendingFaint: PendingFaintEffect | null,
): CookieCard | null => {
  if (!pendingFaint) return null
  for (const player of Object.values(game.players) as PlayerState[]) {
    const found =
      player.breakArea.find(
        (cookie: CookieCard) => cookie.instanceId === pendingFaint.sourceInstanceId,
      ) ??
      player.battleArea.find(
        (cookie: CookieInBattle) =>
          cookie.card.instanceId === pendingFaint.sourceInstanceId,
      )?.card ??
      // BS8-013 moves its fainting source from Break to the discard pile
      // before its optional trash-to-battle Then is offered. Keep the
      // source card visible while that queued decision is still pending.
      player.discardPile.find(
        (card): card is CookieCard =>
          card.type === 'cookie' &&
          card.instanceId === pendingFaint.sourceInstanceId,
      )
    if (found) return found
  }
  return null
}

export interface FaintEffectViewState {
  pendingFaint: PendingFaintEffect | null
  faintSourceCard: CookieCard | null
  faintCandidates: CookieInBattle[]
  faintCardCandidates: GameCard[]
  faintTargetIds: Set<string>
  hasFaint: boolean
  faintMinMax: { min: number; max: number }
  faintEnergyCost: EnergyCost
  faintEnergyCostTotal: number
  faintCostHandAmount: number
  faintCostDeckToTrashAmount: number
  faintCostSupportAmount: number
  faintCostSupportToHandAmount: number
  faintOptional: boolean
  faintCostHandCandidates: GameCard[]
  faintCostSupportCandidates: GameCard[]
  faintCostSupportToHandCandidates: GameCard[]
  faintPaymentCandidates: GameCard[]
  faintPaymentValid: boolean
}

export const deriveFaintEffectViewState = (params: {
  game: GameState
  viewerPlayerId: PlayerId
  selectedFaintPaymentIds: string[]
  selectedFaintCostSupportIds: string[]
  selectedFaintCostSupportToHandIds: string[]
}): FaintEffectViewState => {
  const {
    game,
    viewerPlayerId,
    selectedFaintPaymentIds,
    selectedFaintCostSupportIds,
    selectedFaintCostSupportToHandIds,
  } = params

  const pendingFaint =
    !game.pendingAbilityEffect?.nestedFaintEffect &&
    game.pendingFaintEffects &&
    game.pendingFaintEffects.length > 0
      ? game.pendingFaintEffects[0]
      : null
  const faintSourceCard = findPendingFaintSourceCard(game, pendingFaint)
  const isViewerFaint = Boolean(
    pendingFaint && pendingFaint.sourcePlayerId === viewerPlayerId,
  )
  const faintCandidates = isViewerFaint ? getFaintEffectCandidates(game) : []
  const faintCardCandidates = isViewerFaint
    ? getFaintEffectCardCandidates(game)
    : []
  const faintTargetIds = new Set(
    faintCandidates.map((cookie) => cookie.card.instanceId),
  )
  const faintMinMax = pendingFaint
    ? getFaintEffectMinMax(game, pendingFaint.effect)
    : { min: 0, max: 0 }
  const faintEnergyCost =
    pendingFaint?.sourceEnergy ??
    (pendingFaint?.effect.kind === 'hand-to-battle' ||
    pendingFaint?.effect.kind === 'trash-to-battle'
      ? (pendingFaint.effect.energyCost ?? {})
      : {})
  const faintEnergyCostTotal = getEnergyCostTotal(faintEnergyCost)
  const faintCostHandAmount = pendingFaint?.cost?.discardHand ?? 0
  const faintCostDeckToTrashAmount =
    pendingFaint?.cost?.deckToTrash?.amount ?? 0
  const faintCostSupportAmount = pendingFaint?.cost?.supportToTrash ?? 0
  const faintCostSupportToHandAmount = pendingFaint?.cost?.supportToHand ?? 0
  const faintOptional = pendingFaint?.optional === true

  const faintCostHandCandidates =
    isViewerFaint && pendingFaint
      ? getDiscardHandCostCandidates(
          pendingFaint.cost ?? {},
          game.players[viewerPlayerId].hand,
          pendingFaint.sourceInstanceId,
        )
      : []
  const faintCostSupportCandidates =
    isViewerFaint && pendingFaint && faintCostSupportAmount > 0
      ? getSupportEffectCandidates(game, pendingFaint.context)
          .filter(
            (support) =>
              !selectedFaintPaymentIds.includes(support.card.instanceId) &&
              !selectedFaintCostSupportToHandIds.includes(
                support.card.instanceId,
              ),
          )
          .map((support) => support.card)
      : []
  const faintCostSupportToHandCandidates =
    isViewerFaint && pendingFaint && faintCostSupportToHandAmount > 0
      ? getSupportEffectCandidates(game, pendingFaint.context)
          .filter(
            (support) =>
              !selectedFaintPaymentIds.includes(support.card.instanceId) &&
              !selectedFaintCostSupportIds.includes(support.card.instanceId) &&
              (!pendingFaint.cost ||
                isSupportToHandCostCandidate(pendingFaint.cost, support)),
          )
          .map((support) => support.card)
      : []
  const faintPaymentCandidates =
    isViewerFaint && pendingFaint && faintEnergyCostTotal > 0
      ? game.players[viewerPlayerId].supportArea
          .filter((support) => {
            if (support.rested) return false
            if (selectedFaintPaymentIds.includes(support.card.instanceId)) {
              return true
            }
            if (selectedFaintPaymentIds.length >= faintEnergyCostTotal) {
              return false
            }
            return isEnergyColorCompatibleWithCost(
              faintEnergyCost,
              support.card.energyColor,
            )
          })
          .map((support) => support.card)
      : []
  const faintPaymentValid =
    faintEnergyCostTotal === 0 ||
    validateEnergyPayment(
      faintEnergyCost,
      game.players[viewerPlayerId].supportArea,
      selectedFaintPaymentIds,
    ).valid

  return {
    pendingFaint,
    faintSourceCard,
    faintCandidates,
    faintCardCandidates,
    faintTargetIds,
    hasFaint: isViewerFaint,
    faintMinMax,
    faintEnergyCost,
    faintEnergyCostTotal,
    faintCostHandAmount,
    faintCostDeckToTrashAmount,
    faintCostSupportAmount,
    faintCostSupportToHandAmount,
    faintOptional,
    faintCostHandCandidates,
    faintCostSupportCandidates,
    faintCostSupportToHandCandidates,
    faintPaymentCandidates,
    faintPaymentValid,
  }
}

export const toggleCappedCardSelection = (
  current: string[],
  instanceId: string,
  maxCount: number,
  candidates: readonly GameCard[],
): string[] => {
  if (maxCount === 0) return current
  if (current.includes(instanceId)) {
    return current.filter((id) => id !== instanceId)
  }
  if (current.length >= maxCount) return current
  if (!candidates.some((card) => card.instanceId === instanceId)) {
    return current
  }
  return [...current, instanceId]
}
