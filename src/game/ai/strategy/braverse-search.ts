import { applyGameCommand, getPendingDecision, type PlayerActionCommand } from '../../commands'
import { getActingPlayerId } from '../../controller'
import { validateCustomDeckDefinition } from '../../custom-deck'
import { handleAiPendingBattle } from '../battle-handler'
import { handleAiPendingDecision } from '../pending-handler'
import { getLegalTurnCommands } from '../../legal-actions'
import { hasBlockingPending } from '../../pending'
import { createPlayerView, type PlayerSideView, type PlayerView } from '../../player-view'
import { createGame } from '../../setup'
import {
  ALL_AI_TRAINING_DECK_CHOICES,
  DECK_CREATORS,
  EXTRA_DECK_CREATORS,
  type BuiltInDeckChoice,
} from '../../starter-deck'
import type {
  CookieCard,
  CookieInBattle,
  EnergyCost,
  ExtraDeckCard,
  GameCard,
  GameState,
  PlayerId,
  PlayerSetup,
  PlayerState,
} from '../../types'
import { getOpponentId } from '../../helpers'
import { maskGameStateForViewer } from '../../masked-state'
import { getAttackDamageAgainst, isOpponentDamagePrevented } from '../../effects/combat'
import { getAttackEnergyCost, getEnergyCostTotal, getRemainingEnergyCost } from '../../energy'
import { getSupportsAfterNextActive } from '../next-active-pressure'
import { evaluatePlayerView } from './state-evaluation'
import { evaluateBraversePpoValue } from './ppo-braverse'
import { selectColorRoutedValueModel, type ColorValueModels } from './color-value-router'
import type { MaskedPpoModel } from './ppo'
import { expireInspectedTopKnowledge } from './inspected-top-knowledge'
import { getKnownDeckFacts, type KnowledgeState } from './knowledge-state'
import { scoreLv5PublicBoardTactics } from './lv5-board-tactics'
import {
  compareIsmctsRootActions,
  searchIsmcts,
  type IsmctsModel,
  type IsmctsOptions,
} from './ismcts'
import {
  trainExternalSamplingMccfr,
  type ExternalSamplingMccfrModel,
  type MccfrOptions,
  type MccfrRegretStore,
} from './mccfr'

export type BraverseSearchAlgorithm = 'ismcts' | 'mccfr'

export interface BraverseSearchOptions {
  algorithm: BraverseSearchAlgorithm
  seed: number
  iterations: number
  maxPlies: number
  timeBudgetMs: number
  maxNodesPerTraversal?: number
  /** Preserve the complete Lv.5 root command when it is a public lethal attack. */
  preferredRootCommand?: PlayerActionCommand
  /** Preserve the Lv.5 root command kind as a weak prior for low-sample ISMCTS. */
  preferredRootCommandKind?: string
  /** Restrict only the root legal-action set to the Lv.5 command kind. */
  restrictRootCommandKind?: boolean
  /** Confirm a proposed change on fresh determinizations shared with the baseline. */
  pairedRootConfirmation?: boolean
  openingAttackReadiness?: boolean
  usePublicOpponentPrior?: boolean
  knowledgeState?: KnowledgeState
  regretStore?: MccfrRegretStore<PlayerId>
  valueModel?: MaskedPpoModel
  valueModels?: ColorValueModels
  /** Opt-in lightweight level-2 pending/battle resolution inside rollouts. */
  multiTurnRollout?: boolean
  now?: () => number
}

export interface BraverseSearchTrace {
  algorithm: BraverseSearchAlgorithm
  selected: boolean
  reason?: 'unsupported-state' | 'baseline-feature-selected' | 'no-compatible-public-prior' | 'search-no-action' | 'insufficient-search-signal' | 'illegal-action' | 'search-error'
  completedIterations: number
  informationSetCount: number
  stoppedByTimeBudget: boolean
  elapsedMs: number
  pairedRoot?: { completedPairs: number; meanAdvantage: number; accepted: boolean }
  usedPublicOpponentPrior?: true
}

export interface BraverseSearchSelection {
  command: PlayerActionCommand | null
  trace: BraverseSearchTrace
}

type PublicMechanics = Pick<GameState,
  | 'skillUsesThisTurn'
  | 'cookiesSetActiveByEffectThisTurn'
  | 'skillUsesThisGame'
  | 'nextBattleEntrySequence'
  | 'attackModifiers'
  | 'attackCostModifiers'
  | 'damageReceivedModifiers'
  | 'flipDisabledUntilTurn'
  | 'preventCookieActiveNextPhase'
  | 'preventSupportActiveNextPhase'
  | 'cookieActivateDiscardRequirements'
  | 'cookieAttackDiscardRequirements'
  | 'attackDisabledUntilTurn'
  | 'blockDisabledUntilTurn'
  | 'onPlayDisabledUntilTurn'
  | 'onPlayDisabledMinLevelUntilTurn'
  | 'onPlayReplacementUntilTurn'
  | 'preventHpGainThisTurn'
  | 'departedCookieCounts'
  | 'effectDamagePreventedUntilTurn'
  | 'cookiesFaintedThisTurn'
  | 'refreshedDuringGame'
  | 'refreshCountDuringGame'
  | 'cookiesFaintedThisTurnDetails'
  | 'cookiesFaintedDuringOpponentPreviousTurn'
  | 'supportCardsTrashedThisTurn'
  | 'arenaCookiesPlacedInBreakThisTurn'
  | 'itemsActivatedThisTurn'
  | 'cookiesHpReducedThisTurn'
  | 'arenaCookieDealtEffectDamageThisTurn'
  | 'cookiesPlacedFromBattleToDeckThisTurn'
  | 'cookiesPlacedFromBattleToDeckBottomThisTurn'
  | 'arenaCookiesPlacedFromBattleToDeckBottomThisTurn'
  | 'isBirthday'
  | 'conditionalCookieActivePreventions'
  | 'supportAreaDecreasedThisTurn'
  | 'cookiesGainedHpThisTurn'
  | 'cookiesPlayedFromTrashThisTurn'
  | 'cookiesPlayedFromSupportThisTurn'
  | 'cookiesPlayedFromBreakThisTurn'
  | 'cookieLevelsPlayedFromBreakThisTurn'
  | 'cookiesPlayedViaSpecialPlayThisTurn'
  | 'extraDeckPlayUsedThisTurn'
>

export interface KnownDeckBoundaryCard {
  index: number
  cardId: string
}

/** Only actor-visible information and public rule context cross into a search. */
export interface BraverseSearchObservation {
  viewerId: PlayerId
  view: PlayerView
  legalActions: readonly PlayerActionCommand[]
  /** Rule-calculated attack damage from a viewer-masked public state. */
  attackDamageByAction: Readonly<Record<string, number>>
  /** Public value estimate for an attack paused at the response barrier. */
  pendingAttackValue: number
  publicMechanics: PublicMechanics
  compatibleDeckChoices: Readonly<Record<PlayerId, readonly BuiltInDeckChoice[]>>
  opponentDeckHypotheses?: readonly DeckPriorEntry[]
  knownDeckCards?: Readonly<Record<PlayerId, readonly KnownDeckBoundaryCard[]>>
}

interface DeckPriorEntry {
  choice: BuiltInDeckChoice
  main: readonly GameCard[]
  extra: readonly ExtraDeckCard[]
}

type BraverseSearchModel = IsmctsModel<
  GameState,
  PlayerActionCommand,
  BraverseSearchObservation,
  PlayerId
>

let deckPriorCache: readonly DeckPriorEntry[] | undefined

const getDeckPrior = (): readonly DeckPriorEntry[] => {
  deckPriorCache ??= ALL_AI_TRAINING_DECK_CHOICES.map((choice) => ({
    choice,
    main: DECK_CREATORS[choice]('player-one'),
    extra: EXTRA_DECK_CREATORS[choice]('player-one'),
  }))
  return deckPriorCache
}

const SEARCHABLE_ROOT_PHASES = new Set(['support', 'main'])
const MIN_ROOT_ACTION_EVIDENCE = 3
const MIN_ROOT_VALUE_ADVANTAGE = 0.06
const MAX_OPPONENT_DECK_HYPOTHESES = 4
const SEARCHABLE_COMMANDS = new Set<PlayerActionCommand['kind']>([
  'place-support',
  'advance-phase',
  'deploy-cookie',
  'play-extra-deck-cookie',
  'play-stage',
  'attack',
])

const PUBLIC_MECHANICS_KEYS = [
  'skillUsesThisTurn',
  'cookiesSetActiveByEffectThisTurn',
  'skillUsesThisGame',
  'nextBattleEntrySequence',
  'attackModifiers',
  'attackCostModifiers',
  'damageReceivedModifiers',
  'flipDisabledUntilTurn',
  'preventCookieActiveNextPhase',
  'preventSupportActiveNextPhase',
  'cookieActivateDiscardRequirements',
  'cookieAttackDiscardRequirements',
  'attackDisabledUntilTurn',
  'blockDisabledUntilTurn',
  'onPlayDisabledUntilTurn',
  'onPlayDisabledMinLevelUntilTurn',
  'onPlayReplacementUntilTurn',
  'preventHpGainThisTurn',
  'departedCookieCounts',
  'effectDamagePreventedUntilTurn',
  'cookiesFaintedThisTurn',
  'refreshedDuringGame',
  'refreshCountDuringGame',
  'cookiesFaintedThisTurnDetails',
  'cookiesFaintedDuringOpponentPreviousTurn',
  'supportCardsTrashedThisTurn',
  'arenaCookiesPlacedInBreakThisTurn',
  'itemsActivatedThisTurn',
  'cookiesHpReducedThisTurn',
  'arenaCookieDealtEffectDamageThisTurn',
  'cookiesPlacedFromBattleToDeckThisTurn',
  'cookiesPlacedFromBattleToDeckBottomThisTurn',
  'arenaCookiesPlacedFromBattleToDeckBottomThisTurn',
  'isBirthday',
  'conditionalCookieActivePreventions',
  'supportAreaDecreasedThisTurn',
  'cookiesGainedHpThisTurn',
  'cookiesPlayedFromTrashThisTurn',
  'cookiesPlayedFromSupportThisTurn',
  'cookiesPlayedFromBreakThisTurn',
  'cookieLevelsPlayedFromBreakThisTurn',
  'cookiesPlayedViaSpecialPlayThisTurn',
  'extraDeckPlayUsedThisTurn',
] as const satisfies readonly (keyof GameState)[]

const projectPublicMechanics = (state: GameState): PublicMechanics => {
  const projected = Object.fromEntries(
    PUBLIC_MECHANICS_KEYS.map((key) => [key, state[key]]),
  ) as PublicMechanics
  return structuredClone(projected)
}

const cardCounts = (cards: readonly { id: string }[]): Map<string, number> => {
  const counts = new Map<string, number>()
  for (const card of cards) counts.set(card.id, (counts.get(card.id) ?? 0) + 1)
  return counts
}

const hasCardMultiset = (
  source: readonly { id: string }[],
  required: readonly { id: string }[],
): boolean => {
  const available = cardCounts(source)
  for (const [id, count] of cardCounts(required)) {
    if ((available.get(id) ?? 0) < count) return false
  }
  return true
}

const hasSameCardIdMultiset = (
  cards: readonly { id: string }[],
  cardIds: readonly string[],
): boolean => cards.length === cardIds.length &&
  hasCardMultiset(cards, cardIds.map((id) => ({ id }))) &&
  hasCardMultiset(cardIds.map((id) => ({ id })), cards)

const extraCardOf = (card: GameCard): ExtraDeckCard | null =>
  card.type === 'cookie' && card.extraDeckOrigin && card.extraDeckCard
    ? card.extraDeckCard
    : null

const visibleMainCards = (view: PlayerView, playerId: PlayerId): GameCard[] => {
  const side = playerId === view.viewerId ? view.self : view.opponent
  const cards: GameCard[] = []
  if (playerId === view.viewerId) cards.push(...view.hand)
  for (const cookie of side.battleArea) {
    if (!extraCardOf(cookie.card)) cards.push(cookie.card)
    cards.push(...(cookie.awakenedUnderlay ?? []), ...(cookie.equippedCards ?? []))
    for (const hp of cookie.faceUpHpCards ?? []) cards.push(hp.card)
  }
  cards.push(
    ...side.supportArea.map((support) => support.card),
    ...side.breakArea,
    ...side.discardPile,
    ...(side.stage ? [side.stage.card] : []),
  )
  return cards.filter((card) => !extraCardOf(card))
}

const visibleExtraDeckCards = (view: PlayerView, playerId: PlayerId): ExtraDeckCard[] => {
  const side = playerId === view.viewerId ? view.self : view.opponent
  const cards: ExtraDeckCard[] = []
  for (const cookie of side.battleArea) {
    if (extraCardOf(cookie.card)) cards.push(extraCardOf(cookie.card)!)
    for (const card of [...(cookie.awakenedUnderlay ?? []), ...(cookie.equippedCards ?? [])]) {
      const extra = extraCardOf(card)
      if (extra) cards.push(extra)
    }
    for (const hp of cookie.faceUpHpCards ?? []) {
      const extra = extraCardOf(hp.card)
      if (extra) cards.push(extra)
    }
  }
  const otherCards = [
    ...(playerId === view.viewerId ? view.hand : []),
    ...side.supportArea.map((support) => support.card),
    ...side.breakArea,
    ...side.discardPile,
    ...(side.stage ? [side.stage.card] : []),
  ]
  for (const card of otherCards) {
    const extra = extraCardOf(card)
    if (extra) cards.push(extra)
  }
  return cards
}

const knownCurrentExtraDeck = (view: PlayerView, playerId: PlayerId): readonly ExtraDeckCard[] =>
  playerId === view.viewerId ? view.extraDeck ?? [] : []

const hiddenMainCardCount = (view: PlayerView, playerId: PlayerId): number => {
  const side = playerId === view.viewerId ? view.self : view.opponent
  const hiddenHand = playerId === view.viewerId ? 0 : side.handCount
  const hiddenHp = side.battleArea.reduce((sum, cookie) =>
    sum + cookie.hpCount - (cookie.faceUpHpCards?.length ?? 0), 0)
  return side.deckCount + hiddenHand + hiddenHp
}

const hasKnownDeckManifest = (side: PlayerSideView): boolean => Array.isArray(side.deckCardIds)

const compatibleEntries = (
  view: PlayerView,
  playerId: PlayerId,
  provenDeckCardIds: readonly string[] = [],
): DeckPriorEntry[] => {
  const side = playerId === view.viewerId ? view.self : view.opponent
  if (playerId === view.viewerId && !hasKnownDeckManifest(side)) return []
  const knownMain = visibleMainCards(view, playerId)
  const requiredMain = [
    ...knownMain,
    ...provenDeckCardIds.map((id) => ({ id })),
  ]
  const knownExtraOut = visibleExtraDeckCards(view, playerId)
  const knownCurrentExtra = knownCurrentExtraDeck(view, playerId)
  const expectedUnknownMain = hiddenMainCardCount(view, playerId)
  const currentExtraCount = side.extraDeckCount ?? 0

  return getDeckPrior().filter((entry) => {
    if (playerId === view.viewerId && !hasSameCardIdMultiset(entry.main, side.deckCardIds ?? [])) return false
    if (!hasCardMultiset(entry.main, requiredMain)) return false
    if (entry.main.length - knownMain.length !== expectedUnknownMain) return false
    if (playerId === view.viewerId && !hasSameCardIdMultiset(entry.extra, side.extraDeckCardIds ?? [])) return false
    if (!hasCardMultiset(entry.extra, [...knownExtraOut, ...knownCurrentExtra])) return false
    if (entry.extra.length - knownExtraOut.length - knownCurrentExtra.length !==
        currentExtraCount - knownCurrentExtra.length) return false
    return true
  })
}

const partitionTemplate = <Card extends { id: string }>(template: readonly Card[], observed: readonly Card[]) => {
  const unmatched = cardCounts(observed)
  const unseen = template.filter((card) => {
    const remaining = unmatched.get(card.id) ?? 0
    if (remaining === 0) return true
    unmatched.set(card.id, remaining - 1)
    return false
  })
  const missing = observed.filter((card) => {
    const remaining = unmatched.get(card.id) ?? 0
    if (remaining === 0) return false
    unmatched.set(card.id, remaining - 1)
    return true
  })
  return { unseen, missing }
}

const deckEntriesFor = (cards: readonly { id: string }[]) =>
  [...cardCounts(cards)].map(([cardNumber, count]) => ({ cardNumber, count }))

const publicOpponentHypotheses = (view: PlayerView): DeckPriorEntry[] => {
  const opponentId = view.opponent.id
  const knownMain = visibleMainCards(view, opponentId)
  const knownExtra = visibleExtraDeckCards(view, opponentId)
  const mainCount = knownMain.length + hiddenMainCardCount(view, opponentId)
  const hiddenExtraCount = view.opponent.extraDeckCount ?? 0
  const extraCount = knownExtra.length + hiddenExtraCount

  // Match the closest templates using only the cards already exposed. Trim or
  // replace EXTRA entries while preserving the observed cards and slot count.
  const templates = getDeckPrior().flatMap((entry) => {
    if (entry.main.length !== mainCount) return []
    const main = partitionTemplate(entry.main, knownMain)
    const extra = partitionTemplate(entry.extra, knownExtra)
    if (extra.unseen.length < hiddenExtraCount) return []
    const edits = main.missing.length + extra.missing.length + Math.abs(entry.extra.length - extraCount)
    return [{ choice: entry.choice, ...main, extra: [...knownExtra, ...extra.unseen.slice(0, hiddenExtraCount)], edits }]
  }).sort((left, right) => left.edits - right.edits)

  const hypotheses: DeckPriorEntry[] = []
  for (const { choice, unseen, missing, extra } of templates) {
    if (hypotheses.length === MAX_OPPONENT_DECK_HYPOTHESES) break
    for (const card of missing) {
      // Preserve the template's card types and energy where the observed cards allow it.
      let bestIndex = 0
      let bestFit = -1
      unseen.forEach((candidate, index) => {
        const fit = (candidate.type === card.type ? 4 : 0) +
          (Boolean(candidate.flip) === Boolean(card.flip) ? 2 : 0) +
          Number(candidate.energyColor === card.energyColor)
        if (fit > bestFit) {
          bestIndex = index
          bestFit = fit
        }
      })
      unseen.splice(bestIndex, 1)
    }
    if (unseen.length + knownMain.length !== mainCount) continue
    const main = [...knownMain, ...unseen]
    // The observation does not establish Standard versus Open for the opponent.
    const validation = validateCustomDeckDefinition({
      entries: deckEntriesFor(main), extraDeckEntries: deckEntriesFor(extra), format: 'open',
    })
    if (validation.isValid) hypotheses.push({ choice, main, extra })
  }
  return hypotheses
}

const isSearchReady = (state: GameState, playerId: PlayerId): boolean =>
  state.status === 'playing' &&
  state.activePlayerId === playerId &&
  SEARCHABLE_ROOT_PHASES.has(state.phase) &&
  !getPendingDecision(state) &&
  !hasBlockingPending(state) &&
  !(state.pendingEndOfTurnEffects?.length) &&
  !state.deckTrashResolution &&
  // The engine can retain an empty object after a payment has resolved.
  !Object.values(state.costRecord ?? {}).some((value) => value !== undefined)

const extractProvenDeckCards = (
  state: GameState,
  view: PlayerView,
  playerId: PlayerId,
  knowledgeState?: KnowledgeState,
): Readonly<Record<PlayerId, readonly KnownDeckBoundaryCard[]>> | undefined => {
  if (!knowledgeState || knowledgeState.observerId !== playerId) return undefined
  const activeKnowledge = expireInspectedTopKnowledge(knowledgeState, state)
  const collectForSide = (sideId: PlayerId): KnownDeckBoundaryCard[] => {
    const deckCount = sideId === view.viewerId ? view.self.deckCount : view.opponent.deckCount
    if (deckCount <= 0) return []
    const facts = getKnownDeckFacts(activeKnowledge, sideId)
    const byIndex = new Map<number, string>()
    const conflicted = new Set<number>()
    for (const fact of facts) {
      if (fact.source.observer !== playerId) continue
      if (sideId !== playerId && fact.certainty !== 'publicly-revealed') continue
      if (fact.certainty !== 'confirmed' && fact.certainty !== 'publicly-revealed') continue
      let index: number | undefined
      if (fact.position === 'deck-top') {
        index = 0
      } else if (fact.position === 'deck-bottom') {
        index = deckCount - 1
      } else {
        // `deck-index` does not record whether `indexFromBoundary` is measured from top or bottom.
        continue
      }
      if (index < 0 || index >= deckCount) continue
      const existing = byIndex.get(index)
      if (existing !== undefined && existing !== fact.cardId) {
        conflicted.add(index)
      } else {
        byIndex.set(index, fact.cardId)
      }
    }
    return [...byIndex.entries()]
      .filter(([index]) => !conflicted.has(index))
      .sort(([left], [right]) => left - right)
      .map(([index, cardId]) => ({ index, cardId }))
  }
  const p1 = collectForSide('player-one')
  const p2 = collectForSide('player-two')
  if (p1.length === 0 && p2.length === 0) return undefined
  return { 'player-one': p1, 'player-two': p2 }
}

export const createBraverseSearchObservation = (
  state: GameState,
  playerId: PlayerId,
  usePublicOpponentPrior = false,
  knowledgeState?: KnowledgeState,
): BraverseSearchObservation | null => {
  if (!isSearchReady(state, playerId)) return null
  const view = createPlayerView(state, playerId)
  const legalActions = getLegalTurnCommands(state, playerId)
  if (legalActions.length === 0 || legalActions.some((action) => !SEARCHABLE_COMMANDS.has(action.kind))) {
    return null
  }
  const knownDeckCards = extractProvenDeckCards(state, view, playerId, knowledgeState)
  const provenIds = (sideId: PlayerId) =>
    knownDeckCards?.[sideId].map((entry) => entry.cardId) ?? []
  const compatibleDeckChoices = {
    'player-one': compatibleEntries(view, 'player-one', provenIds('player-one')).map((entry) => entry.choice),
    'player-two': compatibleEntries(view, 'player-two', provenIds('player-two')).map((entry) => entry.choice),
  } satisfies Record<PlayerId, BuiltInDeckChoice[]>
  if (compatibleDeckChoices[playerId].length === 0) return null
  const opponentId = getOpponentId(playerId)
  const opponentRequiredMain = [
    ...visibleMainCards(view, opponentId),
    ...provenIds(opponentId).map((id) => ({ id })),
  ]
  const opponentDeckHypotheses = usePublicOpponentPrior && compatibleDeckChoices[opponentId].length === 0
    ? publicOpponentHypotheses(view).filter((entry) => hasCardMultiset(entry.main, opponentRequiredMain))
    : []
  if (compatibleDeckChoices[opponentId].length === 0 && opponentDeckHypotheses.length === 0) return null
  return {
    viewerId: playerId,
    view,
    legalActions,
    attackDamageByAction: publicAttackDamageByAction(state, playerId, legalActions),
    pendingAttackValue: pendingAttackValueFor(state, playerId, view),
    publicMechanics: projectPublicMechanics(state),
    compatibleDeckChoices,
    ...(opponentDeckHypotheses.length > 0 && { opponentDeckHypotheses }),
    ...(knownDeckCards && { knownDeckCards }),
  }
}

const chooseUniformly = <Value>(values: readonly Value[], random: () => number): Value =>
  values[Math.min(values.length - 1, Math.floor(random() * values.length))]!

const removeKnownCards = <Card extends { id: string }>(
  pool: Card[],
  known: readonly { id: string }[],
): Card[] => {
  const remaining = [...pool]
  for (const card of known) {
    const index = remaining.findIndex((candidate) => candidate.id === card.id)
    if (index < 0) throw new Error(`Public card ${card.id} is absent from sampled deck prior.`)
    remaining.splice(index, 1)
  }
  return remaining
}

const shuffled = <Value>(values: readonly Value[], random: () => number): Value[] => {
  const result = [...values]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1))
    ;[result[index], result[swapIndex]] = [result[swapIndex]!, result[index]!]
  }
  return result
}

const cloneMainCard = (card: GameCard, instanceId: string): GameCard => ({ ...card, instanceId })
const cloneExtraCard = (card: ExtraDeckCard, instanceId: string): ExtraDeckCard => ({ ...card, instanceId })

interface SearchStateBuilder {
  nextId: number
  random: () => number
}

const newSearchInstanceId = (builder: SearchStateBuilder, playerId: PlayerId, zone: string): string =>
  `ismcts:${playerId}:${zone}:${builder.nextId++}:${Math.floor(builder.random() * 0x1_0000_0000).toString(16)}`

const chooseCompatiblePrior = (
  observation: BraverseSearchObservation,
  playerId: PlayerId,
  random: () => number,
): DeckPriorEntry => {
  if (playerId !== observation.viewerId && observation.opponentDeckHypotheses?.length) {
    return chooseUniformly(observation.opponentDeckHypotheses, random)
  }
  const choices = new Set(observation.compatibleDeckChoices[playerId])
  const entries = getDeckPrior().filter((entry) => choices.has(entry.choice))
  if (entries.length === 0) throw new Error(`No compatible public deck prior for ${playerId}.`)
  return chooseUniformly(entries, random)
}

const createSampledSide = (
  observation: BraverseSearchObservation,
  playerId: PlayerId,
  prior: DeckPriorEntry,
  builder: SearchStateBuilder,
): PlayerState => {
  const { view } = observation
  const side = playerId === view.viewerId ? view.self : view.opponent
  const isViewer = playerId === view.viewerId
  const knownMain = visibleMainCards(view, playerId)
  const mainPool = removeKnownCards([...prior.main], knownMain)
  const hiddenHandCount = isViewer ? 0 : side.handCount
  const hpSlots = side.battleArea.reduce((sum, cookie) =>
    sum + cookie.hpCount - (cookie.faceUpHpCards?.length ?? 0), 0)
  const expectedMainCount = side.deckCount + hiddenHandCount + hpSlots
  if (mainPool.length !== expectedMainCount) {
    throw new Error(`Sampled ${mainPool.length} hidden cards for ${expectedMainCount} hidden zones.`)
  }

  const pinnedByIndex = new Map<number, GameCard>()
  for (const pinned of observation.knownDeckCards?.[playerId] ?? []) {
    if (pinned.index < 0 || pinned.index >= side.deckCount || pinnedByIndex.has(pinned.index)) continue
    const matchIndex = mainPool.findIndex((candidate) => candidate.id === pinned.cardId)
    if (matchIndex < 0) {
      throw new Error(`Sampled prior ${prior.choice} lacks known deck card ${pinned.cardId}.`)
    }
    const [matched] = mainPool.splice(matchIndex, 1)
    pinnedByIndex.set(pinned.index, matched!)
  }

  const randomizedMain = shuffled(mainPool, builder.random)
  let nextCard = 0
  const hiddenHand = randomizedMain.slice(nextCard, nextCard + hiddenHandCount)
    .map((card) => cloneMainCard(card, newSearchInstanceId(builder, playerId, 'hand')))
  nextCard += hiddenHandCount
  const hiddenHpCards = randomizedMain.slice(nextCard, nextCard + hpSlots)
    .map((card) => cloneMainCard(card, newSearchInstanceId(builder, playerId, 'hp')))
  nextCard += hpSlots
  const unknownDeckCards = randomizedMain.slice(nextCard)
  let unknownDeckOffset = 0
  const deck: GameCard[] = Array.from({ length: side.deckCount }, (_, index) => {
    const sourceCard = pinnedByIndex.get(index) ?? unknownDeckCards[unknownDeckOffset++]
    if (!sourceCard) throw new Error('Determinization ran out of deck cards.')
    return cloneMainCard(sourceCard, newSearchInstanceId(builder, playerId, 'deck'))
  })

  let hiddenHpOffset = 0
  const battleArea: CookieInBattle[] = side.battleArea.map((cookie) => {
    const faceUp = new Map((cookie.faceUpHpCards ?? []).map(({ position, card }) => [position, card]))
    const hpCards: GameCard[] = []
    for (let position = 0; position < cookie.hpCount; position += 1) {
      const knownCard = faceUp.get(position)
      if (knownCard) {
        hpCards.push(knownCard)
      } else {
        const hidden = hiddenHpCards[hiddenHpOffset]
        if (!hidden) throw new Error('Determinization ran out of hidden HP cards.')
        hpCards.push(hidden)
        hiddenHpOffset += 1
      }
    }
    const card: CookieCard = {
      ...cookie.card,
      level: cookie.printedLevel ?? cookie.card.level,
    }
    return {
      card,
      hpCards,
      rested: cookie.rested,
      ...(cookie.levelOverride !== undefined ? { levelOverride: cookie.levelOverride } : {}),
      ...(cookie.faceUpHpCards?.length
        ? { faceUpHpCardInstanceIds: cookie.faceUpHpCards.map(({ card: faceUpCard }) => faceUpCard.instanceId) }
        : {}),
      ...(cookie.battleEntryId ? { battleEntryId: cookie.battleEntryId } : {}),
      ...(cookie.enteredFrom ? { enteredFrom: cookie.enteredFrom } : {}),
      ...(cookie.enteredTurn !== undefined ? { enteredTurn: cookie.enteredTurn } : {}),
      ...(cookie.awakenedUnderlay?.length ? { awakenedUnderlay: [...cookie.awakenedUnderlay] } : {}),
      ...(cookie.equippedCards?.length ? { equippedCards: [...cookie.equippedCards] } : {}),
    }
  })
  if (hiddenHpOffset !== hiddenHpCards.length) throw new Error('Sampled hidden HP count did not match public HP counts.')

  const knownOutExtra = visibleExtraDeckCards(view, playerId)
  const knownCurrentExtra = knownCurrentExtraDeck(view, playerId)
  let extraDeck: ExtraDeckCard[]
  if (isViewer) {
    extraDeck = [...knownCurrentExtra]
  } else {
    const remainingExtra = removeKnownCards([...prior.extra], [...knownOutExtra])
    if (remainingExtra.length !== (side.extraDeckCount ?? 0)) {
      throw new Error('Public EXTRA count is inconsistent with the sampled prior.')
    }
    extraDeck = shuffled(remainingExtra, builder.random).map((card) =>
      cloneExtraCard(card, newSearchInstanceId(builder, playerId, 'extra')),
    )
  }

  return {
    id: side.id,
    name: side.name,
    deck,
    // Preserve the viewer's registered lists independently of the sampled deck order.
    deckComposition: isViewer ? side.deckCardIds?.slice() : prior.main.map((card) => card.id),
    extraDeck,
    extraDeckComposition: isViewer ? side.extraDeckCardIds?.slice() : prior.extra.map((card) => card.id),
    hand: isViewer
      ? [...view.hand]
      : hiddenHand,
    battleArea,
    supportArea: [...side.supportArea],
    breakArea: [...side.breakArea],
    discardPile: [...side.discardPile],
    stage: side.stage,
    hasMulliganed: true,
    startingCookieSelected: true,
    freeMulliganDecided: true,
    forcedMulliganCount: 0,
  }
}

const createSampledGameState = (
  observation: BraverseSearchObservation,
  random: () => number,
): GameState => {
  const builder: SearchStateBuilder = { nextId: 0, random }
  const priors: Record<PlayerId, DeckPriorEntry> = {
    'player-one': chooseCompatiblePrior(observation, 'player-one', random),
    'player-two': chooseCompatiblePrior(observation, 'player-two', random),
  }
  const setupFor = (playerId: PlayerId): PlayerSetup => {
    const prior = priors[playerId]
    const side = playerId === observation.viewerId ? observation.view.self : observation.view.opponent
    return {
      id: playerId,
      name: side.name,
      deck: prior.main.map((card) => cloneMainCard(card, newSearchInstanceId(builder, playerId, 'setup'))),
      extraDeck: prior.extra.map((card) => cloneExtraCard(card, newSearchInstanceId(builder, playerId, 'setup-extra'))),
    }
  }
  const base = createGame(
    setupFor('player-one'),
    setupFor('player-two'),
    observation.view.firstPlayerId,
    (cards) => cards,
  )
  const players: Record<PlayerId, PlayerState> = {
    'player-one': createSampledSide(observation, 'player-one', priors['player-one'], builder),
    'player-two': createSampledSide(observation, 'player-two', priors['player-two'], builder),
  }
  return {
    ...base,
    ...observation.publicMechanics,
    players,
    firstPlayerId: observation.view.firstPlayerId,
    activePlayerId: observation.view.activePlayerId,
    turnNumber: observation.view.turnNumber,
    phase: observation.view.phase,
    status: observation.view.status,
    result: observation.view.result,
    supportPlacedThisTurn: observation.view.supportPlacedThisTurn,
  }
}

const stableJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

const publicAttackDamageByAction = (
  state: GameState,
  playerId: PlayerId,
  legalActions: readonly PlayerActionCommand[],
): Readonly<Record<string, number>> => {
  const publicState = maskGameStateForViewer(
    { ...state, commandLog: undefined },
    playerId,
  )
  return Object.fromEntries(legalActions.flatMap((action) => {
    if (action.kind !== 'attack') return []
    const damage = isOpponentDamagePrevented(
      publicState,
      action.targetInstanceId,
      playerId,
    )
      ? 0
      : getAttackDamageAgainst(
        publicState,
        action.attackerInstanceId,
        action.targetInstanceId,
      )
    return [[stableJson(action), damage]]
  }))
}

const pendingAttackValueFor = (
  state: GameState,
  playerId: PlayerId,
  view: PlayerView,
): number => {
  const battle = state.pendingBattle
  if (!battle || battle.stage !== 'trap') return 0
  const defender = battle.defenderPlayerId === playerId ? view.self : view.opponent
  const target = defender.battleArea.find((cookie) =>
    cookie.card.instanceId === battle.targetInstanceId,
  )
  if (!target) return 0

  const damage = Math.max(0, battle.declaredDamage)
  const attackValue = damage >= target.hpCount
    ? 40 + target.card.level * 10 + target.card.attack * 3 + target.hpCount * 25 + target.card.level * 20
    : Math.min(target.hpCount, damage) * 25
  const attackerPerspective = battle.attackerPlayerId === playerId ? 1 : -1
  // This is potential value, not guaranteed damage: the response is hidden and
  // the tree stops at this barrier instead of peeking at the defender's hand.
  return attackerPerspective * attackValue
}

/**
 * Keep a baseline attack only when the exact command is still legal and its
 * public, viewer-masked damage can remove the visible target HP. The damage
 * table already applies public prevention before it is keyed here.
 */
const publicLethalRootCommand = (
  observation: BraverseSearchObservation,
  preferredRootCommand: PlayerActionCommand | undefined,
): PlayerActionCommand | null => {
  if (!preferredRootCommand || preferredRootCommand.kind !== 'attack') return null
  const commandKey = stableJson(preferredRootCommand)
  const legalCommand = observation.legalActions.find(
    (action) => stableJson(action) === commandKey,
  )
  if (!legalCommand || legalCommand.kind !== 'attack') return null
  const target = observation.view.opponent.battleArea.find(
    (cookie) => cookie.card.instanceId === legalCommand.targetInstanceId,
  )
  if (!target) return null
  const publicDamage = observation.attackDamageByAction[commandKey]
  return publicDamage !== undefined && publicDamage >= target.hpCount
    ? legalCommand
    : null
}

const hashString = (value: string): number => {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

const observationFor = (state: GameState, playerId: PlayerId): BraverseSearchObservation => {
  const view = createPlayerView(state, playerId)
  const legalActions = getLegalTurnCommands(state, playerId)
  let compatibleDeckChoices:
    | Readonly<Record<PlayerId, readonly BuiltInDeckChoice[]>>
    | undefined
  return {
    viewerId: playerId,
    view,
    legalActions,
    attackDamageByAction: publicAttackDamageByAction(state, playerId, legalActions),
    pendingAttackValue: pendingAttackValueFor(state, playerId, view),
    publicMechanics: projectPublicMechanics(state),
    get compatibleDeckChoices() {
      compatibleDeckChoices ??= {
        'player-one': compatibleEntries(view, 'player-one').map((entry) => entry.choice),
        'player-two': compatibleEntries(view, 'player-two').map((entry) => entry.choice),
      }
      return compatibleDeckChoices
    },
  }
}

const battleCookieRolloutValue = (cookie: PlayerView['self']['battleArea'][number]): number =>
  40 + cookie.card.level * 10 + cookie.card.attack * 3 + cookie.hpCount * 25

const openingAttackDelay = (side: PlayerSideView): number => {
  const supports = getSupportsAfterNextActive(side).filter((support) => !support.rested)
  const coloredSupply: EnergyCost = {}
  let wildSupply = 0
  for (const { card } of supports) {
    if (card.energyColor === 'wild') wildSupply += 1
    else if (card.energyColor) coloredSupply[card.energyColor] = (coloredSupply[card.energyColor] ?? 0) + 1
  }

  return side.battleArea.reduce((discount, cookie) => {
    if (cookie.card.nonAttackable || cookie.card.attack <= 0) return discount
    const cost = getAttackEnergyCost(cookie.card)
    const remainingColors = getRemainingEnergyCost({ ...cost, neutral: 0 }, coloredSupply)
    const missingSupports = Math.max(
      getEnergyCostTotal(cost) - supports.length,
      getEnergyCostTotal(remainingColors) - wildSupply,
      0,
    )
    // During the opening, each missing support adds at least one opportunity
    // before this printed attack can be paid. Keep part of the board value
    // for defense while discounting the investment that cannot attack yet.
    return discount + battleCookieRolloutValue(cookie) * (missingSupports / (1 + missingSupports))
  }, 0)
}

const deployCookieRolloutValue = (card: Pick<CookieCard | ExtraDeckCard, 'level' | 'hp' | 'attack'>): number =>
  40 + (card.level ?? 1) * 10 + (card.attack ?? 0) * 3 + (card.hp ?? 1) * 25 - 6

/**
 * Cheap rollout prior built only from the acting player's observation and the
 * rule-generated legal mask. It favors board growth, efficient attacks, and
 * usable support while keeping randomness for equally plausible plans.
 */
const scoreRolloutAction = (
  observation: BraverseSearchObservation,
  action: PlayerActionCommand,
): number => {
  const view = observation.view
  switch (action.kind) {
    case 'place-support': {
      const card = view.hand.find((candidate) => candidate.instanceId === action.instanceId)
      const color = card?.energyColor ?? card?.cardColor
      const existingColors = new Set(view.self.supportArea.map((support) => support.card.energyColor))
      return 8 + (color && !existingColors.has(color) ? 3 : 0)
    }
    case 'deploy-cookie': {
      const card = view.hand.find((candidate) => candidate.instanceId === action.instanceId)
      if (card?.type !== 'cookie') return -100
      const costValue = (action.specialPlayCookieInstanceIds ?? []).reduce((sum, instanceId) => {
        const paidCookie = view.self.battleArea.find((cookie) => cookie.card.instanceId === instanceId)
        return sum + (paidCookie ? battleCookieRolloutValue(paidCookie) : 100)
      }, 0)
      return deployCookieRolloutValue(card) - costValue
    }
    case 'play-extra-deck-cookie': {
      const card = view.extraDeck?.find((candidate) => candidate.instanceId === action.instanceId)
      return card ? deployCookieRolloutValue(card) - 8 : -100
    }
    case 'attack': {
      const attacker = view.self.battleArea.find((cookie) => cookie.card.instanceId === action.attackerInstanceId)
      const target = view.opponent.battleArea.find((cookie) => cookie.card.instanceId === action.targetInstanceId)
      if (!attacker || !target) return -100
      const attackPower = observation.attackDamageByAction[stableJson(action)] ?? attacker.card.attack
      if (attackPower <= 0) return -30
      const damage = Math.min(target.hpCount, attackPower)
      const overkill = Math.max(0, attackPower - target.hpCount)
      const breaksTarget = attackPower >= target.hpCount
      const targetLevel = target.printedLevel ?? target.card.level
      const opponentBreak = view.opponent.breakArea.reduce((sum, card) => sum + card.level, 0)
      const lethalBonus = breaksTarget && opponentBreak + targetLevel >= 10 ? 400 : 0
      const breakValue = breaksTarget
        ? battleCookieRolloutValue(target) + target.card.level * 20 + (target.card.attack ?? 0) * 12 + lethalBonus
        : 0
      return damage * 25 + breakValue - overkill * 6 - action.supportPaymentIds.length * 10
    }
    case 'activate-skill': {
      const paymentCount = action.paymentIds?.length ?? 0
      return 16 - paymentCount * 6
    }
    case 'play-item':
      return 12 - action.paymentIds.length * 6
    case 'activate-stage':
      return 14 - (action.paymentIds?.length ?? 0) * 6
    case 'play-stage':
      return 6 - action.paymentIds.length * 6
    case 'advance-phase':
      return observation.view.phase === 'main' &&
        observation.legalActions.some((candidate) => candidate.kind === 'attack')
        ? -18
        : -6
    default:
      return -10
  }
}

const chooseBraverseRolloutAction = (
  observation: BraverseSearchObservation,
  player: PlayerId,
  legalActions: readonly PlayerActionCommand[],
  random: () => number,
): PlayerActionCommand => {
  if (legalActions.length === 0) throw new Error('ISMCTS rollout received an empty legal-action mask.')
  if (observation.viewerId !== player) return legalActions[Math.floor(random() * legalActions.length)]!

  const scores = legalActions.map((action) => scoreRolloutAction(observation, action))
  const bestScore = Math.max(...scores)
  const weights = scores.map((score) => Math.exp(Math.max(-20, (score - bestScore) / 4)))
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  let choice = random() * totalWeight
  for (let index = 0; index < legalActions.length; index += 1) {
    choice -= weights[index]!
    if (choice < 0) return legalActions[index]!
  }
  return legalActions[legalActions.length - 1]!
}

export const createBraverseSearchModel = (
  rootObservation?: BraverseSearchObservation,
  preferredRootCommandKind?: string,
  restrictRootCommandKind = false,
  openingAttackReadiness = false,
  valueModel?: MaskedPpoModel,
  valueModels?: ColorValueModels,
  multiTurnRollout = false,
): BraverseSearchModel => {
  const rootActions = rootObservation && restrictRootCommandKind && preferredRootCommandKind
    ? rootObservation.legalActions.filter((action) => action.kind === preferredRootCommandKind)
    : undefined
  const legalActionsFor = (observation: BraverseSearchObservation) =>
    observation === rootObservation && rootActions && rootActions.length > 0
      ? rootActions
      : observation.legalActions
  const rootFingerprintCache = new WeakMap<
    BraverseSearchObservation,
    readonly [view: string, attackDamage: string, pendingAttack: string, mechanics: string, legalActions: string]
  >()
  const sampledRootObservationCache = new WeakMap<GameState, BraverseSearchObservation>()
  const actionKeyCache = new WeakMap<PlayerActionCommand, string>()
  const infoSetKeyCache = new WeakMap<BraverseSearchObservation, string>()
  const cachedActionKey = (action: PlayerActionCommand): string => {
    const existing = actionKeyCache.get(action)
    if (existing !== undefined) return existing
    const computed = stableJson(action)
    actionKeyCache.set(action, computed)
    return computed
  }
  return {
    currentPlayer: (state) => state.activePlayerId,
    opponentOf: getOpponentId,
    observe: (state, player) => {
      const cached = sampledRootObservationCache.get(state)
      return cached?.viewerId === player ? cached : observationFor(state, player)
    },
    informationSetKey: (observation, player) => {
      const existing = infoSetKeyCache.get(observation)
      if (existing !== undefined) return existing
      const computed = stableJson([
        player,
        observation.view,
        observation.attackDamageByAction,
        observation.pendingAttackValue,
        observation.publicMechanics,
        observation.knownDeckCards,
        legalActionsFor(observation).map(cachedActionKey).sort(),
      ])
      infoSetKeyCache.set(observation, computed)
      return computed
    },
    legalActions: legalActionsFor,
    actionKey: cachedActionKey,
    actionPrior: (observation, player, action) => {
      if (observation.viewerId !== player) return 0
      const prior = Math.tanh(scoreRolloutAction(observation, action) / 120)
      if (observation !== rootObservation) return prior
      if (action.kind === preferredRootCommandKind) {
        return Math.min(1, prior + 0.35)
      }
      return prior
    },
    applyAction: (state, action) => {
      // The legal-action surface intentionally exposes the AI-only `attack`
      // macro so the root action key stays compact.  Search rollouts must use
      // the declaration-only command, however: resolving the macro would skip
      // the trap / blocker response barrier and make every attack look like a
      // completed battle inside the tree.
      const command: PlayerActionCommand = action.kind === 'attack'
        ? { ...action, kind: 'declare-attack' }
        : action
      const transitionSeed = hashString(stableJson([
        state.turnNumber,
        state.phase,
        action,
        state.players['player-one'].deck.map((card) => card.instanceId),
        state.players['player-two'].deck.map((card) => card.instanceId),
      ]))
      let nextState = applyGameCommand(state, command, {
        shuffleSeed: transitionSeed,
      })
      if (!multiTurnRollout) return nextState
      for (let subStep = 0; subStep < 6 && nextState.status === 'playing'; subStep += 1) {
        const hasPending = Boolean(getPendingDecision(nextState)) ||
          hasBlockingPending(nextState) ||
          Boolean(nextState.pendingEndOfTurnEffects?.length)
        if (!hasPending) {
          if (nextState.phase === 'active' || nextState.phase === 'draw' || nextState.phase === 'end') {
            const legal = getLegalTurnCommands(nextState, nextState.activePlayerId)
            if (legal.length === 1 && legal[0].kind === 'advance-phase') {
              const advanced = applyGameCommand(nextState, legal[0], {
                shuffleSeed: transitionSeed + subStep + 1,
              })
              if (advanced !== nextState) {
                nextState = advanced
                continue
              }
            }
          }
          break
        }
        const actor = getActingPlayerId(nextState)
        const resolved = handleAiPendingDecision(nextState, actor, {
          level: 2,
          shuffleSeed: transitionSeed + subStep + 1,
        }) ?? handleAiPendingBattle(nextState, actor, 2, undefined, transitionSeed + subStep + 1)
        if (!resolved || resolved.state === nextState) break
        nextState = resolved.state
      }
      return nextState
    },
    isTerminal: (state) => state.status !== 'playing' ||
      Boolean(getPendingDecision(state)) || hasBlockingPending(state) ||
      Boolean(state.pendingEndOfTurnEffects?.length),
    rolloutAction: chooseBraverseRolloutAction,
    sampleDeterminization: (observation, random) => {
      let expectedRootFingerprint = rootFingerprintCache.get(observation)
      if (!expectedRootFingerprint) {
        expectedRootFingerprint = [
          stableJson(observation.view),
          stableJson(observation.attackDamageByAction),
          stableJson(observation.pendingAttackValue),
          stableJson(observation.publicMechanics),
          stableJson(observation.legalActions),
        ]
        rootFingerprintCache.set(observation, expectedRootFingerprint)
      }
      const state = createSampledGameState(observation, random)
      const sampledRoot = observationFor(state, observation.viewerId)
      if (stableJson(sampledRoot.view) !== expectedRootFingerprint[0] ||
          stableJson(sampledRoot.attackDamageByAction) !== expectedRootFingerprint[1] ||
          stableJson(sampledRoot.pendingAttackValue) !== expectedRootFingerprint[2] ||
          stableJson(sampledRoot.publicMechanics) !== expectedRootFingerprint[3] ||
          stableJson(sampledRoot.legalActions) !== expectedRootFingerprint[4]) {
        throw new Error('Determinization changed the root information set or legal-action mask.')
      }
      if (rootObservation && observation === rootObservation) {
        sampledRootObservationCache.set(state, rootObservation)
      }
      return state
    },
    evaluateRoot: ({ view, pendingAttackValue }) => {
      const attackReadiness = openingAttackReadiness && view.status === 'playing' && view.turnNumber <= 4
        ? openingAttackDelay(view.opponent) - openingAttackDelay(view.self)
        : 0
      const minimaxTactics = view.status === 'playing' ? scoreLv5PublicBoardTactics(view) : 0
      const heuristicValue = Math.tanh((evaluatePlayerView(view) + minimaxTactics + pendingAttackValue + attackReadiness) / 500)
      if (view.status !== 'playing') return heuristicValue
      const activeValueModel = selectColorRoutedValueModel(view, valueModels, valueModel)
      if (!activeValueModel) return heuristicValue
      const learnedValue = Math.tanh(evaluateBraversePpoValue(view, activeValueModel))
      return 0.25 * learnedValue + 0.75 * heuristicValue
    },
  }
}

const baseTrace = (
  algorithm: BraverseSearchAlgorithm,
  startedAt: number,
  now: () => number,
  fields: Omit<BraverseSearchTrace, 'algorithm' | 'elapsedMs'>,
): BraverseSearchTrace => ({ algorithm, ...fields, elapsedMs: Math.max(0, now() - startedAt) })

export const chooseBraverseSearchCommand = (
  state: GameState,
  playerId: PlayerId,
  options: BraverseSearchOptions,
): BraverseSearchSelection => {
  const now = options.now ?? Date.now
  const startedAt = now()
  let observation: BraverseSearchObservation | null = null
  const createTrace = (fields: Omit<BraverseSearchTrace, 'algorithm' | 'elapsedMs'>) =>
    baseTrace(options.algorithm, startedAt, now, {
      ...fields,
      ...(observation?.opponentDeckHypotheses?.length && { usedPublicOpponentPrior: true }),
    })
  try {
    observation = createBraverseSearchObservation(
      state,
      playerId,
      options.usePublicOpponentPrior,
      options.knowledgeState,
    )
  } catch {
    return {
      command: null,
      trace: createTrace({
        selected: false,
        reason: 'search-error',
        completedIterations: 0,
        informationSetCount: 0,
        stoppedByTimeBudget: false,
      }),
    }
  }
  if (!observation) {
    return {
      command: null,
      trace: createTrace({
        selected: false,
        reason: isSearchReady(state, playerId) ? 'no-compatible-public-prior' : 'unsupported-state',
        completedIterations: 0,
        informationSetCount: 0,
        stoppedByTimeBudget: false,
      }),
    }
  }

  if (options.algorithm === 'ismcts') {
    const protectedRootCommand = publicLethalRootCommand(
      observation,
      options.preferredRootCommand,
    )
    if (protectedRootCommand) {
      return {
        command: protectedRootCommand,
        trace: createTrace({
          selected: true,
          reason: 'baseline-feature-selected',
          completedIterations: 0,
          informationSetCount: 0,
          stoppedByTimeBudget: false,
        }),
      }
    }
  }

  const baselineKey = options.preferredRootCommand
    ? stableJson(options.preferredRootCommand)
    : undefined
  const pairedConfirmation = options.algorithm === 'ismcts' && options.pairedRootConfirmation === true
  const restrictKind = options.restrictRootCommandKind ?? pairedConfirmation
  const pairedBaseline = pairedConfirmation && baselineKey
    ? observation.legalActions.find((action) => stableJson(action) === baselineKey)
    : undefined
  if (pairedConfirmation && (!pairedBaseline || !observation.legalActions.some((action) =>
    (!restrictKind || action.kind === pairedBaseline.kind) && stableJson(action) !== baselineKey,
  ))) {
    return {
      command: pairedBaseline ?? null,
      trace: createTrace({
        selected: Boolean(pairedBaseline),
        reason: 'baseline-feature-selected',
        completedIterations: 0,
        informationSetCount: 0,
        stoppedByTimeBudget: false,
      }),
    }
  }

  const preferredRootCommandKind = pairedConfirmation
    ? pairedBaseline?.kind
    : options.preferredRootCommandKind ?? options.preferredRootCommand?.kind
  const uncertainOpeningDefense = Boolean(observation.opponentDeckHypotheses) &&
    preferredRootCommandKind === 'deploy-cookie' && observation.view.turnNumber <= 4 &&
    observation.view.opponent.handCount > 0 && observation.view.opponent.supportArea.some(({ rested }) => !rested)
  const model = createBraverseSearchModel(
    observation,
    preferredRootCommandKind,
    restrictKind,
    pairedConfirmation && options.openingAttackReadiness && !uncertainOpeningDefense,
    options.valueModel,
    options.valueModels,
    options.multiTurnRollout,
  )
  // The budget measures tree search after the root observation and legal mask exist.
  const searchStartedAt = now()
  const searchOptions = {
    iterations: options.iterations,
    maxPlies: options.maxPlies,
    seed: options.seed,
    deadlineMs: searchStartedAt + options.timeBudgetMs,
    now,
  }
  try {
    let command: PlayerActionCommand | null = null
    let completedIterations = 0
    let informationSetCount = 0
    let stoppedByTimeBudget = false
    let pairedRoot: BraverseSearchTrace['pairedRoot']
    if (options.algorithm === 'ismcts') {
      const result = searchIsmcts(observation, playerId, model, {
        ...searchOptions,
        deadlineMs: pairedConfirmation
          ? searchStartedAt + options.timeBudgetMs * 0.55
          : searchOptions.deadlineMs,
        exploration: Math.SQRT2,
        progressiveWidening: {
          minActions: 2,
          factor: 1.15,
          exponent: 0.5,
        },
      } satisfies Partial<IsmctsOptions>)
      command = result.action
      completedIterations = result.completedIterations
      informationSetCount = result.informationSetNodes
      stoppedByTimeBudget = result.stoppedByTimeBudget && (!pairedConfirmation || now() >= searchOptions.deadlineMs)
      const selectedKey = command ? stableJson(command) : undefined
      if (baselineKey && command && selectedKey !== baselineKey) {
        const baselineCommand = pairedBaseline ?? observation.legalActions.find((action) =>
          stableJson(action) === baselineKey,
        )
        const baselineStat = result.actionStats.find((stat) => stat.actionKey === baselineKey)
        const selectedStat = result.actionStats.find((stat) => stat.actionKey === selectedKey)
        let hasComparableEvidence = false
        if (baselineCommand && (!restrictKind || command.kind === baselineCommand.kind) && selectedStat) {
          if (pairedConfirmation && selectedStat.visits > 0) {
            const comparison = compareIsmctsRootActions(observation, playerId, model, {
              baseline: baselineCommand,
              challenger: command,
            }, {
              seed: options.seed ^ 0x7f4a7c15,
              maxPairs: 8,
              maxPlies: Math.min(10, options.maxPlies),
              deadlineMs: searchOptions.deadlineMs,
              now,
            })
            stoppedByTimeBudget ||= comparison.stoppedByTimeBudget
            hasComparableEvidence = comparison.completedPairs >= MIN_ROOT_ACTION_EVIDENCE &&
              comparison.positivePairs > comparison.completedPairs / 2 &&
              comparison.meanAdvantage >= MIN_ROOT_VALUE_ADVANTAGE
            pairedRoot = {
              completedPairs: comparison.completedPairs,
              meanAdvantage: comparison.meanAdvantage,
              accepted: hasComparableEvidence,
            }
          } else {
            hasComparableEvidence = baselineStat !== undefined &&
              baselineStat.visits >= MIN_ROOT_ACTION_EVIDENCE &&
              selectedStat.visits >= MIN_ROOT_ACTION_EVIDENCE &&
              selectedStat.meanRootValue >= baselineStat.meanRootValue + MIN_ROOT_VALUE_ADVANTAGE
          }
        }
        if (!hasComparableEvidence) {
          return {
            command: baselineCommand ?? null,
            trace: createTrace({
              selected: true,
              reason: 'baseline-feature-selected',
              completedIterations,
              informationSetCount,
              stoppedByTimeBudget,
              ...(pairedRoot && { pairedRoot }),
            }),
          }
        }
      }
    } else {
      const result = trainExternalSamplingMccfr(
        observation,
        playerId,
        model as ExternalSamplingMccfrModel<GameState, PlayerActionCommand, BraverseSearchObservation, PlayerId>,
        {
          ...searchOptions,
          maxNodesPerTraversal: options.maxNodesPerTraversal ?? 512,
          regretStore: options.regretStore,
        } satisfies Partial<MccfrOptions<PlayerId>>,
      )
      const rootKey = model.informationSetKey(observation, playerId)
      const rootPolicy = result.policy.find((entry) => entry.player === playerId && entry.informationSetKey === rootKey)
      const rootActionCount = rootPolicy?.actions.length ?? 0
      const uniformProbability = rootActionCount > 0 ? 1 / rootActionCount : 0
      const topProbability = rootPolicy?.actions.reduce(
        (highest, action) => Math.max(highest, action.averageProbability),
        0,
      ) ?? 0
      completedIterations = result.iterationsCompleted
      informationSetCount = result.informationSetCount
      stoppedByTimeBudget = result.stoppedByTimeBudget
      if (rootPolicy && (
        rootPolicy.visits < 4 || rootActionCount === 0 || topProbability - uniformProbability < 0.025
      )) {
        return {
          command: null,
          trace: createTrace({
            selected: false,
            reason: 'insufficient-search-signal',
            completedIterations,
            informationSetCount,
            stoppedByTimeBudget,
          }),
        }
      }
      const byActionKey = new Map(observation.legalActions.map((action) => [stableJson(action), action]))
      const selected = [...(rootPolicy?.actions ?? [])]
        .sort((left, right) => right.averageProbability - left.averageProbability || left.actionKey.localeCompare(right.actionKey))[0]
      command = selected ? byActionKey.get(selected.actionKey) ?? null : null
    }
    if (!command) {
      return {
        command: null,
        trace: createTrace({
          selected: false,
          reason: 'search-no-action',
          completedIterations,
          informationSetCount,
          stoppedByTimeBudget,
        }),
      }
    }
    const legalKey = stableJson(command)
    if (!observation.legalActions.some((action) => stableJson(action) === legalKey)) {
      return {
        command: null,
        trace: createTrace({
          selected: false,
          reason: 'illegal-action',
          completedIterations,
          informationSetCount,
          stoppedByTimeBudget,
        }),
      }
    }
    return {
      command,
      trace: createTrace({
        selected: true,
        ...(legalKey === baselineKey ? { reason: 'baseline-feature-selected' as const } : {}),
        completedIterations,
        informationSetCount,
        stoppedByTimeBudget,
        ...(pairedRoot && { pairedRoot }),
      }),
    }
  } catch {
    return {
      command: null,
      trace: createTrace({
        selected: false,
        reason: 'search-error',
        completedIterations: 0,
        informationSetCount: 0,
        stoppedByTimeBudget: false,
      }),
    }
  }
}

