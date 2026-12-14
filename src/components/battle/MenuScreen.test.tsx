/// @vitest-environment jsdom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getCustomDeckStorageKey, type CustomDeck } from '../../game/custom-deck'
import { COMMUNITY_DECK_PRESETS } from '../../game/community-deck-recipes'
import type { MenuScreenProps } from './MenuScreen'
import { AI_DECK_OPTIONS } from '../gameUiLabels'
import { MenuScreen } from './MenuScreen'

vi.mock('../DeckEditorPage', async () => {
  const React = await import('react')
  return {
    DeckEditorPage: ({ initialDeck, onClose }: {
      initialDeck?: CustomDeck
      onClose: () => void
    }) => React.createElement(
      'section',
      {
        'data-testid': 'starter-draft',
        'data-name': initialDeck?.name,
        'data-entries': JSON.stringify(initialDeck?.entries),
        'data-extra-entries': JSON.stringify(initialDeck?.extraDeckEntries ?? null),
      },
      React.createElement('button', { type: 'button', onClick: onClose }, 'Close draft'),
    ),
  }
})

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const existingDeck: CustomDeck = {
  id: 'existing-deck',
  name: '已保存的牌組',
  entries: [{ cardNumber: 'ST1-001', count: 4 }],
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
}

const menuProps = (): MenuScreenProps => ({
  aiLevel: 3,
  onSelectAiLevel: vi.fn(),
  onStartDeckBattle: vi.fn(),
  onStartScenarioBattle: vi.fn(),
  onStartTutorialBattle: vi.fn(),
})

beforeEach(() => {
  localStorage.clear()
  Storage.prototype.setItem.call(
    localStorage,
    getCustomDeckStorageKey(),
    JSON.stringify({ version: 1, decks: [existingDeck] }),
  )
})

afterEach(() => vi.restoreAllMocks())

it('localStorage 寫入失敗時仍能使用選單並開啟完整社群牌組草稿', async () => {
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Quota exceeded', 'QuotaExceededError')
  })
  const container = document.createElement('div')
  const root = createRoot(container)
  document.body.append(container)

  try {
    await act(async () => root.render(<MenuScreen {...menuProps()} />))

    expect(container.textContent).toContain(existingDeck.name)
    expect(setItem).toHaveBeenCalled()

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="open-my-decks"]')!.click()
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="my-decks-starter"]')!.click()
    })

    const choice = 'cookierift-506'
    const recipe = COMMUNITY_DECK_PRESETS[choice]
    const label = AI_DECK_OPTIONS.find((option) => option.value === choice)!.label
    const option = [...container.querySelectorAll('button')]
      .find((button) => button.textContent?.includes(label))!
    await act(async () => option.click())

    const draft = container.querySelector<HTMLElement>('[data-testid="starter-draft"]')!
    expect(draft.dataset.name).toBe(recipe.name)
    expect(JSON.parse(draft.dataset.entries!)).toEqual(recipe.entries)
    expect(JSON.parse(draft.dataset.extraEntries!)).toEqual(recipe.extraDeckEntries)

    await act(async () => {
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Close draft')!.click()
    })
    expect(container.querySelector('[data-testid="my-decks-starter"]')).not.toBeNull()
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

it('不掛載離線對戰 hooks 即可透過主選單直接啟動練習對戰', async () => {
  const props = menuProps()
  const container = document.createElement('div')
  const root = createRoot(container)
  document.body.append(container)

  try {
    await act(async () => root.render(<MenuScreen {...props} />))
    const practiceButton = [...container.querySelectorAll('button')]
      .find((button) => button.textContent?.includes('紅色起始牌組練習'))
    expect(practiceButton).toBeTruthy()
    await act(async () => {
      practiceButton!.click()
    })
    expect(props.onSelectAiLevel).toHaveBeenCalledWith(1)
    expect(props.onStartDeckBattle).toHaveBeenCalledWith('red', undefined, 'red')
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

it('主選單支援 3 關互動教學啟動與賽制星等篩選切換', async () => {
  const props = menuProps()
  const container = document.createElement('div')
  const root = createRoot(container)
  document.body.append(container)

  try {
    await act(async () => root.render(<MenuScreen {...props} />))

    // 預設顯示競技開放 ★★★ 徽章（bs12-blue-arena）
    expect(
      container.querySelector('[data-testid="ai-deck-tier-badge"]')?.textContent,
    ).toContain('★★★')

    // 切換到「新手經典 ★☆☆」篩選後自動切換至起始牌組並更新星等徽章
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="format-filter-starter-classic"]')!
        .click()
    })
    expect(
      container.querySelector('[data-testid="ai-deck-tier-badge"]')?.textContent,
    ).toContain('★☆☆')

    // 展開並啟動第 2 關互動教學
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="tutorial-missions-trigger"]')!
        .click()
    })
    expect(container.querySelector('[data-testid="tutorial-stage-1"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="tutorial-stage-2"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="tutorial-stage-3"]')).not.toBeNull()

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="tutorial-stage-2"]')!
        .click()
    })
    expect(props.onSelectAiLevel).toHaveBeenCalledWith(1)
    expect(props.onStartTutorialBattle).toHaveBeenCalledWith('tutorial-2-defense')
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
