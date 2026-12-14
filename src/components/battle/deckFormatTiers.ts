import type { BuiltInDeckChoice, DeckChoice } from '../../game/core'
import type { CustomDeck } from '../../game/custom-deck'
import { AI_DECK_OPTIONS, deckChoiceLabel } from '../gameUiLabels'

export type DeckFormatTier = 'starter-classic' | 'standard' | 'open'

export type DeckFormatFilter = 'all' | DeckFormatTier

export interface DeckFormatMeta {
  tier: DeckFormatTier
  label: string
  stars: '★☆☆' | '★★☆' | '★★★'
  starCount: 1 | 2 | 3
  description: string
}

const STARTER_CLASSIC_META: DeckFormatMeta = {
  tier: 'starter-classic',
  label: '新手經典',
  stars: '★☆☆',
  starCount: 1,
  description: 'ST1–ST5 起始牌組，機制直覺、適合首次上手。',
}

const STANDARD_META: DeckFormatMeta = {
  tier: 'standard',
  label: '進階標準',
  stars: '★★☆',
  starCount: 2,
  description: 'BS2–BS8 標準與主題牌組，強化技能聯動與節奏控制。',
}

const OPEN_META: DeckFormatMeta = {
  tier: 'open',
  label: '競技開放',
  stars: '★★★',
  starCount: 3,
  description: 'BS9–BS12、社群與賽事環境構築，含高階展開與 EXTRA 戰術。',
}

const STARTER_CLASSIC_CHOICES = new Set<DeckChoice>([
  'red',
  'yellow',
  'green',
  'blue',
  'purple',
])

export const DECK_FORMAT_FILTER_OPTIONS: readonly {
  value: DeckFormatFilter
  label: string
}[] = [
  { value: 'all', label: '全部' },
  { value: 'starter-classic', label: '新手經典 ★☆☆' },
  { value: 'standard', label: '進階標準 ★★☆' },
  { value: 'open', label: '競技開放 ★★★' },
] as const

export function getDeckFormatMeta(choice: DeckChoice): DeckFormatMeta {
  if (STARTER_CLASSIC_CHOICES.has(choice)) {
    return STARTER_CLASSIC_META
  }

  if (
    choice.startsWith('bs2-') ||
    choice.startsWith('bs3-') ||
    choice.startsWith('bs4-') ||
    (choice.startsWith('bs5-') && choice.endsWith('-standard')) ||
    (choice.startsWith('bs6-') && choice.endsWith('-standard')) ||
    choice.startsWith('bs7-')
  ) {
    return STANDARD_META
  }

  return OPEN_META
}

export function getCustomDeckFormatMeta(
  deck: Pick<CustomDeck, 'name' | 'format' | 'extraDeckEntries'>,
): DeckFormatMeta {
  const normalizedName = deck.name.toLowerCase()
  if (
    deck.format === 'open' ||
    (deck.extraDeckEntries?.length ?? 0) > 0 ||
    normalizedName.includes('bs9') ||
    normalizedName.includes('bs10') ||
    normalizedName.includes('bs11') ||
    normalizedName.includes('bs12') ||
    normalizedName.includes('arena') ||
    normalizedName.includes('賽事') ||
    normalizedName.includes('競技')
  ) {
    return OPEN_META
  }
  if (
    normalizedName.includes('起始') ||
    normalizedName.includes('starter') ||
    normalizedName.includes('新手')
  ) {
    return STARTER_CLASSIC_META
  }
  return STANDARD_META
}

export interface FilterableAiDeckOption {
  value: BuiltInDeckChoice
  label: string
  meta: DeckFormatMeta
}

const ADDITIONAL_TIER_AI_DECK_CHOICES: readonly BuiltInDeckChoice[] = [
  'red',
  'yellow',
  'green',
  'blue',
  'purple',
  'bs2-red',
  'bs3-red-pitaya',
  'bs4-red-fire-spirit',
  'bs5-red-standard',
  'bs6-red-standard',
  'bs7-red-arena',
]

export const FILTERABLE_AI_DECK_OPTIONS: readonly FilterableAiDeckOption[] = [
  ...AI_DECK_OPTIONS.map((option) => ({
    value: option.value as BuiltInDeckChoice,
    label: option.label,
    meta: getDeckFormatMeta(option.value),
  })),
  ...ADDITIONAL_TIER_AI_DECK_CHOICES.map((choice) => ({
    value: choice,
    label:
      STARTER_CLASSIC_CHOICES.has(choice)
        ? `ST 起始｜${deckChoiceLabel[choice]}起始牌組`
        : deckChoiceLabel[choice],
    meta: getDeckFormatMeta(choice),
  })),
]

export function filterAiDeckOptionsByTier(
  filter: DeckFormatFilter,
): readonly FilterableAiDeckOption[] {
  if (filter === 'all') {
    return FILTERABLE_AI_DECK_OPTIONS
  }
  return FILTERABLE_AI_DECK_OPTIONS.filter(
    (option) => option.meta.tier === filter,
  )
}
