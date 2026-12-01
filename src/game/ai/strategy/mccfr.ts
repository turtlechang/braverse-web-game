import { createIsmctsRandom, type IsmctsModel } from './ismcts'

export type ExternalSamplingMccfrModel<State, Action, Observation, Player extends string> =
  Omit<IsmctsModel<State, Action, Observation, Player>, 'rolloutAction'>

declare const MCCFR_STORE_PLAYER: unique symbol

/** Opaque regret memory. Create one store per player and per match. */
export interface MccfrRegretStore<Player extends string> {
  readonly [MCCFR_STORE_PLAYER]: (player: Player) => Player
}

export interface MccfrOptions<Player extends string = string> {
  iterations: number
  maxPlies: number
  maxNodesPerTraversal: number
  seed: number
  timeBudgetMs?: number
  deadlineMs?: number
  now?: () => number
  regretStore?: MccfrRegretStore<Player>
  maxStoredInformationSets?: number
}

export interface MccfrPolicyAction {
  actionKey: string
  averageProbability: number
  regretSum: number
  visits: number
}

export interface MccfrPolicyEntry<Player extends string> {
  player: Player
  informationSetKey: string
  actions: readonly MccfrPolicyAction[]
  visits: number
}

export interface MccfrResult<Player extends string> {
  iterationsCompleted: number
  informationSetCount: number
  traversals: number
  stoppedByTimeBudget: boolean
  policy: readonly MccfrPolicyEntry<Player>[]
}

const DEFAULT_MAX_STORED_INFORMATION_SETS = 25_000

interface RegretAction {
  regretSum: number
  strategySum: number
  visits: number
}

interface InformationSet<Player extends string> {
  player: Player
  key: string
  visits: number
  actions: Map<string, RegretAction>
}

interface StrategySnapshot {
  actionKeys: readonly string[]
  probabilities: readonly number[]
}

const regretStoreData = new WeakMap<object, unknown>()

export const createMccfrRegretStore = <Player extends string>(): MccfrRegretStore<Player> => {
  const store = Object.freeze({}) as unknown as MccfrRegretStore<Player>
  regretStoreData.set(store, new Map<string, InformationSet<Player>>())
  return store
}

const DEFAULT_OPTIONS: MccfrOptions = {
  iterations: 10_000,
  maxPlies: 64,
  maxNodesPerTraversal: 20_000,
  seed: 1,
  maxStoredInformationSets: DEFAULT_MAX_STORED_INFORMATION_SETS,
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

const regretMatching = (
  node: InformationSet<string>,
  actionKeys: readonly string[],
): number[] => {
  const positiveRegret = actionKeys.map((key) => Math.max(0, node.actions.get(key)?.regretSum ?? 0))
  const total = positiveRegret.reduce((sum, value) => sum + value, 0)
  return total > 0
    ? positiveRegret.map((value) => value / total)
    : actionKeys.map(() => 1 / actionKeys.length)
}

const averageStrategy = (
  node: InformationSet<string>,
  actionKeys: readonly string[],
): number[] => {
  const accumulated = actionKeys.map((key) => Math.max(0, node.actions.get(key)?.strategySum ?? 0))
  const total = accumulated.reduce((sum, value) => sum + value, 0)
  return total > 0
    ? accumulated.map((value) => value / total)
    : regretMatching(node, actionKeys)
}

const sampleIndex = (probabilities: readonly number[], random: () => number): number => {
  const choice = random()
  let cumulative = 0
  for (let index = 0; index < probabilities.length; index += 1) {
    cumulative += probabilities[index]!
    if (choice <= cumulative || index === probabilities.length - 1) return index
  }
  return Math.max(0, probabilities.length - 1)
}

/**
 * External-sampling MCCFR for two-player zero-sum games. Chance is sampled
 * through `sampleDeterminization`; actor decisions are keyed by that actor's
 * observation and actions are always taken from its observation-derived mask.
 */
export const trainExternalSamplingMccfr = <State, Action, Observation, Player extends string>(
  rootObservation: Observation,
  rootPlayer: Player,
  model: ExternalSamplingMccfrModel<State, Action, Observation, Player>,
  options: Partial<MccfrOptions<Player>> = {},
): MccfrResult<Player> => {
  const config = { ...DEFAULT_OPTIONS, ...options }
  const now = config.now ?? Date.now
  const startedAt = now()
  const deadline = config.deadlineMs ?? (
    config.timeBudgetMs === undefined ? Number.POSITIVE_INFINITY : startedAt + config.timeBudgetMs
  )
  const random = createIsmctsRandom(config.seed)
  const informationSets = config.regretStore
    ? regretStoreData.get(config.regretStore) as Map<string, InformationSet<Player>> | undefined
    : new Map<string, InformationSet<Player>>()
  if (!informationSets) throw new Error('MCCFR regret store must come from createMccfrRegretStore().')
  const maxStoredInformationSets = config.maxStoredInformationSets ?? DEFAULT_MAX_STORED_INFORMATION_SETS
  if (!Number.isInteger(maxStoredInformationSets) || maxStoredInformationSets < 1) {
    throw new RangeError('MCCFR maxStoredInformationSets must be a positive integer.')
  }
  const visitedInformationSets = new Set<string>()
  let traversals = 0
  let iterationsCompleted = 0
  let stoppedByTimeBudget = false

  const getInformationSet = (player: Player, key: string, actionKeys: readonly string[]) => {
    const compositeKey = `${player}|${key}`
    let node = informationSets.get(compositeKey)
    if (!node) {
      if (config.regretStore) {
        while (informationSets.size >= maxStoredInformationSets) {
          const oldestKey = informationSets.keys().next().value
          if (oldestKey === undefined) break
          informationSets.delete(oldestKey)
        }
      }
      node = { player, key, visits: 0, actions: new Map() }
      informationSets.set(compositeKey, node)
    } else {
      // Keep frequently revisited information sets when the per-match store is full.
      informationSets.delete(compositeKey)
      informationSets.set(compositeKey, node)
    }
    visitedInformationSets.add(compositeKey)
    for (const actionKey of actionKeys) {
      if (!node.actions.has(actionKey)) {
        node.actions.set(actionKey, { regretSum: 0, strategySum: 0, visits: 0 })
      }
    }
    return node
  }

  const traverse = (
    state: State,
    traverser: Player,
    ownReach: number,
    depth: number,
    nodeCount: { value: number },
    strategySnapshots: Map<string, StrategySnapshot>,
  ): number => {
    if (model.isTerminal(state) || depth >= config.maxPlies ||
        nodeCount.value >= config.maxNodesPerTraversal) {
      return model.evaluateRoot(model.observe(state, rootPlayer), rootPlayer)
    }
    nodeCount.value += 1
    const actor = model.currentPlayer(state)
    const observation = model.observe(state, actor)
    const actions = uniqueActions(model.legalActions(observation, actor), model.actionKey)
    if (actions.length === 0) return model.evaluateRoot(model.observe(state, rootPlayer), rootPlayer)

    const actionKeys = actions.map(model.actionKey)
    const key = model.informationSetKey(observation, actor)
    const compositeKey = `${actor}|${key}`
    const node = getInformationSet(actor, key, actionKeys)
    node.visits += 1
    for (const actionKey of actionKeys) node.actions.get(actionKey)!.visits += 1

    let snapshot = strategySnapshots.get(compositeKey)
    if (!snapshot || snapshot.actionKeys.length !== actionKeys.length ||
        snapshot.actionKeys.some((actionKey, index) => actionKey !== actionKeys[index])) {
      snapshot = { actionKeys, probabilities: regretMatching(node, actionKeys) }
      strategySnapshots.set(compositeKey, snapshot)
    }
    const probabilities = snapshot.probabilities

    if (actor !== traverser) {
      const selectedIndex = sampleIndex(probabilities, random)
      const nextState = model.applyAction(state, actions[selectedIndex]!)
      return traverse(nextState, traverser, ownReach, depth + 1, nodeCount, strategySnapshots)
    }

    const actionValues = actions.map((action, index) => {
      node.actions.get(actionKeys[index]!)!.strategySum += ownReach * probabilities[index]!
      return traverse(
        model.applyAction(state, action),
        traverser,
        ownReach * probabilities[index]!,
        depth + 1,
        nodeCount,
        strategySnapshots,
      )
    })
    const expectedRootValue = actionValues.reduce(
      (sum, value, index) => sum + probabilities[index]! * value,
      0,
    )
    const actorSign = actor === rootPlayer ? 1 : -1
    const expectedActorValue = actorSign * expectedRootValue
    actionValues.forEach((value, index) => {
      node.actions.get(actionKeys[index]!)!.regretSum += actorSign * value - expectedActorValue
    })
    return expectedRootValue
  }

  const traversers = [rootPlayer, model.opponentOf(rootPlayer)] as const
  for (let iteration = 0; iteration < config.iterations; iteration += 1) {
    if (now() >= deadline) {
      stoppedByTimeBudget = true
      break
    }
    for (const traverser of traversers) {
      const state = model.sampleDeterminization(rootObservation, random)
      traverse(state, traverser, 1, 0, { value: 0 }, new Map())
      traversals += 1
    }
    iterationsCompleted += 1
    // Keep paired traversals intact: stopping mid-tree would treat unevaluated
    // actions as ordinary leaf values and bias both regrets and average strategy.
    if (now() >= deadline) {
      stoppedByTimeBudget = true
      break
    }
  }

  const policy = [...visitedInformationSets].flatMap((compositeKey) => {
    const node = informationSets.get(compositeKey)
    if (!node) return []
    const actionKeys = [...node.actions.keys()]
    const probabilities = averageStrategy(node, actionKeys)
    return [{
      player: node.player,
      informationSetKey: node.key,
      visits: node.visits,
      actions: actionKeys.map((actionKey, index) => ({
        actionKey,
        averageProbability: probabilities[index]!,
        regretSum: node.actions.get(actionKey)!.regretSum,
        visits: node.actions.get(actionKey)!.visits,
      })),
    }]
  })

  return {
    iterationsCompleted,
    informationSetCount: visitedInformationSets.size,
    traversals,
    stoppedByTimeBudget,
    policy,
  }
}
