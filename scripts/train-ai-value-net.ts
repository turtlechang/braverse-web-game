import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import {
  ALL_AI_TRAINING_DECK_CHOICES,
  createDemoGame,
  takeAiStep,
  type AiLevel,
  type BuiltInDeckChoice,
  type PlayerId,
} from '../src/game/index'
import { getActingPlayerId } from '../src/game/controller'
import { createPlayerView } from '../src/game/player-view'
import { AI_STRATEGY_VERSION } from '../src/game/ai/strategy/version'
import type { AiStrategyMemory } from '../src/game/ai/strategy/session'
import { evaluatePlayerView } from '../src/game/ai/strategy/state-evaluation'
import {
  BRAVERSE_PPO_ACTION_FEATURE_COUNT,
  BRAVERSE_PPO_REWARD_VERSION,
  BRAVERSE_VALUE_STATE_FEATURE_COUNT,
  encodeBraverseValueState,
  type BraversePpoCheckpoint,
} from '../src/game/ai/strategy/ppo-braverse'
import {
  createMaskedPpoModel,
  evaluateMaskedPpoValue,
  MASKED_PPO_OPTIMIZER_VERSION,
  type MaskedPpoModel,
} from '../src/game/ai/strategy/ppo'

interface ValueSample {
  features: number[]
  target: number
}

const argumentValue = (name: string): string | undefined => {
  const prefix = `--${name}=`
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length)
}

const positiveIntArg = (name: string, fallback: number): number => {
  const value = Number(argumentValue(name) ?? fallback)
  if (!Number.isInteger(value) || value <= 0) throw new Error(`--${name} must be a positive integer`)
  return value
}

const trainValueMlp = (
  initialModel: MaskedPpoModel,
  samples: readonly ValueSample[],
  epochs: number,
  learningRate: number,
  seed: number,
): { model: MaskedPpoModel; trainMse: number; valMse: number } => {
  const model: MaskedPpoModel = {
    ...initialModel,
    valueInputWeights: [...initialModel.valueInputWeights],
    valueHiddenBias: [...initialModel.valueHiddenBias],
    valueOutputWeights: [...initialModel.valueOutputWeights],
  }
  const splitIndex = Math.max(1, Math.floor(samples.length * 0.9))
  const trainSamples = samples.slice(0, splitIndex)
  const valSamples = samples.slice(splitIndex)
  const indices = Array.from({ length: trainSamples.length }, (_, i) => i)
  let rng = seed >>> 0 || 1
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return rng / 0x100000000
  }

  const stateSize = model.stateFeatureCount
  const hiddenSize = model.hiddenSize
  const hidden = new Float64Array(hiddenSize)
  const weightDecay = 1e-4

  for (let epoch = 0; epoch < epochs; epoch += 1) {
    for (let i = indices.length - 1; i > 0; i -= 1) {
      const j = Math.floor(nextRand() * (i + 1))
      const tmp = indices[i]!
      indices[i] = indices[j]!
      indices[j] = tmp
    }
    const lr = learningRate * (1 - epoch / (epochs * 1.2))
    for (const idx of indices) {
      const sample = trainSamples[idx]!
      const features = sample.features
      let pred = model.valueOutputBias
      for (let h = 0; h < hiddenSize; h += 1) {
        let act = model.valueHiddenBias[h]!
        const offset = h * stateSize
        for (let k = 0; k < stateSize; k += 1) {
          act += model.valueInputWeights[offset + k]! * features[k]!
        }
        const th = Math.tanh(act)
        hidden[h] = th
        pred += th * model.valueOutputWeights[h]!
      }
      const err = pred - sample.target
      const gradOut = Math.max(-1, Math.min(1, 2 * err))
      model.valueOutputBias -= lr * gradOut
      for (let h = 0; h < hiddenSize; h += 1) {
        const wOut = model.valueOutputWeights[h]!
        const th = hidden[h]!
        model.valueOutputWeights[h] = wOut - lr * (gradOut * th + weightDecay * wOut)
        const gradAct = gradOut * wOut * (1 - th * th)
        model.valueHiddenBias[h] -= lr * gradAct
        const offset = h * stateSize
        for (let k = 0; k < stateSize; k += 1) {
          const wIn = model.valueInputWeights[offset + k]!
          model.valueInputWeights[offset + k] = wIn - lr * (gradAct * features[k]! + weightDecay * wIn)
        }
      }
    }
    model.updates += 1
  }

  const computeMse = (subset: readonly ValueSample[]) => {
    if (subset.length === 0) return 0
    let sumSq = 0
    for (const s of subset) {
      const pred = evaluateMaskedPpoValue(model, s.features)
      sumSq += (pred - s.target) ** 2
    }
    return sumSq / subset.length
  }

  return {
    model,
    trainMse: computeMse(trainSamples),
    valMse: computeMse(valSamples),
  }
}

const MATCHUP_PAIRS: readonly (readonly [AiLevel, AiLevel])[] = [
  [4, 4],
  [5, 4],
  [4, 5],
  [4, 3],
  [3, 4],
]

const main = async (): Promise<void> => {
  const games = positiveIntArg('games', 2000)
  const iterations = positiveIntArg('iterations', 1)
  const seedStart = positiveIntArg('seed-start', 202612000)
  const hiddenSize = positiveIntArg('hidden-size', 64)
  const epochs = positiveIntArg('epochs', 24)
  const targetMode = argumentValue('target-mode') ?? 'residual'
  const colorFilter = argumentValue('color')
  const output = resolve(argumentValue('output') ?? 'output/value-net-v4-2000.json')

  const allDecks: readonly BuiltInDeckChoice[] = ALL_AI_TRAINING_DECK_CHOICES
  const colorDecks: readonly BuiltInDeckChoice[] = colorFilter
    ? allDecks.filter((deck) =>
        colorFilter === 'green'
          ? deck.includes('green') || deck === 'bs2-bean'
          : deck.includes(colorFilter),
      )
    : allDecks
  if (colorDecks.length === 0) throw new Error(`No decks matched --color=${colorFilter}`)
  const deckSet = new Set<string>()
  let model = createMaskedPpoModel(
    BRAVERSE_VALUE_STATE_FEATURE_COUNT,
    BRAVERSE_PPO_ACTION_FEATURE_COUNT,
    hiddenSize,
    seedStart,
  )
  let totalFinishedGames = 0
  let totalSamples = 0
  let trainMse = 0
  let valMse = 0

  for (let iter = 0; iter < iterations; iter += 1) {
    const samples: ValueSample[] = []
    let finishedGames = 0
    const activeValueModel = iter === 0 ? null : model

    for (let i = 0; i < games; i += 1) {
      const seed = seedStart + iter * games + i
      const primaryDeck = colorDecks[i % colorDecks.length]!
      const oppDeck = allDecks[(i + 1 + Math.floor(i / colorDecks.length)) % allDecks.length]!
      const leftIsPrimary = i % 2 === 0
      const leftDeck = leftIsPrimary ? primaryDeck : oppDeck
      const rightDeck = leftIsPrimary ? oppDeck : primaryDeck
      deckSet.add(leftDeck)
      deckSet.add(rightDeck)
      const [p1Level, p2Level] = MATCHUP_PAIRS[i % MATCHUP_PAIRS.length]!

      let state = createDemoGame(seed, { player: leftDeck, ai: rightDeck })
      const memories: Partial<Record<PlayerId, AiStrategyMemory>> = {}
      const episodeStates: Array<{
        playerId: PlayerId
        turnNumber: number
        heuristicValue: number
        features: number[]
      }> = []

      for (let step = 0; step < 500 && state.status === 'playing'; step += 1) {
        const actor = getActingPlayerId(state)
        const isPrimaryActor = !colorFilter || (leftIsPrimary ? actor === 'player-one' : actor === 'player-two')
        const isFreeTurn =
          !state.pendingRefresh &&
          !state.pendingReplacement &&
          !state.pendingOnPlay &&
          !state.pendingBattle &&
          state.activePlayerId === actor &&
          (state.phase === 'support' || state.phase === 'main')
        if (isFreeTurn && isPrimaryActor) {
          const view = createPlayerView(state, actor)
          episodeStates.push({
            playerId: actor,
            turnNumber: state.turnNumber,
            heuristicValue: Math.tanh(evaluatePlayerView(view) / 500),
            features: encodeBraverseValueState(view),
          })
        }
        const decision = takeAiStep(state, actor, {
          level: actor === 'player-one' ? p1Level : p2Level,
          seed,
          memory: memories[actor],
          valueModel: activeValueModel,
          searchNow: () => 0,
        })
        if (decision.reason?.strategyMemory) {
          memories[actor] = decision.reason.strategyMemory
        }
        if (decision.action === 'error' || decision.state === state) break
        state = decision.state
      }

      if (state.status === 'finished' && state.result?.winnerId) {
        finishedGames += 1
        const winnerId = state.result.winnerId
        const finalTurn = Math.max(1, state.turnNumber)
        for (const entry of episodeStates) {
          const sign = entry.playerId === winnerId ? 1 : -1
          const discount = 0.985 ** Math.max(0, finalTurn - entry.turnNumber)
          const outcome = sign * discount
          const target = targetMode === 'residual'
            ? outcome - entry.heuristicValue
            : targetMode === 'pure'
              ? outcome
              : 0.75 * outcome + 0.25 * entry.heuristicValue
          samples.push({ features: entry.features, target })
        }
      }
      if ((i + 1) % 200 === 0) {
        process.stderr.write(`Iter ${iter + 1}/${iterations} Self-play ${i + 1}/${games} (samples=${samples.length})\n`)
      }
    }

    const trained = trainValueMlp(model, samples, epochs, iter === 0 ? 0.005 : 0.0025, seedStart + iter * 997)
    model = trained.model
    trainMse = trained.trainMse
    valMse = trained.valMse
    totalFinishedGames += finishedGames
    totalSamples += samples.length
  }

  const checkpoint: Omit<BraversePpoCheckpoint, 'featureVersion'> & {
    featureVersion: string
    baselineStrategyVersion: string
    valueTraining: {
      finishedGames: number
      totalSamples: number
      epochs: number
      hiddenSize: number
      trainMse: number
      valMse: number
    }
  } = {
    schemaVersion: 1,
    featureVersion: 'braverse-value-v4',
    generatedAt: new Date().toISOString(),
    training: {
      games: totalFinishedGames,
      seedStart,
      seedEnd: seedStart + games * iterations - 1,
      deckChoices: [...deckSet],
      trainedPlayerWins: totalFinishedGames,
      recordedTransitions: totalSamples,
      rewardVersion: BRAVERSE_PPO_REWARD_VERSION,
      optimizerVersion: MASKED_PPO_OPTIMIZER_VERSION,
    },
    model,
    baselineStrategyVersion: AI_STRATEGY_VERSION,
    valueTraining: {
      finishedGames: totalFinishedGames,
      totalSamples,
      epochs,
      hiddenSize,
      trainMse,
      valMse,
    },
  }

  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, `${JSON.stringify(checkpoint, null, 2)}\n`, 'utf8')
  process.stdout.write(`${JSON.stringify({ output, ...checkpoint.valueTraining }, null, 2)}\n`)
}

void main()
