import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyGameCommand, type GameCommand } from '../../commands'
import { COMMUNITY_DECK_PRESETS } from '../../community-deck-recipes'
import { createDemoGame } from '../../demo'
import { getLegalTurnCommands } from '../../legal-actions'
import { createPlayerView } from '../../player-view'
import { createCustomDeckMatch, type SwissRosterDeck } from '../../tournament'
import type { GameState, PlayerId } from '../../types'
import {
  chooseBraverseSearchCommand,
  createBraverseSearchModel,
  createBraverseSearchObservation,
} from './braverse-search'
import { createIsmctsRandom } from './ismcts'
import { applyKnowledgeEvent, createKnowledgeStateFromPlayerView } from './knowledge-state'

const advanceToMain = (initial: GameState, playerId: PlayerId): GameState => {
  let state = initial
  for (let step = 0; step < 4 && state.phase !== 'main'; step += 1) {
    const command = getLegalTurnCommands(state, playerId).find((candidate) => candidate.kind === 'advance-phase')
    if (!command) throw new Error(`No advance-phase command in ${state.phase}.`)
    state = applyGameCommand(state, command)
  }
  if (state.phase !== 'main') throw new Error('Fixture did not reach the main phase.')
  return state
}

const withDifferentOpponentHiddenCards = (state: GameState, opponentId: PlayerId = 'player-two'): GameState => {
  const opponent = state.players[opponentId]
  if (opponent.hand.length === 0 || opponent.deck.length < 2) throw new Error('Fixture needs hidden hand and deck cards.')
  const hand = [...opponent.hand]
  const deck = [...opponent.deck]
  ;[hand[0], deck[0]] = [deck[0]!, hand[0]!]

  const battleArea = opponent.battleArea.map((cookie) => ({ ...cookie, hpCards: [...cookie.hpCards] }))
  const cookieWithHiddenHp = battleArea.find((cookie) =>
    cookie.hpCards.some((card) => !cookie.faceUpHpCardInstanceIds?.includes(card.instanceId)),
  )
  if (!cookieWithHiddenHp) throw new Error('Fixture needs at least one face-down HP card.')
  const hpIndex = cookieWithHiddenHp.hpCards.findIndex((card) =>
    !cookieWithHiddenHp.faceUpHpCardInstanceIds?.includes(card.instanceId),
  )
  ;[cookieWithHiddenHp.hpCards[hpIndex], deck[1]] = [deck[1]!, cookieWithHiddenHp.hpCards[hpIndex]!]

  return {
    ...state,
    players: {
      ...state.players,
      [opponentId]: { ...opponent, hand, deck, battleArea },
    },
  }
}

const customGreenFixture = () => {
  const { cases } = JSON.parse(readFileSync(new URL('../fixtures/blue-purple-r3-parents.json', import.meta.url), 'utf8')) as {
    cases: Array<{
      label: string; seed: number; first: PlayerId; left: SwissRosterDeck; right: SwissRosterDeck
      steps: Array<{ shuffleSeed: number; commands: GameCommand[] }>
    }>
  }
  return cases.find(({ label }) => label === 'blue-green-1005')!
}

const customGreenParent = () => {
  const parent = customGreenFixture()
  let state = createCustomDeckMatch(parent.seed, parent.left, parent.right, parent.first)
  for (const { shuffleSeed, commands } of parent.steps) {
    for (const command of commands) state = applyGameCommand(state, command, { shuffleSeed })
  }
  return state
}

const hiddenIdentitySnapshot = (state: GameState) => ({
  hand: state.players['player-two'].hand.map((card) => card.instanceId),
  deck: state.players['player-two'].deck.map((card) => card.instanceId),
  hp: state.players['player-two'].battleArea.flatMap((cookie) =>
    cookie.hpCards.filter((card) => !cookie.faceUpHpCardInstanceIds?.includes(card.instanceId))
      .map((card) => card.instanceId),
  ),
})

describe('Braverse imperfect-information search adapter', () => {
  it('keeps the original opening deployment when an unmatched opponent can fund a trap', () => {
    const seed = 202628770
    const viewer = 'player-two'
    const opponent = 'player-one'
    const red: SwissRosterDeck = {
      ...COMMUNITY_DECK_PRESETS['cookierift-793'], id: 'cookierift-793', color: 'red', format: 'standard',
      createdAt: '2026-11-30', updatedAt: '2026-11-30',
    }
    let state = createCustomDeckMatch(seed, customGreenFixture().left, red)
    const prefix: GameCommand[] = [
      { kind: 'advance-phase', playerId: opponent },
      { kind: 'place-support', playerId: opponent, instanceId: 'player-one-BS12-042-3' },
      { kind: 'advance-phase', playerId: opponent },
      { kind: 'deploy-cookie', playerId: opponent, instanceId: 'player-one-P-167-2' },
      { kind: 'activate-skill', playerId: opponent, sourceInstanceId: 'player-one-P-167-2',
        trigger: 'on-play', paymentIds: [], effectTargets: [[]] },
      { kind: 'advance-phase', playerId: opponent },
      { kind: 'advance-phase', playerId: opponent },
      { kind: 'advance-phase', playerId: viewer },
      { kind: 'advance-phase', playerId: viewer },
      { kind: 'place-support', playerId: viewer, instanceId: 'player-two-BS1-002-3' },
      { kind: 'advance-phase', playerId: viewer },
    ]
    for (const command of prefix) state = applyGameCommand(state, command, { shuffleSeed: seed })
    expect(state.turnNumber).toBe(2)
    const preferredRootCommand = { kind: 'deploy-cookie', playerId: viewer, instanceId: 'player-two-BS9-017-4' } as const
    const selection = chooseBraverseSearchCommand(state, viewer, {
      algorithm: 'ismcts', iterations: 12, maxPlies: 12, maxNodesPerTraversal: 512,
      timeBudgetMs: 24, now: () => 0, seed,
      preferredRootCommand, pairedRootConfirmation: true, openingAttackReadiness: true, usePublicOpponentPrior: true,
    })
    expect(selection.trace).toMatchObject({ usedPublicOpponentPrior: true, completedIterations: 12 })
    expect(selection.command).toEqual(preferredRootCommand)
    expect(selection.trace.pairedRoot?.accepted).not.toBe(true)
  })

  it('builds a public opponent prior for the recorded custom green deck without reading its hidden cards', () => {
    const state = customGreenParent()
    const viewer = 'player-two'
    const opponent = 'player-one'
    const changed = withDifferentOpponentHiddenCards(state, opponent)
    changed.players[opponent].deckComposition = ['unpublished-hidden-manifest']
    changed.players[opponent].extraDeckComposition = ['unpublished-hidden-extra-manifest']

    expect(createBraverseSearchObservation(state, viewer)).toBeNull()
    const observation = createBraverseSearchObservation(state, viewer, true)
    const altered = createBraverseSearchObservation(changed, viewer, true)
    expect(observation).not.toBeNull()
    expect(observation?.opponentDeckHypotheses?.length).toBeGreaterThan(0)
    expect(altered).toEqual(observation)
    expect(JSON.stringify(altered)).not.toContain('unpublished-hidden')

    const model = createBraverseSearchModel(observation!)
    const sampled = model.sampleDeterminization(observation!, createIsmctsRandom(915))
    const sampledAfterHiddenChange = model.sampleDeterminization(altered!, createIsmctsRandom(915))
    expect(sampledAfterHiddenChange).toEqual(sampled)
    expect(createPlayerView(sampled, viewer)).toEqual(observation!.view)
    expect(getLegalTurnCommands(sampled, viewer)).toEqual(getLegalTurnCommands(state, viewer))
    expect(sampled.players[opponent].deckComposition).toEqual(expect.arrayContaining(['P-167', 'P-168', 'P-177']))
    expect(sampled.players[opponent].deckComposition).toHaveLength(60)
    expect(sampled.players[opponent].extraDeckComposition).toContain('BS8-069')
    expect(sampled.players[opponent].extraDeckComposition).toHaveLength(4)
    expect(sampled.players[opponent].extraDeck).toHaveLength(3)
    const selection = chooseBraverseSearchCommand(state, viewer, {
      algorithm: 'ismcts', iterations: 4, maxPlies: 3, timeBudgetMs: 10000,
      seed: 915, usePublicOpponentPrior: true,
    })
    expect(selection.trace).toMatchObject({ usedPublicOpponentPrior: true, completedIterations: 4 })
    expect(observation!.legalActions).toContainEqual(selection.command)
    const regretSearch = chooseBraverseSearchCommand(state, viewer, {
      algorithm: 'mccfr', iterations: 4, maxPlies: 2, maxNodesPerTraversal: 512,
      timeBudgetMs: 100, now: () => 0, seed: 915, usePublicOpponentPrior: true,
    })
    expect(regretSearch.trace).toMatchObject({ usedPublicOpponentPrior: true, completedIterations: 4 })
    expect(regretSearch.trace.reason).not.toBe('search-error')
    if (regretSearch.command) expect(observation!.legalActions).toContainEqual(regretSearch.command)
  })

  it('pins a publicly known opponent card when using a reconstructed deck prior', () => {
    const state = customGreenParent()
    const viewer = 'player-two'
    const opponent = 'player-one'
    const initial = createBraverseSearchObservation(state, viewer, true)!
    const sampled = createBraverseSearchModel(initial).sampleDeterminization(initial, createIsmctsRandom(916))
    const knownCard = sampled.players[opponent].deck[0]!
    const knowledge = applyKnowledgeEvent(createKnowledgeStateFromPlayerView(createPlayerView(state, viewer)), {
      kind: 'observe-known-deck-card', visibility: 'public', playerId: opponent,
      cardId: knownCard.id, position: 'deck-top', source: { event: 'known-move', observer: viewer },
    })
    const observation = createBraverseSearchObservation(state, viewer, true, knowledge)
    expect(observation?.opponentDeckHypotheses?.length).toBeGreaterThan(0)
    for (const seed of [916, 917, 918]) {
      const world = createBraverseSearchModel(observation!).sampleDeterminization(observation!, createIsmctsRandom(seed))
      expect(world.players[opponent].deck[0]?.id).toBe(knownCard.id)
      expect(createPlayerView(world, viewer)).toEqual(observation!.view)
      expect(getLegalTurnCommands(world, viewer)).toEqual(observation!.legalActions)
    }
  })

  it('preserves the owner’s registered main and EXTRA lists in observation order', () => {
    const player = 'player-one'
    const state = applyGameCommand(createDemoGame(8151, { player: 'bs12-black-arena', ai: 'blue' }), {
      kind: 'advance-phase', playerId: player,
    })
    expect(state.phase).toBe('support')
    const owner = state.players[player]
    const deckComposition = [...owner.deckComposition!].reverse()
    const extraDeckComposition = [...owner.extraDeckComposition!].reverse()
    expect(deckComposition).not.toEqual(owner.deckComposition)
    expect(extraDeckComposition).not.toEqual(owner.extraDeckComposition)
    const reordered = {
      ...state,
      players: { ...state.players, [player]: { ...owner, deckComposition, extraDeckComposition } },
    }
    const observation = createBraverseSearchObservation(reordered, player)
    expect(observation).not.toBeNull()
    const model = createBraverseSearchModel(observation!)
    const world = model.sampleDeterminization(observation!, createIsmctsRandom(8151))

    expect(createPlayerView(world, player)).toEqual(observation!.view)
    expect(model.observe(world, player).legalActions).toEqual(observation!.legalActions)
    expect(world.players[player].deckComposition).not.toBe(deckComposition)
    expect(world.players[player].extraDeckComposition).not.toBe(extraDeckComposition)
  })

  it('retains a missing owner EXTRA list in an older zero-EXTRA state', () => {
    const player = 'player-one'
    const state = advanceToMain(createDemoGame(8151, { player: 'red', ai: 'blue' }), player)
    const older = {
      ...state,
      players: {
        ...state.players,
        [player]: { ...state.players[player], extraDeckComposition: undefined },
      },
    }
    const observation = createBraverseSearchObservation(older, player)
    expect(observation).not.toBeNull()
    const model = createBraverseSearchModel(observation!)
    const world = model.sampleDeterminization(observation!, createIsmctsRandom(8151))

    expect(createPlayerView(world, player).self).not.toHaveProperty('extraDeckCardIds')
  })

  it('samples the same root when the engine retains an empty cost record', () => {
    const player = 'player-one'
    const state = advanceToMain(createDemoGame(8151, { player: 'red', ai: 'blue' }), player)
    const control = createBraverseSearchObservation(state, player)
    const empty = createBraverseSearchObservation({ ...state, costRecord: {} }, player)
    const cleared = createBraverseSearchObservation({
      ...state, costRecord: { hpTrashTopCardInstanceId: undefined },
    }, player)

    expect(control).not.toBeNull()
    expect(empty).toEqual(control)
    expect(cleared).toEqual(control)
    const model = createBraverseSearchModel(empty!)
    const world = model.sampleDeterminization(empty!, createIsmctsRandom(8151))
    expect(model.observe(world, player).legalActions).toEqual(empty!.legalActions)
    expect(createBraverseSearchObservation({
      ...state, costRecord: { hpTrashTopCardType: 'cookie' },
    }, player)).toBeNull()
  })

  it('keeps the observation and root legal mask unchanged when opponent hidden identities change', () => {
    const state = advanceToMain(createDemoGame(8151, { player: 'red', ai: 'blue' }), 'player-one')
    const changed = withDifferentOpponentHiddenCards(state)
    const observation = createBraverseSearchObservation(state, 'player-one')
    const changedObservation = createBraverseSearchObservation(changed, 'player-one')

    expect(observation).not.toBeNull()
    expect(createBraverseSearchObservation(state, 'player-one', true)).toEqual(observation)
    expect(changedObservation).toEqual(observation)
    for (const hiddenCard of [
      ...changed.players['player-two'].hand,
      ...changed.players['player-two'].deck,
      ...changed.players['player-two'].battleArea.flatMap((cookie) => cookie.hpCards),
    ]) {
      expect(JSON.stringify(observation)).not.toContain(hiddenCard.instanceId)
    }

    const model = createBraverseSearchModel()
    const firstRolloutAction = model.rolloutAction?.(
      observation!,
      'player-one',
      observation!.legalActions,
      createIsmctsRandom(913),
    )
    const changedRolloutAction = model.rolloutAction?.(
      changedObservation!,
      'player-one',
      changedObservation!.legalActions,
      createIsmctsRandom(913),
    )
    expect(changedRolloutAction).toEqual(firstRolloutAction)
    const firstWorld = model.sampleDeterminization(observation!, createIsmctsRandom(912))
    const secondWorld = model.sampleDeterminization(changedObservation!, createIsmctsRandom(912))
    expect(hiddenIdentitySnapshot(firstWorld)).toEqual(hiddenIdentitySnapshot(secondWorld))
    expect(model.observe(firstWorld, 'player-one').legalActions).toEqual(observation!.legalActions)
  })

  it('returns only a current rules-generated legal command from a bounded ISMCTS search', () => {
    const state = advanceToMain(createDemoGame(8152, { player: 'red', ai: 'blue' }), 'player-one')
    const legalCommands = getLegalTurnCommands(state, 'player-one')
    const selection = chooseBraverseSearchCommand(state, 'player-one', {
      algorithm: 'ismcts',
      seed: 771,
      iterations: 4,
      maxPlies: 3,
      timeBudgetMs: 10_000,
    })

    expect(selection.command).not.toBeNull()
    expect(legalCommands).toContainEqual(selection.command)
    expect(selection.trace.selected).toBe(true)
    expect(selection.trace.completedIterations).toBe(4)
  })

  it('requires a legal baseline before paired ISMCTS can recommend a change', () => {
    const state = advanceToMain(createDemoGame(8152, { player: 'red', ai: 'blue' }), 'player-one')
    const options = {
      algorithm: 'ismcts' as const,
      seed: 771,
      iterations: 4,
      maxPlies: 3,
      timeBudgetMs: 10_000,
      pairedRootConfirmation: true,
    }
    const selection = chooseBraverseSearchCommand(state, 'player-one', options)

    expect(selection.command).toBeNull()
    expect(selection.trace).toMatchObject({
      selected: false,
      reason: 'baseline-feature-selected',
      completedIterations: 0,
    })
  })

  it('values affordable opening pressure over inactive HP investment when enabled', () => {
    const player = 'player-one'
    const initial = createDemoGame(202626000, { player: 'bs7-red-arena', ai: 'bs7-red-arena' })
    const support = applyGameCommand(initial, { kind: 'advance-phase', playerId: player })
    const paid = applyGameCommand(support, {
      kind: 'place-support',
      playerId: player,
      instanceId: 'player-one-BS7-006-1',
    })
    const main = applyGameCommand(paid, { kind: 'advance-phase', playerId: player })
    const root = createBraverseSearchObservation(main, player)!
    const cheap = root.legalActions.find((action) =>
      action.kind === 'deploy-cookie' && action.instanceId === 'player-one-BS7-003-2',
    )!
    const expensive = root.legalActions.find((action) =>
      action.kind === 'deploy-cookie' && action.instanceId === 'player-one-BS7-012-1',
    )!
    const control = createBraverseSearchModel(root)
    const experiment = createBraverseSearchModel(root, undefined, false, true)
    const world = control.sampleDeterminization(root, createIsmctsRandom(3))
    const cheapLeaf = control.observe(control.applyAction(world, cheap), player)
    const expensiveLeaf = control.observe(control.applyAction(world, expensive), player)

    expect(control.evaluateRoot(cheapLeaf, player)).toBeLessThan(control.evaluateRoot(expensiveLeaf, player))
    expect(experiment.evaluateRoot(cheapLeaf, player)).toBeGreaterThan(experiment.evaluateRoot(expensiveLeaf, player))
  })

  it('fails closed for a player deck that does not match the built-in public prior', () => {
    const state = advanceToMain(createDemoGame(8153, { player: 'red', ai: 'blue' }), 'player-one')
    const unsupported = {
      ...state,
      players: {
        ...state.players,
        'player-one': { ...state.players['player-one'], deckComposition: ['custom-only-card'] },
      },
    }

    expect(createBraverseSearchObservation(unsupported, 'player-one')).toBeNull()
    const selection = chooseBraverseSearchCommand(unsupported, 'player-one', {
      algorithm: 'mccfr',
      seed: 772,
      iterations: 2,
      maxPlies: 2,
      timeBudgetMs: 100,
    })
    expect(selection.command).toBeNull()
    expect(selection.trace.reason).toBe('no-compatible-public-prior')
  })

  it('pins confirmed deck-top and publicly-revealed deck-bottom facts in determinization and informationSetKey', () => {
    const state = advanceToMain(createDemoGame(8201, { player: 'blue', ai: 'red' }), 'player-one')
    const selfTop = state.players['player-one'].deck[0]!
    const oppBottom = state.players['player-two'].deck.at(-1)!
    let knowledge = createKnowledgeStateFromPlayerView(createPlayerView(state, 'player-one'))
    knowledge = applyKnowledgeEvent(knowledge, {
      kind: 'observe-known-deck-card',
      visibility: 'self-private',
      playerId: 'player-one',
      cardId: selfTop.id,
      instanceId: selfTop.instanceId,
      position: 'deck-top',
      source: { event: 'inspect', observer: 'player-one' },
    })
    knowledge = applyKnowledgeEvent(knowledge, {
      kind: 'observe-known-deck-card',
      visibility: 'public',
      playerId: 'player-two',
      cardId: oppBottom.id,
      instanceId: oppBottom.instanceId,
      position: 'deck-bottom',
      source: { event: 'known-move', observer: 'player-one' },
    })

    const obsWithout = createBraverseSearchObservation(state, 'player-one')!
    const obsWith = createBraverseSearchObservation(state, 'player-one', false, knowledge)!
    expect(obsWithout).not.toBeNull()
    expect(obsWith).not.toBeNull()

    const modelWithout = createBraverseSearchModel(obsWithout)
    const modelWith = createBraverseSearchModel(obsWith)
    expect(modelWith.informationSetKey(obsWith, 'player-one')).not.toBe(
      modelWithout.informationSetKey(obsWithout, 'player-one'),
    )

    for (let seed = 1; seed <= 5; seed += 1) {
      const sampled = modelWith.sampleDeterminization(obsWith, createIsmctsRandom(seed))
      expect(sampled.players['player-one'].deck[0]?.id).toBe(selfTop.id)
      expect(sampled.players['player-two'].deck.at(-1)?.id).toBe(oppBottom.id)
      expect(sampled.players['player-one'].deck.length).toBe(state.players['player-one'].deck.length)
      expect(sampled.players['player-two'].deck.length).toBe(state.players['player-two'].deck.length)
    }
  })

  it('ignores expired, invalidated, wrong-observer, inferred/private-opponent, and unproven deck-index facts', () => {
    const state = advanceToMain(createDemoGame(8202, { player: 'blue', ai: 'red' }), 'player-one')
    const selfTop = state.players['player-one'].deck[0]!
    const selfSecond = state.players['player-one'].deck[1]!
    const oppTop = state.players['player-two'].deck[0]!
    const baseKnowledge = createKnowledgeStateFromPlayerView(createPlayerView(state, 'player-one'))

    // 1. Expired untilNextCommand
    const staleCommandLog = applyKnowledgeEvent(baseKnowledge, {
      kind: 'observe-known-deck-card',
      visibility: 'self-private',
      playerId: 'player-one',
      cardId: selfTop.id,
      position: 'deck-top',
      source: {
        event: 'inspect',
        observer: 'player-one',
        commandLogIndex: (state.commandLog?.length ?? 0) + 99,
        commandLogId: -1,
        untilNextCommand: true,
      },
    })
    // 2. Invalidated deckSequenceVersion
    const invalidated = applyKnowledgeEvent(
      applyKnowledgeEvent(baseKnowledge, {
        kind: 'observe-known-deck-card',
        visibility: 'self-private',
        playerId: 'player-one',
        cardId: selfTop.id,
        position: 'deck-top',
        source: { event: 'inspect', observer: 'player-one' },
      }),
      { kind: 'invalidate-deck-sequence', playerId: 'player-one', reason: 'shuffle' },
    )
    // 3. Unproven deck-index
    const unprovenIndex = applyKnowledgeEvent(baseKnowledge, {
      kind: 'observe-known-deck-card',
      visibility: 'self-private',
      playerId: 'player-one',
      cardId: selfSecond.id,
      position: 'deck-index',
      indexFromBoundary: 0,
      source: { event: 'inspect', observer: 'player-one' },
    })
    // 4. Forged inferred / opponent-confirmed / wrong-observer facts
    const forgedFacts = {
      ...baseKnowledge,
      facts: [
        ...baseKnowledge.facts,
        {
          playerId: 'player-one' as const,
          cardId: selfTop.id,
          position: 'deck-top' as const,
          deckSequenceVersion: baseKnowledge.deckSequenceVersion['player-one'],
          certainty: 'inferred' as const,
          source: { event: 'inspect' as const, observer: 'player-one' as const },
        },
        {
          playerId: 'player-two' as const,
          cardId: oppTop.id,
          position: 'deck-top' as const,
          deckSequenceVersion: baseKnowledge.deckSequenceVersion['player-two'],
          certainty: 'confirmed' as const,
          source: { event: 'inspect' as const, observer: 'player-one' as const },
        },
        {
          playerId: 'player-one' as const,
          cardId: selfTop.id,
          position: 'deck-top' as const,
          deckSequenceVersion: baseKnowledge.deckSequenceVersion['player-one'],
          certainty: 'confirmed' as const,
          source: { event: 'inspect' as const, observer: 'player-two' as const },
        },
      ],
    }

    const baselineObs = createBraverseSearchObservation(state, 'player-one')!
    const baselineKey = createBraverseSearchModel(baselineObs).informationSetKey(baselineObs, 'player-one')
    for (const candidate of [staleCommandLog, invalidated, unprovenIndex, forgedFacts]) {
      const obs = createBraverseSearchObservation(state, 'player-one', false, candidate)!
      expect(createBraverseSearchModel(obs).informationSetKey(obs, 'player-one')).toBe(baselineKey)
    }
  })

  it('fails closed when the prior lacks a known deck card instead of reading the hidden deck', () => {
    const state = advanceToMain(createDemoGame(8203, { player: 'blue', ai: 'red' }), 'player-one')
    let knowledge = createKnowledgeStateFromPlayerView(createPlayerView(state, 'player-one'))
    knowledge = applyKnowledgeEvent(knowledge, {
      kind: 'observe-known-deck-card',
      visibility: 'self-private',
      playerId: 'player-one',
      cardId: 'NON-EXISTENT-KNOWN-CARD',
      position: 'deck-top',
      source: { event: 'inspect', observer: 'player-one' },
    })

    expect(createBraverseSearchObservation(state, 'player-one', false, knowledge)).toBeNull()
    const selection = chooseBraverseSearchCommand(state, 'player-one', {
      algorithm: 'ismcts',
      seed: 8203,
      iterations: 4,
      maxPlies: 4,
      timeBudgetMs: 100,
      knowledgeState: knowledge,
    })
    expect(selection.command).toBeNull()
    expect(selection.trace.reason).toBe('no-compatible-public-prior')
  })

  it('preserves hidden-information permutation invariance when known deck-bottom is set', () => {
    const state = advanceToMain(createDemoGame(8204, { player: 'blue', ai: 'red' }), 'player-one')
    const oppBottom = state.players['player-two'].deck.at(-1)!
    let knowledge = createKnowledgeStateFromPlayerView(createPlayerView(state, 'player-one'))
    knowledge = applyKnowledgeEvent(knowledge, {
      kind: 'observe-known-deck-card',
      visibility: 'public',
      playerId: 'player-two',
      cardId: oppBottom.id,
      position: 'deck-bottom',
      source: { event: 'known-move', observer: 'player-one' },
    })
    const permuted = withDifferentOpponentHiddenCards(state, 'player-two')
    const obsA = createBraverseSearchObservation(state, 'player-one', false, knowledge)!
    const obsB = createBraverseSearchObservation(permuted, 'player-one', false, knowledge)!
    const keyA = createBraverseSearchModel(obsA).informationSetKey(obsA, 'player-one')
    const keyB = createBraverseSearchModel(obsB).informationSetKey(obsB, 'player-one')
    expect(keyA).toBe(keyB)
    expect(obsA.legalActions).toEqual(obsB.legalActions)
  })
})
