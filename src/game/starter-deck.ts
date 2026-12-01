import officialRedSample from '../../data/cards/official-sample.en.json'
import officialGreenSample from '../../data/cards/official-starter-deck-green.en.json'
import officialYellowSample from '../../data/cards/official-starter-deck-yellow.en.json'
import officialBlueSample from '../../data/cards/official-starter-deck-blue.en.json'
import officialPurpleSample from '../../data/cards/official-starter-deck-purple.en.json'
import bs4RedDeck from '../../data/decks/bs4-red-fire-spirit.json'
import bs4YellowDeck from '../../data/decks/bs4-yellow-millennial.json'
import bs4GreenDeck from '../../data/decks/bs4-green-wind-archer.json'
import bs4BlueDeck from '../../data/decks/bs4-blue-abyss.json'
import bs4PurpleDeck from '../../data/decks/bs4-purple-moonlight.json'
import bs5RedStandardDeck from '../../data/decks/bs5-red-standard.json'
import bs5YellowStandardDeck from '../../data/decks/bs5-yellow-standard.json'
import bs5GreenStandardDeck from '../../data/decks/bs5-green-standard.json'
import bs5BlueStandardDeck from '../../data/decks/bs5-blue-standard.json'
import bs5PurpleStandardDeck from '../../data/decks/bs5-purple-standard.json'
import bs5RedOpenDeck from '../../data/decks/bs5-red-open.json'
import bs5YellowOpenDeck from '../../data/decks/bs5-yellow-open.json'
import bs5GreenOpenDeck from '../../data/decks/bs5-green-open.json'
import bs5BlueOpenDeck from '../../data/decks/bs5-blue-open.json'
import bs5PurpleOpenDeck from '../../data/decks/bs5-purple-open.json'
import bs6RedStandardDeck from '../../data/decks/bs6-red-standard.json'
import bs6YellowStandardDeck from '../../data/decks/bs6-yellow-standard.json'
import bs6GreenStandardDeck from '../../data/decks/bs6-green-standard.json'
import bs6BlueStandardDeck from '../../data/decks/bs6-blue-standard.json'
import bs6PurpleStandardDeck from '../../data/decks/bs6-purple-standard.json'
import bs6RedCompetitiveDeck from '../../data/decks/bs6-red-competitive.json'
import bs6YellowCompetitiveDeck from '../../data/decks/bs6-yellow-competitive.json'
import bs6GreenCompetitiveDeck from '../../data/decks/bs6-green-competitive.json'
import bs6BlueCompetitiveDeck from '../../data/decks/bs6-blue-competitive.json'
import bs6PurpleCompetitiveDeck from '../../data/decks/bs6-purple-competitive.json'
import bs7RedArenaDeck from '../../data/decks/bs7-red-arena.json'
import bs7YellowArenaDeck from '../../data/decks/bs7-yellow-arena.json'
import bs7GreenArenaDeck from '../../data/decks/bs7-green-arena.json'
import bs7BlueArenaDeck from '../../data/decks/bs7-blue-arena.json'
import bs7PurpleArenaDeck from '../../data/decks/bs7-purple-arena.json'
import bs9RedTruthDeck from '../../data/decks/bs9-red-truth.json'
import bs9YellowProphecyDeck from '../../data/decks/bs9-yellow-prophecy.json'
import bs9GreenSupportDeck from '../../data/decks/bs9-green-support.json'
import bs9BlueDeceitDeck from '../../data/decks/bs9-blue-deceit.json'
import bs9PurpleMillDeck from '../../data/decks/bs9-purple-mill.json'
import { BS12_DECK_PRESETS, type Bs12AiPresetDeckChoice } from './bs12-deck-recipes'
import { COMMUNITY_DECK_PRESETS, type CommunityDeckChoice } from './community-deck-recipes'
import {
  convertOfficialCardEffects,
  convertOfficialAttackEffects,
  convertOfficialCookieSkill,
  convertOfficialFlipAbility,
  convertOfficialItemAbility,
  convertOfficialStageAbility,
  convertOfficialTrapAbility,
} from '../cards/official-effect-adapter'
import {
  convertOfficialCardToExtraDeckCard,
  getRuntimeKeywords,
  normalizeOfficialCardRecord,
} from '../cards/official-card-adapter'
import { parseOfficialCardText } from '../cards/official-text-parser'
import type { OfficialCardRecord } from '../cards/types'
import type { CardEffect, ExtraDeckCard, GameCard, PlayerId } from './types'
import { getCardPoolEntry } from './card-pool'

export type StarterDeckChoice = 'red' | 'yellow' | 'green' | 'blue' | 'purple'

export const BS3_AI_PRESET_DECK_CHOICES = [
  'bs3-green-lily',
  'bs3-blue-sorbet',
  'bs3-red-pitaya',
  'bs3-purple-dark-cacao',
  'bs3-purple-dark-cacao-fighting',
  'bs3-yellow-counter',
] as const

export const BS4_AI_PRESET_DECK_CHOICES = [
  'bs4-red-fire-spirit',
  'bs4-yellow-millennial',
  'bs4-green-wind-archer',
  'bs4-blue-abyss',
  'bs4-purple-moonlight',
] as const

export const BS5_AI_PRESET_DECK_CHOICES = [
  'bs5-red-standard',
  'bs5-yellow-standard',
  'bs5-green-standard',
  'bs5-blue-standard',
  'bs5-purple-standard',
  'bs5-red-open',
  'bs5-yellow-open',
  'bs5-green-open',
  'bs5-blue-open',
  'bs5-purple-open',
] as const

export const BS6_AI_PRESET_DECK_CHOICES = [
  'bs6-red-standard',
  'bs6-yellow-standard',
  'bs6-green-standard',
  'bs6-blue-standard',
  'bs6-purple-standard',
] as const

export const BS6_COMPETITIVE_AI_PRESET_DECK_CHOICES = [
  'bs6-red-competitive',
  'bs6-yellow-competitive',
  'bs6-green-competitive',
  'bs6-blue-competitive',
  'bs6-purple-competitive',
] as const

export const BS7_ARENA_AI_PRESET_DECK_CHOICES = [
  'bs7-red-arena',
  'bs7-yellow-arena',
  'bs7-green-arena',
  'bs7-blue-arena',
  'bs7-purple-arena',
] as const

export const BS9_AI_PRESET_DECK_CHOICES = [
  'bs9-red-truth',
  'bs9-yellow-prophecy',
  'bs9-green-support',
  'bs9-blue-deceit',
  'bs9-purple-mill',
] as const

export type Bs3AiPresetDeckChoice =
  (typeof BS3_AI_PRESET_DECK_CHOICES)[number]

export type Bs4AiPresetDeckChoice =
  (typeof BS4_AI_PRESET_DECK_CHOICES)[number]

export type Bs5AiPresetDeckChoice =
  (typeof BS5_AI_PRESET_DECK_CHOICES)[number]

export type Bs6AiPresetDeckChoice =
  (typeof BS6_AI_PRESET_DECK_CHOICES)[number]

export type Bs6CompetitiveAiPresetDeckChoice =
  (typeof BS6_COMPETITIVE_AI_PRESET_DECK_CHOICES)[number]

export type Bs7ArenaAiPresetDeckChoice =
  (typeof BS7_ARENA_AI_PRESET_DECK_CHOICES)[number]

export type Bs9AiPresetDeckChoice =
  (typeof BS9_AI_PRESET_DECK_CHOICES)[number]

export type AiPresetDeckChoice =
  | 'bs2-red'
  | 'bs2-yellow'
  | 'bs2-bean'
  | 'bs2-blue'
  | 'bs2-purple'
  | Bs3AiPresetDeckChoice
  | Bs4AiPresetDeckChoice
  | Bs5AiPresetDeckChoice
  | Bs6AiPresetDeckChoice
  | Bs6CompetitiveAiPresetDeckChoice
  | Bs7ArenaAiPresetDeckChoice
  | Bs9AiPresetDeckChoice
  | Bs12AiPresetDeckChoice
  | CommunityDeckChoice
export type BuiltInDeckChoice = StarterDeckChoice | AiPresetDeckChoice
export type DeckChoice = BuiltInDeckChoice | 'custom'

/**
 * Lv.5 離線校準使用的正式代表牌組全集。能力素材仍由完整 runtime
 * card pool 提供；這份清單涵蓋 Starter、各系列及已收錄的社群／賽事構築。
 */
export const ALL_AI_TRAINING_DECK_CHOICES = [
  'red',
  'yellow',
  'green',
  'blue',
  'purple',
  'bs2-red',
  'bs2-yellow',
  'bs2-bean',
  'bs2-blue',
  'bs2-purple',
  ...BS3_AI_PRESET_DECK_CHOICES,
  ...BS4_AI_PRESET_DECK_CHOICES,
  ...BS5_AI_PRESET_DECK_CHOICES,
  ...BS6_AI_PRESET_DECK_CHOICES,
  ...BS6_COMPETITIVE_AI_PRESET_DECK_CHOICES,
  ...BS7_ARENA_AI_PRESET_DECK_CHOICES,
  ...BS9_AI_PRESET_DECK_CHOICES,
  'bs12-red-arena',
  'bs12-blue-arena',
  'bs12-purple-arena',
  'bs12-black-arena',
  'bs12-green-arena',
  'bs12-yellow-arena',
  'cookierift-83',
  'cookierift-793',
  'cookierift-1259',
  'cookierift-1295',
  'cookierift-921',
  'cookierift-1001',
  'cookierift-1248',
  'cookierift-568',
  'cookierift-1127',
  'cookierift-1151',
  'cookierift-16',
  'cookierift-506',
  'cookierift-1207',
  'cookierift-1290',
  'cookierift-67',
  'tournament-20261025-eutene',
  'tournament-20261025-teacatchi',
  'tournament-20261025-purple-finalist',
] as const satisfies readonly BuiltInDeckChoice[]

export interface StarterDeckEntry {
  cardNumber: string
  name?: string
  count: number
}

export const OFFICIAL_RED_STARTER_DECK: StarterDeckEntry[] = [
  { cardNumber: 'ST1-001', name: 'Princess Cookie', count: 2 },
  { cardNumber: 'ST1-002', name: 'Ninja Cookie', count: 2 },
  { cardNumber: 'ST1-003', name: 'Dino-Sour Cookie', count: 2 },
  { cardNumber: 'ST1-004', name: 'Carrot Cookie', count: 4 },
  { cardNumber: 'ST1-005', name: 'Leek Cookie', count: 4 },
  { cardNumber: 'ST1-006', name: 'GingerBright', count: 4 },
  { cardNumber: 'ST1-007', name: 'Mint Choco Cookie', count: 2 },
  { cardNumber: 'ST1-008', name: 'Cherry Blossom Cookie', count: 2 },
  { cardNumber: 'ST1-009', name: 'Espresso Cookie', count: 2 },
  { cardNumber: 'ST1-010', name: 'Alchemist Cookie', count: 2 },
  { cardNumber: 'ST1-011', name: 'GingerBrave', count: 4 },
  { cardNumber: 'ST1-012', name: 'Zombie Cookie', count: 4 },
  { cardNumber: 'ST1-013', name: 'Adventurer Cookie', count: 4 },
  { cardNumber: 'ST1-014', name: 'Peperoncino Cookie', count: 2 },
  { cardNumber: 'ST1-015', name: 'Pistachio Cookie', count: 4 },
  { cardNumber: 'ST1-016', name: 'Icky Sticky Jelly', count: 2 },
  { cardNumber: 'ST1-017', name: 'Exceptional Cake Knife', count: 2 },
  { cardNumber: 'ST1-018', name: 'Sugar-Coated Snail Shell', count: 2 },
  { cardNumber: 'ST1-019', name: 'Fiery Jelly Clump', count: 2 },
  { cardNumber: 'ST1-020', name: 'Overhydrated Dough Swamp', count: 2 },
  { cardNumber: 'ST1-021', name: 'Ouch-Inducing Star Jelly', count: 2 },
  { cardNumber: 'ST1-022', name: 'Burning Jelly Volcano', count: 2 },
  { cardNumber: 'BS1-009', name: 'Affogato Cookie', count: 2 },
]

export const OFFICIAL_YELLOW_STARTER_DECK: StarterDeckEntry[] = [
  { cardNumber: 'ST2-001', name: 'Roguefort Cookie', count: 2 },
  { cardNumber: 'ST2-002', name: 'Strawberry Cookie', count: 4 },
  { cardNumber: 'ST2-003', name: 'Wizard Cookie', count: 2 },
  { cardNumber: 'ST2-004', name: 'Macaron Cookie', count: 2 },
  { cardNumber: 'ST2-005', name: 'Mustard Cookie', count: 4 },
  { cardNumber: 'ST2-006', name: 'GingerBright', count: 4 },
  { cardNumber: 'ST2-007', name: 'Chestnut Cookie', count: 4 },
  { cardNumber: 'ST2-008', name: 'Eclair Cookie', count: 2 },
  { cardNumber: 'ST2-009', name: 'GingerBrave', count: 4 },
  { cardNumber: 'ST2-010', name: 'Purple Yam Cookie', count: 4 },
  { cardNumber: 'ST2-011', name: 'Cherry Cookie', count: 4 },
  { cardNumber: 'ST2-012', name: 'Cheerleader Cookie', count: 4 },
  { cardNumber: 'ST2-013', name: 'Cheesecake Cookie', count: 4 },
  { cardNumber: 'ST2-014', name: 'Custard Cookie III', count: 4 },
  { cardNumber: 'ST2-015', name: 'Hero Cookie', count: 2 },
  { cardNumber: 'ST2-016', name: 'Flimsy Screwdriver', count: 2 },
  { cardNumber: 'ST2-018', name: 'Time Travel Ticket', count: 2 },
  { cardNumber: 'ST2-019', name: 'Multi-Vitamin Honey Bomb', count: 2 },
  { cardNumber: 'ST2-020', name: 'Winding Key Shield', count: 2 },
  { cardNumber: 'ST2-021', name: 'Pretzel Snare', count: 2 },
]

export const OFFICIAL_GREEN_STARTER_DECK: StarterDeckEntry[] = [
  { cardNumber: 'ST3-001', name: 'Muscle Cookie', count: 4 },
  { cardNumber: 'ST3-002', name: 'Strawberry Crepe Cookie', count: 2 },
  { cardNumber: 'ST3-003', name: 'GingerBright', count: 2 },
  { cardNumber: 'ST3-004', name: 'Vampire Cookie', count: 4 },
  { cardNumber: 'ST3-005', name: 'Blackberry Cookie', count: 4 },
  { cardNumber: 'ST3-006', name: 'Beet Cookie', count: 4 },
  { cardNumber: 'ST3-007', name: 'Sparkling Cookie', count: 2 },
  { cardNumber: 'ST3-008', name: 'Spinach Cookie', count: 2 },
  { cardNumber: 'ST3-009', name: 'Avocado Cookie', count: 2 },
  { cardNumber: 'ST3-010', name: 'Aloe Cookie', count: 2 },
  { cardNumber: 'ST3-011', name: 'Onion Cookie', count: 4 },
  { cardNumber: 'ST3-012', name: 'GingerBrave', count: 4 },
  { cardNumber: 'ST3-013', name: 'Knight Cookie', count: 4 },
  { cardNumber: 'ST3-014', name: 'Angel Cookie', count: 2 },
  { cardNumber: 'ST3-015', name: 'Chili Pepper Cookie', count: 4 },
  { cardNumber: 'ST3-016', name: "Ancient Healer's Gaze", count: 2 },
  { cardNumber: 'ST3-017', name: 'Viney Vines', count: 2 },
  { cardNumber: 'ST3-018', name: 'Parsley Tea of Invigoration', count: 2 },
  { cardNumber: 'ST3-019', name: 'Supreme Whipped Cream', count: 2 },
  { cardNumber: 'ST3-020', name: 'Divine Light Crystal', count: 2 },
  { cardNumber: 'ST3-021', name: 'Breath of the Flute', count: 2 },
  { cardNumber: 'ST3-022', name: "Guardian Tree's Blessing", count: 2 },
]

export const OFFICIAL_BLUE_STARTER_DECK: StarterDeckEntry[] = [
  { cardNumber: 'ST4-001', name: 'Candy Diver Cookie', count: 4 },
  { cardNumber: 'ST4-002', name: 'Snow Sugar Cookie', count: 4 },
  { cardNumber: 'ST4-003', name: 'Dr. Wasabi Cookie', count: 4 },
  { cardNumber: 'ST4-004', name: 'Lobster Cookie', count: 2 },
  { cardNumber: 'ST4-005', name: 'GingerBright', count: 4 },
  { cardNumber: 'ST4-006', name: 'Peppermint Cookie', count: 4 },
  { cardNumber: 'ST4-007', name: 'Sour Belt Cookie', count: 2 },
  { cardNumber: 'ST4-008', name: 'Soda Cookie', count: 2 },
  { cardNumber: 'ST4-009', name: 'Ice Candy Cookie', count: 4 },
  { cardNumber: 'ST4-010', name: 'Squid Ink Cookie', count: 2 },
  { cardNumber: 'ST4-011', name: 'GingerBrave', count: 4 },
  { cardNumber: 'ST4-012', name: 'Werewolf Cookie', count: 2 },
  { cardNumber: 'ST4-013', name: 'Captain Caviar Cookie', count: 2 },
  { cardNumber: 'ST4-014', name: 'Skating Queen Cookie', count: 4 },
  { cardNumber: 'ST4-015', name: 'Pirate Cookie', count: 2 },
  { cardNumber: 'ST4-016', name: 'Bear Jelly Ice Cream', count: 2 },
  { cardNumber: 'ST4-017', name: 'Emergency Lifebuoy', count: 2 },
  { cardNumber: 'ST4-018', name: 'Lucky Pearls', count: 2 },
  { cardNumber: 'ST4-019', name: 'Sugar Crystal Lamp', count: 2 },
  { cardNumber: 'ST4-020', name: 'Octo-Ink Spray', count: 2 },
  { cardNumber: 'ST4-021', name: 'Fallen Ice Statue', count: 2 },
  { cardNumber: 'ST4-022', name: 'Sugar Glass Dome', count: 2 },
]

export const OFFICIAL_PURPLE_STARTER_DECK: StarterDeckEntry[] = [
  { cardNumber: 'ST5-001', name: 'Madeleine Cookie', count: 2 },
  { cardNumber: 'ST5-002', name: 'GingerBright', count: 4 },
  { cardNumber: 'ST5-003', name: 'Fig Cookie', count: 4 },
  { cardNumber: 'ST5-004', name: 'Skater Cookie', count: 2 },
  { cardNumber: 'ST5-005', name: 'Cream Puff Cookie', count: 4 },
  { cardNumber: 'ST5-006', name: 'String Gummy Cookie', count: 2 },
  { cardNumber: 'ST5-007', name: 'Yoga Cookie', count: 2 },
  { cardNumber: 'ST5-008', name: 'Fairy Cookie', count: 4 },
  { cardNumber: 'ST5-009', name: 'GingerBrave', count: 4 },
  { cardNumber: 'ST5-010', name: 'Carol Cookie', count: 2 },
  { cardNumber: 'ST5-011', name: 'Tiger Lily Cookie', count: 4 },
  { cardNumber: 'ST5-012', name: 'Clover Cookie', count: 4 },
  { cardNumber: 'ST5-013', name: 'Pilot Cookie', count: 2 },
  { cardNumber: 'ST5-014', name: 'Pancake Cookie', count: 4 },
  { cardNumber: 'ST5-015', name: 'Rye Cookie', count: 2 },
  { cardNumber: 'ST5-016', name: 'BONUS Coin', count: 2 },
  { cardNumber: 'ST5-017', name: 'Violet Dragonspout', count: 2 },
  { cardNumber: 'ST5-018', name: 'Dragonfly Candy Brooch', count: 2 },
  { cardNumber: 'ST5-019', name: 'Pastry Boomerang', count: 2 },
  { cardNumber: 'ST5-020', name: 'Forbidden Grimoire', count: 2 },
  { cardNumber: 'ST5-021', name: 'Hidden Warpgate', count: 2 },
  { cardNumber: 'ST5-022', name: 'Windswept Valley', count: 2 },
]

export const AI_PRESET_BS2_RED_DECK: StarterDeckEntry[] = [
  { cardNumber: 'ST1-001', count: 2 },
  { cardNumber: 'ST1-004', count: 4 },
  { cardNumber: 'ST1-013', count: 4 },
  { cardNumber: 'BS2-003', count: 1 },
  { cardNumber: 'BS2-006', count: 4 },
  { cardNumber: 'BS1-022', count: 4 },
  { cardNumber: 'ST1-020', count: 4 },
  { cardNumber: 'BS1-012', count: 4 },
  { cardNumber: 'BS1-008', count: 4 },
  { cardNumber: 'BS1-006', count: 4 },
  { cardNumber: 'BS1-003', count: 4 },
  { cardNumber: 'ST1-009', count: 1 },
  { cardNumber: 'ST1-014', count: 4 },
  { cardNumber: 'BS1-021', count: 4 },
  { cardNumber: 'BS2-001', count: 1 },
  { cardNumber: 'BS1-002', count: 2 },
  { cardNumber: 'BS1-018', count: 4 },
  { cardNumber: 'BS2-004', count: 4 },
  { cardNumber: 'BS1-007', count: 1 },
]

export const AI_PRESET_BS2_YELLOW_DECK: StarterDeckEntry[] = [
  { cardNumber: 'BS1-036', count: 4 },
  { cardNumber: 'BS1-037', count: 4 },
  { cardNumber: 'BS1-052', count: 4 },
  { cardNumber: 'BS1-044', count: 4 },
  { cardNumber: 'BS1-040', count: 4 },
  { cardNumber: 'BS1-032', count: 1 },
  { cardNumber: 'BS1-033', count: 3 },
  { cardNumber: 'BS1-043', count: 1 },
  { cardNumber: 'BS1-031', count: 4 },
  { cardNumber: 'ST2-020', count: 4 },
  { cardNumber: 'ST2-007', count: 4 },
  { cardNumber: 'BS1-030', count: 4 },
  { cardNumber: 'ST2-005', count: 4 },
  { cardNumber: 'BS1-051', count: 4 },
  { cardNumber: 'ST2-008', count: 4 },
  { cardNumber: 'BS2-010', count: 4 },
  { cardNumber: 'BS2-011', count: 2 },
  { cardNumber: 'ST2-016', count: 1 },
]

export const AI_PRESET_BS2_BEAN_DECK: StarterDeckEntry[] = [
  { cardNumber: 'BS2-021', count: 4 },
  { cardNumber: 'BS1-075', count: 4 },
  { cardNumber: 'BS1-069', count: 4 },
  { cardNumber: 'BS1-057', count: 1 },
  { cardNumber: 'ST3-022', count: 4 },
  { cardNumber: 'ST3-019', count: 4 },
  { cardNumber: 'ST3-014', count: 4 },
  { cardNumber: 'ST3-011', count: 4 },
  { cardNumber: 'ST3-008', count: 2 },
  { cardNumber: 'BS1-055', count: 3 },
  { cardNumber: 'BS1-054', count: 4 },
  { cardNumber: 'BS1-032', count: 1 },
  { cardNumber: 'BS2-035', count: 1 },
  { cardNumber: 'BS2-053', count: 1 },
  { cardNumber: 'ST3-016', count: 4 },
  { cardNumber: 'BS2-015', count: 4 },
  { cardNumber: 'P-012', count: 4 },
  { cardNumber: 'ST3-002', count: 4 },
  { cardNumber: 'BS3-055', count: 3 },
]

export const AI_PRESET_BS2_BLUE_DECK: StarterDeckEntry[] = [
  { cardNumber: 'BS2-031', count: 4 },
  { cardNumber: 'BS2-029', count: 4 },
  { cardNumber: 'BS2-036', count: 4 },
  { cardNumber: 'BS2-040', count: 4 },
  { cardNumber: 'BS2-049', count: 4 },
  { cardNumber: 'ST4-021', count: 4 },
  { cardNumber: 'ST4-017', count: 4 },
  { cardNumber: 'ST4-016', count: 4 },
  { cardNumber: 'ST4-014', count: 4 },
  { cardNumber: 'ST4-007', count: 4 },
  { cardNumber: 'ST4-006', count: 4 },
  { cardNumber: 'BS2-051', count: 3 },
  { cardNumber: 'BS2-035', count: 1 },
  { cardNumber: 'ST4-020', count: 2 },
  { cardNumber: 'BS2-042', count: 4 },
  { cardNumber: 'BS2-037', count: 4 },
  { cardNumber: 'BS2-044', count: 2 },
]

export const AI_PRESET_BS2_PURPLE_DECK: StarterDeckEntry[] = [
  { cardNumber: 'BS2-055', count: 1 },
  { cardNumber: 'BS2-058', count: 4 },
  { cardNumber: 'BS2-062', count: 4 },
  { cardNumber: 'BS2-068', count: 4 },
  { cardNumber: 'BS2-069', count: 4 },
  { cardNumber: 'BS2-075', count: 2 },
  { cardNumber: 'ST5-007', count: 3 },
  { cardNumber: 'BS2-061', count: 4 },
  { cardNumber: 'ST5-003', count: 4 },
  { cardNumber: 'BS2-072', count: 4 },
  { cardNumber: 'ST5-008', count: 2 },
  { cardNumber: 'BS2-056', count: 2 },
  { cardNumber: 'ST5-020', count: 3 },
  { cardNumber: 'BS2-079', count: 4 },
  { cardNumber: 'BS2-080', count: 3 },
  { cardNumber: 'ST5-018', count: 2 },
  { cardNumber: 'ST5-016', count: 1 },
  { cardNumber: 'ST5-022', count: 4 },
  { cardNumber: 'BS2-078', count: 2 },
  { cardNumber: 'BS2-077', count: 3 },
]

/**
 * 第三彈綠色－聖百合餅乾牌組。
 *
 * 2026-08-01 依實戰對戰紀錄調整過一版：原始配置在對紅色火龍果龍族牌組時，
 * 高等級（LV.3）主力反覆陣亡，很快把自己休息區等級推向 10（本作的敗北條件）。
 * 砍掉貢獻偏低的 Silverbell／Roguefort（合計 4 張 LV.1），換成：
 * - White Lily／Elder Faerie 各加碼一份，補強終結者密度
 * - Blue Lily Cookie 作為第二條 LV.3 終結者線
 * - Divine Light Crystal 從 1 張補到 2 張（本場最常抽不到的保命陷阱）
 * - Ritual of Life 兩張新面孔，直接對應「損失餅乾＝倒數計時」這個核心弱點
 */
export const AI_PRESET_BS3_GREEN_LILY_DECK: StarterDeckEntry[] = [
  { cardNumber: 'BS1-062', count: 4 },
  { cardNumber: 'BS1-057', count: 1 },
  { cardNumber: 'BS2-015', count: 4 },
  { cardNumber: 'BS3-050@1', count: 4 },
  { cardNumber: 'BS3-055', count: 4 },
  { cardNumber: 'BS3-060@1', count: 4 },
  { cardNumber: 'BS1-054', count: 2 },
  { cardNumber: 'BS1-069', count: 4 },
  { cardNumber: 'BS2-019', count: 4 },
  { cardNumber: 'BS3-056', count: 2 },
  { cardNumber: 'BS1-055', count: 2 },
  { cardNumber: 'BS1-067', count: 2 },
  { cardNumber: 'BS1-075', count: 4 },
  { cardNumber: 'ST3-016', count: 2 },
  { cardNumber: 'P-012', count: 1 },
  { cardNumber: 'ST3-019', count: 3 },
  { cardNumber: 'ST3-020', count: 2 },
  { cardNumber: 'P-029', count: 2 },
  { cardNumber: 'BS3-070', count: 2 },
  { cardNumber: 'BS2-021', count: 2 },
  { cardNumber: 'BS3-069', count: 1 },
  { cardNumber: 'ST3-022', count: 4 },
]

/** 使用者提供的第三彈藍色－PR 雪酪牌組。 */
export const AI_PRESET_BS3_BLUE_SORBET_DECK: StarterDeckEntry[] = [
  { cardNumber: 'BS2-036', count: 4 },
  { cardNumber: 'BS2-040', count: 4 },
  { cardNumber: 'BS2-049', count: 2 },
  { cardNumber: 'ST4-021', count: 4 },
  { cardNumber: 'ST4-016', count: 4 },
  { cardNumber: 'ST4-007', count: 3 },
  { cardNumber: 'BS2-051', count: 3 },
  { cardNumber: 'ST4-020', count: 2 },
  { cardNumber: 'BS3-076', count: 4 },
  { cardNumber: 'BS2-026', count: 4 },
  { cardNumber: 'BS3-093', count: 4 },
  { cardNumber: 'BS2-047', count: 1 },
  { cardNumber: 'ST4-019', count: 1 },
  { cardNumber: 'ST4-022', count: 4 },
  { cardNumber: 'BS3-085', count: 4 },
  { cardNumber: 'BS3-074', count: 4 },
  { cardNumber: 'ST4-014', count: 4 },
  { cardNumber: 'ST4-009', count: 4 },
]

/** 使用者提供的第三彈紅色－火龍果龍族餅乾牌組。 */
export const AI_PRESET_BS3_RED_PITAYA_DECK: StarterDeckEntry[] = [
  { cardNumber: 'BS3-010', count: 4 },
  { cardNumber: 'BS3-017', count: 4 },
  { cardNumber: 'BS3-006', count: 4 },
  { cardNumber: 'BS3-013', count: 1 },
  { cardNumber: 'BS3-019', count: 4 },
  { cardNumber: 'BS3-009', count: 4 },
  { cardNumber: 'BS1-002', count: 1 },
  { cardNumber: 'ST1-004', count: 1 },
  { cardNumber: 'BS2-001', count: 1 },
  { cardNumber: 'ST1-013', count: 4 },
  { cardNumber: 'BS1-018', count: 4 },
  { cardNumber: 'BS1-040', count: 1 },
  { cardNumber: 'BS1-003', count: 4 },
  { cardNumber: 'BS2-003', count: 1 },
  { cardNumber: 'BS2-006', count: 4 },
  { cardNumber: 'BS1-022', count: 4 },
  { cardNumber: 'BS3-022', count: 1 },
  { cardNumber: 'BS2-007', count: 2 },
  { cardNumber: 'ST1-020', count: 4 },
  { cardNumber: 'ST1-001', count: 4 },
  { cardNumber: 'BS1-012', count: 3 },
]

/**
 * 第三彈紫色－黑可可餅乾牌組（丟牌紫路線）。
 *
 * 2026-08-01 依實戰對戰紀錄調整過一版：原始配置完全沒有陷阱卡，在「損失餅乾
 * ＝倒數計時」的規則下是硬傷（對紅色火龍果龍族牌組時，主力在低 HP 掛在場上
 * 太久，被道具卡直接打死也無從反應）。砍掉貢獻偏低的 Red Velvet／Starfruit
 * （觸發條件苛刻、需要犧牲自己場上餅乾）與 1 張 Pastry Cookie，換成：
 * - Chocolate Altar of the Fallen：無條件 -3 攻擊，門檻到了還能倒貼處決
 * - Hidden Warpgate：可直接處決剩餘 HP≤2 的目標，選攻擊者本身等同取消攻擊
 * - Abandoned Cloud Nest：棄牌區 15 張以上 -3 攻擊，剛好貼合這套牌自己的節奏
 */
export const AI_PRESET_BS3_PURPLE_DARK_CACAO_DECK: StarterDeckEntry[] = [
  { cardNumber: 'BS2-061', count: 4 },
  { cardNumber: 'BS3-105', count: 4 },
  { cardNumber: 'BS3-103', count: 1 },
  { cardNumber: 'BS2-062', count: 4 },
  { cardNumber: 'BS2-071', count: 4 },
  { cardNumber: 'BS3-099', count: 3 },
  { cardNumber: 'BS2-053', count: 1 },
  { cardNumber: 'BS2-069', count: 4 },
  { cardNumber: 'BS2-068', count: 4 },
  { cardNumber: 'BS2-058', count: 2 },
  { cardNumber: 'BS3-113', count: 1 },
  { cardNumber: 'BS3-100', count: 1 },
  { cardNumber: 'BS3-107', count: 4 },
  { cardNumber: 'BS2-056', count: 4 },
  { cardNumber: 'ST5-003', count: 4 },
  { cardNumber: 'BS2-072', count: 2 },
  { cardNumber: 'BS2-077', count: 4 },
  { cardNumber: 'BS2-078', count: 1 },
  { cardNumber: 'BS2-081', count: 2 },
  { cardNumber: 'BS3-117', count: 3 },
  { cardNumber: 'ST5-021', count: 2 },
  { cardNumber: 'BS2-080', count: 1 },
]

/**
 * 第三彈紫色－黑可可餅乾牌組（打架紫路線）。
 *
 * 跟上面的丟牌紫互斥：不吃棄牌區張數，純數值本體＋固定條件移除技能推進，
 * 前中期比丟牌紫扎實（Angel Cookie 阻擋者＋Chocolate Altar 無條件 -3 攻擊，
 * 不像丟牌紫那樣要等門檻解鎖才有防守手段），代價是沒有丟牌紫後期「一次
 * 解決全場」的爆發力。60 張合法（已用 validateCustomDeck 驗證：flip 8／
 * 餅乾 39／物品 5／陷阱 8）。
 */
export const AI_PRESET_BS3_PURPLE_DARK_CACAO_FIGHTING_DECK: StarterDeckEntry[] = [
  { cardNumber: 'BS3-110', count: 4 },
  { cardNumber: 'BS2-076', count: 4 },
  { cardNumber: 'ST5-015', count: 4 },
  { cardNumber: 'BS2-055', count: 2 },
  { cardNumber: 'BS2-069', count: 4 },
  { cardNumber: 'BS2-068', count: 4 },
  { cardNumber: 'ST5-010', count: 4 },
  { cardNumber: 'BS3-108', count: 4 },
  { cardNumber: 'BS2-067', count: 4 },
  { cardNumber: 'BS2-053', count: 1 },
  { cardNumber: 'BS2-061', count: 4 },
  { cardNumber: 'BS3-107', count: 3 },
  { cardNumber: 'BS2-056', count: 3 },
  { cardNumber: 'ST5-003', count: 2 },
  { cardNumber: 'BS2-077', count: 2 },
  { cardNumber: 'ST5-018', count: 2 },
  { cardNumber: 'BS3-116', count: 1 },
  { cardNumber: 'BS3-117', count: 4 },
  { cardNumber: 'ST5-021', count: 3 },
  { cardNumber: 'ST5-020', count: 1 },
]

/** 使用者提供的第三彈黃色－反擊流牌組。 */
export const AI_PRESET_BS3_YELLOW_COUNTER_DECK: StarterDeckEntry[] = [
  { cardNumber: 'BS3-029', count: 4 },
  { cardNumber: 'BS2-012', count: 4 },
  { cardNumber: 'BS1-031', count: 4 },
  { cardNumber: 'BS1-032', count: 1 },
  { cardNumber: 'BS1-036', count: 4 },
  { cardNumber: 'BS1-037', count: 4 },
  { cardNumber: 'ST2-008', count: 3 },
  { cardNumber: 'BS2-011', count: 4 },
  { cardNumber: 'ST2-016', count: 1 },
  { cardNumber: 'ST2-020', count: 4 },
  { cardNumber: 'BS3-045', count: 4 },
  { cardNumber: 'BS1-051', count: 4 },
  { cardNumber: 'BS1-052', count: 3 },
  { cardNumber: 'ST2-007', count: 4 },
  { cardNumber: 'BS1-030', count: 2 },
  { cardNumber: 'BS2-009', count: 2 },
  { cardNumber: 'ST2-005', count: 4 },
  { cardNumber: 'BS1-040', count: 4 },
]

/** BS3 牌組基礎上，以 BS4 核心效果強化的紅色火焰壓制牌組。 */
export const AI_PRESET_BS4_RED_FIRE_SPIRIT_DECK: StarterDeckEntry[] =
  bs4RedDeck.entries

/** BS3 牌組基礎上，以 BS4 Break 區復生與高等級節奏強化的黃色牌組。 */
export const AI_PRESET_BS4_YELLOW_MILLENNIAL_DECK: StarterDeckEntry[] =
  bs4YellowDeck.entries

/** BS3 牌組基礎上，以 BS4 支援區堆疊與轉場強化的綠色牌組。 */
export const AI_PRESET_BS4_GREEN_WIND_ARCHER_DECK: StarterDeckEntry[] =
  bs4GreenDeck.entries

/** BS3 牌組基礎上，以 BS4 手牌、回牌與深海控制強化的藍色牌組。 */
export const AI_PRESET_BS4_BLUE_ABYSS_DECK: StarterDeckEntry[] =
  bs4BlueDeck.entries

/** BS3 牌組基礎上，以 BS4 Trash 資源與場地拆除強化的紫色牌組。 */
export const AI_PRESET_BS4_PURPLE_MOONLIGHT_DECK: StarterDeckEntry[] =
  bs4PurpleDeck.entries

export const AI_PRESET_BS5_RED_STANDARD_DECK: StarterDeckEntry[] =
  bs5RedStandardDeck.entries
export const AI_PRESET_BS5_YELLOW_STANDARD_DECK: StarterDeckEntry[] =
  bs5YellowStandardDeck.entries
export const AI_PRESET_BS5_GREEN_STANDARD_DECK: StarterDeckEntry[] =
  bs5GreenStandardDeck.entries
export const AI_PRESET_BS5_BLUE_STANDARD_DECK: StarterDeckEntry[] =
  bs5BlueStandardDeck.entries
export const AI_PRESET_BS5_PURPLE_STANDARD_DECK: StarterDeckEntry[] =
  bs5PurpleStandardDeck.entries
export const AI_PRESET_BS5_RED_OPEN_DECK: StarterDeckEntry[] =
  bs5RedOpenDeck.entries
export const AI_PRESET_BS5_YELLOW_OPEN_DECK: StarterDeckEntry[] =
  bs5YellowOpenDeck.entries
export const AI_PRESET_BS5_GREEN_OPEN_DECK: StarterDeckEntry[] =
  bs5GreenOpenDeck.entries
export const AI_PRESET_BS5_BLUE_OPEN_DECK: StarterDeckEntry[] =
  bs5BlueOpenDeck.entries
export const AI_PRESET_BS5_PURPLE_OPEN_DECK: StarterDeckEntry[] =
  bs5PurpleOpenDeck.entries

export const AI_PRESET_BS6_RED_STANDARD_DECK: StarterDeckEntry[] =
  bs6RedStandardDeck.entries
export const AI_PRESET_BS6_YELLOW_STANDARD_DECK: StarterDeckEntry[] =
  bs6YellowStandardDeck.entries
export const AI_PRESET_BS6_GREEN_STANDARD_DECK: StarterDeckEntry[] =
  bs6GreenStandardDeck.entries
export const AI_PRESET_BS6_BLUE_STANDARD_DECK: StarterDeckEntry[] =
  bs6BlueStandardDeck.entries
export const AI_PRESET_BS6_PURPLE_STANDARD_DECK: StarterDeckEntry[] =
  bs6PurpleStandardDeck.entries

export const AI_PRESET_BS6_RED_COMPETITIVE_DECK: StarterDeckEntry[] =
  bs6RedCompetitiveDeck.entries
export const AI_PRESET_BS6_YELLOW_COMPETITIVE_DECK: StarterDeckEntry[] =
  bs6YellowCompetitiveDeck.entries
export const AI_PRESET_BS6_GREEN_COMPETITIVE_DECK: StarterDeckEntry[] =
  bs6GreenCompetitiveDeck.entries
export const AI_PRESET_BS6_BLUE_COMPETITIVE_DECK: StarterDeckEntry[] =
  bs6BlueCompetitiveDeck.entries
export const AI_PRESET_BS6_PURPLE_COMPETITIVE_DECK: StarterDeckEntry[] =
  bs6PurpleCompetitiveDeck.entries

export const AI_PRESET_BS7_RED_ARENA_DECK: StarterDeckEntry[] =
  bs7RedArenaDeck.entries
export const AI_PRESET_BS7_YELLOW_ARENA_DECK: StarterDeckEntry[] =
  bs7YellowArenaDeck.entries
export const AI_PRESET_BS7_GREEN_ARENA_DECK: StarterDeckEntry[] =
  bs7GreenArenaDeck.entries
export const AI_PRESET_BS7_BLUE_ARENA_DECK: StarterDeckEntry[] =
  bs7BlueArenaDeck.entries
export const AI_PRESET_BS7_PURPLE_ARENA_DECK: StarterDeckEntry[] =
  bs7PurpleArenaDeck.entries

export const AI_PRESET_BS9_RED_TRUTH_DECK: StarterDeckEntry[] =
  bs9RedTruthDeck.entries
export const AI_PRESET_BS9_YELLOW_PROPHECY_DECK: StarterDeckEntry[] =
  bs9YellowProphecyDeck.entries
export const AI_PRESET_BS9_GREEN_SUPPORT_DECK: StarterDeckEntry[] =
  bs9GreenSupportDeck.entries
export const AI_PRESET_BS9_BLUE_DECEIT_DECK: StarterDeckEntry[] =
  bs9BlueDeceitDeck.entries
export const AI_PRESET_BS9_PURPLE_MILL_DECK: StarterDeckEntry[] =
  bs9PurpleMillDeck.entries

/**
 * BS9 五色預設牌組各自攜帶的正式 EXTRA Deck 配置。
 *
 * 每色放入 4 張同色核心 EXTRA Cookie；EXTRA Deck 不佔 60 張主牌組，
 * 但會隨牌組一起建立並交給規則層／Lv.5 AI 使用。
 */
export const AI_PRESET_BS9_RED_EXTRA_DECK: StarterDeckEntry[] =
  bs9RedTruthDeck.extraDeckEntries ?? []
export const AI_PRESET_BS9_YELLOW_EXTRA_DECK: StarterDeckEntry[] =
  bs9YellowProphecyDeck.extraDeckEntries ?? []
export const AI_PRESET_BS9_GREEN_EXTRA_DECK: StarterDeckEntry[] =
  bs9GreenSupportDeck.extraDeckEntries ?? []
export const AI_PRESET_BS9_BLUE_EXTRA_DECK: StarterDeckEntry[] =
  bs9BlueDeceitDeck.extraDeckEntries ?? []
export const AI_PRESET_BS9_PURPLE_EXTRA_DECK: StarterDeckEntry[] =
  bs9PurpleMillDeck.extraDeckEntries ?? []

export const BS9_EXTRA_DECK_RECIPES: Record<
  Bs9AiPresetDeckChoice,
  StarterDeckEntry[]
> = {
  'bs9-red-truth': AI_PRESET_BS9_RED_EXTRA_DECK,
  'bs9-yellow-prophecy': AI_PRESET_BS9_YELLOW_EXTRA_DECK,
  'bs9-green-support': AI_PRESET_BS9_GREEN_EXTRA_DECK,
  'bs9-blue-deceit': AI_PRESET_BS9_BLUE_EXTRA_DECK,
  'bs9-purple-mill': AI_PRESET_BS9_PURPLE_EXTRA_DECK,
}

export const OFFICIAL_STARTER_DECK_RED = OFFICIAL_RED_STARTER_DECK

export const OFFICIAL_DECK_RECIPES: Record<BuiltInDeckChoice, StarterDeckEntry[]> = {
  'cookierift-921': COMMUNITY_DECK_PRESETS['cookierift-921'].entries,
  'cookierift-927': COMMUNITY_DECK_PRESETS['cookierift-927'].entries,
  'cookierift-67': COMMUNITY_DECK_PRESETS['cookierift-67'].entries,
  'cookierift-83': COMMUNITY_DECK_PRESETS['cookierift-83'].entries,
  'cookierift-568': COMMUNITY_DECK_PRESETS['cookierift-568'].entries,
  'cookierift-506': COMMUNITY_DECK_PRESETS['cookierift-506'].entries,
  'cookierift-1035': COMMUNITY_DECK_PRESETS['cookierift-1035'].entries,
  'cookierift-793': COMMUNITY_DECK_PRESETS['cookierift-793'].entries,
  'cookierift-973': COMMUNITY_DECK_PRESETS['cookierift-973'].entries,
  'cookierift-16': COMMUNITY_DECK_PRESETS['cookierift-16'].entries,
  'cookierift-731': COMMUNITY_DECK_PRESETS['cookierift-731'].entries,
  'cookierift-801': COMMUNITY_DECK_PRESETS['cookierift-801'].entries,
  'cookierift-1164': COMMUNITY_DECK_PRESETS['cookierift-1164'].entries,
  'cookierift-1239': COMMUNITY_DECK_PRESETS['cookierift-1239'].entries,
  'cookierift-1151': COMMUNITY_DECK_PRESETS['cookierift-1151'].entries,
  'cookierift-1259': COMMUNITY_DECK_PRESETS['cookierift-1259'].entries,
  'cookierift-1207': COMMUNITY_DECK_PRESETS['cookierift-1207'].entries,
  'cookierift-1268': COMMUNITY_DECK_PRESETS['cookierift-1268'].entries,
  'cookierift-897': COMMUNITY_DECK_PRESETS['cookierift-897'].entries,
  'cookierift-283': COMMUNITY_DECK_PRESETS['cookierift-283'].entries,
  'cookierift-1140': COMMUNITY_DECK_PRESETS['cookierift-1140'].entries,
  'cookierift-1248': COMMUNITY_DECK_PRESETS['cookierift-1248'].entries,
  'cookierift-1127': COMMUNITY_DECK_PRESETS['cookierift-1127'].entries,
  'cookierift-1001': COMMUNITY_DECK_PRESETS['cookierift-1001'].entries,
  'cookierift-1174': COMMUNITY_DECK_PRESETS['cookierift-1174'].entries,
  'cookierift-1290': COMMUNITY_DECK_PRESETS['cookierift-1290'].entries,
  'cookierift-1291': COMMUNITY_DECK_PRESETS['cookierift-1291'].entries,
  'cookierift-1295': COMMUNITY_DECK_PRESETS['cookierift-1295'].entries,
  'tournament-20261025-nightowl': COMMUNITY_DECK_PRESETS['tournament-20261025-nightowl'].entries,
  'tournament-20261025-eutene': COMMUNITY_DECK_PRESETS['tournament-20261025-eutene'].entries,
  'tournament-20261025-teacatchi': COMMUNITY_DECK_PRESETS['tournament-20261025-teacatchi'].entries,
  'tournament-20261025-purple-finalist': COMMUNITY_DECK_PRESETS['tournament-20261025-purple-finalist'].entries,
  'bs12-blue-arena': BS12_DECK_PRESETS['bs12-blue-arena'].entries,
  'bs12-green-arena': BS12_DECK_PRESETS['bs12-green-arena'].entries,
  'bs12-yellow-arena': BS12_DECK_PRESETS['bs12-yellow-arena'].entries,
  'bs12-red-arena': BS12_DECK_PRESETS['bs12-red-arena'].entries,
  'bs12-purple-arena': BS12_DECK_PRESETS['bs12-purple-arena'].entries,
  'bs12-black-arena': BS12_DECK_PRESETS['bs12-black-arena'].entries,
  'bs12-red-korean-starter': BS12_DECK_PRESETS['bs12-red-korean-starter'].entries,
  red: OFFICIAL_RED_STARTER_DECK,
  yellow: OFFICIAL_YELLOW_STARTER_DECK,
  green: OFFICIAL_GREEN_STARTER_DECK,
  blue: OFFICIAL_BLUE_STARTER_DECK,
  purple: OFFICIAL_PURPLE_STARTER_DECK,
  'bs2-red': AI_PRESET_BS2_RED_DECK,
  'bs2-yellow': AI_PRESET_BS2_YELLOW_DECK,
  'bs2-bean': AI_PRESET_BS2_BEAN_DECK,
  'bs2-blue': AI_PRESET_BS2_BLUE_DECK,
  'bs2-purple': AI_PRESET_BS2_PURPLE_DECK,
  'bs3-green-lily': AI_PRESET_BS3_GREEN_LILY_DECK,
  'bs3-blue-sorbet': AI_PRESET_BS3_BLUE_SORBET_DECK,
  'bs3-red-pitaya': AI_PRESET_BS3_RED_PITAYA_DECK,
  'bs3-purple-dark-cacao': AI_PRESET_BS3_PURPLE_DARK_CACAO_DECK,
  'bs3-purple-dark-cacao-fighting': AI_PRESET_BS3_PURPLE_DARK_CACAO_FIGHTING_DECK,
  'bs3-yellow-counter': AI_PRESET_BS3_YELLOW_COUNTER_DECK,
  'bs4-red-fire-spirit': AI_PRESET_BS4_RED_FIRE_SPIRIT_DECK,
  'bs4-yellow-millennial': AI_PRESET_BS4_YELLOW_MILLENNIAL_DECK,
  'bs4-green-wind-archer': AI_PRESET_BS4_GREEN_WIND_ARCHER_DECK,
  'bs4-blue-abyss': AI_PRESET_BS4_BLUE_ABYSS_DECK,
  'bs4-purple-moonlight': AI_PRESET_BS4_PURPLE_MOONLIGHT_DECK,
  'bs5-red-standard': AI_PRESET_BS5_RED_STANDARD_DECK,
  'bs5-yellow-standard': AI_PRESET_BS5_YELLOW_STANDARD_DECK,
  'bs5-green-standard': AI_PRESET_BS5_GREEN_STANDARD_DECK,
  'bs5-blue-standard': AI_PRESET_BS5_BLUE_STANDARD_DECK,
  'bs5-purple-standard': AI_PRESET_BS5_PURPLE_STANDARD_DECK,
  'bs5-red-open': AI_PRESET_BS5_RED_OPEN_DECK,
  'bs5-yellow-open': AI_PRESET_BS5_YELLOW_OPEN_DECK,
  'bs5-green-open': AI_PRESET_BS5_GREEN_OPEN_DECK,
  'bs5-blue-open': AI_PRESET_BS5_BLUE_OPEN_DECK,
  'bs5-purple-open': AI_PRESET_BS5_PURPLE_OPEN_DECK,
  'bs6-red-standard': AI_PRESET_BS6_RED_STANDARD_DECK,
  'bs6-yellow-standard': AI_PRESET_BS6_YELLOW_STANDARD_DECK,
  'bs6-green-standard': AI_PRESET_BS6_GREEN_STANDARD_DECK,
  'bs6-blue-standard': AI_PRESET_BS6_BLUE_STANDARD_DECK,
  'bs6-purple-standard': AI_PRESET_BS6_PURPLE_STANDARD_DECK,
  'bs6-red-competitive': AI_PRESET_BS6_RED_COMPETITIVE_DECK,
  'bs6-yellow-competitive': AI_PRESET_BS6_YELLOW_COMPETITIVE_DECK,
  'bs6-green-competitive': AI_PRESET_BS6_GREEN_COMPETITIVE_DECK,
  'bs6-blue-competitive': AI_PRESET_BS6_BLUE_COMPETITIVE_DECK,
  'bs6-purple-competitive': AI_PRESET_BS6_PURPLE_COMPETITIVE_DECK,
  'bs7-red-arena': AI_PRESET_BS7_RED_ARENA_DECK,
  'bs7-yellow-arena': AI_PRESET_BS7_YELLOW_ARENA_DECK,
  'bs7-green-arena': AI_PRESET_BS7_GREEN_ARENA_DECK,
  'bs7-blue-arena': AI_PRESET_BS7_BLUE_ARENA_DECK,
  'bs7-purple-arena': AI_PRESET_BS7_PURPLE_ARENA_DECK,
  'bs9-red-truth': AI_PRESET_BS9_RED_TRUTH_DECK,
  'bs9-yellow-prophecy': AI_PRESET_BS9_YELLOW_PROPHECY_DECK,
  'bs9-green-support': AI_PRESET_BS9_GREEN_SUPPORT_DECK,
  'bs9-blue-deceit': AI_PRESET_BS9_BLUE_DECEIT_DECK,
  'bs9-purple-mill': AI_PRESET_BS9_PURPLE_MILL_DECK,
}

const getEnergyColor = (
  source: OfficialCardRecord,
): GameCard['energyColor'] => {
  const color = source.color?.toLowerCase()
  if (
    color === 'red' ||
    color === 'yellow' ||
    color === 'green' ||
    color === 'blue' ||
    color === 'purple' ||
    color === 'black'
  ) {
    return color
  }

  return source.energyType === 'MIX' ? 'wild' : undefined
}

export const createCard = (
  source: OfficialCardRecord,
  playerId: PlayerId,
  copyNumber: number,
): GameCard => {
  const card = normalizeOfficialCardRecord(source)
  const effectConversion = convertOfficialCardEffects(card)
  const attackEffects = convertOfficialAttackEffects(card)
  const skill = convertOfficialCookieSkill(card)
  const flip = convertOfficialFlipAbility(card)
  const trap = convertOfficialTrapAbility(card)
  const item = convertOfficialItemAbility(card)
  const stageAbility = convertOfficialStageAbility(card)

  let effectText: string | undefined
  let effects: import('./types').CardEffect[] | undefined

  if (effectConversion.status === 'supported') {
    effectText = effectConversion.sourceText
    effects = effectConversion.effects
  } else if (trap) {
    effectText = trap.text
    effects = trap.effects
  } else if (item) {
    effectText = item.text
    effects = item.effects
  } else if (stageAbility) {
    effectText = stageAbility.text
    effects = stageAbility.effects
  } else if (flip) {
    effectText = flip.text
    effects = flip.effects
  }

  const keywords = getRuntimeKeywords(card)

  const base = {
    id: card.baseCardNumber,
    instanceId: `${playerId}-${card.cardNumber}-${copyNumber}`,
    name: card.name,
    imageUrl: card.imageUrl,
    energyColor: getEnergyColor(card),
    officialType: (card.type === 'flip'
      ? 'flip'
      : 'cookie') as GameCard['officialType'],
    ...(keywords.length > 0 ? { keywords } : {}),
    ...(effectText ? { effectText, effects } : {}),
  }

  if (
    (card.type === 'cookie' || card.type === 'flip') &&
    card.level !== null &&
    card.hp !== null
  ) {
    const parsedAttack = parseOfficialCardText(card.attackText)
    const hpOnlyFlip =
      card.type === 'flip' &&
      card.baseCardNumber === 'P-024' &&
      Boolean(flip)

    return {
      ...base,
      type: 'cookie',
      level: card.level,
      hp: card.hp,
      attack: parsedAttack?.damage ?? (hpOnlyFlip ? 0 : 1),
      attackCost: parsedAttack?.totalCost ?? 0,
      attackEnergyCost: parsedAttack?.cost ?? {},
      ...(hpOnlyFlip ? { nonAttackable: true } : {}),
      attackText: card.attackText ?? undefined,
      ...(attackEffects ? { attackEffects: attackEffects satisfies CardEffect[] } : {}),
      ...(skill ? { skill } : {}),
      ...(flip ? { flip } : {}),
    }
  }

  const runtimeType =
    card.type === 'trap' || card.type === 'stage'
      ? card.type
      : 'item'

  return {
    ...base,
    officialType: runtimeType,
    type: runtimeType,
    ...(trap ? { trap } : {}),
    ...(item ? { item } : {}),
    ...(stageAbility ? { stageAbility } : {}),
  }
}

const createOfficialStarterDeckFromRecipe = (
  playerId: PlayerId,
  recipe: StarterDeckEntry[],
  records: OfficialCardRecord[],
): GameCard[] => {
  const recordsByNumber = new Map(
    records.map((record) => [record.cardNumber, record]),
  )

  return recipe.flatMap((entry) => {
    const source =
      recordsByNumber.get(entry.cardNumber) ??
      (getCardPoolEntry(entry.cardNumber) as OfficialCardRecord | undefined)
    if (!source) {
      throw new Error(`Missing official sample card ${entry.cardNumber}`)
    }

    return Array.from({ length: entry.count }, (_, index) =>
      createCard(source, playerId, index + 1),
    )
  })
}

export const createOfficialRedStarterDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    OFFICIAL_RED_STARTER_DECK,
    officialRedSample.cards as OfficialCardRecord[],
  )

export const createOfficialYellowStarterDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    OFFICIAL_YELLOW_STARTER_DECK,
    officialYellowSample.cards as OfficialCardRecord[],
  )

export const createOfficialGreenStarterDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    OFFICIAL_GREEN_STARTER_DECK,
    officialGreenSample.cards as OfficialCardRecord[],
  )

export const createOfficialBlueStarterDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    OFFICIAL_BLUE_STARTER_DECK,
    officialBlueSample.cards as OfficialCardRecord[],
  )

export const createOfficialPurpleStarterDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    OFFICIAL_PURPLE_STARTER_DECK,
    officialPurpleSample.cards as OfficialCardRecord[],
  )

export const createAiPresetBs2RedDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS2_RED_DECK, [])

export const createAiPresetBs2YellowDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS2_YELLOW_DECK, [])

export const createAiPresetBs2BeanDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS2_BEAN_DECK, [])

export const createAiPresetBs2BlueDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS2_BLUE_DECK, [])

export const createAiPresetBs2PurpleDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS2_PURPLE_DECK, [])

export const createAiPresetBs3GreenLilyDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS3_GREEN_LILY_DECK, [])

export const createAiPresetBs3BlueSorbetDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS3_BLUE_SORBET_DECK, [])

export const createAiPresetBs3RedPitayaDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS3_RED_PITAYA_DECK, [])

export const createAiPresetBs3PurpleDarkCacaoDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    AI_PRESET_BS3_PURPLE_DARK_CACAO_DECK,
    [],
  )

export const createAiPresetBs3PurpleDarkCacaoFightingDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    AI_PRESET_BS3_PURPLE_DARK_CACAO_FIGHTING_DECK,
    [],
  )

export const createAiPresetBs3YellowCounterDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    AI_PRESET_BS3_YELLOW_COUNTER_DECK,
    [],
  )

export const createAiPresetBs4RedFireSpiritDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    AI_PRESET_BS4_RED_FIRE_SPIRIT_DECK,
    [],
  )

export const createAiPresetBs4YellowMillennialDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    AI_PRESET_BS4_YELLOW_MILLENNIAL_DECK,
    [],
  )

export const createAiPresetBs4GreenWindArcherDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    AI_PRESET_BS4_GREEN_WIND_ARCHER_DECK,
    [],
  )

export const createAiPresetBs4BlueAbyssDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    AI_PRESET_BS4_BLUE_ABYSS_DECK,
    [],
  )

export const createAiPresetBs4PurpleMoonlightDeck = (
  playerId: PlayerId,
): GameCard[] =>
  createOfficialStarterDeckFromRecipe(
    playerId,
    AI_PRESET_BS4_PURPLE_MOONLIGHT_DECK,
    [],
  )

export const createAiPresetBs5RedStandardDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS5_RED_STANDARD_DECK, [])
export const createAiPresetBs5YellowStandardDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS5_YELLOW_STANDARD_DECK, [])
export const createAiPresetBs5GreenStandardDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS5_GREEN_STANDARD_DECK, [])
export const createAiPresetBs5BlueStandardDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS5_BLUE_STANDARD_DECK, [])
export const createAiPresetBs5PurpleStandardDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS5_PURPLE_STANDARD_DECK, [])
export const createAiPresetBs5RedOpenDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS5_RED_OPEN_DECK, [])
export const createAiPresetBs5YellowOpenDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS5_YELLOW_OPEN_DECK, [])
export const createAiPresetBs5GreenOpenDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS5_GREEN_OPEN_DECK, [])
export const createAiPresetBs5BlueOpenDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS5_BLUE_OPEN_DECK, [])
export const createAiPresetBs5PurpleOpenDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS5_PURPLE_OPEN_DECK, [])

export const createAiPresetBs6RedStandardDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS6_RED_STANDARD_DECK, [])
export const createAiPresetBs6YellowStandardDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS6_YELLOW_STANDARD_DECK, [])
export const createAiPresetBs6GreenStandardDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS6_GREEN_STANDARD_DECK, [])
export const createAiPresetBs6BlueStandardDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS6_BLUE_STANDARD_DECK, [])
export const createAiPresetBs6PurpleStandardDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS6_PURPLE_STANDARD_DECK, [])

export const createAiPresetBs6RedCompetitiveDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS6_RED_COMPETITIVE_DECK, [])
export const createAiPresetBs6YellowCompetitiveDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS6_YELLOW_COMPETITIVE_DECK, [])
export const createAiPresetBs6GreenCompetitiveDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS6_GREEN_COMPETITIVE_DECK, [])
export const createAiPresetBs6BlueCompetitiveDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS6_BLUE_COMPETITIVE_DECK, [])
export const createAiPresetBs6PurpleCompetitiveDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS6_PURPLE_COMPETITIVE_DECK, [])

export const createAiPresetBs7RedArenaDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS7_RED_ARENA_DECK, [])
export const createAiPresetBs7YellowArenaDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS7_YELLOW_ARENA_DECK, [])
export const createAiPresetBs7GreenArenaDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS7_GREEN_ARENA_DECK, [])
export const createAiPresetBs7BlueArenaDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS7_BLUE_ARENA_DECK, [])
export const createAiPresetBs7PurpleArenaDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS7_PURPLE_ARENA_DECK, [])

export const createAiPresetBs9RedTruthDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS9_RED_TRUTH_DECK, [])
export const createAiPresetBs9YellowProphecyDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS9_YELLOW_PROPHECY_DECK, [])
export const createAiPresetBs9GreenSupportDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS9_GREEN_SUPPORT_DECK, [])
export const createAiPresetBs9BlueDeceitDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS9_BLUE_DECEIT_DECK, [])
export const createAiPresetBs9PurpleMillDeck = (playerId: PlayerId): GameCard[] =>
  createOfficialStarterDeckFromRecipe(playerId, AI_PRESET_BS9_PURPLE_MILL_DECK, [])

const createOfficialExtraDeckFromRecipe = (
  playerId: PlayerId,
  recipe: readonly StarterDeckEntry[],
): ExtraDeckCard[] => recipe.flatMap((entry) => {
  const source = getCardPoolEntry(entry.cardNumber)
  if (!source || source.type !== 'extra') {
    throw new Error(`Missing official EXTRA card ${entry.cardNumber}`)
  }

  return Array.from({ length: entry.count }, (_, index) => {
    const instanceSuffix = `formal-extra:${playerId}:${source.baseCardNumber}:${index + 1}`
    const conversion = convertOfficialCardToExtraDeckCard(source, instanceSuffix)
    if (conversion.status !== 'converted') {
      throw new Error(`Unsupported official EXTRA card ${entry.cardNumber}: ${conversion.reason}`)
    }
    return conversion.extraDeckCard
  })
})

export const createAiPresetBs9RedExtraDeck = (playerId: PlayerId): ExtraDeckCard[] =>
  createOfficialExtraDeckFromRecipe(playerId, AI_PRESET_BS9_RED_EXTRA_DECK)
export const createAiPresetBs9YellowExtraDeck = (playerId: PlayerId): ExtraDeckCard[] =>
  createOfficialExtraDeckFromRecipe(playerId, AI_PRESET_BS9_YELLOW_EXTRA_DECK)
export const createAiPresetBs9GreenExtraDeck = (playerId: PlayerId): ExtraDeckCard[] =>
  createOfficialExtraDeckFromRecipe(playerId, AI_PRESET_BS9_GREEN_EXTRA_DECK)
export const createAiPresetBs9BlueExtraDeck = (playerId: PlayerId): ExtraDeckCard[] =>
  createOfficialExtraDeckFromRecipe(playerId, AI_PRESET_BS9_BLUE_EXTRA_DECK)
export const createAiPresetBs9PurpleExtraDeck = (playerId: PlayerId): ExtraDeckCard[] =>
  createOfficialExtraDeckFromRecipe(playerId, AI_PRESET_BS9_PURPLE_EXTRA_DECK)

export const createOfficialStarterDeck = createOfficialRedStarterDeck

export const DECK_CREATORS: Record<
  BuiltInDeckChoice,
  (playerId: PlayerId) => GameCard[]
> = {
  'cookierift-921': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-921'].entries, []),
  'cookierift-927': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-927'].entries, []),
  'cookierift-67': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-67'].entries, []),
  'cookierift-83': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-83'].entries, []),
  'cookierift-568': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-568'].entries, []),
  'cookierift-506': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-506'].entries, []),
  'cookierift-1035': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1035'].entries, []),
  'cookierift-793': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-793'].entries, []),
  'cookierift-973': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-973'].entries, []),
  'cookierift-16': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-16'].entries, []),
  'cookierift-731': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-731'].entries, []),
  'cookierift-801': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-801'].entries, []),
  'cookierift-1164': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1164'].entries, []),
  'cookierift-1239': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1239'].entries, []),
  'cookierift-1151': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1151'].entries, []),
  'cookierift-1259': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1259'].entries, []),
  'cookierift-1207': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1207'].entries, []),
  'cookierift-1268': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1268'].entries, []),
  'cookierift-897': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-897'].entries, []),
  'cookierift-283': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-283'].entries, []),
  'cookierift-1140': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1140'].entries, []),
  'cookierift-1248': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1248'].entries, []),
  'cookierift-1127': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1127'].entries, []),
  'cookierift-1001': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1001'].entries, []),
  'cookierift-1174': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1174'].entries, []),
  'cookierift-1290': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1290'].entries, []),
  'cookierift-1291': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1291'].entries, []),
  'cookierift-1295': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['cookierift-1295'].entries, []),
  'tournament-20261025-nightowl': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['tournament-20261025-nightowl'].entries, []),
  'tournament-20261025-eutene': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['tournament-20261025-eutene'].entries, []),
  'tournament-20261025-teacatchi': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['tournament-20261025-teacatchi'].entries, []),
  'tournament-20261025-purple-finalist': playerId => createOfficialStarterDeckFromRecipe(playerId, COMMUNITY_DECK_PRESETS['tournament-20261025-purple-finalist'].entries, []),
  'bs12-blue-arena': (playerId) =>
    createOfficialStarterDeckFromRecipe(playerId, BS12_DECK_PRESETS['bs12-blue-arena'].entries, []),
  'bs12-green-arena': (playerId) =>
    createOfficialStarterDeckFromRecipe(playerId, BS12_DECK_PRESETS['bs12-green-arena'].entries, []),
  'bs12-yellow-arena': (playerId) =>
    createOfficialStarterDeckFromRecipe(playerId, BS12_DECK_PRESETS['bs12-yellow-arena'].entries, []),
  'bs12-red-arena': (playerId) =>
    createOfficialStarterDeckFromRecipe(playerId, BS12_DECK_PRESETS['bs12-red-arena'].entries, []),
  'bs12-purple-arena': (playerId) =>
    createOfficialStarterDeckFromRecipe(playerId, BS12_DECK_PRESETS['bs12-purple-arena'].entries, []),
  'bs12-black-arena': (playerId) =>
    createOfficialStarterDeckFromRecipe(playerId, BS12_DECK_PRESETS['bs12-black-arena'].entries, []),
  'bs12-red-korean-starter': (playerId) =>
    createOfficialStarterDeckFromRecipe(playerId, BS12_DECK_PRESETS['bs12-red-korean-starter'].entries, []),
  red: createOfficialRedStarterDeck,
  yellow: createOfficialYellowStarterDeck,
  green: createOfficialGreenStarterDeck,
  blue: createOfficialBlueStarterDeck,
  purple: createOfficialPurpleStarterDeck,
  'bs2-red': createAiPresetBs2RedDeck,
  'bs2-yellow': createAiPresetBs2YellowDeck,
  'bs2-bean': createAiPresetBs2BeanDeck,
  'bs2-blue': createAiPresetBs2BlueDeck,
  'bs2-purple': createAiPresetBs2PurpleDeck,
  'bs3-green-lily': createAiPresetBs3GreenLilyDeck,
  'bs3-blue-sorbet': createAiPresetBs3BlueSorbetDeck,
  'bs3-red-pitaya': createAiPresetBs3RedPitayaDeck,
  'bs3-purple-dark-cacao': createAiPresetBs3PurpleDarkCacaoDeck,
  'bs3-purple-dark-cacao-fighting': createAiPresetBs3PurpleDarkCacaoFightingDeck,
  'bs3-yellow-counter': createAiPresetBs3YellowCounterDeck,
  'bs4-red-fire-spirit': createAiPresetBs4RedFireSpiritDeck,
  'bs4-yellow-millennial': createAiPresetBs4YellowMillennialDeck,
  'bs4-green-wind-archer': createAiPresetBs4GreenWindArcherDeck,
  'bs4-blue-abyss': createAiPresetBs4BlueAbyssDeck,
  'bs4-purple-moonlight': createAiPresetBs4PurpleMoonlightDeck,
  'bs5-red-standard': createAiPresetBs5RedStandardDeck,
  'bs5-yellow-standard': createAiPresetBs5YellowStandardDeck,
  'bs5-green-standard': createAiPresetBs5GreenStandardDeck,
  'bs5-blue-standard': createAiPresetBs5BlueStandardDeck,
  'bs5-purple-standard': createAiPresetBs5PurpleStandardDeck,
  'bs5-red-open': createAiPresetBs5RedOpenDeck,
  'bs5-yellow-open': createAiPresetBs5YellowOpenDeck,
  'bs5-green-open': createAiPresetBs5GreenOpenDeck,
  'bs5-blue-open': createAiPresetBs5BlueOpenDeck,
  'bs5-purple-open': createAiPresetBs5PurpleOpenDeck,
  'bs6-red-standard': createAiPresetBs6RedStandardDeck,
  'bs6-yellow-standard': createAiPresetBs6YellowStandardDeck,
  'bs6-green-standard': createAiPresetBs6GreenStandardDeck,
  'bs6-blue-standard': createAiPresetBs6BlueStandardDeck,
  'bs6-purple-standard': createAiPresetBs6PurpleStandardDeck,
  'bs6-red-competitive': createAiPresetBs6RedCompetitiveDeck,
  'bs6-yellow-competitive': createAiPresetBs6YellowCompetitiveDeck,
  'bs6-green-competitive': createAiPresetBs6GreenCompetitiveDeck,
  'bs6-blue-competitive': createAiPresetBs6BlueCompetitiveDeck,
  'bs6-purple-competitive': createAiPresetBs6PurpleCompetitiveDeck,
  'bs7-red-arena': createAiPresetBs7RedArenaDeck,
  'bs7-yellow-arena': createAiPresetBs7YellowArenaDeck,
  'bs7-green-arena': createAiPresetBs7GreenArenaDeck,
  'bs7-blue-arena': createAiPresetBs7BlueArenaDeck,
  'bs7-purple-arena': createAiPresetBs7PurpleArenaDeck,
  'bs9-red-truth': createAiPresetBs9RedTruthDeck,
  'bs9-yellow-prophecy': createAiPresetBs9YellowProphecyDeck,
  'bs9-green-support': createAiPresetBs9GreenSupportDeck,
  'bs9-blue-deceit': createAiPresetBs9BlueDeceitDeck,
  'bs9-purple-mill': createAiPresetBs9PurpleMillDeck,
}

/**
 * Built-in 牌組的平行 EXTRA Deck 建立器。舊版 Starter／BS2–BS7 沒有正式
 * EXTRA 配置，因此回傳空陣列；BS9 與 BS12 則回傳各自的正式 EXTRA Deck。
 */
export const EXTRA_DECK_CREATORS: Record<
  BuiltInDeckChoice,
  (playerId: PlayerId) => ExtraDeckCard[]
> = Object.fromEntries(
  (Object.keys(DECK_CREATORS) as BuiltInDeckChoice[]).map((choice) => {
    const bs12Recipe = (BS12_DECK_PRESETS as Partial<Record<BuiltInDeckChoice,
      { extraDeckEntries: StarterDeckEntry[] }>>)[choice]
    const communityRecipe = (COMMUNITY_DECK_PRESETS as Partial<Record<BuiltInDeckChoice,
      { extraDeckEntries: StarterDeckEntry[] }>>)[choice]
    const recipe = communityRecipe?.extraDeckEntries ?? bs12Recipe?.extraDeckEntries ??
      (BS9_EXTRA_DECK_RECIPES as Partial<Record<BuiltInDeckChoice, StarterDeckEntry[]>>)[choice]
    return [
      choice,
      (playerId: PlayerId) => createOfficialExtraDeckFromRecipe(playerId, recipe ?? []),
    ]
  }),
) as Record<BuiltInDeckChoice, (playerId: PlayerId) => ExtraDeckCard[]>

export const createExtraDeckForChoice = (
  choice: BuiltInDeckChoice,
  playerId: PlayerId,
): ExtraDeckCard[] => EXTRA_DECK_CREATORS[choice](playerId)

export const createDeckForChoice = (
  choice: BuiltInDeckChoice,
  playerId: PlayerId,
): GameCard[] => DECK_CREATORS[choice](playerId)
