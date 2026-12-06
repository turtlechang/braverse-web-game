import { describe, expect, it } from 'vitest'
import { convertOfficialCardToGameCard } from '../cards/official-card-adapter'
import { getCardPoolEntry } from './card-pool'
import { applyGameCommand } from './commands'
import { isEffectConditionMet } from './effects'
import { createDemoGame } from './match-setup'
import type { CookieCard, GameState } from './types'

const makeCard = (cardNumber: string, instanceId: string) => {
  const entry = getCardPoolEntry(cardNumber)
  if (!entry) throw new Error(`Missing card pool entry: ${cardNumber}`)
  const converted = convertOfficialCardToGameCard(entry)
  if (converted.status === 'unsupported') throw new Error(converted.reason)
  return { ...converted.gameCard, instanceId }
}

const buildBs1053State = (handCount: number): GameState => {
  const base = createDemoGame(1, 'green')
  const source = makeCard('BS1-053', 'p1-bs1-053') as CookieCard
  const sup1 = makeCard('BS1-053', 'p1-sup-1')
  const sup2 = makeCard('BS1-053', 'p1-sup-2')
  const hand = Array.from({ length: handCount }, (_, i) => makeCard('BS1-053', `p1-h-${i}`))

  return {
    ...base,
    phase: 'main',
    activePlayerId: 'player-one',
    players: {
      ...base.players,
      'player-one': {
        ...base.players['player-one'],
        battleArea: [
          {
            card: source,
            hpCards: [makeCard('BS1-053', 'p1-hp-1'), makeCard('BS1-053', 'p1-hp-2')],
            rested: false,
            damageTaken: 0,
            attachedItems: [],
            summonedThisTurn: false,
          },
        ],
        supportArea: [
          { card: sup1, rested: false },
          { card: sup2, rested: false },
        ],
        hand,
      },
    },
  }
}

describe('BS1-053 support-to-hand + deck-to-support', () => {
  it('returns 1 support to hand and places 1 top deck to support as rested even when hand starts at 6', () => {
    const before = buildBs1053State(6)
    const effect = (before.players['player-one'].battleArea[0].card as CookieCard).skill!.effects[0]!
    const ctx = { sourcePlayerId: 'player-one' as const, sourceInstanceId: 'p1-bs1-053' }
    expect(isEffectConditionMet(before, ctx, effect)).toBe(true)
    const afterBegin = applyGameCommand(before, {
      kind: 'begin-activate-skill',
      playerId: 'player-one',
      sourceInstanceId: 'p1-bs1-053',
      trigger: 'activate',
      paymentIds: ['p1-sup-2'],
    })
    const afterResolve1 = applyGameCommand(afterBegin, {
      kind: 'resolve-ability-effect',
      playerId: 'player-one',
      targetIds: ['p1-sup-1'],
    })
    const after = afterResolve1.pendingAbilityEffect
      ? applyGameCommand(afterResolve1, {
          kind: 'resolve-ability-effect',
          playerId: 'player-one',
          targetIds: [],
        })
      : afterResolve1
    const p1 = after.players['player-one']
    // 6 -> +1 returned support = 7 in hand
    expect(p1.hand.length).toBe(7)
    // 2 supports -> -1 returned +1 top deck rested = 2 supports (must NOT double-trigger to 3!)
    expect(p1.supportArea.length).toBe(2)
    expect(p1.supportArea.some((s) => s.card.instanceId === 'p1-sup-1')).toBe(false)
    expect(p1.supportArea.some((s) => s.rested)).toBe(true)
  })

  it('blocks condition when hand starts at 7', () => {
    const before = buildBs1053State(7)
    const effect = (before.players['player-one'].battleArea[0].card as CookieCard).skill!.effects[0]!
    expect(isEffectConditionMet(before, { sourcePlayerId: 'player-one', sourceInstanceId: 'p1-bs1-053' }, effect)).toBe(false)
  })
})
