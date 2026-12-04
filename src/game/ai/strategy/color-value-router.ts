import type { PlayerView } from '../../player-view'
import type { CardColor } from '../../types'
import type { MaskedPpoModel } from './ppo'

export type ColorValueModels = Partial<Record<CardColor, MaskedPpoModel | null>>

type TrackedDeckColor = 'red' | 'yellow' | 'green' | 'blue' | 'purple' | 'black'
const TRACKED_COLORS: readonly TrackedDeckColor[] = ['red', 'yellow', 'green', 'blue', 'purple', 'black']

/**
 * Detect the acting player's dominant color from public PlayerView zones only.
 */
export const detectPublicSelfColor = (view: PlayerView): CardColor | null => {
  const counts: Record<TrackedDeckColor, number> = {
    red: 0,
    yellow: 0,
    green: 0,
    blue: 0,
    purple: 0,
    black: 0,
  }
  const addColor = (color: string | undefined) => {
    if (color && color in counts) counts[color as TrackedDeckColor] += 1
  }
  for (const cookie of view.self.battleArea) addColor(cookie.card.cardColor ?? cookie.card.energyColor)
  for (const support of view.self.supportArea) addColor(support.card.energyColor ?? support.card.cardColor)
  for (const card of view.self.breakArea) addColor(card.cardColor ?? card.energyColor)
  for (const card of view.self.discardPile) addColor(card.cardColor ?? card.energyColor)
  for (const card of view.hand) addColor(card.cardColor ?? card.energyColor)

  let bestColor: CardColor | null = null
  let bestCount = 0
  for (const color of TRACKED_COLORS) {
    if (counts[color] > bestCount) {
      bestCount = counts[color]
      bestColor = color
    }
  }
  return bestColor
}

export const selectColorRoutedValueModel = (
  view: PlayerView,
  models?: ColorValueModels,
  fallback?: MaskedPpoModel,
): MaskedPpoModel | undefined => {
  if (models) {
    const color = detectPublicSelfColor(view)
    if (color && color in models) {
      const routed = models[color]
      if (routed === null) return undefined
      if (routed && routed.updates > 0) return routed
    }
  }
  return fallback && fallback.updates > 0 ? fallback : undefined
}
