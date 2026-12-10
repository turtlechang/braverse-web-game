import { describe, expect, it } from 'vitest'
import { createDemoGame } from '../../demo'
import { getLegalTurnCommands } from '../../legal-actions'
import { createPlayerView } from '../../player-view'
import { takeAiStep } from '../../ai'
import {
  BRAVERSE_PPO_ACTION_FEATURE_COUNT,
  BRAVERSE_PPO_FEATURE_VERSION,
  BRAVERSE_PPO_STATE_FEATURE_COUNT,
  BRAVERSE_VALUE_STATE_FEATURE_COUNT,
  chooseBraversePpoCommand,
  encodeBraversePpoAction,
  encodeBraversePpoState,
  encodeBraverseValueState,
  evaluateBraversePpoValue,
  validateBraversePpoModel,
} from './ppo-braverse'
import { createBraverseSearchModel, createBraverseSearchObservation } from './braverse-search'
import { createMaskedPpoModel } from './ppo'

describe('Braverse PPO observation adapter', () => {
  it('encodes only PlayerView features and keeps the legal command mask intact', () => {
    const state = createDemoGame(812)
    const playerId = state.activePlayerId
    state.phase = 'support'
    const view = createPlayerView(state, playerId)
    const commands = getLegalTurnCommands(state, playerId)
    const model = createMaskedPpoModel(
      BRAVERSE_PPO_STATE_FEATURE_COUNT,
      BRAVERSE_PPO_ACTION_FEATURE_COUNT,
      8,
      10,
    )
    const result = chooseBraversePpoCommand(state, playerId, commands, model, 812, true)

    expect(BRAVERSE_PPO_FEATURE_VERSION).toBe('braverse-root-refinement-v3')
    expect(encodeBraversePpoState(view)).toHaveLength(BRAVERSE_PPO_STATE_FEATURE_COUNT)
    expect(commands.every((command) => ['place-support', 'advance-phase'].includes(command.kind))).toBe(true)
    expect(result?.command).toBeDefined()
    expect(commands.some((command) => JSON.stringify(command) === JSON.stringify(result?.command))).toBe(true)
    expect(result?.transition.actions.every((action) =>
      action.features.length === BRAVERSE_PPO_ACTION_FEATURE_COUNT && action.features.every(Number.isFinite),
    )).toBe(true)
    validateBraversePpoModel(model)
  })

  it('does not change encoded state when opponent hidden hand, deck, or HP identities change', () => {
    const state = createDemoGame(813)
    const observerId = state.activePlayerId
    const opponentId = observerId === 'player-one' ? 'player-two' : 'player-one'
    const before = encodeBraversePpoState(createPlayerView(state, observerId))
    const changed = structuredClone(state)
    const hiddenCard = changed.players[opponentId].hand[0]
    if (!hiddenCard) throw new Error('Expected the demo opponent to have an opening hand.')
    hiddenCard.id = 'private-test-card'
    hiddenCard.name = 'private test card'
    const hiddenDeckCard = changed.players[opponentId].deck[0]
    if (!hiddenDeckCard) throw new Error('Expected a non-empty demo opponent deck.')
    hiddenDeckCard.id = 'private-test-deck-card'
    const hiddenHpCard = changed.players[opponentId].battleArea[0]?.hpCards[0]
    if (!hiddenHpCard) throw new Error('Expected the demo opponent to have a starting Cookie HP card.')
    hiddenHpCard.id = 'private-test-hp-card'

    expect(encodeBraversePpoState(createPlayerView(changed, observerId))).toEqual(before)
  })

  it('encodes the player-visible hand composition for support decisions', () => {
    const state = createDemoGame(813)
    const view = createPlayerView(state, state.activePlayerId)
    const reducedHandView = { ...view, hand: view.hand.slice(1) }

    expect(encodeBraversePpoState(view)).not.toEqual(encodeBraversePpoState(reducedHandView))
  })

  it('encodes action features from the command and visible cards only', () => {
    const state = createDemoGame(814)
    const playerId = state.activePlayerId
    const view = createPlayerView(state, playerId)
    const command = getLegalTurnCommands(state, playerId)[0]
    if (!command) throw new Error('Expected an opening legal command.')

    const { features } = encodeBraversePpoAction(view, command)
    expect(features).toHaveLength(BRAVERSE_PPO_ACTION_FEATURE_COUNT)
    expect(features.every(Number.isFinite)).toBe(true)
  })

  it('retains the original strategy memory when PPO keeps the same support command', () => {
    const state = { ...createDemoGame(815), phase: 'support' as const }
    const playerId = state.activePlayerId
    const model = createMaskedPpoModel(BRAVERSE_PPO_STATE_FEATURE_COUNT, BRAVERSE_PPO_ACTION_FEATURE_COUNT, 8, 11)
    model.policyOutputWeights.fill(0)
    const options = { level: 5 as const, seed: 815, searchNow: () => 0 }
    const baseline = takeAiStep(state, playerId, options)
    const preferred = baseline.state.commandLog?.at(-1)?.payload
    expect(preferred?.kind).toBe('place-support')
    expect(baseline.reason?.strategyMemory?.activeIntent).toBeDefined()
    const guarded = takeAiStep(state, playerId, { ...options, ppoModel: model })
    expect(guarded.state).toEqual(baseline.state)
    expect(guarded.reason?.strategyMemory).toEqual(baseline.reason?.strategyMemory)

    const commands = getLegalTurnCommands(state, playerId).filter(command => command.kind === 'place-support')
    const matchingSeed = Array.from({ length: 16 }, (_, index) => (index + 1) * 104_729).find(seed =>
      chooseBraversePpoCommand(state, playerId, commands, model, seed, true)?.transition.selectedActionKey ===
        JSON.stringify(preferred),
    )
    expect(matchingSeed).toBeDefined()
    const sampled = takeAiStep(state, playerId, { ...options, seed: matchingSeed, ppoModel: model, recordPpoTrace: true })
    expect(sampled.state).toEqual(baseline.state)
    expect(sampled.reason?.strategyMemory).toEqual(baseline.reason?.strategyMemory)
    expect(sampled.reason?.ppoTrace?.selectedActionKey).toBe(JSON.stringify(preferred))
  })

  it('uses the optional PPO policy only for legal support-phase commands and records a training sample', () => {
    const state = createDemoGame(815)
    const playerId = state.activePlayerId
    state.phase = 'support'
    const commands = getLegalTurnCommands(state, playerId)
    const model = createMaskedPpoModel(
      BRAVERSE_PPO_STATE_FEATURE_COUNT,
      BRAVERSE_PPO_ACTION_FEATURE_COUNT,
      8,
      11,
    )
    const decision = takeAiStep(state, playerId, {
      level: 5,
      seed: 815,
      ppoModel: model,
      recordPpoTrace: true,
    })

    expect(commands.map((command) => command.kind)).toEqual(
      expect.arrayContaining(['advance-phase']),
    )
    expect(['place-support', 'advance-phase']).toContain(decision.reason?.chosenCommandKind)
    expect(decision.reason?.ppoTrace?.selectedActionKey).toBeDefined()
    expect(decision.state).not.toBe(state)

    const baseline = takeAiStep(state, playerId, { level: 5, seed: 815 })
    const protectedDecision = takeAiStep(state, playerId, {
      level: 5,
      seed: 815,
      ppoModel: model,
      recordPpoTrace: true,
      ppoPreserveOpeningSupport: true,
    })
    expect(protectedDecision.state).toEqual(baseline.state)
    expect(protectedDecision.reason?.ppoTrace).toBeUndefined()

    const laterSupport = takeAiStep({ ...state, turnNumber: 3 }, playerId, {
      level: 5,
      seed: 815,
      ppoModel: model,
      recordPpoTrace: true,
      ppoPreserveOpeningSupport: true,
    })
    expect(laterSupport.reason?.ppoTrace?.selectedActionKey).toBeDefined()
  })

  it('evaluates public PlayerView state values and blends trained Value Net into ISMCTS leaf evaluation', () => {
    const state = createDemoGame(815, { player: 'bs7-blue-arena', ai: 'bs7-blue-arena' })
    state.phase = 'support'
    const playerId = state.activePlayerId
    const view = createPlayerView(state, playerId)
    const model = createMaskedPpoModel(
      BRAVERSE_PPO_STATE_FEATURE_COUNT,
      BRAVERSE_PPO_ACTION_FEATURE_COUNT,
      8,
      21,
    )
    const trainedModel = { ...model, updates: 1, valueOutputBias: 1.5 }
    expect(Number.isFinite(evaluateBraversePpoValue(view, trainedModel))).toBe(true)

    const observation = createBraverseSearchObservation(state, playerId)!
    const heuristicOnly = createBraverseSearchModel(observation)
    const withValueNet = createBraverseSearchModel(observation, undefined, false, false, trainedModel)
    expect(withValueNet.evaluateRoot(observation, playerId)).toBeGreaterThan(
      heuristicOnly.evaluateRoot(observation, playerId),
    )

    const valueOnlyStep = takeAiStep(state, playerId, {
      level: 5,
      seed: 815,
      valueModel: trainedModel,
      recordPpoTrace: true,
    })
    expect(valueOnlyStep.reason?.ppoTrace).toBeUndefined()

    const valueFeatures = encodeBraverseValueState(view)
    expect(valueFeatures).toHaveLength(BRAVERSE_VALUE_STATE_FEATURE_COUNT)
    const richModel = {
      ...createMaskedPpoModel(
        BRAVERSE_VALUE_STATE_FEATURE_COUNT,
        BRAVERSE_PPO_ACTION_FEATURE_COUNT,
        8,
        29,
      ),
      updates: 1,
    }
    expect(Number.isFinite(evaluateBraversePpoValue(view, richModel))).toBe(true)
  })
})
