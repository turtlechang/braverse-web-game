import type { PlayerView } from '../../player-view'
import type { PlayerId } from '../../types'

/** Only unconditional public passive effects are forecast here. */
const refreshBreakCount = (view: PlayerView, side: 'self' | 'opponent'): number => {
  const other = side === 'self' ? 'opponent' : 'self'
  const passives = (owner: 'self' | 'opponent') => view[owner].battleArea.flatMap(entry => {
    const skill = entry.card.skill
    return skill?.trigger === 'passive'
      ? [...skill.effects, ...(skill.passiveEffects ?? [])].filter(effect =>
          !('condition' in effect) || effect.condition === undefined) : []
  })
  if (passives(side).some(effect => effect.kind === 'prevent-refresh-cookie-break')) return 0
  const override = passives(other).find(effect => effect.kind === 'refresh-cookie-break-count')
  return override?.kind === 'refresh-cookie-break-count' ? Math.max(1, override.count) : 1
}

/** A bounded near-Refresh signal, not card advantage or a victory claim.
 * Unknown deck faces and newly milled card identities are deliberately ignored.
 * A large remaining deck gives no reward for feeding the opponent's trash. */
export const publicMillPressure = (view: PlayerView): number => {
  if (view.status !== 'playing') return 0
  // A whole Refresh costs at least 20 per Cookie in the shared board scorer.
  // Keep the approach bonus below that: otherwise a successful Refresh that
  // refills the opponent's deck could perversely score worse than stopping short.
  const pressure = Math.max(0, 12 - view.opponent.deckCount) / 12 *
    18 * refreshBreakCount(view, 'opponent')
  const ownBreak = view.self.breakArea.reduce((sum, card) => sum + card.level, 0)
  const safety = ownBreak >= 6 && refreshBreakCount(view, 'self') === 0
    ? Math.max(0, 12 - view.self.deckCount) * Math.min(ownBreak, 9) / 2 : 0
  return pressure + safety
}

/** Value a newly forced opponent Refresh without examining any newly milled
 * card faces. Pre-existing public Cookies prove the payment is possible; every
 * legal Cookie has LV >= 1. Other pending decisions must be excluded by caller.
 * This proves only the immediate mandatory Break cost, not later continuation. */
export const publicMillRefreshValue = (
  before: PlayerView, after: PlayerView, refreshingPlayerId: PlayerId | undefined,
): number => {
  if (before.phase !== 'main' || before.status !== 'playing' || after.status !== 'playing' ||
      refreshingPlayerId !== before.opponent.id || before.opponent.deckCount === 0 ||
      after.opponent.deckCount !== 0) return 0
  const count = refreshBreakCount(after, 'opponent')
  if (count === 0 || before.opponent.discardPile.filter(card => card.type === 'cookie' && card.level >= 1).length < count) return 0
  const breakLevel = after.opponent.breakArea.reduce((sum, card) => sum + card.level, 0)
  return breakLevel + count >= 10 ? 20000 : count * 20
}
