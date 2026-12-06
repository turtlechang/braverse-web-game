/// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { convertOfficialCardToGameCard } from '../cards/official-card-adapter'
import { applyGameCommand, createDemoGame, getCardPoolEntry, type CookieCard, type GameCommand, type GameState } from '../game'
import { useOnlinePendingEffect } from './useOnlinePendingEffect'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const makeCard = (cardNumber: string, instanceId: string) => {
  const entry = getCardPoolEntry(cardNumber)
  if (!entry) throw new Error(`Missing card pool entry: ${cardNumber}`)
  const converted = convertOfficialCardToGameCard(entry)
  if (converted.status === 'unsupported') throw new Error(converted.reason)
  return { ...converted.gameCard, instanceId }
}

it('P-119 online selects trashToDeck cost candidates and forwards trashToDeckIds', async () => {
  const base = createDemoGame(1, 'purple')
  const p119 = makeCard('P-119', 'p1-p119') as CookieCard
  const trashCards = Array.from({ length: 5 }, (_, i) => makeCard('BS7-044', `p1-trash-${i}`))
  const initial = {
    ...base,
    phase: 'main' as const,
    activePlayerId: 'player-one' as const,
    players: {
      ...base.players,
      'player-one': {
        ...base.players['player-one'],
        battleArea: [
          {
            ...base.players['player-one'].battleArea[0],
            card: p119,
            rested: false,
          },
        ],
        discardPile: trashCards,
      },
    },
  }

  let captured: ReturnType<typeof useOnlinePendingEffect> | null = null
  const commands: GameCommand[] = []
  function Harness() {
    const [game, setGame] = useState<GameState>(initial)
    captured = useOnlinePendingEffect({
      game,
      viewerPlayerId: 'player-one',
      hasFaint: false,
      hasAfterDamage: false,
      dispatch: (command) => {
        const batch = Array.isArray(command) ? command : [command]
        commands.push(...batch)
        setGame(batch.reduce((state, cmd) => applyGameCommand(state, cmd), game))
      },
    })
    return null
  }

  const root = createRoot(document.createElement('div'))
  try {
    await act(() => root.render(<Harness />))
    await act(() => captured!.beginCookieSkill(p119, 'activate'))
    expect(captured!.draftTrashToDeckCost).toBe(5)
    expect(captured!.draftTrashToDeckCandidates.length).toBe(5)
    const need = captured!.draftTrashToDeckCost
    for (let i = 0; i < need; i++) {
      await act(() => captured!.toggleDraftTrashToDeck(captured!.draftTrashToDeckCandidates[i]!.instanceId))
    }
    await act(() => captured!.confirmEffect())
    expect(commands.some((c) => c.kind === 'begin-activate-skill' && (c.trashToDeckIds?.length ?? 0) === need)).toBe(true)
  } finally {
    await act(() => root.unmount())
  }
})
