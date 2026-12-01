import { applyGameCommand, getPendingDecision } from '../commands'
import { GameRuleError } from '../errors'
import { maskGameStateForViewer } from '../masked-state'
import { getRefreshCandidates, refreshDeck } from '../refresh'
import { getCurrentReplacementTask, getReplacementCandidates } from '../replacement'
import type { CookieCard, CookieInBattle, GameCard, GameState, PlayerId } from '../types'

const hasKnownBlueOrPurple = (
  state: GameState, playerId: PlayerId,
  colors: readonly ('blue' | 'purple')[] = ['blue', 'purple'],
): boolean => {
  const own = state.players[playerId]
  const cards = [...own.hand, ...own.battleArea.map(cookie => cookie.card),
    ...own.supportArea.map(support => support.card), ...own.breakArea,
    ...own.discardPile, ...(own.stage ? [own.stage.card] : [])]
  const colored = cards.filter(card => (card.cardColor ?? card.energyColor) !== undefined)
  return colored.length >= 3 && colors.some(color =>
    colored.filter(card => (card.cardColor ?? card.energyColor) === color).length / colored.length >= 0.6)
}

/** An optional free On Play must not mill into a certain Refresh defeat
 * before any later effect can help. A new unknown Cookie is at least LV1;
 * at Break 9 even that minimum loses. No hidden milled card is inspected. */
export const shouldSkipFatalSelfMillOnPlay = (
  state: GameState, playerId: PlayerId, source: CookieInBattle,
): boolean => {
  if (!hasKnownBlueOrPurple(state, playerId) || state.pendingOnPlay?.playerId !== playerId ||
      state.pendingOnPlay.sourceInstanceId !== source.card.instanceId) return false
  const own = state.players[playerId], skill = source.card.skill, first = skill?.effects[0]
  if (own.breakArea.reduce((sum, card) => sum + card.level, 0) < 9 || own.deck.length === 0 ||
      skill?.trigger !== 'on-play' || first?.kind !== 'deck-to-trash' || first.side !== 'self' ||
      first.condition !== undefined || first.amount < own.deck.length ||
      Object.entries(skill.cost).some(([key, value]) => key === 'energy'
        ? Object.values(skill.cost.energy ?? {}).some(amount => (amount ?? 0) > 0)
        : value !== undefined && value !== false && value !== 0)) return false
  return !own.battleArea.some(cookie => cookie.card.skill?.trigger === 'passive' &&
    [...cookie.card.skill.effects, ...(cookie.card.skill.passiveEffects ?? [])].some(effect =>
      effect.kind === 'prevent-refresh-cookie-break'))
}

// Conservative proof: if any legal choice can continue, leave the decision alone.
const isImmediateFatalRefresh = (state: GameState, playerId: PlayerId): boolean => {
  if (state.status !== 'playing' || state.pendingRefresh?.playerId !== playerId ||
      state.players[playerId].deck.length > 0 || getPendingDecision(state) !== null) return false
  const choices = getRefreshCandidates(state, playerId)
  if (!choices.length) return false
  const passives = (id: PlayerId) => state.players[id].battleArea.flatMap(cookie => {
    const skill = cookie.card.skill
    return skill?.trigger === 'passive' ? [...skill.effects, ...(skill.passiveEffects ?? [])] : []
  })
  if (passives(playerId).some(effect => effect.kind === 'prevent-refresh-cookie-break')) return false
  const opponent = playerId === 'player-one' ? 'player-two' : 'player-one'
  const override = passives(opponent).find(effect => effect.kind === 'refresh-cookie-break-count')
  const count = override?.kind === 'refresh-cookie-break-count' ? Math.max(1, override.count) : 1
  if (choices.length < count) return false
  return choices.every(cookie => {
    const result = refreshDeck(state, playerId, cookie.instanceId, cards => cards)
    return result.status === 'finished' && result.result?.loserId === playerId && result.result.reason === 'break-level-limit'
  })
}

/** Reserve a last card only for a fully proven imminent FLIP/faint/Refresh loss. */
export const avoidFatalDrawBeforeFaint = (state: GameState, playerId: PlayerId, proposed: number): number => {
  const own = state.players[playerId], draw = state.pendingDrawUpTo, battle = state.pendingBattle
  if (!hasKnownBlueOrPurple(state, playerId) || proposed !== 1 || own.deck.length !== 1 ||
      draw?.playerId !== playerId || draw.afterEffectSourceKind !== 'flip' || draw.battleContinuation !== 'flip-damage' ||
      (draw.afterEffects?.length ?? 0) !== 0 || !battle || battle.stage !== 'damage' || battle.defenderPlayerId !== playerId ||
      (battle.damagePlayerId ?? battle.defenderPlayerId) !== playerId ||
      battle.preventKnockoutTargetIds.includes(battle.targetInstanceId)) return proposed
  const target = own.battleArea.find(cookie => cookie.card.instanceId === battle.targetInstanceId)
  if (!target || target.hpCards.length !== 0) return proposed
  const masked = maskGameStateForViewer(state, playerId)
  try {
    const zero = applyGameCommand(masked, { kind: 'resolve-draw-up-to', playerId, drawCount: 0 })
    const zeroBreak = zero.players[playerId].breakArea.reduce((sum, card) => sum + card.level, 0)
    if (zero.status !== 'playing' || zero.pendingRefresh || zeroBreak >= 10 ||
        !zero.players[playerId].breakArea.some(card => card.instanceId === battle.targetInstanceId)) return proposed
    const drawn = applyGameCommand(masked, { kind: 'resolve-draw-up-to', playerId, drawCount: proposed })
    if (drawn.pendingRefresh?.playerId !== playerId || drawn.pendingRefresh.remainingDraws !== 0 ||
        drawn.pendingRefresh.remainingHpSetup?.length || drawn.pendingRefresh.remainingDeckToTrash ||
        drawn.pendingRefresh.remainingHpGain || drawn.pendingRefresh.remainingHpGains?.length ||
        (drawn.pendingRefresh.afterDrawContinuation?.effects.length ?? 0) !== 0) return proposed
    const choices = getRefreshCandidates(drawn, playerId)
    if (!choices.length) return proposed
    for (const cookie of choices) {
      let next = applyGameCommand(drawn, { kind: 'refresh-deck', playerId, cookieInstanceId: cookie.instanceId, shuffleSeed: 0 })
      if (next.status === 'finished') {
        if (next.result?.loserId !== playerId || next.result.reason !== 'break-level-limit') return proposed
        continue
      }
      const nowBreak = next.players[playerId].breakArea.reduce((sum, card) => sum + card.level, 0)
      if (nowBreak < 10 || getPendingDecision(next) !== null || next.pendingRefresh || next.pendingOnPlay ||
          next.pendingBattle?.stage !== 'damage' || next.pendingBattle.defenderPlayerId !== playerId ||
          next.players[playerId].battleArea.some(entry => entry.card.instanceId === battle.targetInstanceId)) return proposed
      next = applyGameCommand(next, { kind: 'resolve-next-damage', playerId })
      if (next.status !== 'finished' || next.result?.loserId !== playerId || next.result.reason !== 'break-level-limit') return proposed
    }
    return 0
  } catch (error) {
    // A rule-rejected preview is not proof; other failures must remain visible.
    if (error instanceof GameRuleError) return proposed
    throw error
  }
}

/** During the opponent's MAIN, HP setup can spend the two cards needed for
 * our next mandatory draw. This is a public resource hazard, not a prediction
 * of all intervening attacks/FLIPs. Preserve the legacy blue policy. */
const losesNextDrawReserve = (state: GameState, playerId: PlayerId): boolean => {
  const own = state.players[playerId]
  if (state.activePlayerId === playerId || state.phase !== 'main' ||
      !hasKnownBlueOrPurple(state, playerId, ['purple']) ||
      own.deck.length > 2 || own.deck.length === 0 ||
      own.breakArea.reduce((sum, card) => sum + card.level, 0) < 9) return false
  if (own.battleArea.some(cookie => cookie.card.skill?.trigger === 'passive' &&
    [...cookie.card.skill.effects, ...(cookie.card.skill.passiveEffects ?? [])].some(effect =>
      effect.kind === 'prevent-refresh-cookie-break'))) return false
  if (state.pendingOnPlay?.playerId === playerId) {
    const source = own.battleArea.find(cookie =>
      cookie.card.instanceId === state.pendingOnPlay?.sourceInstanceId)
    // Do not discard a potentially helpful On Play continuation. The known
    // fatal free self-mill is already skipped by the Lv.5 pending handler.
    if (!source || !shouldSkipFatalSelfMillOnPlay(state, playerId, source)) return false
  }
  return true
}

/** Keep a survivor or use lower-HP setup instead of spending a fatal draw reserve. */
export const chooseReplacementAvoidingFatalRefresh = (
  state: GameState, playerId: PlayerId, preferred: GameCard,
): GameCard | undefined => {
  if (!hasKnownBlueOrPurple(state, playerId) || preferred.type !== 'cookie' ||
      state.players[playerId].battleArea.length === 0 || getCurrentReplacementTask(state)?.playerId !== playerId) return preferred
  const masked = maskGameStateForViewer(state, playerId)
  try {
    const candidates = getReplacementCandidates(masked, playerId)
    const preferredCard = candidates.find(card => card.instanceId === preferred.instanceId)
    if (!preferredCard) return preferred
    const fatal = (card: CookieCard): boolean => {
      const after = applyGameCommand(masked, { kind: 'replace-cookie', playerId, instanceId: card.instanceId })
      return isImmediateFatalRefresh(after, playerId) || losesNextDrawReserve(after, playerId)
    }
    if (!fatal(preferredCard)) return preferred
    const alternative = candidates.find(card => card.instanceId !== preferred.instanceId && !fatal(card))
    if (alternative) return state.players[playerId].hand.find(card => card.instanceId === alternative.instanceId) ?? preferred
    const skipped = applyGameCommand(masked, { kind: 'skip-replacement', playerId })
    const preferredAfter = applyGameCommand(masked,
      { kind: 'replace-cookie', playerId, instanceId: preferredCard.instanceId })
    return skipped.status === 'playing' &&
      (isImmediateFatalRefresh(preferredAfter, playerId) || !losesNextDrawReserve(skipped, playerId))
      ? undefined : preferred
  } catch (error) {
    if (error instanceof GameRuleError) return preferred
    throw error
  }
}
