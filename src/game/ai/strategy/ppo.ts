import { createIsmctsRandom } from './ismcts'

export const MASKED_PPO_OPTIMIZER_VERSION = 'single-output-bias-gradient-v1' as const

export interface MaskedPpoAction {
  key: string
  features: readonly number[]
}

export interface MaskedPpoModel {
  stateFeatureCount: number
  actionFeatureCount: number
  hiddenSize: number
  policyInputWeights: number[]
  policyHiddenBias: number[]
  policyOutputWeights: number[]
  policyOutputBias: number
  valueInputWeights: number[]
  valueHiddenBias: number[]
  valueOutputWeights: number[]
  valueOutputBias: number
  updates: number
}

export interface MaskedPpoTransition {
  stateFeatures: readonly number[]
  actions: readonly MaskedPpoAction[]
  legalMask: readonly boolean[]
  selectedActionKey: string
  reward: number
  done: boolean
  oldLogProbability: number
  oldValue: number
}

export interface MaskedPpoTrainOptions {
  epochs: number
  learningRate: number
  clipRange: number
  valueCoefficient: number
  entropyCoefficient: number
  maxGradientNorm: number
  gamma: number
  gaeLambda: number
  bootstrapValue: number
}

export interface MaskedPpoChoice {
  action: MaskedPpoAction | null
  actionIndex: number
  probabilities: readonly number[]
  logProbability: number
  value: number
}

export interface MaskedPpoTrainResult {
  model: MaskedPpoModel
  transitions: number
  epochs: number
  policyLoss: number
  valueLoss: number
  entropy: number
}

interface PolicyForward {
  actionIndex: number
  hidden: number[]
  logit: number
}

interface AdvantageBatch {
  advantages: number[]
  returns: number[]
}

const DEFAULT_TRAIN_OPTIONS: MaskedPpoTrainOptions = {
  epochs: 4,
  learningRate: 0.001,
  clipRange: 0.2,
  valueCoefficient: 0.5,
  entropyCoefficient: 0.01,
  maxGradientNorm: 1,
  gamma: 0.99,
  gaeLambda: 0.95,
  bootstrapValue: 0,
}

const assertFeatures = (features: readonly number[], expected: number, label: string): void => {
  if (features.length !== expected || features.some((value) => !Number.isFinite(value))) {
    throw new Error(`${label} must contain ${expected} finite features.`)
  }
}

const initializeWeights = (count: number, limit: number, random: () => number): number[] =>
  Array.from({ length: count }, () => (random() * 2 - 1) * limit)

export const createMaskedPpoModel = (
  stateFeatureCount: number,
  actionFeatureCount: number,
  hiddenSize = 32,
  seed = 1,
): MaskedPpoModel => {
  if (![stateFeatureCount, actionFeatureCount, hiddenSize].every((value) => Number.isInteger(value) && value > 0)) {
    throw new Error('PPO feature counts and hidden size must be positive integers.')
  }
  const random = createIsmctsRandom(seed)
  const policyInputSize = stateFeatureCount + actionFeatureCount
  const policyLimit = Math.sqrt(6 / (policyInputSize + hiddenSize))
  const valueLimit = Math.sqrt(6 / (stateFeatureCount + hiddenSize))
  const outputLimit = Math.sqrt(6 / (hiddenSize + 1))
  return {
    stateFeatureCount,
    actionFeatureCount,
    hiddenSize,
    policyInputWeights: initializeWeights(hiddenSize * policyInputSize, policyLimit, random),
    policyHiddenBias: Array.from({ length: hiddenSize }, () => 0),
    policyOutputWeights: initializeWeights(hiddenSize, outputLimit, random),
    policyOutputBias: (random() * 2 - 1) * outputLimit,
    valueInputWeights: initializeWeights(hiddenSize * stateFeatureCount, valueLimit, random),
    valueHiddenBias: Array.from({ length: hiddenSize }, () => 0),
    valueOutputWeights: initializeWeights(hiddenSize, outputLimit, random),
    valueOutputBias: 0,
    updates: 0,
  }
}

const copyModel = (model: MaskedPpoModel): MaskedPpoModel => ({
  ...model,
  policyInputWeights: [...model.policyInputWeights],
  policyHiddenBias: [...model.policyHiddenBias],
  policyOutputWeights: [...model.policyOutputWeights],
  valueInputWeights: [...model.valueInputWeights],
  valueHiddenBias: [...model.valueHiddenBias],
  valueOutputWeights: [...model.valueOutputWeights],
})

const policyForward = (
  model: MaskedPpoModel,
  stateFeatures: readonly number[],
  actions: readonly MaskedPpoAction[],
  legalMask: readonly boolean[],
): { forwards: PolicyForward[]; probabilities: number[] } => {
  assertFeatures(stateFeatures, model.stateFeatureCount, 'State features')
  if (actions.length !== legalMask.length) throw new Error('PPO action list and legal mask lengths must match.')
  const legalIndices: number[] = []
  const seen = new Set<string>()
  actions.forEach((action, index) => {
    assertFeatures(action.features, model.actionFeatureCount, 'Action features')
    if (seen.has(action.key)) throw new Error(`Duplicate PPO action key: ${action.key}`)
    seen.add(action.key)
    if (legalMask[index]) legalIndices.push(index)
  })

  const probabilities = Array.from({ length: actions.length }, () => 0)
  if (legalIndices.length === 0) return { forwards: [], probabilities }
  const policyInputSize = model.stateFeatureCount + model.actionFeatureCount
  const forwards = legalIndices.map((actionIndex) => {
    const input = [...stateFeatures, ...actions[actionIndex]!.features]
    const hidden = Array.from({ length: model.hiddenSize }, (_, hiddenIndex) => {
      let activation = model.policyHiddenBias[hiddenIndex]!
      const offset = hiddenIndex * policyInputSize
      for (let inputIndex = 0; inputIndex < policyInputSize; inputIndex += 1) {
        activation += model.policyInputWeights[offset + inputIndex]! * input[inputIndex]!
      }
      return Math.tanh(activation)
    })
    const logit = hidden.reduce(
      (sum, value, index) => sum + value * model.policyOutputWeights[index]!,
      model.policyOutputBias,
    )
    return { actionIndex, hidden, logit }
  })
  const maxLogit = Math.max(...forwards.map((forward) => forward.logit))
  const expLogits = forwards.map((forward) => Math.exp(forward.logit - maxLogit))
  const denominator = expLogits.reduce((sum, value) => sum + value, 0)
  forwards.forEach((forward, index) => {
    probabilities[forward.actionIndex] = expLogits[index]! / denominator
  })
  return { forwards, probabilities }
}

const predictValue = (model: MaskedPpoModel, stateFeatures: readonly number[]): number => {
  assertFeatures(stateFeatures, model.stateFeatureCount, 'State features')
  const hidden = Array.from({ length: model.hiddenSize }, (_, hiddenIndex) => {
    let activation = model.valueHiddenBias[hiddenIndex]!
    const offset = hiddenIndex * model.stateFeatureCount
    for (let inputIndex = 0; inputIndex < model.stateFeatureCount; inputIndex += 1) {
      activation += model.valueInputWeights[offset + inputIndex]! * stateFeatures[inputIndex]!
    }
    return Math.tanh(activation)
  })
  return hidden.reduce(
    (sum, value, index) => sum + value * model.valueOutputWeights[index]!,
    model.valueOutputBias,
  )
}

export const evaluateMaskedPpoValue = (
  model: MaskedPpoModel,
  stateFeatures: readonly number[],
): number => predictValue(model, stateFeatures)

export const chooseMaskedPpoAction = (
  model: MaskedPpoModel,
  stateFeatures: readonly number[],
  actions: readonly MaskedPpoAction[],
  legalMask: readonly boolean[],
  random: () => number = createIsmctsRandom(1),
  deterministic = false,
): MaskedPpoChoice => {
  const { probabilities } = policyForward(model, stateFeatures, actions, legalMask)
  const legalIndices = legalMask.flatMap((isLegal, index) => isLegal ? [index] : [])
  if (legalIndices.length === 0) {
    return {
      action: null,
      actionIndex: -1,
      probabilities,
      logProbability: Number.NEGATIVE_INFINITY,
      value: predictValue(model, stateFeatures),
    }
  }
  let selectedIndex = legalIndices[0]!
  if (deterministic) {
    for (const index of legalIndices.slice(1)) {
      if (probabilities[index]! > probabilities[selectedIndex]!) selectedIndex = index
    }
  } else {
    let choice = random()
    selectedIndex = legalIndices[legalIndices.length - 1]!
    for (const index of legalIndices) {
      choice -= probabilities[index]!
      if (choice <= 0) {
        selectedIndex = index
        break
      }
    }
  }
  return {
    action: actions[selectedIndex]!,
    actionIndex: selectedIndex,
    probabilities,
    logProbability: Math.log(Math.max(Number.MIN_VALUE, probabilities[selectedIndex]!)),
    value: predictValue(model, stateFeatures),
  }
}

const calculateAdvantages = (
  transitions: readonly MaskedPpoTransition[],
  gamma: number,
  gaeLambda: number,
  bootstrapValue: number,
): AdvantageBatch => {
  const advantages = Array.from({ length: transitions.length }, () => 0)
  const returns = Array.from({ length: transitions.length }, () => 0)
  let nextValue = bootstrapValue
  let accumulatedAdvantage = 0
  for (let index = transitions.length - 1; index >= 0; index -= 1) {
    const transition = transitions[index]!
    const continuation = transition.done ? 0 : 1
    const delta = transition.reward + gamma * continuation * nextValue - transition.oldValue
    accumulatedAdvantage = delta + gamma * gaeLambda * continuation * accumulatedAdvantage
    advantages[index] = accumulatedAdvantage
    returns[index] = accumulatedAdvantage + transition.oldValue
    nextValue = transition.oldValue
  }
  return { advantages, returns }
}

interface Gradients {
  policyInputWeights: number[]
  policyHiddenBias: number[]
  policyOutputWeights: number[]
  policyOutputBias: number
  valueInputWeights: number[]
  valueHiddenBias: number[]
  valueOutputWeights: number[]
  valueOutputBias: number
}

const emptyGradients = (model: MaskedPpoModel): Gradients => ({
  policyInputWeights: Array.from({ length: model.policyInputWeights.length }, () => 0),
  policyHiddenBias: Array.from({ length: model.policyHiddenBias.length }, () => 0),
  policyOutputWeights: Array.from({ length: model.policyOutputWeights.length }, () => 0),
  policyOutputBias: 0,
  valueInputWeights: Array.from({ length: model.valueInputWeights.length }, () => 0),
  valueHiddenBias: Array.from({ length: model.valueHiddenBias.length }, () => 0),
  valueOutputWeights: Array.from({ length: model.valueOutputWeights.length }, () => 0),
  valueOutputBias: 0,
})

const accumulatePolicyGradient = (
  model: MaskedPpoModel,
  gradients: Gradients,
  stateFeatures: readonly number[],
  actions: readonly MaskedPpoAction[],
  forwards: readonly PolicyForward[],
  logitGradients: readonly number[],
): void => {
  const policyInputSize = model.stateFeatureCount + model.actionFeatureCount
  for (let actionIndex = 0; actionIndex < forwards.length; actionIndex += 1) {
    const forward = forwards[actionIndex]!
    const logitGradient = logitGradients[actionIndex]!
    const input = [...stateFeatures, ...actions[forward.actionIndex]!.features]
    gradients.policyOutputBias += logitGradient
    const hiddenGradients = forward.hidden.map((value, hiddenIndex) => {
      gradients.policyOutputWeights[hiddenIndex]! += logitGradient * value
      return logitGradient * model.policyOutputWeights[hiddenIndex]! * (1 - value * value)
    })
    for (let hiddenIndex = 0; hiddenIndex < model.hiddenSize; hiddenIndex += 1) {
      const hiddenGradient = hiddenGradients[hiddenIndex]!
      const offset = hiddenIndex * policyInputSize
      gradients.policyHiddenBias[hiddenIndex]! += hiddenGradient
      for (let inputIndex = 0; inputIndex < policyInputSize; inputIndex += 1) {
        gradients.policyInputWeights[offset + inputIndex]! += hiddenGradient * input[inputIndex]!
      }
    }
  }
}

const accumulateValueGradient = (
  model: MaskedPpoModel,
  gradients: Gradients,
  stateFeatures: readonly number[],
  outputGradient: number,
): void => {
  const hidden = Array.from({ length: model.hiddenSize }, (_, hiddenIndex) => {
    let activation = model.valueHiddenBias[hiddenIndex]!
    const offset = hiddenIndex * model.stateFeatureCount
    for (let inputIndex = 0; inputIndex < model.stateFeatureCount; inputIndex += 1) {
      activation += model.valueInputWeights[offset + inputIndex]! * stateFeatures[inputIndex]!
    }
    return Math.tanh(activation)
  })
  gradients.valueOutputBias += outputGradient
  const hiddenGradients = hidden.map((value, hiddenIndex) => {
    gradients.valueOutputWeights[hiddenIndex]! += outputGradient * value
    return outputGradient * model.valueOutputWeights[hiddenIndex]! * (1 - value * value)
  })
  for (let hiddenIndex = 0; hiddenIndex < model.hiddenSize; hiddenIndex += 1) {
    const hiddenGradient = hiddenGradients[hiddenIndex]!
    const offset = hiddenIndex * model.stateFeatureCount
    gradients.valueHiddenBias[hiddenIndex]! += hiddenGradient
    for (let inputIndex = 0; inputIndex < model.stateFeatureCount; inputIndex += 1) {
      gradients.valueInputWeights[offset + inputIndex]! += hiddenGradient * stateFeatures[inputIndex]!
    }
  }
}

const clipGradients = (gradients: Gradients, maximumNorm: number, divisor: number): Gradients => {
  const arrays = [
    gradients.policyInputWeights,
    gradients.policyHiddenBias,
    gradients.policyOutputWeights,
    gradients.valueInputWeights,
    gradients.valueHiddenBias,
    gradients.valueOutputWeights,
  ]
  let squaredNorm = gradients.policyOutputBias ** 2 + gradients.valueOutputBias ** 2
  for (const array of arrays) {
    for (const value of array) squaredNorm += value ** 2
  }
  const norm = Math.sqrt(squaredNorm) / Math.max(1, divisor)
  const scale = norm > maximumNorm ? maximumNorm / norm : 1
  for (const array of arrays) {
    for (let index = 0; index < array.length; index += 1) array[index] = array[index]! * scale / Math.max(1, divisor)
  }
  gradients.policyOutputBias = gradients.policyOutputBias * scale / Math.max(1, divisor)
  gradients.valueOutputBias = gradients.valueOutputBias * scale / Math.max(1, divisor)
  return gradients
}

const applyGradients = (model: MaskedPpoModel, gradients: Gradients, learningRate: number): void => {
  const pairs: Array<[number[], number[]]> = [
    [model.policyInputWeights, gradients.policyInputWeights],
    [model.policyHiddenBias, gradients.policyHiddenBias],
    [model.policyOutputWeights, gradients.policyOutputWeights],
    [model.valueInputWeights, gradients.valueInputWeights],
    [model.valueHiddenBias, gradients.valueHiddenBias],
    [model.valueOutputWeights, gradients.valueOutputWeights],
  ]
  for (const [parameters, gradient] of pairs) {
    for (let index = 0; index < parameters.length; index += 1) {
      parameters[index] = parameters[index]! - learningRate * gradient[index]!
    }
  }
  model.policyOutputBias -= learningRate * gradients.policyOutputBias
  model.valueOutputBias -= learningRate * gradients.valueOutputBias
}

export const trainMaskedPpo = (
  sourceModel: MaskedPpoModel,
  transitions: readonly MaskedPpoTransition[],
  options: Partial<MaskedPpoTrainOptions> = {},
): MaskedPpoTrainResult => {
  const config = { ...DEFAULT_TRAIN_OPTIONS, ...options }
  if (transitions.length === 0) {
    return { model: copyModel(sourceModel), transitions: 0, epochs: 0, policyLoss: 0, valueLoss: 0, entropy: 0 }
  }
  const prepared = transitions.map((transition) => {
    const legalSelected = transition.actions.findIndex((action, index) =>
      action.key === transition.selectedActionKey && transition.legalMask[index])
    if (legalSelected < 0) throw new Error(`PPO selected action is masked or absent: ${transition.selectedActionKey}`)
    if (!Number.isFinite(transition.reward) || !Number.isFinite(transition.oldLogProbability) ||
        !Number.isFinite(transition.oldValue)) throw new Error('PPO transition contains a non-finite scalar.')
    return { transition, selectedIndex: legalSelected }
  })
  const { advantages, returns } = calculateAdvantages(
    transitions,
    config.gamma,
    config.gaeLambda,
    config.bootstrapValue,
  )
  const advantageMean = advantages.reduce((sum, value) => sum + value, 0) / advantages.length
  const advantageVariance = advantages.reduce((sum, value) => sum + (value - advantageMean) ** 2, 0) / advantages.length
  const advantageScale = Math.sqrt(advantageVariance + 1e-8)
  const normalizedAdvantages = advantages.map((value) => (value - advantageMean) / advantageScale)
  const model = copyModel(sourceModel)
  let policyLoss = 0
  let valueLoss = 0
  let entropy = 0

  for (let epoch = 0; epoch < config.epochs; epoch += 1) {
    const gradients = emptyGradients(model)
    for (let index = 0; index < prepared.length; index += 1) {
      const { transition, selectedIndex } = prepared[index]!
      const { forwards, probabilities } = policyForward(
        model,
        transition.stateFeatures,
        transition.actions,
        transition.legalMask,
      )
      const selectedLegalOffset = forwards.findIndex((forward) => forward.actionIndex === selectedIndex)
      const probability = Math.max(Number.MIN_VALUE, probabilities[selectedIndex]!)
      const logProbability = Math.log(probability)
      const ratio = Math.exp(Math.max(-20, Math.min(20, logProbability - transition.oldLogProbability)))
      const advantage = normalizedAdvantages[index]!
      const clippedRatio = Math.max(1 - config.clipRange, Math.min(1 + config.clipRange, ratio))
      const rawObjective = ratio * advantage
      const clippedObjective = clippedRatio * advantage
      policyLoss += -Math.min(rawObjective, clippedObjective)
      const policyGradient = (advantage >= 0 && ratio > 1 + config.clipRange) ||
        (advantage < 0 && ratio < 1 - config.clipRange)
        ? 0
        : -ratio * advantage
      const sampleEntropy = forwards.reduce((sum, forward) => {
        const actionProbability = probabilities[forward.actionIndex]!
        return actionProbability > 0 ? sum - actionProbability * Math.log(actionProbability) : sum
      }, 0)
      entropy += sampleEntropy
      const logitGradients = forwards.map((forward) => {
        const actionProbability = probabilities[forward.actionIndex]!
        const selected = forward.actionIndex === selectedIndex ? 1 : 0
        const entropyGradient = actionProbability > 0
          ? config.entropyCoefficient * actionProbability * (Math.log(actionProbability) + sampleEntropy)
          : 0
        return policyGradient * (selected - actionProbability) + entropyGradient
      })
      if (selectedLegalOffset < 0) throw new Error('PPO selected action is missing from its legal policy distribution.')
      accumulatePolicyGradient(
        model,
        gradients,
        transition.stateFeatures,
        transition.actions,
        forwards,
        logitGradients,
      )

      const value = predictValue(model, transition.stateFeatures)
      const clippedValue = transition.oldValue + Math.max(
        -config.clipRange,
        Math.min(config.clipRange, value - transition.oldValue),
      )
      const unclippedValueError = value - returns[index]!
      const clippedValueError = clippedValue - returns[index]!
      const rawValueLoss = unclippedValueError ** 2
      const clippedValueLoss = clippedValueError ** 2
      valueLoss += 0.5 * Math.max(rawValueLoss, clippedValueLoss)
      const valueGradient = clippedValueLoss > rawValueLoss
        ? 0
        : config.valueCoefficient * unclippedValueError
      accumulateValueGradient(model, gradients, transition.stateFeatures, valueGradient)
    }
    applyGradients(
      model,
      clipGradients(gradients, config.maxGradientNorm, prepared.length),
      config.learningRate,
    )
    model.updates += 1
  }

  const divisor = prepared.length * config.epochs
  return {
    model,
    transitions: prepared.length,
    epochs: config.epochs,
    policyLoss: policyLoss / divisor,
    valueLoss: valueLoss / divisor,
    entropy: entropy / divisor,
  }
}
