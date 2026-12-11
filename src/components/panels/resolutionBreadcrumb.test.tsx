import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createDemoGame } from '../../game'
import { deriveResolutionBreadcrumb } from './deriveResolutionBreadcrumb'
import { ResolutionBreadcrumb } from './ResolutionBreadcrumb'

describe('deriveResolutionBreadcrumb', () => {
  it('returns empty array when game is idle with no pending states', () => {
    const game = createDemoGame(1)
    expect(deriveResolutionBreadcrumb(game, 'player-one')).toEqual([])
    expect(
      renderToStaticMarkup(
        <ResolutionBreadcrumb game={game} viewerPlayerId="player-one" />,
      ),
    ).toBe('')
  })

  it('tracks nested battle damage progress, FLIP interruption, and Refresh', () => {
    const base = createDemoGame(1)
    const flippedCard = base.players['player-two'].deck[0]
    const nestedGame = {
      ...base,
      pendingBattle: {
        attackerPlayerId: 'player-one' as const,
        defenderPlayerId: 'player-two' as const,
        attackerInstanceId: 'atk-1',
        targetInstanceId: 'def-1',
        declaredDamage: 3,
        remainingDamage: 1,
        stage: 'flip' as const,
        trapUsed: false,
        revealedHpCard: flippedCard,
        preventKnockoutTargetIds: [],
        faintedColors: [],
        attackEffects: [],
        attackEffectIndex: 0,
      },
      pendingRefresh: {
        playerId: 'player-two' as const,
        remainingDraws: 1,
      },
    }

    const steps = deriveResolutionBreadcrumb(nestedGame, 'player-one')
    expect(steps.map((s) => s.label)).toEqual([
      '普通傷害 (2/3)',
      `FLIP（${flippedCard.name}）`,
      '牌庫 Refresh',
    ])
    expect(steps[0].isCurrent).toBe(false)
    expect(steps[1].isCurrent).toBe(false)
    expect(steps[2].isCurrent).toBe(true)

    const html = renderToStaticMarkup(
      <ResolutionBreadcrumb game={nestedGame} viewerPlayerId="player-one" />,
    )
    expect(html).toContain('data-testid="resolution-breadcrumb"')
    expect(html).toContain('普通傷害 (2/3)')
    expect(html).toContain('牌庫 Refresh')
  })

  it('tracks suspended outer ability, faint trigger, and replacement chain', () => {
    const base = createDemoGame(1)
    const nestedGame = {
      ...base,
      suspendedAbilityEffects: [
        {
          playerId: 'player-one' as const,
          sourcePlayerId: 'player-one' as const,
          sourceInstanceId: 'src-1',
          sourceCardName: 'GingerBrave',
          sourceKind: 'skill' as const,
          effects: [{ kind: 'draw' as const, amount: 1 }],
          effectIndex: 0,
        },
      ],
      pendingFaintEffects: [
        {
          sourcePlayerId: 'player-two' as const,
          sourceInstanceId: 'faint-1',
          effect: { kind: 'draw' as const, amount: 1 },
          context: {
            sourcePlayerId: 'player-two' as const,
            sourceInstanceId: 'faint-1',
          },
        },
      ],
      pendingReplacement: {
        tasks: [
          {
            playerId: 'player-two' as const,
            remaining: 1,
          },
        ],
      },
    }

    const steps = deriveResolutionBreadcrumb(nestedGame, 'player-one')
    expect(steps.map((s) => s.label)).toEqual([
      'GingerBrave（暫停中）',
      '昏厥觸發',
      '戰鬥區補位',
    ])
    expect(steps.at(-1)?.isCurrent).toBe(true)
  })
})
