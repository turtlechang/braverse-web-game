import { describe, expect, it } from 'vitest'
import { convertOfficialCardToGameCard } from '../cards/official-card-adapter'
import { getCardPoolEntry } from './card-pool'
import { createDemoGame } from './match-setup'
import { executeCardEffect, isEffectConditionMet } from './effects'
import { activateCookieSkill } from './skills'
import type { CookieCard, GameState } from './types'

const makeCard = (cardNumber: string, instanceId: string) => {
  const entry = getCardPoolEntry(cardNumber)
  if (!entry) throw new Error(`Missing card pool entry: ${cardNumber}`)
  const converted = convertOfficialCardToGameCard(entry)
  if (converted.status === 'unsupported') throw new Error(converted.reason)
  return { ...converted.gameCard, instanceId }
}

const buildBs7049State = (handCount: number): GameState => {
  const base = createDemoGame(1, 'green')
  const crepe = makeCard('BS7-049', 'p1-crepe') as CookieCard
  const arenaSupport = makeCard('BS7-044', 'p1-arena-sup')
  const energySupport = makeCard('BS7-049', 'p1-energy-sup')
  const hand = Array.from({ length: handCount }, (_, i) => makeCard('BS7-044', `p1-h-${i}`))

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
            card: crepe,
            hpCards: [makeCard('BS7-044', 'p1-hp-1'), makeCard('BS7-044', 'p1-hp-2')],
            rested: false,
            damageTaken: 0,
            attachedItems: [],
            summonedThisTurn: false,
          },
        ],
        supportArea: [
          { card: arenaSupport, rested: false },
          { card: energySupport, rested: false },
        ],
        hand,
      },
    },
  }
}

describe('BS7-049 Strawberry Crepe Cookie', () => {
  it('draws 1 and places top deck to support as rested even when hand starts at 6', () => {
    const before = buildBs7049State(6)
    const paid = activateCookieSkill(
      before,
      'player-one',
      'p1-crepe',
      'activate',
      ['p1-energy-sup'],
      ['p1-arena-sup'],
    )
    const effect = (before.players['player-one'].battleArea[0].card as CookieCard).skill!.effects[0]!
    const ctx = { sourcePlayerId: 'player-one' as const, sourceInstanceId: 'p1-crepe' }
    expect(isEffectConditionMet(paid, ctx, effect)).toBe(true)
    const after = executeCardEffect(paid, ctx, effect, [])
    const p1 = after.players['player-one']
    // 6 -> draw 1 = 7 in hand
    expect(p1.hand.length).toBe(7)
    // 2 supports -> 1 Arena trashed -> 1 energy rested + 1 top deck rested = 2 supports
    expect(p1.supportArea.length).toBe(2)
    expect(p1.supportArea.every((s) => s.rested)).toBe(true)
    expect(p1.discardPile.some((c) => c.instanceId === 'p1-arena-sup')).toBe(true)
  })

  it('rejects non-Arena support cost and gates effect when hand starts at 7', () => {
    const before = buildBs7049State(7)
    expect(() =>
      activateCookieSkill(
        before,
        'player-one',
        'p1-crepe',
        'activate',
        ['p1-arena-sup'],
        ['p1-energy-sup'],
      ),
    ).toThrow()
    const effect = (before.players['player-one'].battleArea[0].card as CookieCard).skill!.effects[0]!
    expect(isEffectConditionMet(before, { sourcePlayerId: 'player-one', sourceInstanceId: 'p1-crepe' }, effect)).toBe(false)
  })
})
