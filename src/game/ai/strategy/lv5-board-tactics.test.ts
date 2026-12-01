import { describe, expect, it } from 'vitest'
import { createDemoGame } from '../../demo'
import { createPlayerView } from '../../player-view'
import { scoreLv5PublicBoardTactics } from './lv5-board-tactics'

describe('scoreLv5PublicBoardTactics', () => {
  it('returns 0 when game is finished', () => {
    const base = createDemoGame(1, { player: 'red', ai: 'red' })
    const view = createPlayerView({
      ...base,
      status: 'finished',
      result: { winnerId: 'player-two', loserId: 'player-one', reason: 'break-level-limit' },
    }, 'player-two')
    expect(scoreLv5PublicBoardTactics(view)).toBe(0)
  })

  it('rewards multi-cookie board stability when opponent has multiple cookies', () => {
    const base = createDemoGame(2, { player: 'red', ai: 'red' })
    const single = createPlayerView(base, 'player-two')
    const p2Cookies = base.players['player-two'].battleArea
    const p1Cookies = base.players['player-one'].battleArea

    if (p2Cookies.length === 1 && p1Cookies.length >= 1) {
      const twoVsTwoState = {
        ...base,
        players: {
          ...base.players,
          'player-one': {
            ...base.players['player-one'],
            battleArea: [p1Cookies[0]!, { ...p1Cookies[0]!, card: { ...p1Cookies[0]!.card, instanceId: 'opp-2' } }],
          },
          'player-two': {
            ...base.players['player-two'],
            battleArea: [p2Cookies[0]!, { ...p2Cookies[0]!, card: { ...p2Cookies[0]!.card, instanceId: 'self-2' } }],
          },
        },
      }
      const oneVsTwoState = {
        ...twoVsTwoState,
        players: {
          ...twoVsTwoState.players,
          'player-two': {
            ...twoVsTwoState.players['player-two'],
            battleArea: [p2Cookies[0]!],
          },
        },
      }
      const stableView = createPlayerView(twoVsTwoState, 'player-two')
      const singleView = createPlayerView(oneVsTwoState, 'player-two')
      expect(scoreLv5PublicBoardTactics(stableView)).toBeGreaterThan(scoreLv5PublicBoardTactics(singleView))
    }
    expect(Number.isFinite(scoreLv5PublicBoardTactics(single))).toBe(true)
  })

  it('increases marginal score as opponent approaches Break 10', () => {
    const base = createDemoGame(3, { player: 'red', ai: 'red' })
    const breakCard = base.players['player-one'].battleArea[0]!.card
    const lowBreakView = createPlayerView(base, 'player-two')
    const highBreakView = createPlayerView({
      ...base,
      players: {
        ...base.players,
        'player-one': {
          ...base.players['player-one'],
          breakArea: [
            { ...breakCard, level: 3 },
            { ...breakCard, instanceId: 'b2', level: 3 },
            { ...breakCard, instanceId: 'b3', level: 2 },
          ],
        },
      },
    }, 'player-two')
    expect(scoreLv5PublicBoardTactics(highBreakView)).toBeGreaterThan(scoreLv5PublicBoardTactics(lowBreakView))
  })
})
