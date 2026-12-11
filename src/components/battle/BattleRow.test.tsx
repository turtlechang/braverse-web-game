import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  createBs11115SpecialPlayDemoState,
  createBs11092ActivateDemoState,
  createBs8011DoubleSkillDemoState,
  createCardCheckDemoState,
  createCardNegativeDemoState,
  createItemUsageDemoState,
  createStageUsageDemoState,
} from '../../game/demo'
import { createBattleState, item } from '../../game/test-helpers/battle-helpers'
import type { CardSkill, ExtraDeckCard, GameState, PendingBattle } from '../../game'
import { applyGameCommand, createDemoSetupGame } from '../../game'
import { maskGameStateForViewer } from '../../game/masked-state'
import { BattleRow, type BattleRowProps } from './BattleRow'
import { computeOpponentFan, CARD_W, CARD_H } from './opponentFan'
import { computePlayerHandFan } from './playerHandFan'

const createProps = (
  overrides: Record<string, unknown> = {},
): BattleRowProps => {
  const game = createItemUsageDemoState(true)

  return {
    game,
    playerId: 'player-one',
    position: 'bottom',
    selectedAttackerId: null,
    effectTargetIds: new Set(),
    breakEffectTargetIds: new Set(),
    selectedEffectTargetIds: new Set(),
    selectedSkillPaymentIds: new Set(),
    skillPaymentTargetIds: new Set(),
    selectedAttackPaymentIds: new Set(),
    attackPaymentValid: false,
    interactionLocked: false,
    onPlaceSupport: () => undefined,
    onDeployCookie: () => undefined,
    onPlayItem: () => undefined,
    onPlayStage: () => undefined,
    onInspectCard: () => undefined,
    onInspectDiscard: () => undefined,
    ...overrides,
  } as BattleRowProps
}

describe('opponent hand fan pure functions', () => {
  it('count=1: angle=0, safetyInset=2, safetyRatio=0, fanZIndex=0, arcSpan=0', () => {
    const r = computeOpponentFan(1, 0)
    expect(r.opponentAngle).toBe(0)
    expect(r.safetyInset).toBe(2)
    expect(r.safetyRatio).toBe(0)
    expect(r.fanZIndex).toBe(0)
    expect(r.arcSpan).toBe(0)
  })

  it('keeps every opponent card unrotated for count=3', () => {
    const r0 = computeOpponentFan(3, 0)
    const r1 = computeOpponentFan(3, 1)
    const r2 = computeOpponentFan(3, 2)
    expect(r0.opponentAngle).toBe(0)
    expect(r2.opponentAngle).toBe(0)
    expect(r1.opponentAngle).toBe(0)
  })

  it('count=2: arcSpan=0, maxAngle=0, opponentAngle=0', () => {
    const r0 = computeOpponentFan(2, 0)
    expect(r0.arcSpan).toBe(0)
    expect(r0.maxAngle).toBe(0)
    expect(r0.opponentAngle).toBe(0)
  })

  it('count=5: no rotation means no edge overhang', () => {
    const r = computeOpponentFan(5, 0)
    expect(r.maxAngle).toBe(0)
    expect(r.leftOverhang).toBe(0)
    expect(r.safetyInset).toBe(2)
  })

  it('fanZIndex monotonically decreases with index (index 0 highest, last index 0)', () => {
    for (const count of [2, 3, 4, 5, 6, 7, 10]) {
      const values = Array.from({ length: count }, (_, i) =>
        computeOpponentFan(count, i).fanZIndex,
      )
      expect(values[0]).toBe(count - 1)
      for (let i = 1; i < count; i++) {
        expect(values[i]).toBeLessThan(values[i - 1])
      }
      expect(values[count - 1]).toBe(0)
    }
  })

  it('fanZIndex=0 for count=1', () => {
    expect(computeOpponentFan(1, 0).fanZIndex).toBe(0)
  })

  it('interface no longer exposes handOffsetFraction, fanTrackRatio, arcYRatio', () => {
    const r = computeOpponentFan(3, 1)
    expect((r as unknown as Record<string, unknown>).handOffsetFraction).toBeUndefined()
    expect((r as unknown as Record<string, unknown>).fanTrackRatio).toBeUndefined()
    expect((r as unknown as Record<string, unknown>).arcYRatio).toBeUndefined()
  })

  it('CARD_W=112, CARD_H=156', () => {
    expect(CARD_W).toBe(112)
    expect(CARD_H).toBe(156)
  })
})

describe('player hand fan pure functions', () => {
  it('spreads five cards broadly with only a shallow arc', () => {
    expect(computePlayerHandFan(5, 0)).toEqual({
      fanX: -224,
      fanY: 6,
      fanRotation: -4.8,
    })
    expect(computePlayerHandFan(5, 2)).toEqual({
      fanX: 0,
      fanY: 0,
      fanRotation: 0,
    })
    expect(computePlayerHandFan(5, 4)).toEqual({
      fanX: 224,
      fanY: 6,
      fanRotation: 4.8,
    })
  })

  it('keeps a single player hand card level', () => {
    expect(computePlayerHandFan(1, 0)).toEqual({
      fanX: 0,
      fanY: 0,
      fanRotation: 0,
    })
  })
})

describe('BattleRow desktop interactions', () => {
  it('places the live EXTRA Deck count below the player break area and mirrors it for the opponent', () => {
    const bottomMarkup = renderToStaticMarkup(
      <BattleRow {...createProps({ position: 'bottom' })} />,
    )
    const topMarkup = renderToStaticMarkup(
      <BattleRow {...createProps({ position: 'top' })} />,
    )

    expect(bottomMarkup).toContain('class="side-zones"')
    expect(bottomMarkup).toContain('class="extra-zone resource-dock"')
    expect(bottomMarkup).toContain('EXTRA Deck 0 張')
    expect(bottomMarkup.indexOf('class="break-zone')).toBeLessThan(
      bottomMarkup.indexOf('class="extra-zone resource-dock"'),
    )
    expect(topMarkup.indexOf('class="extra-zone resource-dock"')).toBeLessThan(
      topMarkup.indexOf('class="break-zone'),
    )
  })

  it('shows only the owner their private EXTRA card names', () => {
    const game = createItemUsageDemoState(true)
    const extra: ExtraDeckCard = {
      id: 'BS8-005',
      instanceId: 'bs8-005-ui',
      name: 'Avatar of Ruin Cookie',
      type: 'extra',
      imageUrl: '/cards/bs8-005.webp',
    }
    game.players['player-one'].extraDeck = [extra]

    const ownerMarkup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-one',
          position: 'bottom',
          openResourceKind: 'extra',
        })}
      />,
    )
    const opponentMarkup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-one',
          position: 'top',
          openResourceKind: 'extra',
        })}
      />,
    )

    expect(ownerMarkup).toContain('Avatar of Ruin Cookie')
    expect(ownerMarkup).toContain('class="card-face extra-deck-card-image"')
    expect(ownerMarkup).toContain('src="/cards/bs8-005.webp"')
    expect(opponentMarkup).toContain('對手的 EXTRA Deck 內容為私密資訊。')
    expect(opponentMarkup).not.toContain('Avatar of Ruin Cookie')
    expect(opponentMarkup).not.toContain('extra-deck-card-image')
  })

  it('highlights only a currently playable EXTRA Deck card from the BS8-005 A/B fixture', () => {
    const playableMarkup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: createCardCheckDemoState('BS8-005'),
          playerId: 'player-one',
          position: 'bottom',
        })}
      />,
    )
    const blockedMarkup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: createCardNegativeDemoState('BS8-005'),
          playerId: 'player-one',
          position: 'bottom',
        })}
      />,
    )

    expect(playableMarkup).toContain('resource-summary is-extra-deck-ready')
    expect(playableMarkup).toContain('data-extra-deck-ready="true"')
    expect(playableMarkup).toContain('EXTRA 可登場')
    expect(blockedMarkup).not.toContain('is-extra-deck-ready')
    expect(blockedMarkup).toContain('data-extra-deck-ready="false"')
    expect(blockedMarkup).not.toContain('EXTRA 可登場')
  })

  it('marks a single battle cookie so its zone label can avoid the card', () => {
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps()} />,
    )

    expect(markup).toContain('combat-zone battle-count-1')
    expect(markup).toContain('combat-card-wrap is-single-slot is-left-slot')
  })

  it('marks two battle cookies with matching left and right action slots', () => {
    const game = createBattleState()
    const firstCookie = game.players['player-two'].battleArea[0]
    game.players['player-two'].battleArea.push({
      ...firstCookie,
      card: {
        ...firstCookie.card,
        id: 'attacker-right',
        instanceId: 'attacker-right',
      },
      hpCards: [],
      battleEntryId: 'attacker:right',
    })

    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-two',
          position: 'bottom',
        })}
      />,
    )

    expect(markup).toContain('combat-zone battle-count-2')
    expect(markup).toContain('combat-card-wrap is-left-slot')
    expect(markup).toContain('combat-card-wrap is-right-slot')
  })

  it('keeps an activatable skill visible beside an unaffordable attack hint', () => {
    const game = createBattleState()
    const activeCookie = game.players['player-two'].battleArea[0]
    const skill: CardSkill = {
      trigger: 'activate',
      oncePerTurn: false,
      yourTurn: false,
      restSource: false,
      cost: { energy: {} },
      text: 'Skill',
      effects: [],
    }
    activeCookie.card = {
      ...activeCookie.card,
      attackEnergyCost: { red: 2 },
      skill,
    }

    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-two',
          position: 'bottom',
        })}
      />,
    )

    expect(markup).toContain('combat-action-stack')
    expect(markup).toContain('energy-shortfall-hint')
    expect(markup).toContain('skill-action')
    expect(markup).toContain('combat-card-wrap is-single-slot is-left-slot')
  })

  it('shows both BS8-011 skill actions and hides them during attack payment', () => {
    const game = createBs8011DoubleSkillDemoState()
    const player = game.players['player-one']
    const readyMarkup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-one',
          position: 'bottom',
        })}
      />,
    )

    expect(readyMarkup.match(/class="skill-action"/g)).toHaveLength(2)
    expect(readyMarkup).toContain(
      'data-card-instance-id="player-one-BS8-011-double-a"',
    )
    expect(readyMarkup).toContain(
      'data-card-instance-id="player-one-BS8-011-double-b"',
    )

    const paymentMarkup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-one',
          position: 'bottom',
          selectedAttackerId: player.battleArea[0].card.instanceId,
          interactionLocked: false,
        })}
      />,
    )
    expect(paymentMarkup.match(/class="skill-action"/g)).toBeNull()
  })

  it('keeps the BS8-028 battle action disabled with the missing Break-entry reason', () => {
    const game = createCardNegativeDemoState('BS8-028@1')
    const markup = renderToStaticMarkup(<BattleRow {...createProps({ game })} />)
    expect(markup).toMatch(/class="skill-action"[^>]*disabled=""/)
    expect(markup).toContain('本回合尚未有我方餅乾從休息區登場。')
    expect(markup).toContain('aria-describedby="battle-skill-reason-')
  })

  it('enables BS8-028 initially and shows the once-per-turn reason after the real command resolves', () => {
    const game = createCardCheckDemoState('BS8-028@1')
    const source = game.players['player-one'].battleArea[0].card
    const ready = renderToStaticMarkup(<BattleRow {...createProps({ game })} />)
    expect(ready).toContain('class="skill-action"')
    expect(ready).not.toMatch(/class="skill-action"[^>]*disabled=""/)
    const pending = applyGameCommand(game, {
      kind: 'begin-activate-skill',
      playerId: 'player-one',
      sourceInstanceId: source.instanceId,
      trigger: 'activate',
      paymentIds: [],
    })
    const resolved = applyGameCommand(pending, {
      kind: 'resolve-ability-effect',
      playerId: 'player-one',
      targetIds: [],
    })
    const used = renderToStaticMarkup(<BattleRow {...createProps({ game: resolved })} />)
    expect(used).toMatch(/class="skill-action"[^>]*disabled=""/)
    expect(used).toContain('此張餅乾本回合已使用過技能（每回合一次）。')
  })

  it.each(['BS8-037', 'BS8-018', 'BS8-061'])('does not add a battle Activate button for %s OnPlay/faint/passive effects', (cardNumber) => {
    const game = createCardCheckDemoState(cardNumber)
    const markup = renderToStaticMarkup(<BattleRow {...createProps({ game })} />)
    expect(markup).not.toContain('class="skill-action"')
  })

  it('highlights an opponent attack preview and rests its selected support', () => {
    const game = createItemUsageDemoState(true)
    const player = game.players['player-one']
    const attackerId = player.battleArea[0].card.instanceId
    const supportId = player.supportArea[0].card.instanceId
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-one',
          position: 'top',
          selectedAttackerId: attackerId,
          selectedAttackPaymentIds: new Set([supportId]),
          interactionLocked: true,
        })}
      />,
    )

    expect(markup).toContain('card-face support-card is-rested is-selected')
    expect(markup).toContain('card-face  is-selected')
  })

  it('explains the BS4-024 forced attack target while choosing an attack target', () => {
    const game = createBattleState()
    const defenderEntry = game.players['player-one'].battleArea[0]
    const kumiho = {
      ...defenderEntry.card,
      id: 'BS4-024',
      instanceId: 'kumiho',
      name: 'Kumiho Cookie',
      level: 1,
      energyColor: 'yellow' as const,
      skill: {
        trigger: 'passive' as const,
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: {} },
        text: "If there is a Yellow LV.3 Cookie in your battle area, your opponent's Cookies can only attack this Cookie.",
        effects: [
          {
            kind: 'redirect-attack' as const,
            target: { side: 'self' as const, min: 1, max: 1, sourceOnly: true },
            condition: {
              kind: 'battle-area-has-color' as const,
              side: 'self' as const,
              color: 'yellow' as const,
              level: 3,
            },
          },
        ],
      },
    }
    const yellowLevelThree = {
      ...defenderEntry.card,
      id: 'yellow-lv3',
      instanceId: 'yellow-lv3',
      name: 'Yellow Level 3 Cookie',
      level: 3,
      energyColor: 'yellow' as const,
    }
    game.players['player-one'].battleArea = [
      { ...defenderEntry, card: kumiho },
      { ...defenderEntry, card: yellowLevelThree, battleEntryId: 'yellow-lv3:battle:2' },
    ]

    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-one',
          position: 'top',
          selectedAttackerId: 'attacker',
          attackTargetingActive: true,
          attackPaymentValid: true,
        })}
      />,
    )

    expect(markup).toContain(
      '目標限制：因「Kumiho Cookie」的被動效果（場上有黃色 LV.3 餅乾），對手只能攻擊「Kumiho Cookie」。',
    )
    expect(markup).toContain('is-attack-target-restricted')
    expect(markup).toContain('Yellow Level 3 Cookie：目標限制')
  })

  it('keeps legal hand actions hidden until the card is selected', () => {
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps()} />,
    )

    expect(markup).not.toContain('hand-card-actions')
    expect(markup).not.toContain('>使用<')
  })

  it('shows one contextual hand action for the selected card', () => {
    const game = createItemUsageDemoState(true)
    const selectedCardId = game.players['player-one'].hand[0].instanceId
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          selectedHandCardId: selectedCardId,
          onSelectHandCard: () => undefined,
        })}
      />,
    )

    expect(markup).toContain('hand-card-wrap is-selected')
    expect(markup).toContain('hand-card-actions')
    expect(markup).toContain('>使用<')
    expect(markup).toContain('>詳情<')
  })

  it('keeps Special Play reachable when the battle area is full', () => {
    const game = createBs11115SpecialPlayDemoState('BS11-115', false)
    const sourceId = game.players['player-one'].hand[0].instanceId
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          selectedHandCardId: sourceId,
          onSelectHandCard: () => undefined,
          onSpecialPlayCookie: () => undefined,
        })}
      />,
    )

    expect(markup).toContain('hand-card-wrap is-selected is-actionable')
    expect(markup).toContain('>特殊登場<')
    expect(markup).toContain('>詳情<')
  })

  // BS3-025（Golden Cheese Cookie）這類技能允許來源在休息區發動
  // （skill.fromBreakArea）。使用者回報過看不到發動入口：常駐的
  // 小格子（.break-cards，格子很窄）過去也塞了一個「啟動技能」按鈕，
  // 但玩家更自然會先點「休息區摘要」看清楚卡牌內容，若彈出視窗
  // （.break-popover）沒有發動按鈕，玩家會以為技能無法發動。使用者
  // 之後又指出小格子上的按鈕本身「影響視覺上體感」，所以發動入口統一
  // 收在彈出視窗，小格子只保留純視覺摘要。
  const fromBreakAreaSkill: CardSkill = {
    trigger: 'activate',
    oncePerTurn: false,
    yourTurn: true,
    restSource: false,
    fromBreakArea: true,
    oncePerGame: true,
    cost: { energy: {} },
    text: 'Skill',
    effects: [{ kind: 'break-source-to-battle', hpCount: 1 }],
  }

  it('does not render an activate-skill button on the compact break-area card chip', () => {
    const game = createBattleState()
    game.activePlayerId = 'player-one'
    game.phase = 'main'
    game.players['player-one'].breakArea = [
      {
        ...game.players['player-one'].battleArea[0].card,
        instanceId: 'bs3-025-in-break',
        skill: fromBreakAreaSkill,
      },
    ]

    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-one',
          position: 'bottom',
        })}
      />,
    )

    expect(markup).toContain('break-cards')
    expect(markup).not.toContain('啟動技能')
  })

  it('renders an activate-skill button for a fromBreakArea skill inside the break-area popover', () => {
    const game = createBattleState()
    game.activePlayerId = 'player-one'
    game.phase = 'main'
    game.players['player-one'].breakArea = [
      {
        ...game.players['player-one'].battleArea[0].card,
        instanceId: 'bs3-025-in-break',
        skill: fromBreakAreaSkill,
      },
    ]

    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-one',
          position: 'bottom',
          openResourceKind: 'break',
          onToggleResource: () => undefined,
        })}
      />,
    )

    expect(markup).toContain('break-popover')
    expect(markup).toContain('resource-card-entry')
    expect(markup).toContain('啟動技能')
  })

  it('renders compact resource summaries and an anchored resource popover', () => {
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          openResourceKind: 'deck',
          onToggleResource: () => undefined,
        })}
      />,
    )

    expect(markup).toContain('resource-summary')
    expect(markup).toContain('resource-popover')
    expect(markup).toContain('牌庫剩餘')
  })

  it('renders scan-friendly active status and resource stats', () => {
    const baseGame = createItemUsageDemoState(true)
    const sampleCard = baseGame.players['player-one'].hand[0]
    const game = {
      ...baseGame,
      players: {
        ...baseGame.players,
        'player-one': {
          ...baseGame.players['player-one'],
          deck: [sampleCard, sampleCard],
          discardPile: [sampleCard],
        },
      },
    }
    const markup = renderToStaticMarkup(<BattleRow {...createProps({ game })} />)

    expect(markup).toContain('row-status" data-active="true"')
    expect(markup).toContain('row-stat-status is-active')
    expect(markup).toContain('aria-label="手牌 1"')
    expect(markup).toContain('aria-label="玩家牌庫 2 張"')
    expect(markup).toContain('title="棄牌區 1 張"')
  })

  it('renders waiting status and stats for an inactive row', () => {
    const baseGame = createItemUsageDemoState(true)
    const sampleCard = baseGame.players['player-one'].hand[0]
    const game = {
      ...baseGame,
      players: {
        ...baseGame.players,
        'player-two': {
          ...baseGame.players['player-two'],
          hand: [sampleCard, sampleCard],
          deck: [sampleCard],
          discardPile: [sampleCard, sampleCard, sampleCard],
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-two',
          position: 'top',
        })}
      />,
    )

    expect(markup).toContain('row-status" data-active="false"')
    expect(markup).toContain('row-stat-status is-waiting')
    expect(markup).toContain('aria-label="手牌 2"')
    expect(markup).toContain('aria-label="AI 對手牌庫 1 張"')
    expect(markup).toContain('title="棄牌區 3 張"')
  })

  it('does not offer an item action when the payment is unavailable', () => {
    const game = {
      ...createItemUsageDemoState(false),
      phase: 'main' as const,
    }
    const selectedCardId = game.players['player-one'].hand[0].instanceId
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          selectedHandCardId: selectedCardId,
          onSelectHandCard: () => undefined,
        })}
      />,
    )

    expect(markup).not.toContain('hand-card-actions')
    expect(markup).not.toContain('>使用<')
  })

  it('does not offer a stage action when the placement payment is unavailable', () => {
    const payableState = createStageUsageDemoState(true)
    const game = {
      ...payableState,
      players: {
        ...payableState.players,
        'player-one': {
          ...payableState.players['player-one'],
          supportArea: [],
        },
      },
    }
    const selectedCardId = game.players['player-one'].hand[0].instanceId
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          selectedHandCardId: selectedCardId,
          onSelectHandCard: () => undefined,
        })}
      />,
    )

    expect(markup).not.toContain('hand-card-actions')
    expect(markup).not.toContain('>放置<')
  })

  it.each([false, true])('shows the real BS8-027 Break action and its rules-layer reason (blocked: %s)', (blocked) => {
    const game = blocked
      ? createCardNegativeDemoState('BS8-027', { preferSkillSurface: true })
      : createCardCheckDemoState('BS8-027', { preferSkillSurface: true })
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps({ game, openResourceKind: 'break' })} />,
    )
    expect(markup).toContain('啟動技能')
    if (blocked) {
      expect(markup).toMatch(/class="skill-action"[^>]*disabled=""/)
      expect(markup).toContain('skill-unavailable-reason')
      expect(markup).toContain('棄牌區沒有可選擇的「Golden Cheese Cookie」，無法支付選擇目標的代價。')
      expect(markup).toContain('aria-describedby="break-skill-reason-')
    } else {
      expect(markup).not.toMatch(/class="skill-action"[^>]*disabled=""/)
      expect(markup).not.toContain('skill-unavailable-reason')
    }
  })

  it('does not add a Break skill action for ordinary Cookies without a Break skill', () => {
    const game = createCardCheckDemoState('BS8-026')
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps({ game, openResourceKind: 'break' })} />,
    )
    expect(markup).toContain('break-popover')
    expect(markup).not.toContain('啟動技能')
    expect(markup).not.toContain('skill-unavailable-reason')
  })

  it('shows BS6-107 Machine Room activation after a trash Cookie was played', () => {
    const game = createBattleState()
    game.activePlayerId = 'player-one'
    game.phase = 'main'
    game.players['player-one'].stage = {
      card: {
        id: 'BS6-107',
        instanceId: 'BS6-107-stage-1',
        name: 'TBD Machine Room',
        type: 'stage',
        stageAbility: {
          placementCost: { purple: 1 },
          cost: { purple: 1 },
          text: 'During this turn, if a Cookie was played from your trash, all of your opponent Cookies receive 1 damage.',
          restSource: true,
          effects: [
            {
              kind: 'damage-all',
              amount: 1,
              side: 'opponent',
              condition: { kind: 'cookie-played-from-trash-this-turn' },
            },
          ],
        },
      },
      rested: false,
    }
    game.players['player-one'].supportArea = [
      {
        card: item('purple-pay', 'purple'),
        rested: false,
      },
    ]

    const blockedMarkup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          playerId: 'player-one',
          position: 'bottom',
        })}
      />,
    )
    expect(blockedMarkup).not.toContain('stage-quick-action')

    const eligibleMarkup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: {
            ...game,
            cookiesPlayedFromTrashThisTurn: { 'player-one': true },
          },
          playerId: 'player-one',
          position: 'bottom',
        })}
      />,
    )
    expect(eligibleMarkup).toContain('class="stage-quick-action"')
    expect(eligibleMarkup).toContain('>啟動<')
  })

  it('marks support cards as selectable for a support-to-trash skill cost', () => {
    const game = createItemUsageDemoState(true)
    const supportId =
      game.players['player-one'].supportArea[0].card.instanceId
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          skillCostSupportTargetIds: new Set([supportId]),
          selectedSkillCostSupportIds: new Set([supportId]),
          onSkillCostSupport: () => undefined,
        })}
      />,
    )

    expect(markup).toContain('support-card is-selected is-targetable')
    expect(markup).toContain('aria-label="選擇')
  })

  it('distinguishes energy payment from support-to-trash targets', () => {
    const baseGame = createItemUsageDemoState(true)
    const firstSupport =
      baseGame.players['player-one'].supportArea[0]
    const secondSupport = {
      ...firstSupport,
      card: {
        ...firstSupport.card,
        instanceId: `${firstSupport.card.instanceId}-cost`,
        name: '技能代價支援卡',
      },
    }
    const game = {
      ...baseGame,
      players: {
        ...baseGame.players,
        'player-one': {
          ...baseGame.players['player-one'],
          supportArea: [firstSupport, secondSupport],
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          interactionLocked: true,
          skillPaymentTargetIds: new Set([
            firstSupport.card.instanceId,
          ]),
          skillCostSupportTargetIds: new Set([
            secondSupport.card.instanceId,
          ]),
          onSkillPayment: () => undefined,
          onSkillCostSupport: () => undefined,
        })}
      />,
    )

    expect(markup).toContain('支付技能能量')
    expect(markup).toContain('作為技能代價')
  })

  it('uses item wording for item energy payment aria labels', () => {
    const game = createItemUsageDemoState(true)
    const supportId = game.players['player-one'].supportArea[0].card.instanceId
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game,
          interactionLocked: true,
          skillPaymentLabel: '物品',
          skillPaymentTargetIds: new Set([supportId]),
          onSkillPayment: () => undefined,
        })}
      />,
    )

    expect(markup).toContain('支付物品能量')
    expect(markup).not.toContain('支付技能能量')
  })

  it('renders opponent hand cards in field-stack with opponent-hand-card class, concealed, no is-selected', () => {
    const game = createItemUsageDemoState(true)
    const opponentHand = Array.from({ length: 3 }, (_, i) => ({
      id: `opp-${i}`,
      instanceId: `opp-${i}`,
      name: `對手牌${i}`,
      type: 'cookie' as const,
      hp: 3,
      attack: 2,
      speed: 1,
      energyCost: { red: 1 },
      skill: undefined,
    }))
    const gameWithOppHand = {
      ...game,
      players: {
        ...game.players,
        'player-two': {
          ...game.players['player-two'],
          hand: opponentHand,
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: gameWithOppHand,
          playerId: 'player-two',
          position: 'top',
        })}
      />,
    )
    expect(markup).toContain('opponent-hand-card')
    expect(markup).toContain('card-back.png')
    const topHandArea = markup.match(/hand-fan top-hand[\s\S]*?(?=<\/section>)/)
    expect(topHandArea).not.toBeNull()
    expect(topHandArea![0]).not.toContain('is-selected')
    expect(topHandArea![0]).not.toContain('hand-card-actions')
  })

  it('opponent hand section never emits is-selected class', () => {
    const game = createItemUsageDemoState(true)
    const opponentHand = Array.from({ length: 2 }, (_, i) => ({
      id: `opp-${i}`,
      instanceId: `opp-${i}`,
      name: `對手牌${i}`,
      type: 'cookie' as const,
      hp: 3,
      attack: 2,
      speed: 1,
      energyCost: { red: 1 },
      skill: undefined,
    }))
    const gameWithOppHand = {
      ...game,
      players: {
        ...game.players,
        'player-two': {
          ...game.players['player-two'],
          hand: opponentHand,
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: gameWithOppHand,
          playerId: 'player-two',
          position: 'top',
          selectedHandCardId: opponentHand[0].instanceId,
        })}
      />,
    )
    const topHandArea = markup.match(/hand-fan top-hand[\s\S]*?(?=<\/section>)/)
    expect(topHandArea).not.toBeNull()
    expect(topHandArea![0]).not.toContain('is-selected')
  })

  it('sets --safety-ratio on .hand-fan.top-hand container (fanTrackRatio removed)', () => {
    const game = createItemUsageDemoState(true)
    const opponentHand = Array.from({ length: 3 }, (_, i) => ({
      id: `opp-${i}`,
      instanceId: `opp-${i}`,
      name: `對手牌${i}`,
      type: 'cookie' as const,
      hp: 3,
      attack: 2,
      speed: 1,
      energyCost: { red: 1 },
      skill: undefined,
    }))
    const gameWithOppHand = {
      ...game,
      players: {
        ...game.players,
        'player-two': {
          ...game.players['player-two'],
          hand: opponentHand,
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: gameWithOppHand,
          playerId: 'player-two',
          position: 'top',
        })}
      />,
    )
    expect(markup).toContain('--safety-ratio')
    expect(markup).not.toContain('--fan-track-ratio')
    expect(markup).not.toContain('--hand-offset-fraction')
    expect(markup).not.toContain('--arc-y-ratio')
  })

  it('renders .single-card class when opponent has exactly 1 hand card', () => {
    const game = createItemUsageDemoState(true)
    const singleCard = [{
      id: 'opp-single',
      instanceId: 'opp-single',
      name: '單張',
      type: 'cookie' as const,
      hp: 3,
      attack: 2,
      speed: 1,
      energyCost: { red: 1 },
      skill: undefined,
    }]
    const gameWithOppHand = {
      ...game,
      players: {
        ...game.players,
        'player-two': {
          ...game.players['player-two'],
          hand: singleCard,
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: gameWithOppHand,
          playerId: 'player-two',
          position: 'top',
        })}
      />,
    )
    expect(markup).toContain('single-card')
  })

  it('renders no top-hand div when opponent has 0 hand cards', () => {
    const game = createItemUsageDemoState(true)
    const gameWithEmptyHand = {
      ...game,
      players: {
        ...game.players,
        'player-two': {
          ...game.players['player-two'],
          hand: [],
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: gameWithEmptyHand,
          playerId: 'player-two',
          position: 'top',
        })}
      />,
    )
    expect(markup).not.toContain('class="hand-fan top-hand"')
  })

  it('top-hand is rendered inside .field-stack as child element', () => {
    const game = createItemUsageDemoState(true)
    const opponentHand = Array.from({ length: 2 }, (_, i) => ({
      id: `opp-${i}`,
      instanceId: `opp-${i}`,
      name: `對手牌${i}`,
      type: 'cookie' as const,
      hp: 3,
      attack: 2,
      speed: 1,
      energyCost: { red: 1 },
      skill: undefined,
    }))
    const gameWithOppHand = {
      ...game,
      players: {
        ...game.players,
        'player-two': {
          ...game.players['player-two'],
          hand: opponentHand,
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: gameWithOppHand,
          playerId: 'player-two',
          position: 'top',
        })}
      />,
    )
    const fieldStackOpen = markup.indexOf('<div class="field-stack"')
    const utilityZonesOpen = markup.indexOf('<div class="utility-zones"')
    expect(fieldStackOpen).toBeGreaterThan(-1)
    expect(utilityZonesOpen).toBeGreaterThan(-1)
    const fieldStackContent = markup.slice(fieldStackOpen, utilityZonesOpen)
    expect(fieldStackContent).toContain('top-hand')
  })

  it('renders opponent hand CardFace with opponent-oriented-card class for 180deg rotation', () => {
    const game = createItemUsageDemoState(true)
    const opponentHand = Array.from({ length: 3 }, (_, i) => ({
      id: `opp-${i}`,
      instanceId: `opp-${i}`,
      name: `對手牌${i}`,
      type: 'cookie' as const,
      hp: 3,
      attack: 2,
      speed: 1,
      energyCost: { red: 1 },
      skill: undefined,
    }))
    const gameWithOppHand = {
      ...game,
      players: {
        ...game.players,
        'player-two': {
          ...game.players['player-two'],
          hand: opponentHand,
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: gameWithOppHand,
          playerId: 'player-two',
          position: 'top',
        })}
      />,
    )
    expect(markup).toContain('opponent-oriented-card')
  })

  it('opponent hand cards set horizontal offset, aligned depth, and stacking custom properties', () => {
    const game = createItemUsageDemoState(true)
    const opponentHand = Array.from({ length: 3 }, (_, i) => ({
      id: `opp-${i}`,
      instanceId: `opp-${i}`,
      name: `對手牌${i}`,
      type: 'cookie' as const,
      hp: 3,
      attack: 2,
      speed: 1,
      energyCost: { red: 1 },
      skill: undefined,
    }))
    const gameWithOppHand = {
      ...game,
      players: {
        ...game.players,
        'player-two': {
          ...game.players['player-two'],
          hand: opponentHand,
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: gameWithOppHand,
          playerId: 'player-two',
          position: 'top',
        })}
      />,
    )
    expect(markup).not.toContain('--opponent-angle')
    expect(markup).toContain('--opponent-x')
    expect(markup).toContain('--opponent-y')
    expect(markup).toContain('--fan-z-index')
    expect(markup).not.toContain('--hand-offset-fraction')
    expect(markup).not.toContain('--arc-y-ratio')
  })

  it('opponent hand fanZIndex renders decreasing values in markup (index 0 highest)', () => {
    const game = createItemUsageDemoState(true)
    const opponentHand = Array.from({ length: 6 }, (_, i) => ({
      id: `opp-${i}`,
      instanceId: `opp-${i}`,
      name: `對手牌${i}`,
      type: 'cookie' as const,
      hp: 3,
      attack: 2,
      speed: 1,
      energyCost: { red: 1 },
      skill: undefined,
    }))
    const gameWithOppHand = {
      ...game,
      players: {
        ...game.players,
        'player-two': {
          ...game.players['player-two'],
          hand: opponentHand,
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: gameWithOppHand,
          playerId: 'player-two',
          position: 'top',
        })}
      />,
    )
    // fanZIndex values: index 0 → 5, index 1 → 4, ..., index 5 → 0
    const zIndexMatches = markup.match(/--fan-z-index:\s*(\d+)/g)
    expect(zIndexMatches).not.toBeNull()
    const values = zIndexMatches!.map((m) => parseInt((m.match(/\d+/) ?? ['0'])[0], 10))
    expect(values).toHaveLength(6)
    expect(values[0]).toBe(5)
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeLessThan(values[i - 1])
    }
    expect(values[values.length - 1]).toBe(0)
  })

  it('opponent hand wrappers do NOT set conflicting inline left/top/transform-origin (CSS contract)', () => {
    const game = createItemUsageDemoState(true)
    const opponentHand = Array.from({ length: 3 }, (_, i) => ({
      id: `opp-${i}`,
      instanceId: `opp-${i}`,
      name: `對手牌${i}`,
      type: 'cookie' as const,
      hp: 3,
      attack: 2,
      speed: 1,
      energyCost: { red: 1 },
      skill: undefined,
    }))
    const gameWithOppHand = {
      ...game,
      players: {
        ...game.players,
        'player-two': {
          ...game.players['player-two'],
          hand: opponentHand,
        },
      },
    }
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({
          game: gameWithOppHand,
          playerId: 'player-two',
          position: 'top',
        })}
      />,
    )
    // Each opponent-hand-card wrapper should be a div with hand-card-wrap opponent-hand-card class
    // Extract style blocks of opponent-hand-card wrappers
    const cardDivs = markup.match(/<div class="hand-card-wrap opponent-hand-card[^"]*" style="[^"]*--opponent-x[^"]*"/g)
    expect(cardDivs).not.toBeNull()
    for (const div of cardDivs!) {
      // Should NOT contain inline left:, top:, bottom:, or transform-origin:
      expect(div).not.toMatch(/\bleft\s*:/)
      expect(div).not.toMatch(/\btop\s*:/)
      expect(div).not.toMatch(/\bbottom\s*:/)
      expect(div).not.toMatch(/\btransform-origin\s*:/)
    }
  })
})

describe('equipped item badge', () => {
  it('shows a badge with a name tooltip when a battle cookie has an equipped card', () => {
    const game = createBattleState()
    const cookie = game.players['player-two'].battleArea[0]
    cookie.equippedCards = [
      {
        id: 'BS3-019',
        instanceId: 'soul-jam-1',
        name: 'Soul Jam: Light of Passion',
        type: 'item',
      },
    ]

    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({ game, playerId: 'player-two', position: 'bottom' })}
      />,
    )

    expect(markup).toContain('badge-equip')
    expect(markup).toContain('已裝備：Soul Jam: Light of Passion')
  })

  it('lists every equipped card name in the tooltip when there is more than one', () => {
    const game = createBattleState()
    const cookie = game.players['player-two'].battleArea[0]
    cookie.equippedCards = [
      { id: 'BS3-019', instanceId: 'soul-jam-1', name: 'Soul Jam: Light of Passion', type: 'item' },
      { id: 'BS3-091', instanceId: 'soul-jam-2', name: 'Soul Jam: Light of Truth', type: 'item' },
    ]

    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({ game, playerId: 'player-two', position: 'bottom' })}
      />,
    )

    expect(markup).toContain('已裝備：Soul Jam: Light of Passion、Soul Jam: Light of Truth')
  })

  it('omits the badge when the cookie has no equipped cards', () => {
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps()} />,
    )

    expect(markup).not.toContain('badge-equip')
  })
})

describe('awakened Cookie HP display', () => {
  it('shows current HP and the awakening bonus after the real EXTRA command, not 6/2', () => {
    const initial = createCardCheckDemoState('BS8-027')
    const extra = initial.players['player-one'].extraDeck![0]
    const game = applyGameCommand(initial, {
      kind: 'play-extra-deck-cookie',
      playerId: 'player-one',
      instanceId: extra.instanceId,
    })
    const awakened = game.players['player-one'].battleArea[0]
    expect(awakened.hpCards).toHaveLength(6)
    expect(awakened.card.extraDeckOrigin).toBe('awakened')
    expect(awakened.card.awakenHpBonus).toBe(2)

    const markup = renderToStaticMarkup(<BattleRow {...createProps({ game })} />)
    expect(markup).toContain('目前 HP 6；覺醒HP +2')
    expect(markup).toContain('<strong>6<br/><small>覺醒HP +2</small></strong>')
    expect(markup).not.toContain('6/2')
  })

  it('keeps ordinary Cookies on the existing current/printed HP display', () => {
    const game = createCardCheckDemoState('BS8-026')
    const cookie = game.players['player-one'].battleArea[0]
    const markup = renderToStaticMarkup(<BattleRow {...createProps({ game })} />)
    expect(markup).toContain(`${cookie.hpCards.length}/${cookie.card.hp}`)
    expect(markup).not.toContain('覺醒HP')
  })

  it.each(['BS8-027', 'BS8-104'] as const)(
    'shows the previous Cookie card for every formal Awakened EXTRA route (%s)',
    (cardNumber) => {
      const initial = createCardCheckDemoState(cardNumber)
      const extra = initial.players['player-one'].extraDeck?.[0]
      expect(extra).toBeDefined()

      const game = applyGameCommand(initial, {
        kind: 'play-extra-deck-cookie',
        playerId: 'player-one',
        instanceId: extra!.instanceId,
      })
      const awakened = game.players['player-one'].battleArea[0]
      const underlay = awakened.awakenedUnderlay?.[0]
      expect(underlay).toBeDefined()

      const markup = renderToStaticMarkup(<BattleRow {...createProps({ game })} />)
      expect(markup).toContain('class="awakened-underlay-preview"')
      expect(markup).toContain('class="awakened-underlay-label">覺醒前</span>')
      expect(markup).toContain(`覺醒前卡牌：${underlay!.name}`)
      expect(markup).toContain(`查看覺醒前卡牌：${underlay!.name}`)
      expect(markup).toContain(`>${underlay!.name}</small>`)
    },
  )
})

describe('attack modifier tooltip', () => {
  it('shows a tooltip naming the source card when attack is currently modified', () => {
    const game = createBattleState()
    game.attackModifiers = [
      {
        sourceInstanceId: 'defender',
        targetInstanceId: 'attacker',
        amount: -2,
        expiresAfterTurn: null,
      },
    ]

    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({ game, playerId: 'player-two', position: 'bottom' })}
      />,
    )

    expect(markup).toContain('badge-atk')
    expect(markup).toContain('基礎攻擊力 3，目前 1（defender -2）')
  })

  it('omits the tooltip when the cookie has no active attack modifier', () => {
    const markup = renderToStaticMarkup(
      <BattleRow
        {...createProps({ game: createBattleState(), playerId: 'player-two', position: 'bottom' })}
      />,
    )

    expect(markup).toContain('badge-atk')
    expect(markup).not.toContain('基礎攻擊力')
  })
})

describe('BS9-010 permanent face-up HP display', () => {
  it.each(['player-one', 'player-two'] as const)('renders only the public bottom HP for %s', (viewer) => {
    let game = createCardCheckDemoState('BS9-010')
    const sourceId = game.players['player-one'].extraDeck![0].instanceId
    const publicCard = game.players['player-two'].hand[0]
    game = applyGameCommand(game, { kind: 'play-extra-deck-cookie', playerId: 'player-one', instanceId: sourceId })
    game = applyGameCommand(game, { kind: 'activate-skill', playerId: 'player-one', sourceInstanceId: sourceId,
      trigger: 'on-play', paymentIds: [], effectTargets: [['player-two-hidden-hand-0']] })
    const visibleGame = maskGameStateForViewer(game, viewer)
    const sourceCookie = visibleGame.players['player-one'].battleArea.find((cookie) => cookie.card.instanceId === sourceId)!
    const markup = renderToStaticMarkup(<BattleRow {...createProps({
      game: { ...visibleGame, players: { ...visibleGame.players, 'player-one': {
        ...visibleGame.players['player-one'], battleArea: [sourceCookie],
      } } }, playerId: 'player-one', position: viewer === 'player-one' ? 'bottom' : 'top',
    })} />)
    const hpButtons = [...markup.matchAll(/<button class="card-face hp-card[^>]*>[\s\S]*?<\/button>/g)].map((entry) => entry[0])
    expect(hpButtons).toHaveLength(5)
    expect(hpButtons[0]).toContain(`title="${publicCard.name}"`)
    expect(hpButtons[0]).toContain(publicCard.imageUrl)
    expect(hpButtons.slice(1).every((button) => button.includes('title="未公開卡牌"'))).toBe(true)
  })
})

describe('temporary Cookie level display', () => {
  it('shows the effective LV only while Licorice is level-shifted in battle', () => {
    const before = renderToStaticMarkup(<BattleRow {...createProps({
      game: createBs11092ActivateDemoState(false), playerId: 'player-one', position: 'bottom',
    })} />)
    const after = renderToStaticMarkup(<BattleRow {...createProps({
      game: createBs11092ActivateDemoState(true), playerId: 'player-one', position: 'bottom',
    })} />)
    expect(before).not.toContain('class="badge-level"')
    expect(after).toContain('class="badge-level"')
    expect(after).toContain('目前 LV 1；卡面 LV 2')
    expect(after).toContain('LV 1')
  })
})

describe('HP flip chain reveal indicator', () => {
  const revealedCard = {
    id: 'revealed-hp',
    instanceId: 'revealed-hp',
    name: 'Revealed HP Card',
    type: 'item' as const,
  }

  const flipRevealedCard = {
    ...revealedCard,
    id: 'revealed-hp-flip',
    instanceId: 'revealed-hp-flip',
    flip: { text: 'FLIP effect', cost: {}, effects: [] },
  }

  const withPendingBattle = (
    game: GameState,
    overrides: Partial<PendingBattle>,
  ): GameState =>
    ({
      ...game,
      pendingBattle: {
        attackerPlayerId: 'player-two',
        defenderPlayerId: 'player-one',
        attackerInstanceId: 'p2-cookie',
        targetInstanceId: 'p1-cookie',
        declaredDamage: 1,
        remainingDamage: 0,
        stage: 'damage',
        trapUsed: false,
        revealedHpCard: revealedCard,
        preventKnockoutTargetIds: [],
        faintedColors: [],
        attackEffects: [],
        attackEffectIndex: 0,
        ...overrides,
      },
    }) as GameState

  it('shows the revealed HP card face-up while stage is damage', () => {
    const game = withPendingBattle(createItemUsageDemoState(true), {})
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps({ game, playerId: 'player-one', position: 'bottom' })} />,
    )
    expect(markup).toContain('hp-reveal-indicator')
    expect(markup).not.toContain('hp-reveal-flip-badge')
  })

  it('shows a FLIP badge when the revealed card has a flip ability', () => {
    const game = withPendingBattle(createItemUsageDemoState(true), {
      stage: 'flip',
      revealedHpCard: flipRevealedCard,
    })
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps({ game, playerId: 'player-one', position: 'bottom' })} />,
    )
    expect(markup).toContain('hp-reveal-indicator')
    expect(markup).toContain('hp-reveal-flip-badge')
  })

  it('does not show the indicator for a cookie that is not the damage target', () => {
    const game = withPendingBattle(createItemUsageDemoState(true), {
      targetInstanceId: 'p2-cookie',
      damageTargetInstanceId: 'p2-cookie',
    })
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps({ game, playerId: 'player-one', position: 'bottom' })} />,
    )
    expect(markup).not.toContain('hp-reveal-indicator')
  })

  it('does not show the indicator outside damage/flip stages', () => {
    const game = withPendingBattle(createItemUsageDemoState(true), {
      stage: 'trap',
    })
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps({ game, playerId: 'player-one', position: 'bottom' })} />,
    )
    expect(markup).not.toContain('hp-reveal-indicator')
  })

  it('marks the declared target throughout the attack response', () => {
    const game = withPendingBattle(createItemUsageDemoState(true), {
      stage: 'trap',
    })
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps({ game, playerId: 'player-one', position: 'bottom' })} />,
    )

    expect(markup).toContain('combat-card-wrap is-attack-target')
  })

  it('marks the defender as active while an opponent attack awaits a response', () => {
    const game = {
      ...withPendingBattle(createItemUsageDemoState(true), {
        stage: 'trap',
      }),
      activePlayerId: 'player-two' as const,
    }
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps({ game, playerId: 'player-one', position: 'bottom' })} />,
    )

    expect(markup).toContain('row-status" data-active="true"')
    expect(markup).toContain('row-stat-status is-active')
    expect(markup).toContain('aria-label="玩家狀態：行動中，手牌 1"')
  })

  it('does not show the indicator when there is no pending battle', () => {
    const game = createItemUsageDemoState(true)
    const markup = renderToStaticMarkup(
      <BattleRow {...createProps({ game, playerId: 'player-one', position: 'bottom' })} />,
    )
    expect(markup).not.toContain('hp-reveal-indicator')
  })
})

it('keeps both opening hands off the table until order confirmation without changing state', () => {
  const game = createDemoSetupGame('player-one')
  const before = JSON.stringify(game)
  for (const playerId of ['player-one', 'player-two'] as const) {
    const player = game.players[playerId]
    const props = createProps({game,playerId,position:playerId === 'player-one' ? 'bottom' : 'top',openingHandPending:true})
    const pending = renderToStaticMarkup(<BattleRow {...props} />)
    expect(pending).not.toContain('data-hand-slot=')
    expect(pending).toContain(`手牌 0`)
    expect(pending).toContain(`牌庫剩餘 ${player.deck.length + player.hand.length} 張`)
    const confirmed = renderToStaticMarkup(<BattleRow {...props} openingHandPending={false} />)
    expect(confirmed.match(/data-hand-slot=/g)).toHaveLength(player.hand.length)
  }
  expect(JSON.stringify(game)).toBe(before)
})

it('shows Deck Refresh (<=6) and Break LV.10 (>=7) danger indicators without breaking normal zones', () => {
  const base = createItemUsageDemoState(true)
  const player = base.players['player-one']
  const safeGame: GameState = {
    ...base,
    players: {
      ...base.players,
      'player-one': {
        ...player,
        deck: Array.from({ length: 10 }, (_, idx) => ({
          ...player.deck[0],
          instanceId: `safe-deck-${idx}`,
        })),
        breakArea: [],
      },
    },
  }
  const safeHtml = renderToStaticMarkup(
    <BattleRow {...createProps({ game: safeGame, playerId: 'player-one', position: 'bottom' })} />,
  )
  expect(safeHtml).not.toContain('data-testid="deck-danger-badge"')
  expect(safeHtml).not.toContain('data-testid="break-danger-badge"')

  const highLvCookie = {
    ...player.battleArea[0].card,
    level: 4,
  }
  const dangerGame: GameState = {
    ...base,
    players: {
      ...base.players,
      'player-one': {
        ...player,
        deck: player.deck.slice(0, 6),
        breakArea: [
          { ...highLvCookie, instanceId: 'brk-1', level: 4 },
          { ...highLvCookie, instanceId: 'brk-2', level: 3 },
        ],
      },
    },
  }
  const dangerHtml = renderToStaticMarkup(
    <BattleRow {...createProps({ game: dangerGame, playerId: 'player-one', position: 'bottom' })} />,
  )
  expect(dangerHtml).toContain('data-deck-danger="true"')
  expect(dangerHtml).toContain('data-testid="deck-danger-badge"')
  expect(dangerHtml).toContain('data-break-danger="true"')
  expect(dangerHtml).toContain('data-testid="break-danger-badge"')
})
