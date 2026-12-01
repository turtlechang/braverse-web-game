import { describe, expect, it } from 'vitest'
import { getCardPoolEntry } from '../../card-pool'
import { applyGameCommand } from '../../commands'
import { createDemoGame } from '../../demo'
import { createPlayerView } from '../../player-view'
import { createCard } from '../../starter-deck'
import type { GameState, PlayerId } from '../../types'
import { evaluatePublicMinimaxCounterplay } from './lv5-minimax'

const printedCard = (number: string, playerId: PlayerId, copy = 1) => {
  const entry = getCardPoolEntry(number)
  if (!entry) throw new Error(`Missing printed card ${number}`)
  const card = createCard(entry, playerId, copy)
  if (card.type !== 'cookie') throw new Error(`Printed card ${number} is not a Cookie`)
  return card
}

const sharedEnergyFixture = () => {
  const attacker = 'player-one'
  const defender = 'player-two'
  const devil = printedCard('BS1-010', attacker)
  const rollCake = printedCard('BS1-005', attacker)
  const red = [printedCard('BS1-018', attacker, 1), printedCard('BS1-018', attacker, 2)]
  const blue = [printedCard('BS2-042', attacker, 1), printedCard('BS2-042', attacker, 2)]
  const defenders = [printedCard('BS1-013', defender), printedCard('BS1-018', defender)]
  const base = createDemoGame(3, { player: 'red', ai: 'red' })
  const state: GameState = {
    ...base,
    turnNumber: 5,
    activePlayerId: attacker,
    phase: 'main',
    players: {
      [attacker]: {
        ...base.players[attacker],
        battleArea: [devil, rollCake].map((card, index) => ({
          card,
          hpCards: [printedCard('BS1-007', attacker, index * 2 + 1), printedCard('BS1-007', attacker, index * 2 + 2)],
          rested: false,
        })),
        supportArea: [...red, ...blue].map(card => ({ card, rested: false })),
      },
      [defender]: {
        ...base.players[defender],
        battleArea: defenders.map((card, index) => ({
          card,
          hpCards: [printedCard('BS1-011', defender, index + 1)],
          rested: false,
        })),
        supportArea: [],
        hand: [],
        breakArea: [printedCard('BS1-002', defender), printedCard('BS1-015', defender), printedCard('BS1-005', defender)],
      },
    },
  }
  return { state, attacker, defender, devil, rollCake, defenders, red, blue } as const
}

describe('evaluatePublicMinimaxCounterplay', () => {
  it('sees a lethal sequence when Mix Cost can spare both required red supports', () => {
    const { state, attacker, defender, devil, rollCake, defenders, red, blue } = sharedEnergyFixture()
    const afterMixCost = applyGameCommand(state, {
      kind: 'attack', playerId: attacker,
      attackerInstanceId: devil.instanceId, targetInstanceId: defenders[0]!.instanceId,
      supportPaymentIds: blue.map(card => card.instanceId),
    }, { shuffleSeed: 3 })
    const afterReplacement = applyGameCommand(afterMixCost, { kind: 'skip-replacement', playerId: defender })
    const afterRedCost = applyGameCommand(afterReplacement, {
      kind: 'attack', playerId: attacker,
      attackerInstanceId: rollCake.instanceId, targetInstanceId: defenders[1]!.instanceId,
      supportPaymentIds: red.map(card => card.instanceId),
    }, { shuffleSeed: 3 })
    expect(afterRedCost.result).toMatchObject({ winnerId: attacker, reason: 'break-level-limit' })

    expect(evaluatePublicMinimaxCounterplay(createPlayerView(state, defender))).toMatchObject({
      projectedBreakGain: 2,
      projectedLethal: true,
    })
  })

  it('does not spend a locked support or count one support twice', () => {
    const { state, attacker, defender, blue } = sharedEnergyFixture()
    const attackingSide = state.players[attacker]
    const lockedId = blue[0]!.instanceId
    attackingSide.supportArea = attackingSide.supportArea.map(support =>
      support.card.instanceId === lockedId ? { ...support, rested: true } : support)
    state.preventSupportActiveNextPhase = { [attacker]: [lockedId] }

    expect(evaluatePublicMinimaxCounterplay(createPlayerView(state, defender))).toMatchObject({
      projectedBreakGain: 1,
      projectedLethal: false,
    })
  })

  it('returns neutral result when game is finished', () => {
    const base = createDemoGame(1, { player: 'red', ai: 'red' })
    const view = createPlayerView({
      ...base,
      status: 'finished',
      result: { winnerId: 'player-two', loserId: 'player-one', reason: 'break-level-limit' },
    }, 'player-two')
    const result = evaluatePublicMinimaxCounterplay(view)
    expect(result.worstCaseScore).toBe(0)
    expect(result.projectedLethal).toBe(false)
  })

  it('penalizes exposed low-HP cookies when opponent can knock them out next turn', () => {
    const base = createDemoGame(2, { player: 'red', ai: 'red' })
    const p1Cookie = base.players['player-one'].battleArea[0]!
    const p2Cookie = base.players['player-two'].battleArea[0]!
    const baseHp = p2Cookie.hpCards[0]!
    const supportCard = base.players['player-one'].deck.find((c) => c.type === 'item' || c.type === 'cookie')!

    const safeState = {
      ...base,
      players: {
        ...base.players,
        'player-one': {
          ...base.players['player-one'],
          battleArea: [{ ...p1Cookie, card: { ...p1Cookie.card, attack: 3 } }],
          supportArea: [
            { card: { ...supportCard, instanceId: 's1', energyColor: 'wild' as const }, rested: false },
            { card: { ...supportCard, instanceId: 's2', energyColor: 'wild' as const }, rested: false },
            { card: { ...supportCard, instanceId: 's3', energyColor: 'wild' as const }, rested: false },
          ],
        },
        'player-two': {
          ...base.players['player-two'],
          battleArea: [{
            ...p2Cookie,
            hpCards: [
              { ...baseHp, instanceId: 'hp-1' },
              { ...baseHp, instanceId: 'hp-2' },
              { ...baseHp, instanceId: 'hp-3' },
              { ...baseHp, instanceId: 'hp-4' },
            ],
          }],
        },
      },
    }
    const fragileState = {
      ...safeState,
      players: {
        ...safeState.players,
        'player-two': {
          ...safeState.players['player-two'],
          battleArea: [{ ...p2Cookie, hpCards: p2Cookie.hpCards.slice(0, 1) }],
        },
      },
    }

    const safeResult = evaluatePublicMinimaxCounterplay(createPlayerView(safeState, 'player-two'))
    const fragileResult = evaluatePublicMinimaxCounterplay(createPlayerView(fragileState, 'player-two'))
    expect(fragileResult.worstCaseScore).toBeLessThan(safeResult.worstCaseScore)
    expect(fragileResult.projectedBreakGain).toBeGreaterThan(0)
  })
})
