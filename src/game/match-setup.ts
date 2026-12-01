import { createSeededShuffle, defaultShuffle } from './helpers'
import {
  createGame,
  forceMulliganOpeningHand,
  selectStartingCookie,
} from './setup'
import {
  DECK_CREATORS,
  EXTRA_DECK_CREATORS,
  type BuiltInDeckChoice,
  type DeckChoice,
} from './starter-deck'
import {
  createCustomDeckPlayerSetup,
  type CustomDeck,
} from './custom-deck'
import {
  createBs8CandidateStagingPlayerSetup,
  isBs8CandidateStagingDeck,
} from './bs8-candidate-staging'
import type {
  CookieCard,
  GameCard,
  GameState,
  PlayerId,
} from './types'

type OpeningCookieSelector = (
  hand: readonly GameCard[],
  playerId: PlayerId,
  firstPlayerId: PlayerId,
) => CookieCard | undefined

const selectFirstCookie = (
  state: GameState,
  playerId: PlayerId,
  selectCookie?: OpeningCookieSelector,
) => {
  const hand = state.players[playerId].hand
  const cookie =
    selectCookie?.(hand, playerId, state.firstPlayerId) ??
    hand.find((card) => card.type === 'cookie')

  if (!cookie) {
    throw new Error(`種子牌序未讓 ${playerId} 抽到起始餅乾。`)
  }

  return selectStartingCookie(state, playerId, cookie.instanceId)
}

const ensureOpeningCookie = (
  state: GameState,
  playerId: 'player-one' | 'player-two',
  shuffle: (cards: GameCard[]) => GameCard[],
) => {
  let nextState = state
  let attempts = 0

  while (
    !nextState.players[playerId].hand.some((card) => card.type === 'cookie') &&
    attempts < 100
  ) {
    nextState = forceMulliganOpeningHand(nextState, playerId, shuffle)
    attempts += 1
  }

  if (attempts >= 100) {
    throw new Error(`無法替 ${playerId} 取得含餅乾的起始手牌。`)
  }

  return nextState
}

export type DeckConfig =
  | DeckChoice
  | { player: DeckChoice; ai: BuiltInDeckChoice }

export const createDemoSetupGame = (
  firstPlayerId: 'player-one' | 'player-two',
  deck: DeckConfig = 'red',
  seed?: number,
  playerCustomDeck?: CustomDeck,
): GameState => {
  const playerChoice = typeof deck === 'string' ? deck : deck.player
  const aiChoice =
    typeof deck === 'string' ? (deck === 'custom' ? 'red' : deck) : deck.ai
  const builtInPlayerChoice =
    playerChoice === 'custom' ? 'red' : playerChoice
  const shuffle =
    seed === undefined ? defaultShuffle : createSeededShuffle(seed)

  const playerSetup =
    playerChoice === 'custom' && playerCustomDeck
      ? {
          ...(isBs8CandidateStagingDeck(playerCustomDeck)
            ? createBs8CandidateStagingPlayerSetup(
                playerCustomDeck,
                'player-one',
              )
            : createCustomDeckPlayerSetup(playerCustomDeck, 'player-one')),
          name: '玩家',
        }
      : {
          id: 'player-one' as const,
          name: '玩家',
          deck: DECK_CREATORS[builtInPlayerChoice]('player-one'),
          extraDeck: EXTRA_DECK_CREATORS[builtInPlayerChoice]('player-one'),
        }

  return createGame(
    playerSetup,
    {
      id: 'player-two',
      name: 'AI 對手',
      deck: DECK_CREATORS[aiChoice]('player-two'),
      extraDeck: EXTRA_DECK_CREATORS[aiChoice]('player-two'),
    },
    firstPlayerId,
    shuffle,
  )
}

export const createDemoGame = (
  seed?: number,
  deck: DeckConfig = 'red',
  playerCustomDeck?: CustomDeck,
  selectOpeningCookie?: OpeningCookieSelector,
): GameState => {
  const effectiveSeed = seed ?? 7
  const shuffle = createSeededShuffle(effectiveSeed)
  let state = createDemoSetupGame(
    'player-one',
    deck,
    effectiveSeed,
    playerCustomDeck,
  )

  state = ensureOpeningCookie(state, 'player-one', shuffle)
  state = ensureOpeningCookie(state, 'player-two', shuffle)
  state = selectFirstCookie(state, 'player-one', selectOpeningCookie)
  state = selectFirstCookie(state, 'player-two', selectOpeningCookie)

  return state
}
