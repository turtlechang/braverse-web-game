/**
 * Information-set Monte Carlo tree search.
 *
 * The simulator is intentionally constructed from the root observation. It
 * never receives the authoritative root state, so a determinization adapter
 * cannot accidentally seed samples from hidden cards in that state.
 */
export interface IsmctsModel<State, Action, Observation, Player extends string> {
  currentPlayer: (state: State) => Player
  opponentOf: (player: Player) => Player
  observe: (state: State, player: Player) => Observation
  informationSetKey: (observation: Observation, player: Player) => string
  /** Legal actions are derived from the acting player's observation. */
  legalActions: (observation: Observation, player: Player) => readonly Action[]
  actionKey: (action: Action) => string
  applyAction: (state: State, action: Action) => State
  isTerminal: (state: State) => boolean
  /** Samples a world using only this observation and the supplied RNG. */
  sampleDeterminization: (rootObservation: Observation, random: () => number) => State
  /** Zero-sum utility from the root player's observation, bounded to [-1, 1]. */
  evaluateRoot: (rootObservation: Observation, rootPlayer: Player) => number
  /** Optional observation-only rollout policy; defaults to a uniform legal action. */
  rolloutAction?: (
    observation: Observation,
    player: Player,
    legalActions: readonly Action[],
    random: () => number,
  ) => Action
  /** Optional normalized action prior in the acting player's perspective [-1, 1]. */
  actionPrior?: (observation: Observation, player: Player, action: Action) => number
}

export interface IsmctsOptions {
  iterations: number
  maxPlies: number
  exploration: number
  seed: number
  timeBudgetMs?: number
  deadlineMs?: number
  now?: () => number
  /** Optional root-only action widening for low-budget searches. */
  progressiveWidening?: IsmctsProgressiveWideningOptions
}

export interface IsmctsProgressiveWideningOptions {
  /** Minimum number of root actions exposed once the root is visited. */
  minActions?: number
  /** Positive growth multiplier in max(minActions, ceil(factor * (visits + 1)^exponent)). */
  factor?: number
  /** Positive exponent no greater than one, keeping widening sublinear. */
  exponent?: number
}

export interface IsmctsActionStat<Action> {
  action: Action
  actionKey: string
  visits: number
  meanRootValue: number
}

export interface IsmctsResult<Action> {
  action: Action | null
  actionStats: readonly IsmctsActionStat<Action>[]
  completedIterations: number
  informationSetNodes: number
  meanPlies: number
  stoppedByTimeBudget: boolean
}

interface ActionEdge {
  visits: number
  rootValueSum: number
}

interface InformationSetNode {
  visits: number
  edges: Map<string, ActionEdge>
}

interface PathEntry {
  node: InformationSetNode
  edge: ActionEdge
}

const DEFAULT_OPTIONS: IsmctsOptions = {
  iterations: 800,
  maxPlies: 48,
  exploration: Math.SQRT2,
  seed: 1,
}

const DEFAULT_PROGRESSIVE_WIDENING: Required<IsmctsProgressiveWideningOptions> = {
  minActions: 2,
  factor: 1.5,
  exponent: 0.5,
}

const normalizeProgressiveWidening = (
  options: IsmctsProgressiveWideningOptions,
): Required<IsmctsProgressiveWideningOptions> => {
  const normalized = {
    minActions: options.minActions ?? DEFAULT_PROGRESSIVE_WIDENING.minActions,
    factor: options.factor ?? DEFAULT_PROGRESSIVE_WIDENING.factor,
    exponent: options.exponent ?? DEFAULT_PROGRESSIVE_WIDENING.exponent,
  }
  if (!Number.isInteger(normalized.minActions) || normalized.minActions < 1) {
    throw new RangeError('ISMCTS progressive widening minActions must be a positive integer.')
  }
  if (!Number.isFinite(normalized.factor) || normalized.factor <= 0) {
    throw new RangeError('ISMCTS progressive widening factor must be finite and positive.')
  }
  if (!Number.isFinite(normalized.exponent) || normalized.exponent <= 0 || normalized.exponent > 1) {
    throw new RangeError('ISMCTS progressive widening exponent must be in the interval (0, 1].')
  }
  return normalized
}

export const createIsmctsRandom = (seed: number): (() => number) => {
  let state = (seed | 0) || 0x6d2b79f5
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 0x1_0000_0000
  }
}

const clampUtility = (value: number): number => {
  if (!Number.isFinite(value)) return 0
  return Math.max(-1, Math.min(1, value))
}

const uniqueActions = <Action>(
  actions: readonly Action[],
  actionKey: (action: Action) => string,
): Action[] => {
  const seen = new Set<string>()
  return actions.filter((action) => {
    const key = actionKey(action)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const chooseUniformly = <Value>(values: readonly Value[], random: () => number): Value =>
  values[Math.min(values.length - 1, Math.floor(random() * values.length))]!

const chooseLegalRolloutAction = <State, Action, Observation, Player extends string>(
  model: IsmctsModel<State, Action, Observation, Player>,
  observation: Observation,
  actor: Player,
  actions: readonly Action[],
  random: () => number,
): Action => {
  const action = model.rolloutAction
    ? model.rolloutAction(observation, actor, actions, random)
    : chooseUniformly(actions, random)
  const actionId = model.actionKey(action)
  if (!actions.some((candidate) => model.actionKey(candidate) === actionId)) {
    throw new Error('ISMCTS rollout policy returned an action outside the legal action mask.')
  }
  return action
}

/** Compare two legal first moves on the same sampled world and rollout seed. */
export const compareIsmctsRootActions = <State, Action, Observation, Player extends string>(
  rootObservation: Observation,
  rootPlayer: Player,
  model: IsmctsModel<State, Action, Observation, Player>,
  actions: { baseline: Action; challenger: Action },
  options: { seed: number; maxPairs: number; maxPlies: number; deadlineMs: number; now: () => number },
) => {
  const legalRootKeys = new Set(model.legalActions(rootObservation, rootPlayer).map(model.actionKey))
  const baselineKey = model.actionKey(actions.baseline)
  const challengerKey = model.actionKey(actions.challenger)
  if (baselineKey === challengerKey || !legalRootKeys.has(baselineKey) || !legalRootKeys.has(challengerKey)) {
    throw new Error('ISMCTS root comparison requires two distinct legal root actions.')
  }

  const expired = () => options.now() >= options.deadlineMs
  const sampleRandom = createIsmctsRandom(options.seed)
  const evaluateMove = (world: State, action: Action, seed: number): number | undefined => {
    if (expired()) return undefined
    const random = createIsmctsRandom(seed)
    let state = model.applyAction(world, action)
    for (let plies = 1; plies < options.maxPlies && !model.isTerminal(state); plies += 1) {
      if (expired()) return undefined
      const actor = model.currentPlayer(state)
      const observation = model.observe(state, actor)
      const legalActions = uniqueActions(model.legalActions(observation, actor), model.actionKey)
      if (legalActions.length === 0) break
      const nextAction = chooseLegalRolloutAction(model, observation, actor, legalActions, random)
      state = model.applyAction(state, nextAction)
    }
    if (expired()) return undefined
    const value = clampUtility(model.evaluateRoot(model.observe(state, rootPlayer), rootPlayer))
    return expired() ? undefined : value
  }

  let completedPairs = 0
  let positivePairs = 0
  let advantageSum = 0
  for (; completedPairs < options.maxPairs && !expired(); completedPairs += 1) {
    const world = model.sampleDeterminization(rootObservation, sampleRandom)
    const rolloutSeed = Math.floor(sampleRandom() * 0x1_0000_0000)
    const baselineValue = evaluateMove(world, actions.baseline, rolloutSeed)
    if (baselineValue === undefined) break
    const challengerValue = evaluateMove(world, actions.challenger, rolloutSeed)
    if (challengerValue === undefined) break
    const advantage = challengerValue - baselineValue
    advantageSum += advantage
    positivePairs += Number(advantage > 0)
  }
  return {
    completedPairs,
    positivePairs,
    meanAdvantage: completedPairs === 0 ? 0 : advantageSum / completedPairs,
    stoppedByTimeBudget: completedPairs < options.maxPairs && expired(),
  }
}

const selectUcbAction = <Action, Player extends string>(
  node: InformationSetNode,
  legalActions: readonly Action[],
  actionKey: (action: Action) => string,
  actor: Player,
  rootPlayer: Player,
  opponentOf: (player: Player) => Player,
  exploration: number,
  random: () => number,
  actionPrior?: (action: Action) => number,
): Action => {
  const unvisited = legalActions.filter((action) => node.edges.get(actionKey(action))?.visits === 0)
  if (unvisited.length > 0) {
    if (!actionPrior) return chooseUniformly(unvisited, random)
    const priors = unvisited.map((action) => {
      try {
        const value = actionPrior(action)
        return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0
      } catch {
        return 0
      }
    })
    const maxPrior = Math.max(...priors)
    const weights = priors.map((prior) => Math.exp((prior - maxPrior) / 0.35))
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
    let choice = random() * totalWeight
    for (let index = 0; index < unvisited.length; index += 1) {
      choice -= weights[index]!
      if (choice < 0) return unvisited[index]!
    }
    return unvisited[unvisited.length - 1]!
  }

  let best = legalActions[0] as Action
  let bestScore = Number.NEGATIVE_INFINITY
  for (const action of legalActions) {
    const edge = node.edges.get(actionKey(action))
    if (!edge || edge.visits === 0) continue
    const meanRootValue = edge.rootValueSum / edge.visits
    const actorSign = actor === rootPlayer ? 1 : actor === opponentOf(rootPlayer) ? -1 : 0
    const exploitation = actorSign * meanRootValue
    const explorationTerm = exploration * Math.sqrt(Math.log(Math.max(1, node.visits)) / edge.visits)
    const prior = (() => {
      try {
        return actionPrior?.(action) ?? 0
      } catch {
        return 0
      }
    })()
    const progressiveBias = Number.isFinite(prior)
      ? Math.max(-1, Math.min(1, prior)) * 0.25 / (edge.visits + 1)
      : 0
    const score = exploitation + explorationTerm + progressiveBias
    if (score > bestScore || (score === bestScore && random() < 0.5)) {
      best = action
      bestScore = score
    }
  }
  return best
}

const addInformationSetActions = <Action>(
  node: InformationSetNode,
  actions: readonly Action[],
  actionKey: (action: Action) => string,
): void => {
  for (const action of actions) {
    const key = actionKey(action)
    if (!node.edges.has(key)) node.edges.set(key, { visits: 0, rootValueSum: 0 })
  }
}

const orderRootActionsByPrior = <Action>(
  actions: readonly Action[],
  actionKey: (action: Action) => string,
  actionPrior: (action: Action) => number,
): Action[] => actions
  .map((action, index) => {
    let prior = 0
    try {
      const value = actionPrior(action)
      prior = Number.isFinite(value) ? value : 0
    } catch {
      // A malformed prior should not make an otherwise legal root action unavailable.
    }
    return { action, index, prior, key: actionKey(action) }
  })
  .sort((left, right) =>
    right.prior - left.prior ||
    (left.key < right.key ? -1 : left.key > right.key ? 1 : 0) ||
    left.index - right.index,
  )
  .map(({ action }) => action)

const rootActionLimit = (
  rootVisits: number,
  actionCount: number,
  widening: Required<IsmctsProgressiveWideningOptions>,
): number => Math.min(
  actionCount,
  Math.max(
    widening.minActions,
    Math.ceil(widening.factor * Math.pow(rootVisits + 1, widening.exponent)),
  ),
)

export const searchIsmcts = <State, Action, Observation, Player extends string>(
  rootObservation: Observation,
  rootPlayer: Player,
  model: IsmctsModel<State, Action, Observation, Player>,
  options: Partial<IsmctsOptions> = {},
): IsmctsResult<Action> => {
  const config = { ...DEFAULT_OPTIONS, ...options }
  const progressiveWidening = config.progressiveWidening === undefined
    ? undefined
    : normalizeProgressiveWidening(config.progressiveWidening)
  const now = config.now ?? Date.now
  const startedAt = now()
  const deadline = config.deadlineMs ?? (
    config.timeBudgetMs === undefined ? Number.POSITIVE_INFINITY : startedAt + config.timeBudgetMs
  )
  const random = createIsmctsRandom(config.seed)
  const rootActions = uniqueActions(model.legalActions(rootObservation, rootPlayer), model.actionKey)
  if (rootActions.length === 0) {
    return {
      action: null,
      actionStats: [],
      completedIterations: 0,
      informationSetNodes: 0,
      meanPlies: 0,
      stoppedByTimeBudget: false,
    }
  }

  const nodes = new Map<string, InformationSetNode>()
  const rootNodeKey = `${rootPlayer}|${model.informationSetKey(rootObservation, rootPlayer)}`
  const rootNode: InformationSetNode = { visits: 0, edges: new Map() }
  addInformationSetActions(rootNode, rootActions, model.actionKey)
  nodes.set(rootNodeKey, rootNode)
  const rootActionOrder = progressiveWidening && model.actionPrior
    ? orderRootActionsByPrior(
        rootActions,
        model.actionKey,
        (action) => model.actionPrior!(rootObservation, rootPlayer, action),
      )
    : rootActions

  let completedIterations = 0
  let pliesTotal = 0
  let stoppedByTimeBudget = false

  for (let iteration = 0; iteration < config.iterations; iteration += 1) {
    if (now() >= deadline) {
      stoppedByTimeBudget = true
      break
    }
    let state = model.sampleDeterminization(rootObservation, random)
    const path: PathEntry[] = []
    let plies = 0
    let expanded = false

    while (plies < config.maxPlies && !model.isTerminal(state)) {
      if (now() >= deadline) {
        stoppedByTimeBudget = true
        break
      }
      const actor = model.currentPlayer(state)
      const observation = model.observe(state, actor)
      const actions = uniqueActions(model.legalActions(observation, actor), model.actionKey)
      if (actions.length === 0) break

      const nodeKey = `${actor}|${model.informationSetKey(observation, actor)}`
      let node = nodes.get(nodeKey)
      if (!node) {
        node = { visits: 0, edges: new Map() }
        nodes.set(nodeKey, node)
      }
      const selectableActions = (() => {
        if (node !== rootNode || !progressiveWidening) return actions
        const currentActionKeys = new Set(actions.map(model.actionKey))
        const orderedCurrentRootActions = rootActionOrder.filter((action) =>
          currentActionKeys.has(model.actionKey(action)),
        )
        const availableRootActions = orderedCurrentRootActions.length > 0
          ? orderedCurrentRootActions
          : actions
        return availableRootActions.slice(
          0,
          rootActionLimit(node.visits, availableRootActions.length, progressiveWidening),
        )
      })()
      addInformationSetActions(node, actions, model.actionKey)
      const action = selectUcbAction(
        node,
        selectableActions,
        model.actionKey,
        actor,
        rootPlayer,
        model.opponentOf,
        config.exploration,
        random,
        model.actionPrior
          ? (candidate) => model.actionPrior!(observation, actor, candidate)
          : undefined,
      )
      const key = model.actionKey(action)
      const edge = node.edges.get(key)!
      const isNewEdge = edge.visits === 0
      path.push({ node, edge })
      state = model.applyAction(state, action)
      plies += 1

      if (isNewEdge) {
        expanded = true
        break
      }
    }

    if (stoppedByTimeBudget) break

    if (expanded) {
      while (plies < config.maxPlies && !model.isTerminal(state)) {
        if (now() >= deadline) {
          stoppedByTimeBudget = true
          break
        }
        const actor = model.currentPlayer(state)
        const observation = model.observe(state, actor)
        const actions = uniqueActions(model.legalActions(observation, actor), model.actionKey)
        if (actions.length === 0) break
        const action = chooseLegalRolloutAction(model, observation, actor, actions, random)
        state = model.applyAction(state, action)
        plies += 1
      }
    }

    const rootLeafObservation = model.observe(state, rootPlayer)
    const rootValue = clampUtility(model.evaluateRoot(rootLeafObservation, rootPlayer))
    for (const { node, edge } of path) {
      node.visits += 1
      edge.visits += 1
      edge.rootValueSum += rootValue
    }
    completedIterations += 1
    pliesTotal += plies
  }

  const rootStats = rootActions.map((action) => {
    const key = model.actionKey(action)
    const edge = rootNode.edges.get(key)!
    return {
      action,
      actionKey: key,
      visits: edge.visits,
      meanRootValue: edge.visits > 0 ? edge.rootValueSum / edge.visits : 0,
    }
  })
  const actionStats = [...rootStats].sort((left, right) =>
    right.visits - left.visits || right.meanRootValue - left.meanRootValue,
  )
  const rootRecommendation = [...rootStats]
    .filter((stat) => stat.visits > 0)
    .sort((left, right) => {
      const adjustedValue = (stat: IsmctsActionStat<Action>): number => {
        const prior = (() => {
          try {
            return model.actionPrior?.(rootObservation, rootPlayer, stat.action) ?? 0
          } catch {
            return 0
          }
        })()
        return stat.meanRootValue +
          (Number.isFinite(prior) ? Math.max(-1, Math.min(1, prior)) * 0.5 : 0)
      }
      return adjustedValue(right) - adjustedValue(left) ||
        right.visits - left.visits ||
        right.meanRootValue - left.meanRootValue
    })[0]

  return {
    action: rootRecommendation?.action ?? rootActions[0] ?? null,
    actionStats,
    completedIterations,
    informationSetNodes: nodes.size,
    meanPlies: completedIterations > 0 ? pliesTotal / completedIterations : 0,
    stoppedByTimeBudget,
  }
}
