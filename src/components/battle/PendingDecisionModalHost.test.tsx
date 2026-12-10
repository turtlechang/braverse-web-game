import {placeSt6020} from '../../game/st6-020-demo'
import {createSt8008PreviewState} from '../../game/st8-008-demo'
/// @vitest-environment jsdom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { applyGameCommand, createDemoGame } from '../../game'
import { createCardCheckDemoState, createBs12AngelLightstickDemoState, createBs12BlackLemonadeDemoState, createBs12FinalPhysicalDemoState } from '../../game/demo'
import type {
  BattleUiMatchLike,
  BattleUiPendingEffectLike,
} from '../../hooks/battleUiContracts'
import { PendingDecisionModalHost } from './PendingDecisionModalHost'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

it('retains original ST8-008 art and printed attack text after its real Kumiho faint', async () => {
  let game = createSt8008PreviewState('source-faint')
  const self = game.players['player-one'], foe = game.players['player-two']
  const source = self.battleArea[0].card
  game = applyGameCommand(game, {kind:'declare-attack',playerId:'player-one',attackerInstanceId:source.instanceId,
    targetInstanceId:foe.battleArea[0].card.instanceId,supportPaymentIds:self.supportArea.slice(0,3).map(s=>s.card.instanceId)})
  game = applyGameCommand(game, {kind:'skip-trap',playerId:'player-two'})
  game = applyGameCommand(game, {kind:'resolve-next-damage',playerId:'player-two'})
  game = applyGameCommand(game, {kind:'resolve-flip',playerId:'player-two',activate:true,
    discardHandIds:[foe.hand[0].instanceId],targetIds:[source.instanceId]})
  game = applyGameCommand(game, {kind:'resolve-battle',playerId:'player-one'})
  expect(game.players['player-one'].breakArea).toContainEqual(source)
  const view = createReplacementView('player-one')
  view.match = {...view.match,game,pendingPlayer:null,pendingOptions:[],replacementTask:null,
    selectedOpponentDiscardIds:[],setSelectedOpponentDiscardIds:vi.fn()}
  const container = document.createElement('div'), root = createRoot(container)
  try {
    await act(()=>root.render(<PendingDecisionModalHost match={view.match} pending={view.pending} />))
    expect(container.querySelector('.hand-discard-source-card img')?.getAttribute('src')).toBe(source.imageUrl)
    expect(container.querySelector('.hand-discard-modal')?.textContent).toContain('Wind Archer Cookie')
    expect(container.querySelector('.hand-discard-modal')?.textContent).not.toContain('When this Cookie faints')
  } finally { await act(()=>root.unmount()) }
})

it.each(['BS12-109', 'BS12-109@1', 'BS12-109@2'] as const)('%s R006 requires one legal printed Special Play hand card and displays Then/face-up/top', async number => {
  let game = createBs12FinalPhysicalDemoState(number, 'then-positive')
  game = applyGameCommand(game, { kind: 'declare-attack', playerId: 'player-one', attackerInstanceId: 'final-source', targetInstanceId: 'final-enemy', supportPaymentIds: ['final-payment-0', 'final-payment-1'] })
  game = applyGameCommand(game, { kind: 'skip-trap', playerId: 'player-two' })
  for (let i = 0; i < 2; i++) game = applyGameCommand(game, { kind: 'resolve-next-damage', playerId: 'player-two' })
  game = applyGameCommand(game, { kind: 'resolve-attack-effect', playerId: 'player-one', targetIds: ['final-companion'] })
  const view = createReplacementView('player-one')
  view.match = { ...view.match, game, pendingPlayer: null, pendingOptions: [], replacementTask: null,
    selectedPlaceHandHpId: undefined, setSelectedPlaceHandHpId: vi.fn() }
  const container = document.createElement('div'), root = createRoot(container)
  try {
    const render = () => root.render(<PendingDecisionModalHost match={view.match} pending={view.pending} />)
    await act(render)
    expect(container.textContent).toContain('恰好 1 張手牌')
    expect(container.textContent).toContain('HP 最上方')
    expect(container.textContent).toContain('放置的手牌面朝上，公開內容。')
    expect(container.textContent).toContain('Then, if there are 3 cards or more')
    expect(container.querySelector('.hand-discard-source-card img')?.getAttribute('src')).toBe(game.players['player-one'].battleArea[0].card.imageUrl)
    expect([...container.querySelectorAll('.hand-discard-options button')].map(b => b.textContent)).toEqual(game.players['player-one'].hand.slice(0, 2).map(c => c.name))
    expect(container.textContent).not.toContain('略過放置')
    const confirm = () => [...container.querySelectorAll('button')].find(b => b.textContent?.startsWith('確認放置'))!
    expect(confirm().disabled).toBe(true)
    view.match = { ...view.match, selectedPlaceHandHpId: 'final-hand-no-special' }
    await act(render)
    expect(confirm().disabled).toBe(true)
    view.match = { ...view.match, selectedPlaceHandHpId: 'final-hand-special' }
    await act(render)
    expect(confirm().disabled).toBe(false)
    await act(() => confirm().click())
    expect(view.dispatch).toHaveBeenCalledWith({ kind: 'resolve-place-hand-hp', playerId: 'player-one', handCardInstanceId: 'final-hand-special' }, expect.stringContaining('HP 最上方'))
    view.match = { ...view.match, viewerPlayerId: 'player-two' }
    await act(render)
    expect(container.querySelector('.hand-discard-modal')).toBeNull()
  } finally { await act(() => root.unmount()) }
})

it.each(['BS12-092', 'BS12-092@1'] as const)('%s shows the attack Then text in its opponent discard decision', async number => {
  let game = createBs12BlackLemonadeDemoState(number, 'attack')
  game = applyGameCommand(game, { kind: 'declare-attack', playerId: 'player-one', attackerInstanceId: 'bs12-092-source', targetInstanceId: 'bs12-092-opponent', supportPaymentIds: game.players['player-one'].supportArea.map(s => s.card.instanceId) })
  game = applyGameCommand(game, { kind: 'skip-trap', playerId: 'player-two' })
  for (let i = 0; game.pendingBattle?.stage === 'damage' && i < 8; i++) game = applyGameCommand(game, { kind: 'resolve-next-damage', playerId: 'player-two' })
  game = applyGameCommand(game, { kind: 'resolve-attack-effect', playerId: 'player-one', targetIds: [] })
  const view = createReplacementView('player-two')
  view.match = { ...view.match, game, pendingPlayer: null, pendingOptions: [], replacementTask: null, selectedOpponentDiscardIds: [], setSelectedOpponentDiscardIds: vi.fn() }
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(() => root.render(<PendingDecisionModalHost match={view.match} pending={view.pending} />))
    const text = container.querySelector('.hand-discard-modal')?.textContent
    expect(text).toContain('Then, if you started the game going second')
    expect(text).not.toContain('When one of your Cookies faints')
    expect(container.querySelector('.hand-discard-modal img')?.getAttribute('src')).toBe(game.players['player-one'].battleArea[0].card.imageUrl)
  } finally { await act(() => root.unmount()) }
})

it('shows the equipment attack trigger separately and keeps its art through the draw decision', async () => {
  const before = createBs12AngelLightstickDemoState('hand-five')
  const declared = applyGameCommand(before, { kind: 'declare-attack', playerId: 'player-one', attackerInstanceId: 'bs12-062-host',
    targetInstanceId: 'bs12-062-opponent', supportPaymentIds: ['bs12-062-payment-0'] })
  const view = createReplacementView('player-one')
  view.match = { ...view.match, game: declared, pendingPlayer: null, pendingOptions: [], replacementTask: null }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(() => root.render(<PendingDecisionModalHost match={view.match} pending={view.pending} />))
    expect(container.textContent).toContain('Angel Lightstick 裝備效果')
    expect(container.textContent).toContain('宿主已宣告攻擊，是否抽最多 2 張牌？')
    const activateButton = [...container.querySelectorAll('button')].find(button => button.textContent === '發動')!
    await act(() => activateButton.click())
    expect(view.dispatch).toHaveBeenCalledWith({ kind: 'resolve-stage-trigger', playerId: 'player-one', action: 'activate' }, '已發動裝備效果，請選擇抽牌張數。')
    view.match = { ...view.match, game: applyGameCommand(declared, { kind: 'resolve-stage-trigger', playerId: 'player-one', action: 'activate' }) }
    await act(() => root.render(<PendingDecisionModalHost match={view.match} pending={view.pending} />))
    expect(container.querySelector('.draw-up-to-modal img')?.getAttribute('src')).toContain('4EgvUXyfl0G8aTBKhoA5nw.webp')
    expect([...container.querySelectorAll('.draw-up-to-option-label')].map(node => node.textContent)).toEqual(['不抽', '抽 1 張', '抽 2 張'])
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})

const createReplacementView = (viewerPlayerId: 'player-one' | 'player-two') => {
  const baseGame = createDemoGame()
  const replacementTask = { playerId: 'player-two' as const, remaining: 1 }
  const game = {
    ...baseGame,
    pendingReplacement: { tasks: [replacementTask] },
  }
  const dispatch = vi.fn()
  const match = {
    game,
    viewerPlayerId,
    opponentId: viewerPlayerId === 'player-one' ? 'player-two' : 'player-one',
    dispatch,
    pendingPlayer: game.players['player-two'],
    pendingOptions: [game.players['player-two'].hand[0]],
    replacementTask,
  } as unknown as BattleUiMatchLike
  const pending = {
    pendingEffect: null,
    faintActive: false,
    afterDamageActive: false,
    handleOnPlayTrigger: vi.fn(),
  } satisfies BattleUiPendingEffectLike

  return { match, pending, dispatch }
}

const renderModals = async (viewerPlayerId: 'player-one' | 'player-two') => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const view = createReplacementView(viewerPlayerId)

  await act(() =>
    root.render(<PendingDecisionModalHost match={view.match} pending={view.pending} />),
  )

  return { container, root, ...view }
}

describe('PendingDecisionModalHost online replacement ownership', () => {
  it('shows the replacement decision to player two when player two must replace a Cookie', async () => {
    const { container, root, dispatch } = await renderModals('player-two')

    const option = container.querySelector<HTMLButtonElement>(
      '.modal-card-options button',
    )
    expect(option).toBeTruthy()

    await act(() => {
      option!.click()
    })

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'replace-cookie',
        playerId: 'player-two',
      }),
      expect.any(String),
      expect.any(Function),
    )
    await act(() => root.unmount())
  })

  it('does not show player two replacement controls to player one', async () => {
    const { container, root } = await renderModals('player-one')

    expect(container.querySelector('.decision-modal')).toBeNull()
    await act(() => root.unmount())
  })
})

describe('BS8-029 optional draw decision', () => {
  const createDrawView = (viewerPlayerId: 'player-one' | 'player-two') => {
    const initial = createCardCheckDemoState('BS8-029@1')
    const source = initial.players['player-one'].battleArea[0].card
    const activated = applyGameCommand(initial, {
      kind: 'begin-activate-skill',
      playerId: 'player-one',
      sourceInstanceId: source.instanceId,
      trigger: 'activate',
      paymentIds: [],
    })
    const game = applyGameCommand(activated, {
      kind: 'resolve-ability-effect',
      playerId: 'player-one',
      targetIds: [],
    })
    expect(game.pendingDrawUpTo?.max).toBe(1)
    const dispatch = vi.fn<BattleUiMatchLike['dispatch']>()
    const match = {
      game,
      viewerPlayerId,
      opponentId: viewerPlayerId === 'player-one' ? 'player-two' : 'player-one',
      dispatch,
    } as unknown as BattleUiMatchLike
    const pending = {
      pendingEffect: null,
      faintActive: false,
      afterDamageActive: false,
      handleOnPlayTrigger: vi.fn(),
    } satisfies BattleUiPendingEffectLike
    return { game, match, pending, dispatch }
  }

  it.each([0, 1])('keeps the choice open until the owner confirms drawing %i', async (drawCount) => {
    const { game, match, pending, dispatch } = createDrawView('player-one')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(() => root.render(<PendingDecisionModalHost match={match} pending={pending} />))
      expect(dispatch).not.toHaveBeenCalled()
      const options = container.querySelectorAll<HTMLButtonElement>('.draw-up-to-option')
      expect(options).toHaveLength(2)
      expect(options[0].textContent).toBe('不抽')
      expect(options[1].textContent).toContain('抽 1 張')

      await act(() => options[drawCount].click())
      expect(dispatch).not.toHaveBeenCalled()
      const confirm = container.querySelector<HTMLButtonElement>('.draw-up-to-actions button')!
      expect(confirm.textContent).toBe(drawCount === 0 ? '略過抽牌' : '抽取 1 張牌')
      await act(() => confirm.click())
      expect(dispatch).toHaveBeenCalledExactlyOnceWith(
        { kind: 'resolve-draw-up-to', playerId: 'player-one', drawCount },
        drawCount === 0 ? '已選擇不抽牌。' : '已從牌庫抽取 1 張牌。',
      )
      const command = dispatch.mock.calls[0][0]
      expect(Array.isArray(command)).toBe(false)
      if (Array.isArray(command)) throw new Error('Expected one draw decision command')
      const result = applyGameCommand(game, command)
      expect(result.pendingDrawUpTo).toBeNull()
      expect(result.players['player-one'].hand).toHaveLength(game.players['player-one'].hand.length + drawCount)
      expect(result.players['player-one'].deck).toHaveLength(game.players['player-one'].deck.length - drawCount)
    } finally {
      await act(() => root.unmount())
      container.remove()
    }
  })

  it('does not offer or automatically dispatch the opponent draw decision', async () => {
    const { match, pending, dispatch } = createDrawView('player-two')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(() => root.render(<PendingDecisionModalHost match={match} pending={pending} />))
      expect(container.querySelector('.draw-up-to-modal')).toBeNull()
      expect(dispatch).not.toHaveBeenCalled()
    } finally {
      await act(() => root.unmount())
      container.remove()
    }
  })
})

/**
 * 翻牌是公開資訊，兩邊都看得到同一張卡，但只有擁有者能確認。非擁有者若拿到
 * 一顆看起來可按的按鈕，按下去只會靜靜地什麼都不發生。
 */
describe('RevealTopDeckModal 的確認權', () => {
  const renderReveal = async (
    viewerPlayerId: 'player-one' | 'player-two',
  ) => {
    const baseGame = createDemoGame()
    const game = {
      ...baseGame,
      pendingRevealTopDeck: {
        playerId: 'player-two' as const,
        sourceInstanceId: 'source-1',
        sourceCardName: '測試卡',
        revealedCard: baseGame.players['player-two'].hand[0],
        matched: false,
        nestedEffects: [],
      },
    }
    const dispatch = vi.fn()
    const match = {
      game,
      viewerPlayerId,
      opponentId: viewerPlayerId === 'player-one' ? 'player-two' : 'player-one',
      dispatch,
    } as unknown as BattleUiMatchLike
    const pending = {
      pendingEffect: null,
      faintActive: false,
      afterDamageActive: false,
      handleOnPlayTrigger: vi.fn(),
    } satisfies BattleUiPendingEffectLike

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(() =>
      root.render(<PendingDecisionModalHost match={match} pending={pending} />),
    )
    return { container, root, dispatch }
  }

  it('讓擁有者按下確認並送出指令', async () => {
    const { container, root, dispatch } = await renderReveal('player-two')

    const confirm = container.querySelector<HTMLButtonElement>('.reveal-confirm')
    expect(confirm).toBeTruthy()
    expect(confirm!.disabled).toBe(false)

    await act(() => {
      confirm!.click()
    })

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'resolve-reveal-top-deck',
        playerId: 'player-two',
      }),
      expect.any(String),
    )
    await act(() => root.unmount())
  })

  it('對手看得到翻開的卡，但確認鍵是停用的等待狀態', async () => {
    const { container, root, dispatch } = await renderReveal('player-one')

    const confirm = container.querySelector<HTMLButtonElement>('.reveal-confirm')
    expect(confirm).toBeTruthy()
    expect(confirm!.disabled).toBe(true)
    expect(confirm!.textContent).toContain('等待對手確認')

    await act(() => {
      confirm!.click()
    })

    expect(dispatch).not.toHaveBeenCalled()
    await act(() => root.unmount())
  })
})

describe('BS9-079 Extra Deck attack ownership', () => {
  const createExtraAttackView = (
    viewerPlayerId: 'player-one' | 'player-two',
  ) => {
    const baseGame = createCardCheckDemoState('BS9-079', {
      normalAttack: 'payable',
    })
    const source = baseGame.players['player-one'].battleArea[0]!.card
    const candidate = baseGame.players['player-one'].extraDeck![0]!
    const game = {
      ...baseGame,
      pendingExtraDeckAttack: {
        playerId: 'player-one' as const,
        sourcePlayerId: 'player-one' as const,
        sourceInstanceId: source.instanceId,
        sourceCardName: source.name,
        cardName: candidate.name,
        candidateIds: [candidate.instanceId],
        optional: true,
        battleContinuation: 'attack-effect' as const,
      },
    }
    const dispatch = vi.fn<BattleUiMatchLike['dispatch']>()
    const match = {
      game,
      viewerPlayerId,
      opponentId: viewerPlayerId === 'player-one' ? 'player-two' : 'player-one',
      dispatch,
    } as unknown as BattleUiMatchLike
    const pending = {
      pendingEffect: null,
      faintActive: false,
      afterDamageActive: false,
      handleOnPlayTrigger: vi.fn(),
    } satisfies BattleUiPendingEffectLike
    return { match, pending, candidate, dispatch }
  }

  it('shows the owner exact candidate and dispatches its instance id', async () => {
    const { match, pending, candidate, dispatch } = createExtraAttackView('player-one')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(() =>
        root.render(<PendingDecisionModalHost match={match} pending={pending} />),
      )

      expect(container.querySelector('.extra-deck-attack-modal')).not.toBeNull()
      const option = container.querySelector<HTMLButtonElement>(
        `[data-testid="extra-deck-attack-candidate-${candidate.instanceId}"]`,
      )
      expect(option).not.toBeNull()
      expect(option?.getAttribute('aria-label')).toContain(candidate.instanceId)

      await act(() => option!.click())
      expect(dispatch).toHaveBeenCalledWith(
        {
          kind: 'resolve-extra-deck-attack',
          playerId: 'player-one',
          extraDeckInstanceId: candidate.instanceId,
        },
        expect.stringContaining(candidate.name),
      )
    } finally {
      await act(() => root.unmount())
      container.remove()
    }
  })

  it('does not reveal or offer the owner decision to the opponent', async () => {
    const { match, pending, candidate, dispatch } = createExtraAttackView('player-two')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(() =>
        root.render(<PendingDecisionModalHost match={match} pending={pending} />),
      )

      expect(container.querySelector('.extra-deck-attack-modal')).toBeNull()
      expect(container.textContent).not.toContain(candidate.instanceId)
      expect(dispatch).not.toHaveBeenCalled()
    } finally {
      await act(() => root.unmount())
      container.remove()
    }
  })
})

it('retains original Stage source art and printed text after HP payment enters draw choice',async()=>{
 const placed=placeSt6020(),source=placed.players['player-one'].stage!.card
 const game=applyGameCommand(placed,{kind:'begin-activate-stage',playerId:'player-one',paymentIds:[],hpToTrashTargetIds:[placed.players['player-one'].battleArea[0].card.instanceId],targetIds:[]})
 expect(game.pendingDrawUpTo?.sourceCardId).toBe('ST6-020')
 expect(game.pendingDrawUpTo?.effectText).toBe(source.stageAbility?.text)
 const view=createReplacementView('player-one')
 view.match={...view.match,game,pendingPlayer:null,pendingOptions:[],replacementTask:null}
 const container=document.createElement('div'),root=createRoot(container)
 try{
  await act(()=>root.render(<PendingDecisionModalHost match={view.match} pending={view.pending}/>))
  expect(container.querySelector('.draw-up-to-modal img')?.getAttribute('src')).toBe(source.imageUrl)
  expect(container.querySelector('.draw-up-to-modal')?.textContent).toContain('Place 1 card from the top of 1 of your Cookies')
 }finally{await act(()=>root.unmount())}
})
