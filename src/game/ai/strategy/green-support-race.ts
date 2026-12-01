import type { PlayerView } from '../../player-view'

/**
 * A bounded state potential, not a reward for every placement. Taking supports
 * out and putting them back cannot accumulate extra score. Eligibility and
 * urgency stay fixed for one search, using only the root's legal observations.
 */
export const createGreenSupportRaceScorer = (
  root: PlayerView,
  level: number,
): ((view: PlayerView) => number) => {
  const ownKnownCards = [
    ...root.hand,
    ...root.self.battleArea.map(cookie => cookie.card),
    ...root.self.supportArea.map(support => support.card),
    ...root.self.breakArea,
    ...root.self.discardPile,
    ...(root.self.stage ? [root.self.stage.card] : []),
  ]
  const colored = ownKnownCards.filter(card => (card.cardColor ?? card.energyColor) !== undefined)
  const greenCount = colored.filter(card => (card.cardColor ?? card.energyColor) === 'green').length
  const ownSixthTurn = root.viewerId === root.firstPlayerId ? 11 : 12
  if (level !== 5 || root.turnNumber > ownSixthTurn ||
      colored.length < 3 || greenCount / colored.length < 0.6) return () => 0

  const breakLevel = root.self.breakArea.reduce((sum, card) => sum + card.level, 0)
  const vulnerableLastCookie = root.self.battleArea.length === 1 &&
    root.self.battleArea[0].hpCount <= 1
  const scale = breakLevel >= 6 || vulnerableLastCookie ? 0.25 : 1
  return view => {
    if (view.status === 'finished') return 0
    const own = view.self.supportArea.length
    const gap = own - view.opponent.supportArea.length
    // Catch-up still matters at -4. Nine supports can reach +2 against seven,
    // while every term stays bounded and unchanged by resting or a move loop.
    const capacity = Math.min(own, 9) * 18
    const relative = Math.max(-4, Math.min(2, gap)) * 24
    const target = Math.max(0, Math.min(1, gap - 1)) * 36
    return scale * (capacity + relative + target)
  }
}
