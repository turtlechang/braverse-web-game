import { describe, expect, it } from 'vitest'
import type { DeckChoice } from '../../game/core'
import { deckChoiceLabel } from '../gameUiLabels'
import {
  DECK_FORMAT_FILTER_OPTIONS,
  FILTERABLE_AI_DECK_OPTIONS,
  filterAiDeckOptionsByTier,
  getCustomDeckFormatMeta,
  getDeckFormatMeta,
} from './deckFormatTiers'

describe('deckFormatTiers', () => {
  it('所有內建牌組皆映射到合法的賽制分級與星等', () => {
    const allChoices = Object.keys(deckChoiceLabel) as DeckChoice[]
    expect(allChoices.length).toBeGreaterThan(40)

    for (const choice of allChoices) {
      const meta = getDeckFormatMeta(choice)
      expect(['starter-classic', 'standard', 'open']).toContain(meta.tier)
      expect([1, 2, 3]).toContain(meta.starCount)
      expect(meta.label.length).toBeGreaterThan(0)
      expect(meta.stars.length).toBe(3)
    }
  })

  it('正確區分新手經典（ST1–ST5）、進階標準（BS2–BS7）與競技開放（BS9–BS12／社群／賽事）', () => {
    expect(getDeckFormatMeta('red')).toMatchObject({
      tier: 'starter-classic',
      label: '新手經典',
      stars: '★☆☆',
      starCount: 1,
    })
    expect(getDeckFormatMeta('purple').tier).toBe('starter-classic')

    expect(getDeckFormatMeta('bs2-red')).toMatchObject({
      tier: 'standard',
      label: '進階標準',
      stars: '★★☆',
      starCount: 2,
    })
    expect(getDeckFormatMeta('bs5-blue-standard').tier).toBe('standard')
    expect(getDeckFormatMeta('bs7-green-arena').tier).toBe('standard')

    expect(getDeckFormatMeta('bs5-red-open')).toMatchObject({
      tier: 'open',
      label: '競技開放',
      stars: '★★★',
      starCount: 3,
    })
    expect(getDeckFormatMeta('bs6-red-competitive').tier).toBe('open')
    expect(getDeckFormatMeta('bs9-red-truth').tier).toBe('open')
    expect(getDeckFormatMeta('bs12-blue-arena').tier).toBe('open')
    expect(getDeckFormatMeta('cookierift-506').tier).toBe('open')
    expect(getDeckFormatMeta('tournament-20261025-nightowl').tier).toBe('open')
  })

  it('篩選器每個分級皆提供可選 AI 牌組且預設全部保留原清單', () => {
    expect(DECK_FORMAT_FILTER_OPTIONS.map((o) => o.value)).toEqual([
      'all',
      'starter-classic',
      'standard',
      'open',
    ])
    expect(filterAiDeckOptionsByTier('all')).toHaveLength(
      FILTERABLE_AI_DECK_OPTIONS.length,
    )
    expect(filterAiDeckOptionsByTier('starter-classic').length).toBeGreaterThanOrEqual(5)
    expect(filterAiDeckOptionsByTier('standard').length).toBeGreaterThanOrEqual(5)
    expect(filterAiDeckOptionsByTier('open').length).toBeGreaterThan(20)
  })

  it('自訂牌組依名稱、賽制與 EXTRA 判斷分級', () => {
    expect(getCustomDeckFormatMeta({ name: '紅色起始牌組' }).tier).toBe('starter-classic')
    expect(getCustomDeckFormatMeta({ name: '已保存的牌組', format: 'standard' }).tier).toBe('standard')
    expect(
      getCustomDeckFormatMeta({
        name: 'BS12 藍色｜Arena',
        format: 'standard',
        extraDeckEntries: [{ cardNumber: 'BS8-005', count: 1 }],
      }).tier,
    ).toBe('open')
  })
})
