import { createPlayerView, type PlayerView } from '../../player-view'
import type { PlayerActionCommand } from '../../commands'
import { getAttackEnergyCost, selectEnergyPayment } from '../../energy'
import type {
  CardEffect,
  CardKeyword,
  EnergyCost,
  ExtraDeckCard,
  GameCard,
  GameState,
  PlayerId,
  SkillTrigger,
} from '../../types'
import {
  chooseMaskedPpoAction,
  evaluateMaskedPpoValue,
  type MASKED_PPO_OPTIMIZER_VERSION,
  type MaskedPpoAction,
  type MaskedPpoModel,
  type MaskedPpoTransition,
} from './ppo'
import { createIsmctsRandom } from './ismcts'
import { evaluatePlayerView } from './state-evaluation'

export const BRAVERSE_PPO_FEATURE_VERSION = 'braverse-root-refinement-v3' as const
export const BRAVERSE_PPO_REWARD_VERSION = 'decision-interval-energy-potential-v3' as const
export const BRAVERSE_PPO_GAMMA = 0.99
const PPO_POTENTIAL_SCALE = 1000

const visibleEnergyOpportunities = (view: PlayerView): EnergyCost[] => [
  ...view.hand.flatMap((card) => {
    if (card.type === 'item' && card.item) return [card.item.cost.energy ?? card.item.cost]
    if (card.type === 'trap' && card.trap) return [card.trap.cost.energy ?? card.trap.cost]
    if (card.type === 'stage' && card.stageAbility) return [card.stageAbility.placementCost]
    return []
  }),
  ...(view.extraDeck ?? []).flatMap((card) => {
    const cost = card.extraDeckPlayCost
    return cost ? [cost.energy ?? cost] : []
  }),
  ...view.self.battleArea
    .filter((cookie) => !cookie.rested && !cookie.card.nonAttackable)
    .map((cookie) => getAttackEnergyCost(cookie.card)),
]

export const evaluateBraversePpoPotential = (view: PlayerView): number => {
  if (view.status === 'finished') return 0
  const costs = visibleEnergyOpportunities(view)
  const payableOpportunities = costs.filter((cost) =>
    selectEnergyPayment(cost, view.self.supportArea) !== null,
  ).length
  const energyCoverage = costs.length === 0 ? 0 : payableOpportunities / costs.length
  return 0.8 * Math.tanh(evaluatePlayerView(view) / PPO_POTENTIAL_SCALE) + 0.2 * energyCoverage
}

export const braversePpoShapingReward = (previous: number, next: number): number =>
  BRAVERSE_PPO_GAMMA * next - previous

export const BRAVERSE_VALUE_STATE_FEATURE_COUNT = 84

export const encodeBraverseValueState = (view: PlayerView): number[] => {
  const selfActiveSupport = view.self.supportArea.filter((support) => !support.rested).length
  const oppActiveSupport = view.opponent.supportArea.filter((support) => !support.rested).length
  const selfBreak = countBreakLevel(view.self.breakArea)
  const oppBreak = countBreakLevel(view.opponent.breakArea)
  const selfNonExtraCookies = view.hand.filter(
    (card) => card.type === 'cookie' && !card.extraDeckOrigin,
  ).length
  const selfHandTraps = view.hand.filter((card) => card.type === 'trap').length
  const selfAttackReadyCookies = view.self.battleArea.filter(
    (cookie) =>
      !cookie.rested &&
      !cookie.card.nonAttackable &&
      selectEnergyPayment(getAttackEnergyCost(cookie.card), view.self.supportArea) !== null,
  ).length
  const oppFragileCookies = view.opponent.battleArea.filter((cookie) => cookie.hpCount <= 2).length
  const selfFragileCookies = view.self.battleArea.filter((cookie) => cookie.hpCount <= 2).length
  return [
    ...encodeBraversePpoState(view),
    Math.max(-1, Math.min(1, (view.self.supportArea.length - view.opponent.supportArea.length) / 10)),
    Math.max(-1, Math.min(1, (selfActiveSupport - oppActiveSupport) / 10)),
    Number(view.self.supportArea.length >= 5),
    Number(view.self.supportArea.length >= 7),
    Math.max(-1, Math.min(1, (oppBreak - selfBreak) / 10)),
    Number(oppBreak >= 7),
    Number(selfBreak >= 7),
    Number(Boolean(view.self.stage?.card.stageAbility) && !view.self.stage?.rested),
    Number(view.self.battleArea.length <= 1 && selfNonExtraCookies === 0),
    Math.min(1, selfNonExtraCookies / 4),
    Math.min(1, selfHandTraps / 4),
    Number(selfHandTraps > 0 && selfActiveSupport >= 1),
    Number(view.self.deckCount <= 5),
    Number(view.opponent.deckCount <= 5),
    Number(view.opponent.discardPile.length >= 10),
    Number(view.self.discardPile.length >= 10),
    Math.min(1, selfAttackReadyCookies / 3),
    Math.min(1, oppFragileCookies / 3),
    Math.min(1, selfFragileCookies / 3),
    Math.max(-1, Math.min(1, (view.self.handCount - view.opponent.handCount) / 8)),
  ]
}

export const evaluateBraversePpoValue = (view: PlayerView, model: MaskedPpoModel): number =>
  evaluateMaskedPpoValue(
    model,
    model.stateFeatureCount === BRAVERSE_VALUE_STATE_FEATURE_COUNT
      ? encodeBraverseValueState(view)
      : encodeBraversePpoState(view),
  )

export interface BraversePpoCheckpoint {
  schemaVersion: 1
  featureVersion: typeof BRAVERSE_PPO_FEATURE_VERSION
  generatedAt: string
  training: {
    games: number
    seedStart: number
    seedEnd: number
    deckChoices: readonly string[]
    trainedPlayerWins: number
    recordedTransitions: number
    rewardVersion?: typeof BRAVERSE_PPO_REWARD_VERSION
    optimizerVersion?: typeof MASKED_PPO_OPTIMIZER_VERSION
    attemptedGames?: number
    skippedNoTransitionGames?: number
    rolloutGamesPerUpdate?: number
  }
  model: MaskedPpoModel
}

const COMMAND_KINDS: readonly PlayerActionCommand['kind'][] = [
  'keep-opening-hand', 'mulligan-opening-hand', 'force-mulligan-opening-hand',
  'draw-mulligan-compensation', 'select-starting-cookie', 'advance-phase',
  'place-support', 'deploy-cookie', 'play-extra-deck-cookie', 'attack',
  'declare-attack', 'activate-skill', 'begin-activate-skill', 'skip-on-play',
  'skip-end-phase-skill', 'play-item', 'begin-play-item', 'play-stage',
  'activate-stage', 'begin-activate-stage', 'resolve-ability-effect',
  'resolve-choose-one', 'replace-cookie', 'skip-replacement', 'refresh-deck',
  'play-trap', 'skip-trap', 'play-blocker', 'play-attack-response',
  'resolve-flip', 'resolve-attack-effect', 'resolve-next-damage', 'resolve-battle',
]
const COLORS = ['red', 'yellow', 'green', 'blue', 'purple', 'black'] as const
const HAND_CARD_TYPES = ['cookie', 'item', 'trap', 'stage'] as const
const ACTION_CARD_TYPES = ['cookie', 'item', 'trap', 'stage', 'extra', 'awakened'] as const
const CARD_KEYWORDS: readonly CardKeyword[] = ['ancient', 'soul-jam', 'dragon', 'arena', 'beast']
const SKILL_TRIGGERS: readonly SkillTrigger[] = [
  'activate', 'on-play', 'passive', 'block', 'opponent-attack', 'departure', 'break-by-arena-effect',
]
const EFFECT_GROUPS: readonly RegExp[] = [
  /damage/,
  /draw|hand/,
  /break/,
  /battle/,
  /attack/,
  /hp|knockout|faint/,
  /support|energy/,
  /rest|disable|prevent|redirect|trash|return|deck/,
]
const ACTION_SEMANTIC_FEATURE_COUNT =
  ACTION_CARD_TYPES.length + CARD_KEYWORDS.length + SKILL_TRIGGERS.length + 6 + EFFECT_GROUPS.length * 4

export const BRAVERSE_PPO_STATE_FEATURE_COUNT = 64
export const BRAVERSE_PPO_ACTION_FEATURE_COUNT = COMMAND_KINDS.length + 19 + ACTION_SEMANTIC_FEATURE_COUNT

const countBreakLevel = (cards: readonly { level: number }[]): number =>
  cards.reduce((sum, card) => sum + card.level, 0)

const battleHp = (view: PlayerView['self']): number =>
  view.battleArea.reduce((sum, cookie) => sum + cookie.hpCount, 0)

const battleAttack = (view: PlayerView['self']): number =>
  view.battleArea.reduce((sum, cookie) => sum + cookie.card.attack, 0)

const restedBattle = (view: PlayerView['self']): number =>
  view.battleArea.filter((cookie) => cookie.rested).length

const supportColorCounts = (view: PlayerView['self']): number[] =>
  COLORS.map((color) => view.supportArea.filter((support) => support.card.energyColor === color).length / 20)

const handCookieStats = (view: PlayerView): number[] => {
  const cookies = view.hand.filter((card) => card.type === 'cookie')
  const average = (value: (cookie: (typeof cookies)[number]) => number): number =>
    cookies.length === 0 ? 0 : cookies.reduce((sum, cookie) => sum + value(cookie), 0) / cookies.length
  return [
    ...[1, 2, 3, 4].map((level) =>
      cookies.filter((cookie) => level === 4 ? cookie.level >= 4 : cookie.level === level).length / 12,
    ),
    average((cookie) => cookie.attack) / 8,
    average((cookie) => cookie.hp) / 10,
    average((cookie) => cookie.attackCost) / 8,
  ]
}

export const encodeBraversePpoState = (view: PlayerView): number[] => [
  view.self.handCount / 12,
  view.self.deckCount / 60,
  (view.self.extraDeckCount ?? 0) / 12,
  view.self.battleArea.length / 5,
  battleHp(view.self) / 40,
  restedBattle(view.self) / 5,
  (view.self.battleArea.length - restedBattle(view.self)) / 5,
  battleAttack(view.self) / 30,
  view.self.supportArea.length / 20,
  view.self.supportArea.filter((support) => !support.rested).length / 20,
  view.self.breakArea.length / 60,
  countBreakLevel(view.self.breakArea) / 100,
  view.self.discardPile.length / 60,
  view.opponent.handCount / 12,
  view.opponent.deckCount / 60,
  (view.opponent.extraDeckCount ?? 0) / 12,
  view.opponent.battleArea.length / 5,
  battleHp(view.opponent) / 40,
  restedBattle(view.opponent) / 5,
  (view.opponent.battleArea.length - restedBattle(view.opponent)) / 5,
  battleAttack(view.opponent) / 30,
  view.opponent.supportArea.length / 20,
  view.opponent.supportArea.filter((support) => !support.rested).length / 20,
  view.opponent.breakArea.length / 60,
  countBreakLevel(view.opponent.breakArea) / 100,
  view.opponent.discardPile.length / 60,
  view.turnNumber / 50,
  Number(view.phase === 'active'),
  Number(view.phase === 'draw'),
  Number(view.phase === 'support'),
  Number(view.phase === 'main'),
  Number(view.phase === 'end'),
  Number(view.supportPlacedThisTurn),
  ...supportColorCounts(view.self),
  ...supportColorCounts(view.opponent),
  Number(Boolean(view.self.stage)),
  Number(Boolean(view.opponent.stage)),
  ...COLORS.map((color) => view.hand.filter((card) => card.energyColor === color).length / 12),
  ...HAND_CARD_TYPES.map((type) => view.hand.filter((card) => card.type === type).length / 12),
  ...handCookieStats(view),
]

type VisibleCard = GameCard | ExtraDeckCard

const visibleCards = (view: PlayerView): VisibleCard[] => [
  ...view.hand,
  ...(view.extraDeck ?? []),
  ...view.self.battleArea.map((cookie) => cookie.card),
  ...view.self.supportArea.map((support) => support.card),
  ...view.self.breakArea,
  ...view.self.discardPile,
  ...(view.self.stage ? [view.self.stage.card] : []),
  ...view.opponent.battleArea.map((cookie) => cookie.card),
  ...view.opponent.supportArea.map((support) => support.card),
  ...view.opponent.breakArea,
  ...view.opponent.discardPile,
  ...(view.opponent.stage ? [view.opponent.stage.card] : []),
]

const cardIdFrom = (command: PlayerActionCommand, keys: readonly string[]): string | undefined => {
  const record = command as unknown as Record<string, unknown>
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string') return value
    if (Array.isArray(value)) {
      const first = value.find((entry): entry is string => typeof entry === 'string')
      if (first) return first
    }
  }
  return undefined
}

const colorFeatures = (card: VisibleCard | undefined): number[] =>
  COLORS.map((color) => Number(card?.energyColor === color))

const effectGroupFeatures = (effects: readonly CardEffect[] | undefined): number[] =>
  EFFECT_GROUPS.map((pattern) => Number(Boolean(effects?.some((effect) => pattern.test(effect.kind)))))

const cardNumber = (card: VisibleCard | undefined, key: string): number | undefined => {
  const value = card ? (card as unknown as Record<string, unknown>)[key] : undefined
  return typeof value === 'number' ? value : undefined
}

const normalizedCardStat = (value: number | undefined, maximum: number): number =>
  Math.max(0, Math.min(1, (value ?? 0) / maximum))

const battleCookieFor = (
  view: PlayerView,
  instanceId: string | undefined,
): PlayerView['self']['battleArea'][number] | undefined =>
  instanceId
    ? [...view.self.battleArea, ...view.opponent.battleArea].find(
        (cookie) => cookie.card.instanceId === instanceId,
      )
    : undefined

export const encodeBraversePpoAction = (
  view: PlayerView,
  command: PlayerActionCommand,
): MaskedPpoAction => {
  const kind = COMMAND_KINDS.indexOf(command.kind)
  const commandRecord = command as unknown as Record<string, unknown>
  const sourceId = cardIdFrom(command, [
    'sourceInstanceId', 'attackerInstanceId', 'cookieInstanceId', 'stageInstanceId',
    'itemInstanceId', 'instanceId',
  ])
  const targetId = cardIdFrom(command, [
    'targetInstanceId', 'defenderInstanceId', 'targetCookieInstanceId', 'targetIds',
  ])
  const visible = visibleCards(view)
  const source = visible.find((card) => card.instanceId === sourceId)
  const target = visible.find((card) => card.instanceId === targetId)
  const sourceBattleCookie = battleCookieFor(view, sourceId)
  const targetBattleCookie = battleCookieFor(view, targetId)
  const sourceSkill = source?.skill
  const sourceCookie = source?.type === 'cookie' ? source : undefined
  const sourceEffects = source && 'effects' in source ? source.effects : undefined
  const arrayCounts = Object.entries(commandRecord).reduce((sum, [key, value]) =>
    sum + (Array.isArray(value) && /(payment|discard|target|cookie|support|card|ids)/i.test(key)
      ? value.length
      : 0), 0)
  const actionNumbers = Object.entries(commandRecord)
    .filter(([key, value]) => typeof value === 'number' && /(amount|count|damage|cost|index|position|number|min|max)/i.test(key))
    .reduce((sum, [, value]) => sum + (typeof value === 'number' ? value : 0), 0)
  const hasOptionalFlag = Object.entries(commandRecord).some(([key, value]) =>
    /optional/i.test(key) && value === true)
  const kindFeatures = COMMAND_KINDS.map((_, index) => Number(index === kind))
  const features = [
    ...kindFeatures,
    normalizedCardStat(cardNumber(source, 'level'), 5),
    normalizedCardStat(cardNumber(source, 'hp'), 10),
    normalizedCardStat(cardNumber(source, 'attack'), 8),
    normalizedCardStat(cardNumber(source, 'attackCost'), 8),
    normalizedCardStat(sourceBattleCookie?.hpCount, 10),
    ...colorFeatures(source),
    normalizedCardStat(cardNumber(target, 'level'), 5),
    normalizedCardStat(cardNumber(target, 'hp'), 10),
    normalizedCardStat(cardNumber(target, 'attack'), 8),
    normalizedCardStat(targetBattleCookie?.hpCount, 10),
    Number(Boolean(targetBattleCookie?.rested)),
    Math.min(1, arrayCounts / 12),
    Math.min(1, actionNumbers / 20),
    Number(hasOptionalFlag),
    ...ACTION_CARD_TYPES.map((type) => Number(source?.type === type)),
    ...CARD_KEYWORDS.map((keyword) => Number(Boolean(source?.keywords?.includes(keyword)))),
    ...SKILL_TRIGGERS.map((trigger) => Number(sourceSkill?.trigger === trigger)),
    Number(Boolean(sourceSkill?.oncePerTurn)),
    Number(Boolean(sourceSkill?.yourTurn)),
    Number(Boolean(sourceSkill?.restSource)),
    Number(Boolean(sourceSkill?.oncePerGame)),
    Number(Boolean(sourceSkill?.fromBreakArea)),
    Number(Boolean(sourceSkill?.onPlayFromBreakArea)),
    ...effectGroupFeatures(sourceEffects),
    ...effectGroupFeatures(sourceSkill?.onPlayEffects),
    ...effectGroupFeatures(sourceSkill?.effects),
    ...effectGroupFeatures(sourceCookie?.attackEffects),
  ]
  const key = JSON.stringify(command)
  return { key, features }
}

export interface BraversePpoDecision {
  command: PlayerActionCommand
  transition: MaskedPpoTransition
}

export interface BraversePpoInferenceGuard {
  preferredCommand: PlayerActionCommand
  minimumAlternativeProbabilityRatio: number
}

export const chooseBraversePpoCommand = (
  state: GameState,
  playerId: PlayerId,
  commands: readonly PlayerActionCommand[],
  model: MaskedPpoModel,
  seed: number,
  recordTrace: boolean,
  inferenceGuard?: BraversePpoInferenceGuard,
): BraversePpoDecision | null => {
  if (commands.length === 0) return null
  const view = createPlayerView(state, playerId)
  const stateFeatures = encodeBraversePpoState(view)
  const actions = commands.map((command) => encodeBraversePpoAction(view, command))
  const legalMask = commands.map(() => true)
  const decisionSeed = seed ^ (state.turnNumber * 73_856_093) ^
    ((state.commandLog?.length ?? 0) * 19_349_663) ^ (playerId === 'player-one' ? 83_492_791 : 23_878_211)
  const choice = chooseMaskedPpoAction(
    model,
    stateFeatures,
    actions,
    legalMask,
    createIsmctsRandom(decisionSeed),
    !recordTrace,
  )
  if (!choice.action) return null
  const selectedCommand = commands.find((candidate) => JSON.stringify(candidate) === choice.action!.key)
  if (!selectedCommand) return null
  const preferredKey = inferenceGuard ? JSON.stringify(inferenceGuard.preferredCommand) : undefined
  const preferredIndex = !recordTrace && preferredKey
    ? actions.findIndex((action) => action.key === preferredKey)
    : -1
  const preferredProbability = preferredIndex >= 0 ? choice.probabilities[preferredIndex] ?? 0 : 0
  const selectedProbability = choice.probabilities[choice.actionIndex] ?? 0
  const guardedCommand = preferredIndex >= 0 &&
      selectedCommand !== commands[preferredIndex] &&
      selectedProbability < preferredProbability * (inferenceGuard?.minimumAlternativeProbabilityRatio ?? 1)
    ? commands[preferredIndex]
    : undefined
  const command = guardedCommand ?? selectedCommand
  return {
    command,
    transition: recordTrace
      ? {
          stateFeatures,
          actions,
          legalMask,
          selectedActionKey: choice.action.key,
          reward: 0,
          done: false,
          oldLogProbability: choice.logProbability,
          oldValue: choice.value,
        }
      : {
          stateFeatures: [],
          actions: [],
          legalMask: [],
          selectedActionKey: choice.action.key,
          reward: 0,
          done: false,
          oldLogProbability: choice.logProbability,
          oldValue: choice.value,
        },
  }
}

export const validateBraversePpoModel = (model: MaskedPpoModel): void => {
  if (model.stateFeatureCount !== BRAVERSE_PPO_STATE_FEATURE_COUNT ||
      model.actionFeatureCount !== BRAVERSE_PPO_ACTION_FEATURE_COUNT) {
    throw new Error(
      `PPO checkpoint feature mismatch: expected ${BRAVERSE_PPO_STATE_FEATURE_COUNT}/${BRAVERSE_PPO_ACTION_FEATURE_COUNT}, ` +
      `received ${model.stateFeatureCount}/${model.actionFeatureCount}.`,
    )
  }
  const policyInputSize = model.stateFeatureCount + model.actionFeatureCount
  const lengthsMatch = Number.isInteger(model.hiddenSize) && model.hiddenSize > 0 &&
    model.policyInputWeights.length === model.hiddenSize * policyInputSize &&
    model.policyHiddenBias.length === model.hiddenSize &&
    model.policyOutputWeights.length === model.hiddenSize &&
    model.valueInputWeights.length === model.hiddenSize * model.stateFeatureCount &&
    model.valueHiddenBias.length === model.hiddenSize &&
    model.valueOutputWeights.length === model.hiddenSize
  const finiteParameters = [
    ...model.policyInputWeights,
    ...model.policyHiddenBias,
    ...model.policyOutputWeights,
    model.policyOutputBias,
    ...model.valueInputWeights,
    ...model.valueHiddenBias,
    ...model.valueOutputWeights,
    model.valueOutputBias,
  ].every(Number.isFinite)
  if (!lengthsMatch || !finiteParameters || !Number.isInteger(model.updates) || model.updates < 0) {
    throw new Error('PPO checkpoint has malformed or non-finite network parameters.')
  }
}
