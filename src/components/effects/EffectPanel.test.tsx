/// @vitest-environment jsdom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CardEffect, CookieCard, EnergyColor, GameCard } from '../../game'
import { createBs12CreamSodaDemoState, createBs12PhotocardDemoState, createBs12RainbowHeadphonesDemoState, createBs12SummerSodaDemoState, createCardCheckDemoState } from '../../game/demo'
import { applyGameCommand, getEffectSelectionCandidates } from '../../game'
import { EffectPanel } from './EffectPanel'
import type { PendingEffect } from './effectUiTypes'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const scrollIntoViewMock = vi.fn()
Element.prototype.scrollIntoView = scrollIntoViewMock

it.each([true, false])('085 explains the threshold and source shuffle before its untargeted payment: %s', effectConditionMet => {
  const state = createBs12RainbowHeadphonesDemoState(effectConditionMet ? 'positive' : 'four')
  const source = state.players['player-one'].hand[0]
  const ability = source.item!
  const pending = createPendingEffect({ sourceCard: source, sourceKind: 'item', effects: ability.effects,
    skill: { trigger: 'activate', oncePerTurn: false, yourTurn: false, restSource: false, cost: ability.cost, text: ability.text, effects: ability.effects } })
  const html = renderToStaticMarkup(<EffectPanel pendingEffect={pending} currentEffect={ability.effects[0]} effectConditionMet={effectConditionMet}
    effectHistory={[]} onConfirm={vi.fn()} onSkip={vi.fn()} paymentCandidates={[state.players['player-one'].supportArea[0].card]} selectedPaymentIds={new Set()} energyPaymentValid={false} />)
  expect(html).toContain('至少有 5 張具有 Blocker 技能的餅乾')
  expect(html).toContain('包含本牌')
  expect(html).toContain('付款後判斷條件')
  expect(html.includes('目前未達門檻')).toBe(!effectConditionMet)
  expect(html).not.toContain('effect-candidates-target')
  expect(state.players['player-one'].supportArea[0].rested).toBe(false)
})

it('084 shows exact Blocker cost and bottom order before confirming its Stage', async () => {
  const state = createBs12SummerSodaDemoState()
  const source = state.players['player-one'].stage!.card
  const ability = source.stageAbility!
  const ids = ['bs12-084-red-blocker', 'bs12-084-blocker']
  const pending = createPendingEffect({ sourceCard: source, sourceKind: 'stage',
    skill: { ...ability, trigger: 'activate', yourTurn: false, oncePerTurn: false, restSource: true, text: source.effectText ?? '' },
    effects: ability.effects, selectedPaymentIds: ['bs12-084-payment-0'], selectedTrashToDeckBottomIds: ids })
  const container = document.createElement('div')
  const root = createRoot(container)
  const onConfirm = vi.fn()
  try {
    await act(() => root.render(<EffectPanel pendingEffect={pending} currentEffect={ability.effects[0]} effectHistory={[]} onConfirm={onConfirm} onSkip={vi.fn()}
      paymentCandidates={state.players['player-one'].supportArea.map(support => support.card)} selectedPaymentIds={new Set(pending.selectedPaymentIds)} energyPaymentValid
      trashToDeckBottomCandidates={state.players['player-one'].discardPile.slice(0, 2)} selectedTrashToDeckBottomIds={new Set(ids)} trashToDeckBottomCost={2} onToggleTrashToDeckBottom={vi.fn()} />))
    await act(() => container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click())
    expect(container.textContent).toContain('具有 Blocker 的餅乾')
    const buttons = [...container.querySelectorAll('.effect-candidates-trash-deck-bottom button')]
    expect(buttons[0].textContent).toContain('第 2 順位')
    expect(buttons[1].textContent).toContain('第 1 順位')
    expect(container.textContent).toContain('已選 2／2')
    expect(onConfirm).not.toHaveBeenCalled()
  } finally { await act(() => root.unmount()) }
})

it('retains the unpaid BS12-072 target step and selections when minimized and restored', async () => {
  const state = createBs12CreamSodaDemoState()
  const player = state.players['player-one']
  const source = player.battleArea[0].card
  const target = player.battleArea[1].card
  const payment = player.supportArea[0].card
  const skill = source.skill!
  const effect = skill.effects[0]
  const pending = createPendingEffect({ sourceCard: source, skill, effects: [effect], selectedTargetIds: [target.instanceId], selectedPaymentIds: [payment.instanceId] })
  const onConfirm = vi.fn()
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(() => root.render(<EffectPanel pendingEffect={pending} currentEffect={effect} effectHistory={[]}
      onConfirm={onConfirm} onSkip={vi.fn()} candidateCards={[target]} onToggleCandidate={vi.fn()}
      paymentCandidates={[payment]} selectedPaymentIds={new Set([payment.instanceId])} energyPaymentValid />))
    await act(() => container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click())
    expect(container.querySelector('.effect-panel-primary-action')?.textContent).toContain('確認發動')
    expect(container.querySelector('.effect-candidates-target button')?.getAttribute('aria-pressed')).toBe('true')
    await act(() => container.querySelector<HTMLButtonElement>('.minimize-reveal')!.click())
    await act(() => container.querySelector<HTMLButtonElement>('.effect-panel-dock')!.click())
    expect(container.querySelector('.effect-panel-primary-action')?.textContent).toContain('確認發動')
    expect(container.querySelector('.effect-candidates-target button')?.getAttribute('aria-pressed')).toBe('true')
    expect(onConfirm).not.toHaveBeenCalled()
    expect(player.supportArea[0].rested).toBe(false)
    expect(player.battleArea).toHaveLength(2)
    await act(() => container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click())
    expect(onConfirm).toHaveBeenCalledTimes(1)
  } finally { await act(() => root.unmount()) }
})

it('BS12-069 follow-up retains the real printed item text when the pending wrapper has no skill text', async () => {
  const sourceCard = createBs12PhotocardDemoState().players['player-one'].hand[0]
  const effect: CardEffect = { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }
  const pending = createPendingEffect({ sourceCard, sourceKind: 'item', triggerLabel: '物品效果', effects: [effect], skillActivated: true,
    skill: { trigger: 'activate', oncePerTurn: false, yourTurn: false, restSource: false, cost: {}, text: '', effects: [effect] } })
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(() => root.render(<EffectPanel pendingEffect={pending} currentEffect={effect} effectHistory={[]} onConfirm={vi.fn()} onSkip={vi.fn()} />))
    expect(container.querySelector('.effect-source-description')?.textContent).toContain('Reveal 1 card from the bottom of your deck.')
    expect(container.querySelector('.effect-source-description')?.textContent).toContain('That Cookie receives 1 damage.')
  } finally { await act(() => root.unmount()) }
})

it('status-cost step requires the exact count before proceeding to optional damage', async () => {
  const candidate = createCookieCard(12006)
  const effect: CardEffect = { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }
  const positionCost = { count: 1, position: 'active' as const, keyword: 'arena' as const }
  const pending = createPendingEffect({ effects: [effect], skill: { trigger: 'activate', oncePerTurn: true,
    yourTurn: false, restSource: false, cost: { energy: {}, discardHand: 0, battleCookiePosition: positionCost },
    text: 'Printed cost', effects: [effect] } })
  const container = document.createElement('div')
  const root = createRoot(container)
  const render = async (ids: string[]) => act(() => root.render(<EffectPanel pendingEffect={pending}
    currentEffect={effect} effectHistory={[]} onConfirm={vi.fn()} onSkip={vi.fn()}
    positionCost={positionCost} positionCostCandidates={[candidate]} selectedPositionCostTargetIds={new Set(ids)} />))
  try {
    await render([])
    expect(container.textContent).toContain('技能代價：選擇 1 張餅乾設為活躍')
    expect(container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')?.disabled).toBe(true)
    await render([candidate.instanceId])
    expect(container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')?.disabled).toBe(false)
    await render([candidate.instanceId, 'extra'])
    expect(container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')?.disabled).toBe(true)
  } finally { await act(() => root.unmount()) }
})

afterEach(() => {
  scrollIntoViewMock.mockReset()
})

it('linked Then modifier shows only the original recipient as fixed and cannot repick', async () => {
  const effect: CardEffect = { kind: 'modify-attack', amount: -1, duration: 'this-turn',
    target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true } }
  const card = createCookieCard(12010)
  const pending = createPendingEffect({ effects: [effect], skillActivated: true, selectedTargetIds: [card.instanceId] })
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(() => root.render(<EffectPanel pendingEffect={pending} currentEffect={effect}
      candidateCards={[card]} effectHistory={[]} onConfirm={vi.fn()} onSkip={vi.fn()} />))
    expect(container.textContent).toContain('不能改選目標')
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.effect-candidates-target button')]
    expect(buttons).toHaveLength(1)
    expect(buttons[0].disabled).toBe(true)
    expect(container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')?.disabled).toBe(false)
  } finally { await act(() => root.unmount()) }
})

it('BS9-017 shows all Ancient recipients as fixed and offers no partial skip', async () => {
  const effect: CardEffect = { kind: 'modify-damage-received', amount: 0,
    duration: 'opponent-next-turn', damageType: 'all', minimumDamage: 3, setDamageTo: 2,
    target: { side: 'self', min: 0, max: 4, keyword: 'ancient', allMatching: true } }
  const cards = [createCookieCard(91), createCookieCard(92)]
  const pending = createPendingEffect({ effects: [effect], sourceKind: 'attack', skillActivated: true,
    selectedTargetIds: cards.map(card => card.instanceId) })
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(() => root.render(<EffectPanel pendingEffect={pending} currentEffect={effect}
      effectHistory={[]} candidateCards={cards} onConfirm={vi.fn()} onSkip={vi.fn()} />))
    expect(container.textContent).toContain('固定套用 2 張餅乾，不需選取。')
    expect(container.textContent).not.toMatch(/最多 4|傷害 \+0|略過/)
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.effect-candidates-target button')]
    expect(buttons).toHaveLength(2)
    expect(buttons.every(button => button.disabled)).toBe(true)
    expect(container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')?.disabled).toBe(false)
  } finally { await act(() => root.unmount()) }
})

it('BS9-043 presents equipped Soul Jam cards as optional card-level targets', async () => {
  const effect: CardEffect = {
    kind: 'equipped-to-hp',
    side: 'opponent',
    max: 1,
    keyword: 'soul-jam',
    faceUp: true,
  }
  const soulJam = { ...createItemCard(943), name: 'Soul Jam: Light of Destruction' }
  const pending = createPendingEffect({ effects: [effect], skillActivated: true })
  const onToggleCandidate = vi.fn()
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={effect}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        candidateCards={[soulJam]}
        onToggleCandidate={onToggleCandidate}
      />,
    ))
    expect(container.textContent).toContain('已裝備的 [Soul Jam]')
    const targets = container.querySelectorAll<HTMLButtonElement>('.effect-candidates-target button')
    expect(targets).toHaveLength(1)
    expect((container.querySelector('.effect-panel-primary-action') as HTMLButtonElement).disabled).toBe(false)
    await act(() => targets[0]!.click())
    expect(onToggleCandidate).toHaveBeenCalledWith(soulJam.instanceId)
  } finally {
    await act(() => root.unmount())
  }
})

describe('BS6-039 compound target UI', () => {
  it('requires the break-area target first, then permits skipping the battle-area target', async () => {
    const effect: CardEffect = {
      kind: 'opponent-break-to-trash-then-battle-to-break',
    }
    const candidate = createCookieCard(98)
    const pending = createPendingEffect({ effects: [effect] })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(() =>
      root.render(
        <EffectPanel
          pendingEffect={pending}
          currentEffect={effect}
          effectHistory={[]}
          onConfirm={() => undefined}
          onSkip={() => undefined}
          candidateCards={[candidate]}
          onToggleCandidate={() => undefined}
        />,
      ),
    )
    const initialConfirm = container.querySelector(
      '.effect-panel-primary-action',
    ) as HTMLButtonElement
    expect(initialConfirm.disabled).toBe(true)

    await act(() =>
      root.render(
        <EffectPanel
          pendingEffect={{ ...pending, compoundEffectStep: 'follow-up' }}
          currentEffect={effect}
          effectHistory={[]}
          onConfirm={() => undefined}
          onSkip={() => undefined}
          candidateCards={[candidate]}
          onToggleCandidate={() => undefined}
        />,
      ),
    )
    const followUpConfirm = container.querySelector(
      '.effect-panel-primary-action',
    ) as HTMLButtonElement
    expect(followUpConfirm.disabled).toBe(false)

    await act(() => root.unmount())
    container.remove()
  })
})

describe('trash-to-support optional selection', () => {
  it.each([true, false])('zero cards is enabled only when optional is %s', async (optional) => {
    const effect: CardEffect = { kind: 'trash-to-support', amount: 1, optional }
    const pending = createPendingEffect({ effects: [effect], skillActivated: true })
    const container = document.createElement('div')
    const root = createRoot(container)
    try {
      await act(() => root.render(
        <EffectPanel pendingEffect={pending} currentEffect={effect} effectHistory={[]}
          onConfirm={() => undefined} onSkip={() => undefined}
          candidateCards={[createItemCard(69)]} onToggleCandidate={() => undefined} />,
      ))
      const confirm = container.querySelector('.effect-panel-primary-action') as HTMLButtonElement
      expect(confirm.disabled).toBe(!optional)
    } finally {
      await act(() => root.unmount())
    }
  })
})

describe('sequential all-target damage UI', () => {
  it('shows the click order when every opposing Cookie must be damaged', async () => {
    const effect: CardEffect = {
      kind: 'damage-all',
      amount: 2,
      side: 'opponent',
      sequential: true,
      target: { side: 'opponent', min: 1, max: 2 },
    }
    const first = createCookieCard(1)
    const second = createCookieCard(2)
    const pending = createPendingEffect({
      effects: [effect],
      selectedTargetIds: [second.instanceId, first.instanceId],
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(() =>
      root.render(
        <EffectPanel
          pendingEffect={pending}
          currentEffect={effect}
          effectHistory={[]}
          onConfirm={() => undefined}
          onSkip={() => undefined}
          candidateCards={[first, second]}
          onToggleCandidate={() => undefined}
        />,
      ),
    )

    expect(container.textContent).toContain('第 1 順位')
    expect(container.textContent).toContain('第 2 順位')
    expect(
      (container.querySelector('.effect-panel-primary-action') as HTMLButtonElement)
        .disabled,
    ).toBe(false)

    await act(() => root.unmount())
    container.remove()
  })
})

const createCookieCard = (index: number): CookieCard => ({
  id: `COOKIE-${index}`,
  instanceId: `cookie-${index}`,
  name: `測試餅乾 ${index}`,
  type: 'cookie',
  level: 1,
  hp: 2,
  attack: 1,
  attackCost: 1,
})

const createItemCard = (index: number): GameCard => ({
  id: `ITEM-${index}`,
  instanceId: `item-${index}`,
  name: `測試物品 ${index}`,
  type: 'item',
})

const createSupportCard = (index: number, energyColor: EnergyColor = 'red'): GameCard => ({
  id: `SUPPORT-${index}`,
  instanceId: `support-${index}`,
  name: `支援卡 ${index}`,
  type: 'item',
  energyColor,
})

const createPendingEffect = (
  overrides: Partial<PendingEffect> = {},
): PendingEffect => ({
  sourceCard: createCookieCard(0),
  context: {} as PendingEffect['context'],
  skill: {
    trigger: 'activate',
    oncePerTurn: false,
    yourTurn: false,
    restSource: false,
    cost: { energy: {}, discardHand: 0 },
    text: 'Test skill',
    effects: [],
  },
  trigger: 'activate',
  effects: [],
  effectIndex: 0,
  selectedTargetIds: [],
  selectedPaymentIds: [],
  selectedCostSupportToTrashIds: [],
  selectedDiscardHandIds: [],
  selectedHpToTrashTargetIds: [],
  selectedTrashBattleCookieIds: [],
  skillActivated: false,
  optional: false,
  triggerLabel: '技能啟動',
  sourceKind: 'cookie',
  ...overrides,
})

it.each([0, 1, 2, 3])('lets ST10-017 choose exactly %s top-deck cards for its Then', async amount => {
  const effect: CardEffect = {
    kind: 'deck-to-trash',
    amount: 3,
    side: 'self',
    selectableAmount: { min: 0, max: 3 },
  }
  const pending = createPendingEffect({
    sourceCard: { ...createCookieCard(1017), id: 'ST10-017', name: 'Inside the Clock Tower', type: 'trap' },
    effects: [effect],
    skill: {
      trigger: 'activate', oncePerTurn: false, yourTurn: false, restSource: false,
      cost: { energy: {} }, text: 'Place up to 3 cards from the top of your deck in your trash.', effects: [effect],
    },
    skillActivated: true,
    sourceKind: 'item',
    triggerLabel: '陷阱效果',
  })
  const onConfirm = vi.fn()
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(() => root.render(
      <EffectPanel pendingEffect={pending} currentEffect={effect} effectHistory={[]}
        onConfirm={onConfirm} onSkip={vi.fn()} />,
    ))
    const choices = [...container.querySelectorAll<HTMLButtonElement>(
      '.effect-deck-to-trash-amount button',
    )]
    expect(choices.map(button => button.textContent?.trim())).toEqual(['0 張', '1 張', '2 張', '3 張'])
    expect(choices[3]?.getAttribute('aria-pressed')).toBe('true')

    await act(() => choices[amount]!.click())
    expect(choices[amount]?.getAttribute('aria-pressed')).toBe('true')
    await act(() => container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click())
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith(amount)
  } finally {
    await act(() => root.unmount())
  }
})

it('describes a Stage-to-trash activation cost without claiming the source is rested', async () => {
  const effect: CardEffect = { kind: 'draw', amount: 1 }
  const pending = createPendingEffect({
    sourceCard: {
      id: 'BS11-062',
      instanceId: 'bs11-062-stage-source',
      name: 'Top of the Spire of Deceit',
      type: 'stage',
    },
    skill: {
      trigger: 'activate',
      oncePerTurn: false,
      yourTurn: true,
      restSource: false,
      cost: { energy: {}, discardHand: 0, stageSourceToTrash: true },
      text: 'Place this card in your trash.',
      effects: [effect],
    },
    effects: [effect],
    sourceKind: 'stage',
  })
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={effect}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
      />,
    ))
    expect(container.querySelector('.effect-auto-cost')?.textContent).toContain(
      '將效果來源場景卡置入棄牌區',
    )
    expect(container.textContent).not.toContain('將效果來源卡橫置')
  } finally {
    await act(() => root.unmount())
  }
})

describe('Break area selection costs', () => {
  it.each(['trash', 'hand'] as const)('%s cost requires exactly the selected count and is not paid twice', async (zone) => {
    const game = createCardCheckDemoState('BS8-031')
    const cards = [
      game.players['player-one'].hand.find((card) => card.id === 'BS8-031')!,
      createCardCheckDemoState('BS8-026').players['player-one'].battleArea[0].card,
    ]
    const onToggle = vi.fn()
    const onConfirm = vi.fn()
    const onToggleTarget = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    const effect: CardEffect = { kind: 'draw', amount: 1 }
    const render = async (ids: string[], skillActivated = false) => {
      const props = zone === 'trash'
        ? {
            trashCookieToBreakAreaCandidates: cards,
            selectedTrashCookieToBreakAreaIds: new Set(ids),
            onToggleTrashCookieToBreakArea: onToggle,
            trashCookieToBreakAreaCost: 1,
          }
        : {
            handToBreakAreaCandidates: cards,
            selectedHandToBreakAreaIds: new Set(ids),
            onToggleHandToBreakArea: onToggle,
            handToBreakAreaCost: 1,
          }
      await act(() => root.render(
        <EffectPanel
          pendingEffect={createPendingEffect({
            sourceCard: cards[0],
            selectedTrashCookieToBreakAreaIds: zone === 'trash' ? ids : [],
            selectedHandToBreakAreaIds: zone === 'hand' ? ids : [],
            skillActivated,
          })}
          currentEffect={effect}
          effectHistory={[]}
          onConfirm={onConfirm}
          onSkip={() => undefined}
          onToggleCandidate={onToggleTarget}
          {...props}
        />,
      ))
    }
    const primary = () => container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!
    try {
      await render([])
      expect(container.textContent).toContain(zone === 'trash' ? '棄牌區 → 休息區（技能代價）' : '手牌 → 休息區（技能代價）')
      expect(primary().disabled).toBe(true)
      await act(() => primary().click())
      expect(onConfirm).not.toHaveBeenCalled()
      const candidates = container.querySelectorAll<HTMLButtonElement>(`.effect-candidates-cost-${zone}-to-break button`)
      expect(candidates).toHaveLength(cards.length)
      expect(candidates[0].textContent).toContain(cards[0].name)
      expect(cards[0].imageUrl).toBeTruthy()
      expect(candidates[0].querySelector('img')?.getAttribute('src')).toBe(cards[0].imageUrl)
      await act(() => candidates[0].click())
      expect(onToggle).toHaveBeenCalledExactlyOnceWith(cards[0].instanceId)
      expect(onToggleTarget).not.toHaveBeenCalled()

      await render(cards.slice(0, 2).map((card) => card.instanceId))
      expect(primary().disabled).toBe(true)
      await act(() => primary().click())
      expect(onConfirm).not.toHaveBeenCalled()

      await render([cards[0].instanceId])
      expect(primary().disabled).toBe(false)
      await act(() => primary().click())
      expect(onConfirm).toHaveBeenCalledOnce()

      await render([], true)
      expect(container.querySelector('.effect-panel-extra-cost-col')).toBeNull()
      expect(container.querySelector(`.effect-candidates-cost-${zone}-to-break`)).toBeNull()
      expect(primary().disabled).toBe(false)
      expect(onToggle).toHaveBeenCalledOnce()
    } finally {
      await act(() => root.unmount())
    }
  })
})

describe('BS9-010 blind hand selector', () => {
  it('shows anonymous card backs and submits a slot without disclosing hand identities', async () => {
    let game = createCardCheckDemoState('BS9-010')
    const sourceId = game.players['player-one'].extraDeck![0].instanceId
    game = applyGameCommand(game, { kind: 'play-extra-deck-cookie', playerId: 'player-one', instanceId: sourceId })
    game = applyGameCommand(game, { kind: 'begin-activate-skill', playerId: 'player-one', sourceInstanceId: sourceId,
      trigger: 'on-play', paymentIds: [] })
    const effect = game.pendingAbilityEffect!.effects[0]
    const candidates = getEffectSelectionCandidates(game, { sourcePlayerId: 'player-one', sourceInstanceId: sourceId }, effect)
    const toggle = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    try {
      await act(() => root.render(<EffectPanel pendingEffect={createPendingEffect({ effects: [effect], skillActivated: true })}
        currentEffect={effect} effectHistory={[]} onConfirm={() => undefined} onSkip={() => undefined}
        candidateCards={candidates} onToggleCandidate={toggle} />))
      expect(container.textContent).toContain('對手手牌 1（未公開）')
      expect(container.textContent).toContain('對手手牌 2（未公開）')
      expect(container.textContent).toContain('最下方')
      for (const card of game.players['player-two'].hand) {
        expect(container.innerHTML).not.toContain(card.name)
        expect(container.innerHTML).not.toContain(card.instanceId)
        if (card.imageUrl) expect(container.innerHTML).not.toContain(card.imageUrl)
      }
      const buttons = container.querySelectorAll<HTMLButtonElement>('.effect-candidates-target button')
      expect(buttons).toHaveLength(2)
      await act(() => buttons[1].click())
      expect(toggle).toHaveBeenCalledWith('player-two-hidden-hand-1')
      expect(container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.disabled).toBe(false)
    } finally {
      await act(() => root.unmount())
    }
  })
})

describe('EffectPanel', () => {
  it('shows hand-to-battle candidates and keeps the optional zero-target path', async () => {
    const initial = createCardCheckDemoState('BS8-078')
    const source = initial.players['player-one'].battleArea.find(
      (entry) => entry.card.id === 'BS8-078',
    )!
    const candidate = initial.players['player-one'].hand.find(
      (card) => card.instanceId === 'BS8-blue-lv2-hand',
    )!
    const effect: CardEffect = {
      kind: 'hand-to-battle',
      amount: 1,
      energyColor: 'blue',
      minLevel: 2,
      optional: true,
      gainHp: 1,
    }
    const onConfirm = vi.fn()
    const onToggleCandidate = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    const render = async (selectedTargetIds: string[] = []) => {
      await act(() =>
        root.render(
          <EffectPanel
            pendingEffect={createPendingEffect({
              sourceCard: source.card,
              effects: [effect],
              selectedTargetIds,
              skillActivated: true,
            })}
            currentEffect={effect}
            effectHistory={[]}
            onConfirm={onConfirm}
            onSkip={() => undefined}
            candidateCards={[candidate]}
            onToggleCandidate={onToggleCandidate}
          />,
        ),
      )
    }

    try {
      await render()
      expect(container.textContent).toContain('目標')
      expect(container.textContent).toContain('Kumiho Cookie')
      expect(
        (container.querySelector('.effect-panel-primary-action') as HTMLButtonElement)
          .disabled,
      ).toBe(false)

      await act(() =>
        (container.querySelector(
          '.effect-candidates-target button',
        ) as HTMLButtonElement).click(),
      )
      expect(onToggleCandidate).toHaveBeenCalledOnce()
      expect(onToggleCandidate).toHaveBeenCalledWith(candidate.instanceId)

      await render([candidate.instanceId])
      await act(() =>
        (container.querySelector('.effect-panel-primary-action') as HTMLButtonElement).click(),
      )
      expect(onConfirm).toHaveBeenCalledOnce()
    } finally {
      await act(() => root.unmount())
    }
  })

  it('allows confirmation when a mandatory card-selection effect has no legal candidates', async () => {
    const onConfirm = vi.fn()
    const effect: CardEffect = {
      kind: 'hand-to-break',
      amount: 1,
      energyColor: 'yellow',
    }
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={createPendingEffect({ effects: [effect] })}
        currentEffect={effect}
        effectHistory={[]}
        onConfirm={onConfirm}
        onSkip={() => undefined}
        candidateCards={[]}
        onToggleCandidate={() => undefined}
      />,
    ))

    const confirmButton = container.querySelector(
      '.effect-panel-primary-action',
    ) as HTMLButtonElement
    expect(confirmButton.disabled).toBe(false)
    await act(() => confirmButton.click())
    expect(onConfirm).toHaveBeenCalledTimes(1)

    act(() => root.unmount())
  })

  it('returns null when no pending effect and empty history', () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={null}
        currentEffect={null}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
      />,
    ))

    expect(container.innerHTML).toBe('')
    act(() => root.unmount())
  })

  it('shows the ability text for the active pendingEffect, not the card\'s unrelated effectText (BS2-058 attack-effect regression)', () => {
    const attacker: CookieCard = {
      ...createCookieCard(0),
      // sourceCard.effectText 是卡牌的技能文字，攻擊後續效果流程要顯示的是
      // pendingEffect.skill.text（攻擊文字），兩者這裡故意設成不同字串以驗證。
      effectText: 'OnPlay 登場技能文字（不應顯示）',
    }
    const pending = createPendingEffect({
      sourceCard: attacker,
      sourceKind: 'attack',
      triggerLabel: '攻擊後續效果',
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: true,
        restSource: false,
        cost: { energy: {}, discardHand: 0 },
        text: '攻擊後續效果文字（應該顯示）',
        effects: [],
      },
    })

    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
      />,
    ))

    expect(container.textContent).toContain('攻擊後續效果文字（應該顯示）')
    expect(container.textContent).not.toContain('OnPlay 登場技能文字（不應顯示）')
    expect(
      container.querySelector('.effect-source-copy .effect-source-description')
        ?.textContent,
    ).toContain('攻擊後續效果文字（應該顯示）')
    act(() => root.unmount())
  })

  it('renders ordinary attack text and its follow-up text as separate descriptions', () => {
    const pending = createPendingEffect({
      sourceKind: 'attack',
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: true,
        restSource: false,
        cost: { energy: {}, discardHand: 0 },
        text: 'Diamond Formation! Damage 4 Then, Draw 1 card from your deck.',
        effects: [],
      },
    })
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 4,
          target: { side: 'opponent', min: 0, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
      />,
    ))

    const descriptions = Array.from(
      container.querySelectorAll<HTMLParagraphElement>('.effect-source-description'),
    )
    expect(descriptions).toHaveLength(2)
    expect(descriptions[0].classList.contains('effect-source-attack-text')).toBe(true)
    expect(descriptions[0].textContent).toContain('Diamond Formation!')
    expect(descriptions[0].textContent).not.toContain('Then')
    expect(descriptions[1].classList.contains('effect-source-attack-follow-up')).toBe(true)
    expect(descriptions[1].textContent).toContain('Then')
    expect(descriptions[1].textContent).toContain('Draw 1 card from your deck.')

    act(() => root.unmount())
  })

  it('shows the HP card revealed by a deferred skill cost before target selection', () => {
    const revealedHpCard = createItemCard(17)
    const pending = createPendingEffect({
      skillActivated: true,
      revealedHpCard,
      skill: {
        trigger: 'activate',
        oncePerTurn: true,
        yourTurn: true,
        restSource: false,
        cost: { energy: {}, hpToTrash: { sourceOnly: true } },
        text: 'Place the top HP card into the trash, then deal damage.',
        effects: [],
      },
    })
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        candidateCards={[createCookieCard(18)]}
      />,
    ))

    expect(container.querySelector('.effect-cost-resolution')).not.toBeNull()
    expect(container.textContent).toContain('HP 費用已支付，丟棄的卡片')
    expect(container.textContent).toContain(revealedHpCard.name)
    expect(container.textContent).toContain('卡片種類：物品')

    act(() => root.unmount())
  })

  it('shows effect history when no pending effect', () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={null}
        currentEffect={null}
        effectHistory={['發動了技能效果']}
        onConfirm={() => undefined}
        onSkip={() => undefined}
      />,
    ))

    expect(container.textContent).toContain('效果紀錄')
    expect(container.textContent).toContain('發動了技能效果')
    const backdrop = container.querySelector<HTMLElement>('.modal-backdrop')
    const history = container.querySelector<HTMLElement>('[role="status"]')
    expect(backdrop?.style.pointerEvents).toBe('none')
    expect(history).not.toBeNull()
    act(() => root.unmount())
  })

  it('embeds optional attack cost choices in the shared effect prompt', async () => {
    const hand = createItemCard(10)
    const support = createSupportCard(11, 'blue')
    const target = createCookieCard(12)
    const container = document.createElement('div')
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <EffectPanel
          pendingEffect={null}
          currentEffect={null}
          effectHistory={[]}
          onConfirm={() => undefined}
          onSkip={() => undefined}
          optionalCostAttack={{
            sourceCard: createCookieCard(13),
            sourceCardName: 'Tiramisu Cookie',
            effectText: 'Pay to deal damage.',
            discardHandCost: 1,
            energyCostTotal: 1,
            playerHand: [hand],
            supportCandidates: [{ card: support, instanceId: support.instanceId }],
            targetCandidates: [{ card: target, instanceId: target.instanceId }],
            needsTarget: true,
            targetMin: 1,
            targetMax: 1,
            targetLabel: '對手餅乾',
            onSkip: () => undefined,
            onPay: () => undefined,
          }}
        />,
      )
      await import('../modals/PendingDecisionModals')
    })

    expect(container.querySelectorAll('.modal-backdrop')).toHaveLength(1)
    expect(container.querySelector('.optional-cost-attack-inline')).not.toBeNull()
    expect(container.querySelector('.optional-cost-attack-modal')).toBeNull()
    expect(container.textContent).toContain('Tiramisu Cookie')
    expect(container.querySelector('.effect-source-card')).not.toBeNull()

    act(() => root.unmount())
  })

  it('minimizes and restores an embedded optional attack prompt', async () => {
    const optionalCostAttack = {
      sourceCard: createCookieCard(13),
      sourceCardName: 'Tiramisu Cookie',
      effectText: 'Pay to deal damage.',
      discardHandCost: 0,
      energyCostTotal: 0,
      playerHand: [],
      supportCandidates: [],
      targetCandidates: [],
      needsTarget: false,
      targetMin: 0,
      targetMax: 0,
      targetLabel: '對手餅乾',
      onSkip: () => undefined,
      onPay: () => undefined,
    }
    const container = document.createElement('div')
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <EffectPanel
          pendingEffect={null}
          currentEffect={null}
          effectHistory={[]}
          onConfirm={() => undefined}
          onSkip={() => undefined}
          optionalCostAttack={optionalCostAttack}
        />,
      )
      await import('../modals/PendingDecisionModals')
    })

    expect(container.querySelector('.minimize-reveal')).not.toBeNull()
    act(() => {
      container.querySelector<HTMLButtonElement>('.minimize-reveal')?.click()
    })
    expect(container.querySelector('.effect-panel-dock')).not.toBeNull()
    expect(container.querySelector('.optional-cost-attack-inline')?.closest<HTMLElement>('.modal-backdrop')?.style.display).toBe('none')
    expect(container.querySelector('.modal-backdrop')?.getAttribute('aria-hidden')).toBe('true')

    act(() => {
      container.querySelector<HTMLButtonElement>('.effect-panel-dock')?.click()
    })
    expect(container.querySelector('.optional-cost-attack-inline')).not.toBeNull()
    expect(container.querySelector<HTMLElement>('.modal-backdrop')?.style.display).toBe('')
    expect(container.querySelector('.modal-backdrop')?.hasAttribute('aria-hidden')).toBe(false)

    act(() => root.unmount())
  })

  it.each([true, false])('does not offer skip for mandatory source HP recovery (condition met: %s)', (effectConditionMet) => {
    const effect: CardEffect = {
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'source-hp-at-most', amount: 4 },
    }
    const pending = createPendingEffect({
      skillActivated: true,
      sourceKind: 'attack',
      triggerLabel: '攻擊後續效果',
      effects: [effect],
    })
    const onConfirm = vi.fn()
    const onSkip = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={effect}
        effectHistory={[]}
        effectConditionMet={effectConditionMet}
        onConfirm={onConfirm}
        onSkip={onSkip}
      />,
    ))

    expect(container.querySelector('.skip-effect')).toBeNull()
    expect(container.querySelector('.skill-labels')?.textContent).toBe('攻擊後續效果')
    expect(container.querySelector('.skill-labels')?.textContent).not.toContain('Activate')
    const confirm = container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!
    expect(confirm.disabled).toBe(false)
    act(() => confirm.click())
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onSkip).not.toHaveBeenCalled()

    act(() => root.unmount())
  })

  it('allows zero targets and skipping an up-to-one attack effect', () => {
    const effect: CardEffect = {
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
    }
    const pending = createPendingEffect({
      skillActivated: true,
      sourceKind: 'attack',
      effects: [effect],
    })
    const onConfirm = vi.fn()
    const onSkip = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={effect}
        effectHistory={[]}
        candidateCards={[createCookieCard(1)]}
        onConfirm={onConfirm}
        onSkip={onSkip}
      />,
    ))

    const confirm = container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!
    expect(confirm.disabled).toBe(false)
    act(() => confirm.click())
    expect(onConfirm).toHaveBeenCalledOnce()
    act(() => container.querySelector<HTMLButtonElement>('.skip-effect')!.click())
    expect(onSkip).toHaveBeenCalledOnce()

    act(() => root.unmount())
  })

  it('allows skipping an optional-cost attack follow-up effect', () => {
    const pending = createPendingEffect({
      skillActivated: true,
      sourceKind: 'attack',
    })
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'optional-cost-attack',
          cost: { energy: {}, discardHand: 0 },
          effects: [],
          effectText: 'Optional attack effect.',
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
      />,
    ))

    expect(
      container
        .querySelector('.effect-panel-sticky-actions')
        ?.classList.contains('is-confirm-only'),
    ).toBe(false)
    expect(container.querySelector('.effect-skip-label')?.textContent).toBe('略過')

    act(() => root.unmount())
  })

  it('shows the opponent trash target for BS3-028 OnPlay', () => {
    const target = {
      ...createCookieCard(14),
      id: 'trash-lv1-cookie',
      name: 'LV1 Trash Cookie',
      level: 1,
    }
    const effect: CardEffect = {
      kind: 'opponent-trash-to-break',
      max: 1,
      exactLevel: 1,
      condition: { kind: 'opponent-break-level-at-most', level: 6 },
    }
    const pending = createPendingEffect({
      sourceCard: {
        ...createCookieCard(15),
        id: 'BS3-028',
        name: 'Mozzarella Cookie',
      },
      skill: {
        trigger: 'on-play',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: { yellow: 1 }, discardHand: 1 },
        text: 'Select up to 1 LV.1 Cookie from your opponent\'s trash.',
        effects: [effect],
      },
      trigger: 'on-play',
      triggerLabel: 'OnPlay 登場觸發',
      effects: [effect],
      skillActivated: true,
    })
    const onToggleCandidate = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={effect}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        candidateCards={[target]}
        onToggleCandidate={onToggleCandidate}
      />,
    ))

    expect(container.querySelector('.effect-panel-target-col')).not.toBeNull()
    expect(container.querySelectorAll('.effect-candidates-target button')).toHaveLength(1)

    act(() => {
      container.querySelector<HTMLButtonElement>('.effect-candidates-target button')!.click()
    })
    expect(onToggleCandidate).toHaveBeenCalledWith(target.instanceId)

    act(() => root.unmount())
  })

  it('makes BS4-089 mandatory deck mill and Then progress explicit', () => {
    const millEffect: CardEffect = {
      kind: 'deck-to-trash',
      amount: 5,
      side: 'opponent',
    }
    const thenEffect: CardEffect = {
      kind: 'opponent-battle-to-trash',
      min: 0,
      condition: { kind: 'opponent-battle-area-cookie-count', count: 2 },
    }
    const pending = createPendingEffect({
      sourceCard: {
        ...createCookieCard(16),
        id: 'BS4-089',
        name: 'Moonlight Cookie',
      },
      skill: {
        trigger: 'on-play',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: {} },
        text: 'Place 5 cards from the top of your opponent\'s deck in the trash.',
        effects: [millEffect, thenEffect],
      },
      trigger: 'on-play',
      effects: [millEffect, thenEffect],
      effectIndex: 0,
      optional: true,
    })
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={millEffect}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
      />,
    ))

    expect(container.textContent).toContain('強制：將對手牌庫頂 5 張牌放入棄牌區。')
    expect(container.querySelector('.effect-sequence-status')?.textContent).toContain(
      '第 1 / 2 段',
    )
    expect(container.textContent).toContain(
      '第一段為強制效果；確認後才會進入 Then 的後續目標選擇。',
    )
    expect(container.querySelector('.effect-panel-primary-action')?.textContent).toContain(
      '確認並執行強制效果',
    )
    expect(container.querySelector('.effect-skip-label')?.textContent).toBe(
      '略過整個登場效果',
    )
    expect(container.querySelector('.effect-skip-label')?.closest('button')?.textContent).toBe(
      '略過整個登場效果',
    )

    act(() => root.unmount())
  })

  it('does not describe a separately resolved all-Cookies damage as Then', () => {
    const selfDamage: CardEffect = {
      kind: 'damage-all',
      amount: 1,
      side: 'self',
    }
    const opponentDamage: CardEffect = {
      kind: 'damage-all',
      amount: 1,
      side: 'opponent',
    }
    const pending = createPendingEffect({
      sourceCard: {
        ...createCookieCard(24),
        id: 'BS8-024',
        name: 'Land of Fire & Ruin',
        type: 'stage',
      },
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: true,
        restSource: true,
        cost: { energy: { red: 2 }, discardHand: 0 },
        text: 'Rest this card. All Cookies receive 1 damage.',
        effects: [selfDamage, opponentDamage],
      },
      effects: [selfDamage, opponentDamage],
      effectIndex: 1,
    })
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={opponentDamage}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
      />,
    ))

    expect(container.querySelector('.effect-sequence-status')?.textContent).toContain(
      '前一段效果已完成，現在處理下一段效果。',
    )
    expect(container.querySelector('.effect-sequence-status')?.textContent).not.toContain(
      'Then 的後續效果',
    )

    act(() => root.unmount())
  })

  it('guides payment, extra cost, and target one step at a time with back navigation', async () => {
    const paymentCard = createSupportCard(1, 'red')
    const costSupport = createItemCard(2)
    const target = createCookieCard(3)
    const pending = createPendingEffect({
      selectedPaymentIds: [],
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: { red: 1 }, discardHand: 0 },
        text: 'Test skill',
        effects: [],
      },
    })

    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 1, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        paymentCandidates={[paymentCard]}
        selectedPaymentIds={new Set<string>()}
        onTogglePayment={() => undefined}
        costSupportCandidates={[costSupport]}
        selectedCostSupportIds={new Set<string>()}
        onToggleCostSupport={() => undefined}
        candidateCards={[target]}
        onToggleCandidate={() => undefined}
        energyPaymentValid={true}
      />,
    ))

    expect(container.querySelectorAll('.phase-step')).toHaveLength(3)
    expect(container.textContent).toContain('能量支付')
    expect(container.querySelector('.effect-candidates-choice')).toBeNull()
    expect(container.querySelector('.effect-panel-extra-cost-col')).toBeNull()
    expect(container.querySelector('.effect-panel-target-col')).toBeNull()

    await act(() => {
      container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click()
    })
    expect(container.textContent).toContain('額外代價')
    expect(container.querySelector('.effect-panel-payment-col')).toBeNull()

    await act(() => {
      container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click()
    })
    expect(container.textContent).toContain('目標')
    expect(container.querySelector('.effect-panel-extra-cost-col')).toBeNull()

    await act(() => {
      container.querySelector<HTMLButtonElement>('.effect-panel-back-action')!.click()
    })
    expect(container.textContent).toContain('額外代價')

    await act(() => root.unmount())
  })

  it('labels an ability Then choice separately from an attack follow-up', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={null}
        currentEffect={null}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        optionalCostAttack={{
          sourceCardName: 'Cilantro Cobra Swordsman',
          sourceCard: createCookieCard(99),
          effectText: 'Then, <can be used as {R}.> Draw 1 card.',
          resolution: 'ability',
          discardHandCost: 0,
          energyCostTotal: 1,
          costText: '支付支援區 1 點紅色能量',
          playerHand: [],
          supportCandidates: [{
            card: createSupportCard(100, 'red'),
            instanceId: 'support-100',
          }],
          targetCandidates: [],
          needsTarget: false,
          targetMin: 0,
          targetMax: 0,
          targetLabel: '對手餅乾',
          onSkip: () => undefined,
          onPay: () => undefined,
        }}
      />,
    ))

    expect(container.textContent).toContain('Then 可選效果')
    expect(container.textContent).not.toContain('完整技能文字')
    expect(container.textContent).not.toContain('remaining HP is 1')
    expect(container.textContent).toContain('Then,')
    expect(container.textContent).toContain('支付支援區 1 點紅色能量')
    expect(container.querySelector('.optional-source-energy-options')).toBeNull()

    await act(() => {
      container
        .querySelector<HTMLButtonElement>('.modal-actions-decision button:last-child')!
        .click()
    })
    expect(container.textContent).toContain('選擇 1 張支援區能量卡作為代價')
    const sourceEnergyOption = container.querySelector(
      '.modal-card-options button',
    )!
    expect(sourceEnergyOption).toBeTruthy()
    await act(() => (sourceEnergyOption as HTMLButtonElement).click())
    expect(sourceEnergyOption.className).toContain('is-selected')
    act(() => root.unmount())
  })

  it('labels a Cookie-only support return cost as a Cookie cost', async () => {
    const paymentCard = createSupportCard(50, 'green')
    const costCookie = createCookieCard(51)
    const pending = createPendingEffect({
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: true,
        restSource: false,
        cost: {
          energy: { green: 1 },
          supportToHand: 1,
          supportToHandType: 'cookie',
        },
        text: '<Return 1 Cookie from your support area to your hand.>',
        effects: [],
      },
    })
    const container = document.createElement('div')
    const root = createRoot(container)

    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        paymentCandidates={[paymentCard]}
        selectedPaymentIds={new Set<string>()}
        onTogglePayment={() => undefined}
        costSupportCandidates={[costCookie]}
        selectedCostSupportIds={new Set<string>()}
        onToggleCostSupport={() => undefined}
        energyPaymentValid={true}
      />,
    ))

    await act(() => {
      container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click()
    })

    expect(container.textContent).toContain('選擇要作為代價移動的支援區餅乾')
    expect(container.querySelector('.effect-candidates-cost-support')).not.toBeNull()

    await act(() => root.unmount())
  })

  it('guides BS4-062 through energy payment, extra support rests, then opponent target', async () => {
    const supports = Array.from({ length: 8 }, (_, index) =>
      createSupportCard(index + 30, 'green'),
    )
    const target = createCookieCard(40)
    const effect: CardEffect = {
      kind: 'rest-support-and-damage',
      supportSide: 'self',
      supportAmount: 4,
      supportEnergyColor: 'green',
      activeOnly: true,
      target: { side: 'opponent', min: 0, max: 1 },
    }
    const pending = createPendingEffect({
      sourceCard: {
        ...createItemCard(41),
        id: 'BS4-062',
        name: 'Wind Gems',
      },
      sourceKind: 'item',
      selectedPaymentIds: [
        supports[0].instanceId,
        supports[1].instanceId,
      ],
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: true,
        restSource: false,
        cost: { energy: { green: 2 }, discardHand: 0 },
        text:
          'Set up to 4 green cards in your support area as rested. Then, select up to 1 opposing Cookie.',
        effects: [effect],
      },
      effects: [effect],
    })
    const onToggleCandidate = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)

    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={effect}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        paymentCandidates={supports}
        selectedPaymentIds={new Set(pending.selectedPaymentIds)}
        onTogglePayment={() => undefined}
        energyPaymentValid={true}
        candidateCards={[...supports, target]}
        restSupportCandidates={supports.slice(2)}
        damageTargetCandidates={[target]}
        onToggleCandidate={onToggleCandidate}
      />,
    ))

    expect(
      Array.from(container.querySelectorAll('.phase-step')).map((step) =>
        step.textContent?.replace(/^\d+/, '').trim(),
      ),
    ).toEqual(['能量', '額外橫置', '目標'])

    await act(() => {
      container
        .querySelector<HTMLButtonElement>('.effect-panel-primary-action')!
        .click()
    })

    const supportStep = container.querySelector(
      '.effect-panel-rest-support-col',
    )
    expect(supportStep).not.toBeNull()
    expect(
      supportStep?.querySelectorAll('.effect-candidates-rest-support button'),
    ).toHaveLength(6)
    expect(supportStep?.textContent).not.toContain(supports[0].name)
    expect(supportStep?.textContent).not.toContain(supports[1].name)
    expect(supportStep?.textContent).not.toContain(target.name)

    await act(() => {
      supportStep
        ?.querySelector<HTMLButtonElement>(
          '.effect-candidates-rest-support button',
        )
        ?.click()
    })
    expect(onToggleCandidate).toHaveBeenCalledWith(supports[2].instanceId)

    await act(() => {
      container
        .querySelector<HTMLButtonElement>('.effect-panel-primary-action')!
        .click()
    })

    const targetStep = container.querySelector('.effect-panel-target-col')
    expect(targetStep).not.toBeNull()
    expect(
      targetStep?.querySelectorAll('.effect-candidates-target button'),
    ).toHaveLength(1)
    expect(targetStep?.textContent).toContain(target.name)
    expect(targetStep?.textContent).not.toContain(supports[2].name)

    await act(() => root.unmount())
  })

  it('stages every choose-one effect after payment and before its selected follow-up', async () => {
    const paymentCard = createSupportCard(4, 'red')
    const target = createCookieCard(5)
    const damageEffect: CardEffect = {
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 1, max: 1 },
    }
    const chooseOneEffect: CardEffect = {
      kind: 'choose-one',
      modes: [
        {
          label: 'Draw 1 card',
          effects: [{ kind: 'draw', amount: 1 }],
        },
        {
          label: 'Deal 1 damage',
          effects: [damageEffect],
        },
      ],
    }
    const pending = createPendingEffect({
      effects: [chooseOneEffect],
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: { red: 1 }, discardHand: 0 },
        text: 'Select 1 of the following.',
        effects: [chooseOneEffect],
      },
    })
    const onChooseMode = vi.fn()
    const onConfirm = vi.fn()
    let energyPaymentValid = false
    let currentPending = pending
    let currentEffect: CardEffect = chooseOneEffect
    const container = document.createElement('div')
    const root = createRoot(container)
    const renderPanel = async () => {
      await act(() => root.render(
        <EffectPanel
          pendingEffect={currentPending}
          currentEffect={currentEffect}
          effectHistory={[]}
          onConfirm={onConfirm}
          onSkip={() => undefined}
          onChooseMode={onChooseMode}
          paymentCandidates={[paymentCard]}
          selectedPaymentIds={new Set([paymentCard.instanceId])}
          onTogglePayment={() => undefined}
          energyPaymentValid={energyPaymentValid}
          candidateCards={[target]}
          onToggleCandidate={() => undefined}
        />,
      ))
    }

    await renderPanel()
    expect(container.querySelectorAll('.phase-step')).toHaveLength(2)
    expect(container.querySelector('.effect-panel-payment-col')).not.toBeNull()
    expect(container.querySelector('.effect-panel-choice-col')).toBeNull()
    expect(
      container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')
        ?.disabled,
    ).toBe(true)

    energyPaymentValid = true
    await renderPanel()
    await act(() => {
      container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click()
    })
    expect(container.querySelector('.effect-panel-payment-col')).toBeNull()
    expect(container.querySelector('.effect-panel-choice-col')).not.toBeNull()
    expect(container.querySelectorAll('.effect-candidates-choice button')).toHaveLength(2)
    expect(onChooseMode).not.toHaveBeenCalled()
    expect(
      container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')
        ?.disabled,
    ).toBe(true)

    await act(() => {
      container.querySelectorAll<HTMLButtonElement>('.effect-candidates-choice button')[1].click()
    })
    expect(onChooseMode).not.toHaveBeenCalled()
    expect(
      container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')
        ?.disabled,
    ).toBe(false)

    await act(() => {
      container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click()
    })
    expect(onChooseMode).toHaveBeenCalledWith(1)

    currentPending = {
      ...pending,
      chooseOneModes: [1],
      selectedTargetIds: [],
    }
    currentEffect = damageEffect
    await renderPanel()
    expect(container.querySelector('.effect-panel-payment-col')).toBeNull()
    expect(container.querySelector('.effect-panel-choice-col')).toBeNull()
    expect(container.querySelector('.effect-panel-target-col')).not.toBeNull()
    expect(
      container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')
        ?.disabled,
    ).toBe(true)

    currentPending = { ...currentPending, selectedTargetIds: [target.instanceId] }
    await renderPanel()
    await act(() => {
      container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click()
    })
    expect(onConfirm).toHaveBeenCalledTimes(1)

    await act(() => root.unmount())
  })

  it('skips target selection when a selected effect condition is unmet', async () => {
    const pending = createPendingEffect({
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: {}, discardHand: 0 },
        text: 'Conditional damage',
        effects: [],
      },
    })
    const onConfirm = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
          condition: { kind: 'opponent-battle-area-has-no-blocker' },
        }}
        effectHistory={[]}
        onConfirm={onConfirm}
        onSkip={() => undefined}
        effectConditionMet={false}
      />,
    ))

    expect(container.querySelector('.effect-panel-target-col')).toBeNull()
    expect(container.querySelector('.effect-resolution-summary')?.textContent).toContain(
      '目前條件不成立',
    )
    const confirmButton = container.querySelector<HTMLButtonElement>(
      '.effect-panel-primary-action',
    )
    expect(confirmButton?.disabled).toBe(false)

    await act(() => confirmButton!.click())
    expect(onConfirm).toHaveBeenCalledTimes(1)

    await act(() => root.unmount())
  })

  it('renders energy payment candidates inside the panel', () => {
    const paymentCard = createSupportCard(1, 'red')
    const pending = createPendingEffect({
      selectedPaymentIds: [],
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: { red: 1 }, discardHand: 0 },
        text: 'Test skill',
        effects: [],
      },
    })

    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        paymentCandidates={[paymentCard]}
        selectedPaymentIds={new Set<string>()}
        onTogglePayment={() => undefined}
        energyPaymentValid={false}
      />,
    ))

    expect(container.textContent).toContain('能量支付')
    expect(container.textContent).toContain('支援卡 1')

    act(() => root.unmount())
  })

  it('toggles payment candidate from panel', () => {
    const paymentCard = createSupportCard(1, 'red')
    const pending = createPendingEffect({
      selectedPaymentIds: [],
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: { red: 1 }, discardHand: 0 },
        text: 'Test skill',
        effects: [],
      },
    })

    const onTogglePayment = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        paymentCandidates={[paymentCard]}
        selectedPaymentIds={new Set<string>()}
        onTogglePayment={onTogglePayment}
        energyPaymentValid={false}
      />,
    ))

    const paymentButtons = container.querySelectorAll('.effect-candidates-payment button')
    expect(paymentButtons.length).toBe(1)
    ;(paymentButtons[0] as HTMLButtonElement).click()
    expect(onTogglePayment).toHaveBeenCalledWith(paymentCard.instanceId)

    act(() => root.unmount())
  })

  it('marks selected payment candidate', () => {
    const paymentCard = createSupportCard(1, 'red')
    const pending = createPendingEffect({
      selectedPaymentIds: [],
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: { red: 1 }, discardHand: 0 },
        text: 'Test skill',
        effects: [],
      },
    })

    const selectedIds = new Set([paymentCard.instanceId])
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        paymentCandidates={[paymentCard]}
        selectedPaymentIds={selectedIds}
        onTogglePayment={() => undefined}
        energyPaymentValid={false}
      />,
    ))

    const paymentBtn = container.querySelector('.effect-candidates-payment button') as HTMLButtonElement
    expect(paymentBtn).not.toBeNull()
    expect(paymentBtn.classList.contains('is-selected')).toBe(true)

    act(() => root.unmount())
  })

  it('renders sticky action bar with confirm and skip buttons', async () => {
    const target = createCookieCard(1)
    const pending = createPendingEffect({
      optional: true,
      selectedPaymentIds: [],
    })

    const onConfirm = vi.fn()
    const onSkip = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={onConfirm}
        onSkip={onSkip}
        candidateCards={[target]}
        onToggleCandidate={() => undefined}
        energyPaymentValid={true}
      />,
    ))

    const stickyActions = container.querySelector('.effect-panel-sticky-actions')
    expect(stickyActions).not.toBeNull()

    const confirmBtn = stickyActions!.querySelector('.effect-panel-primary-action') as HTMLButtonElement
    expect(confirmBtn).toBeDefined()
    expect(confirmBtn.textContent).toContain('確認發動')

    const skipBtn = stickyActions!.querySelector('.skip-effect') as HTMLButtonElement
    expect(skipBtn).toBeDefined()
    expect(skipBtn.textContent).toContain('不發動')

    await act(() => root.unmount())
  })

  it('disables confirm button when cost is not ready', async () => {
    const pending = createPendingEffect({
      selectedPaymentIds: [],
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: { red: 1 }, discardHand: 0 },
        text: 'Test skill',
        effects: [],
      },
    })

    const container = document.createElement('div')
    const root = createRoot(container)
    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        energyPaymentValid={false}
      />,
    ))

    const stickyActions = container.querySelector('.effect-panel-sticky-actions')
    const confirmBtn = stickyActions!.querySelector('.effect-panel-primary-action') as HTMLButtonElement
    expect(confirmBtn.disabled).toBe(true)

    await act(() => root.unmount())
  })

  it('allows BS2-069 cost confirmation before the server opens target selection', async () => {
    const discardedCard = createItemCard(9)
    const pending = createPendingEffect({
      selectedDiscardHandIds: [discardedCard.instanceId],
      skill: {
        trigger: 'on-play',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: { energy: {}, discardHand: 1 },
        text: 'Discard 1 card. Trash up to 1 opposing LV.1 Cookie.',
        effects: [{ kind: 'opponent-battle-to-trash', maxLevel: 1 }],
      },
    })
    const container = document.createElement('div')
    const root = createRoot(container)

    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{ kind: 'opponent-battle-to-trash', maxLevel: 1 }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        discardHandCandidates={[discardedCard]}
        selectedDiscardHandIds={new Set([discardedCard.instanceId])}
        discardHandCost={1}
        energyPaymentValid={true}
        showTargetSelection={false}
      />,
    ))

    expect(container.querySelector('.effect-panel-target-col')).toBeNull()
    const confirmButton = container.querySelector(
      '.effect-panel-primary-action',
    ) as HTMLButtonElement
    expect(confirmButton.disabled).toBe(false)

    await act(() => root.unmount())
  })

  it('shows and requires a battle Cookie sacrifice cost', async () => {
    const battleCookie = createCookieCard(7)
    const pending = createPendingEffect({
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: true,
        restSource: false,
        cost: {
          energy: {},
          trashBattleCookie: { count: 1, level: 1, energyColor: 'purple' },
        },
        text: 'Trash a battle Cookie as a cost.',
        effects: [],
      },
    })
    const onToggle = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{ kind: 'draw', amount: 1 }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        trashBattleCookieCandidates={[battleCookie]}
        selectedTrashBattleCookieIds={new Set()}
        onToggleTrashBattleCookie={onToggle}
        trashBattleCookieCost={1}
      />,
    ))

    expect(container.textContent).toContain('戰鬥區餅乾代價')
    const confirmButton = container.querySelector(
      '.effect-panel-primary-action',
    ) as HTMLButtonElement
    expect(confirmButton.disabled).toBe(true)

    const candidateButton = container.querySelector(
      '.effect-candidates-trash-battle button',
    ) as HTMLButtonElement
    await act(() => candidateButton.click())
    expect(onToggle).toHaveBeenCalledWith(battleCookie.instanceId)

    await act(() => root.unmount())
  })

  // BS2-011「Select {Y} Cookies from your break area until their total LV.
  // sum reaches LV.3. Return those Cookies to your hand」轉換成
  // break-to-hand-by-level-sum。修正前這個 kind 完全沒被 selectionLimits／
  // selectedLevelSum／targetReady 涵蓋，導致：(a) 選卡時看不到等級總和
  // 進度提示，(b) 不管選了什麼（甚至 0 張）確認按鈕都會被判定為就緒，
  // 玩家點下去才會被後端 execute.ts 的 GameRuleError 彈回來。修正後行為
  // 應該跟已經正確處理的姊妹效果 hand-to-break-by-level-sum（BS3-047，
  // 方向相反：手牌→休息區）一致。
  it('BS2-011: shows level-sum progress and gates confirm on the exact target sum (break-to-hand-by-level-sum)', async () => {
    const breakCandidateLv1 = { ...createCookieCard(20), level: 1 }
    const breakCandidateLv2 = { ...createCookieCard(21), level: 2 }
    const effect: CardEffect = {
      kind: 'break-to-hand-by-level-sum',
      targetSum: 3,
      energyColor: 'yellow',
    }

    const renderWithSelection = async (selectedTargetIds: string[]) => {
      const pending = createPendingEffect({ selectedTargetIds })
      const container = document.createElement('div')
      const root = createRoot(container)
      await act(() => root.render(
        <EffectPanel
          pendingEffect={pending}
          currentEffect={effect}
          effectHistory={[]}
          onConfirm={() => undefined}
          onSkip={() => undefined}
          candidateCards={[breakCandidateLv1, breakCandidateLv2]}
          onToggleCandidate={() => undefined}
        />,
      ))
      return { container, root }
    }

    // 未選任何卡：進度提示顯示 0／3，確認按鈕必須是 disabled（修正前這裡
    // selectionLimits 是 null，targetReady 會直接短路成 true）。
    const empty = await renderWithSelection([])
    expect(empty.container.textContent).toContain('已選等級總和 0／3')
    expect(
      (empty.container.querySelector('.effect-panel-primary-action') as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    await act(() => empty.root.unmount())

    // 只選 LV.1，總和 1，還沒到 3，確認按鈕仍須 disabled。
    const partial = await renderWithSelection([breakCandidateLv1.instanceId])
    expect(partial.container.textContent).toContain('已選等級總和 1／3')
    expect(
      (partial.container.querySelector('.effect-panel-primary-action') as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    await act(() => partial.root.unmount())

    // LV.1 + LV.2 = 3，剛好等於 targetSum，確認按鈕才應該開放。
    const exact = await renderWithSelection([
      breakCandidateLv1.instanceId,
      breakCandidateLv2.instanceId,
    ])
    expect(exact.container.textContent).toContain('已選等級總和 3／3')
    expect(
      (exact.container.querySelector('.effect-panel-primary-action') as HTMLButtonElement)
        .disabled,
    ).toBe(false)
    await act(() => exact.root.unmount())
  })

  it('battle-cookie-to-hand 提示依 runtime 代價動態產生顏色與等級，不寫死單一卡牌', async () => {
    const candidate = createCookieCard(30)
    const renderWithCost = async (
      battleCookieToHand: {
        count: number
        level?: number
        minLevel?: number
        maxLevel?: number
        energyColor?: EnergyColor
      },
    ) => {
      const pending = createPendingEffect({
        skill: {
          trigger: 'activate',
          oncePerTurn: false,
          yourTurn: false,
          restSource: false,
          cost: { energy: {}, discardHand: 0, battleCookieToHand },
          text: 'Test skill',
          effects: [],
        },
      })
      const container = document.createElement('div')
      const root = createRoot(container)
      await act(() => root.render(
        <EffectPanel
          pendingEffect={pending}
          currentEffect={{
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1 },
          }}
          effectHistory={[]}
          onConfirm={() => undefined}
          onSkip={() => undefined}
          battleCookieToHandCandidates={[candidate]}
          battleCookieToHandCost={1}
        />,
      ))
      return { container, root }
    }

    const blueLv1 = await renderWithCost({
      count: 1,
      maxLevel: 1,
      energyColor: 'blue',
    })
    expect(blueLv1.container.textContent).toContain(
      '請選擇要返回手牌的藍色 LV.1 以下 戰鬥區餅乾（技能代價）',
    )
    await act(() => blueLv1.root.unmount())

    const purpleLv2 = await renderWithCost({
      count: 1,
      level: 2,
      energyColor: 'purple',
    })
    expect(purpleLv2.container.textContent).toContain(
      '請選擇要返回手牌的紫色 LV.2 戰鬥區餅乾（技能代價）',
    )
    await act(() => purpleLv2.root.unmount())

    const noConstraint = await renderWithCost({ count: 1 })
    expect(noConstraint.container.textContent).toContain(
      '請選擇要返回手牌的戰鬥區餅乾（技能代價）',
    )
    await act(() => noConstraint.root.unmount())
  })

  it('HP 代價未標張數（adapter 省略 amount）時顯示「棄置 1 張 HP 卡」', async () => {
    const candidate = createCookieCard(31)
    const pending = createPendingEffect({
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: false,
        restSource: false,
        cost: {
          energy: {},
          discardHand: 0,
          hpToTrash: { energyColor: 'red' },
        },
        text: 'Test skill',
        effects: [],
      },
    })
    const container = document.createElement('div')
    const root = createRoot(container)
    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        hpToTrashCandidates={[candidate]}
        hpToTrashCost={1}
      />,
    ))
    expect(container.textContent).toContain('棄置 1 張 HP 卡')
    await act(() => root.unmount())
  })

  it('labels direct battle-to-break payment as a mandatory cost without faint or trash wording', async () => {
    const battleCookie = createCookieCard(7)
    const pending = createPendingEffect({ skill: { trigger: 'activate', oncePerTurn: false, yourTurn: true, restSource: false,
      cost: { energy: {}, trashBattleCookie: { count: 1, toBreakArea: true, keyword: 'arena', energyColor: 'yellow' } }, text: 'Place one yellow Arena battle Cookie in Break.', effects: [] } })
    const container = document.createElement('div')
    const root = createRoot(container)
    try {
      await act(() => root.render(<EffectPanel pendingEffect={pending} currentEffect={{ kind: 'draw-up-to', max: 1 }} effectHistory={[]}
        onConfirm={() => undefined} onSkip={() => undefined} trashBattleCookieCandidates={[battleCookie]} selectedTrashBattleCookieIds={new Set()}
        onToggleTrashBattleCookie={() => undefined} trashBattleCookieCost={1} />))
      expect(container.textContent).toContain('選擇要作為代價放入休息區的戰鬥區餅乾')
      expect(container.textContent).not.toContain('選擇要作為代價送入棄牌區')
      expect(container.textContent).not.toContain('選擇要作為代價昏厥')
      expect((container.querySelector('.effect-panel-primary-action') as HTMLButtonElement).disabled).toBe(true)
    } finally { await act(() => root.unmount()) }
  })

  it('disables choose-one modes that the rules layer marks as unpayable', async () => {
    const chooseOneEffect: CardEffect = {
      kind: 'choose-one',
      modes: [
        { label: 'Discard a FLIP Cookie', effects: [{ kind: 'discard-hand', count: 1, cookieOnly: true, hasFlip: true }] },
        { label: 'Trash 1 HP', effects: [{ kind: 'hp-to-trash', amount: 1, target: { side: 'self', min: 1, max: 1, sourceOnly: true } }] },
      ],
    }
    const pending = createPendingEffect({
      effects: [chooseOneEffect],
      skillActivated: true,
    })
    const container = document.createElement('div')
    const root = createRoot(container)

    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={chooseOneEffect}
        effectHistory={[]}
        onConfirm={() => undefined}
        onSkip={() => undefined}
        onChooseMode={() => undefined}
        chooseOneModePlayable={[false, true]}
      />,
    ))

    const modes = container.querySelectorAll<HTMLButtonElement>('.effect-candidates-choice button')
    expect(modes).toHaveLength(2)
    expect(modes[0].disabled).toBe(true)
    expect(modes[0].textContent).toContain('目前無法支付')
    expect(modes[1].disabled).toBe(false)

    await act(() => root.unmount())
  })

  it('BS8-047：已展示的手牌移入休息區不再要求新的目標選擇', async () => {
    const pending = createPendingEffect({
      skillActivated: true,
      effects: [{ kind: 'hand-to-break', amount: 1, revealedCardOnly: true }],
    })
    const container = document.createElement('div')
    const root = createRoot(container)
    const onConfirm = vi.fn()

    await act(() => root.render(
      <EffectPanel
        pendingEffect={pending}
        currentEffect={pending.effects[0]}
        effectHistory={[]}
        onConfirm={onConfirm}
        onSkip={() => undefined}
      />,
    ))

    expect(container.querySelector('.effect-panel-target-col')).toBeNull()
    const confirm = container.querySelector(
      '.effect-panel-primary-action',
    ) as HTMLButtonElement
    expect(confirm.disabled).toBe(false)
    await act(() => confirm.click())
    expect(onConfirm).toHaveBeenCalledTimes(1)
    await act(() => root.unmount())
  })

  it('explains an empty revival selection and still allows confirming zero targets', () => {
    const effect: CardEffect = { kind: 'break-to-battle', amount: 1, maxLevel: 2 }
    const pending = createPendingEffect({ skillActivated: true, effects: [effect] })
    const container = document.createElement('div')
    const root = createRoot(container)
    const onConfirm = vi.fn()
    const render = (candidateCards: GameCard[]) => act(() => root.render(
      <EffectPanel pendingEffect={pending} currentEffect={effect} effectHistory={[]}
        candidateCards={candidateCards} onConfirm={onConfirm} onSkip={() => undefined} />,
    ))
    try {
      render([])
      expect(container.textContent).toContain('目前沒有可登場的休息區餅乾；直接確認即可選擇 0 張並繼續。')
      const confirm = container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!
      expect(confirm.disabled).toBe(false)
      act(() => confirm.click())
      expect(onConfirm).toHaveBeenCalledTimes(1)
      render([createCookieCard(98)])
      expect(container.textContent).not.toContain('目前沒有可登場的休息區餅乾')
    } finally {
      act(() => root.unmount())
    }
  })

  it('warns before paying a non-empty cost when optional min=0 target selection has 0 selected', async () => {
    const effect: CardEffect = {
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
    }
    const payment = createCookieCard(50)
    const target = createCookieCard(51)
    const pendingZero = createPendingEffect({
      skillActivated: false,
      effects: [effect],
      selectedTargetIds: [],
      selectedPaymentIds: [payment.instanceId],
      skill: {
        trigger: 'activate',
        oncePerTurn: false,
        yourTurn: true,
        restSource: false,
        cost: { energy: { red: 1 } },
        text: 'Deal 1 damage to up to 1 opponent Cookie.',
        effects: [effect],
      },
    })
    const container = document.createElement('div')
    const root = createRoot(container)
    try {
      await act(() =>
        root.render(
          <EffectPanel
            pendingEffect={pendingZero}
            currentEffect={effect}
            effectHistory={[]}
            paymentCandidates={[payment]}
            selectedPaymentIds={new Set([payment.instanceId])}
            energyPaymentValid
            candidateCards={[target]}
            onToggleCandidate={vi.fn()}
            onConfirm={vi.fn()}
            onSkip={vi.fn()}
          />,
        ),
      )
      // Advance from energy phase to target phase
      await act(() =>
        container.querySelector<HTMLButtonElement>('.effect-panel-primary-action')!.click(),
      )
      expect(
        container.querySelector('[data-testid="effect-zero-target-warning"]'),
      ).not.toBeNull()

      // Selecting a target clears the warning
      await act(() =>
        root.render(
          <EffectPanel
            pendingEffect={{
              ...pendingZero,
              selectedTargetIds: [target.instanceId],
            }}
            currentEffect={effect}
            effectHistory={[]}
            paymentCandidates={[payment]}
            selectedPaymentIds={new Set([payment.instanceId])}
            energyPaymentValid
            candidateCards={[target]}
            onToggleCandidate={vi.fn()}
            onConfirm={vi.fn()}
            onSkip={vi.fn()}
          />,
        ),
      )
      expect(
        container.querySelector('[data-testid="effect-zero-target-warning"]'),
      ).toBeNull()
    } finally {
      await act(() => root.unmount())
    }
  })
})
