import { getOpponentId } from './helpers'
import type {
  AttackModifier,
  CookieCard,
  DamageReceivedModifier,
  ExtraDeckCard,
  GameCard,
  GameResult,
  GameStatus,
  PlayerId,
  GameState,
  StageCard,
  SupportCard,
  TurnPhase,
} from './types'
import { getCookieEffectiveLevel } from './helpers'
import {isCookieActivePhasePrevented} from './effects/targeting'

/**
 * HP 預設隱藏；卡文指定正面朝上的 HP 則公開牌面與位置。
 */
export interface CookieInBattleView {
  card: CookieCard
  /** Printed level is retained separately because `card.level` is effective level. */
  printedLevel?: number
  hpCount: number
  faceUpHpCards?: { position: number; card: GameCard }[]
  rested: boolean
  /** Public unconditional mark, consumed at the controller's next Active Phase. */
  nextActivePhasePrevented?: true
  /** BS8-076: public discard count the controller may pay to keep this Cookie active. */
  nextActivePhaseDiscardToActivate?: number
  activePhasePreventedBySkill?: true
  battleEntryId?: string
  enteredFrom?: NonNullable<import('./types').CookieInBattle['enteredFrom']>
  enteredTurn?: number
  levelOverride?: number
  /** Public attached cards and Awaken underlays remain visible in battle. */
  awakenedUnderlay?: CookieCard[]
  equippedCards?: GameCard[]
  /** Public event for this battle entry, independent of its current rested state. */
  setActiveByEffectThisTurn?: boolean
}

/**
 * 單一玩家側的公開資訊。牌庫與手牌只保留張數（手牌內容僅
 * viewer 自己的側可從 PlayerView.hand 取得）。
 */
export interface PlayerSideView {
  id: PlayerId
  name: string
  handCount: number
  deckCount: number
  /** Optional only for backwards-compatible serialized pre-BS8 views. */
  extraDeckCount?: number
  /** Visible only on `self`: players know their own original deck composition. */
  deckCardIds?: string[]
  /** Visible only on `self`: players know their own original EXTRA composition. */
  extraDeckCardIds?: string[]
  battleArea: CookieInBattleView[]
  supportArea: SupportCard[]
  breakArea: CookieCard[]
  discardPile: GameCard[]
  stage: StageCard | null
  nextActivePhasePreventedSupportIds?: string[]
}

/**
 * 以指定玩家視角過濾後的對局資訊。AI 策略與未來線上對戰的
 * state snapshot 應以此為輸入，用型別保證不讀取隱藏資訊。
 */
export interface PlayerView {
  viewerId: PlayerId
  hand: GameCard[]
  /** EXTRA 卡尚未進入戰場前，僅持有者可讀取完整內容。 */
  extraDeck?: ExtraDeckCard[]
  self: PlayerSideView
  opponent: PlayerSideView
  turnNumber: number
  phase: TurnPhase
  status: GameStatus
  activePlayerId: PlayerId
  firstPlayerId: PlayerId
  result: GameResult | null
  supportPlacedThisTurn: boolean
  /** Public turn event; it remains true after the entered Cookie leaves battle. */
  cookiesPlayedFromSupportThisTurn?: Partial<Record<PlayerId, boolean>>
  /** Public Arena Cookie entries this turn; contains no hidden card identities. */
  arenaCookiesPlacedInBreakThisTurn?: Partial<Record<PlayerId, number>>
  cookiesPlacedFromBattleToDeckBottomThisTurn?: Partial<Record<PlayerId, boolean>>
  arenaCookiesPlacedFromBattleToDeckBottomThisTurn?: Partial<Record<PlayerId, boolean>>
  attackModifiers: AttackModifier[]
  damageReceivedModifiers: DamageReceivedModifier[]
}

const toSideView = (
  state: GameState,
  playerId: PlayerId,
): PlayerSideView => {
  const player = state.players[playerId]
  return {
    id: player.id,
    name: player.name,
    handCount: player.hand.length,
    deckCount: player.deck.length,
    extraDeckCount: player.extraDeck?.length ?? 0,
    battleArea: player.battleArea.map((cookie) => {
      const conditionalPrevention = state.conditionalCookieActivePreventions?.[playerId]
        ?.find((entry) => entry.cookieInstanceId === cookie.card.instanceId)
      return ({
      // BS11-092 changes the effective LV for the current turn.  The public
      // projection must expose that rules value without mutating the printed
      // card stored in the authoritative state.
      card: { ...cookie.card, level: getCookieEffectiveLevel(cookie) },
      hpCount: cookie.hpCards.length,
      ...(cookie.faceUpHpCardInstanceIds?.length ? {
        faceUpHpCards: cookie.hpCards.flatMap((card, position) =>
          cookie.faceUpHpCardInstanceIds?.includes(card.instanceId) ? [{ position, card }] : []),
      } : {}),
      printedLevel: cookie.card.level,
      ...(cookie.enteredFrom ? { enteredFrom: cookie.enteredFrom } : {}),
      ...(cookie.enteredTurn !== undefined ? { enteredTurn: cookie.enteredTurn } : {}),
      ...(cookie.levelOverride !== undefined ? { levelOverride: cookie.levelOverride } : {}),
      ...(cookie.awakenedUnderlay?.length ? { awakenedUnderlay: cookie.awakenedUnderlay } : {}),
      ...(cookie.equippedCards?.length ? { equippedCards: cookie.equippedCards } : {}),
      rested: cookie.rested,
      ...(state.preventCookieActiveNextPhase?.[playerId]?.includes(cookie.card.instanceId)
        ? { nextActivePhasePrevented: true as const }
        : {}),
      ...(conditionalPrevention
        ? { nextActivePhaseDiscardToActivate: conditionalPrevention.discardHandToSetActive }
        : {}),
      ...(isCookieActivePhasePrevented(state,playerId,cookie.card.instanceId)
        ? { activePhasePreventedBySkill: true as const }
        : {}),
      battleEntryId: cookie.battleEntryId,
      ...(state.cookiesSetActiveByEffectThisTurn?.[cookie.battleEntryId ?? cookie.card.instanceId]
        ? { setActiveByEffectThisTurn: true }
        : {}),
      })
    }),
    supportArea: player.supportArea,
    breakArea: player.breakArea,
    discardPile: player.discardPile,
    stage: player.stage,
    ...(state.preventSupportActiveNextPhase?.[playerId]?.length
      ? {nextActivePhasePreventedSupportIds:[...state.preventSupportActiveNextPhase[playerId]!]}
      : {}),
  }
}

export const createPlayerView = (
  state: GameState,
  viewerId: PlayerId,
): PlayerView => {
  const opponentId = getOpponentId(viewerId)
  return {
    viewerId,
    hand: state.players[viewerId].hand,
    extraDeck: state.players[viewerId].extraDeck ?? [],
    self: {
      ...toSideView(state, viewerId),
      ...(state.players[viewerId].deckComposition
        ? { deckCardIds: [...state.players[viewerId].deckComposition!] }
        : {}),
      ...(state.players[viewerId].extraDeckComposition
        ? { extraDeckCardIds: [...state.players[viewerId].extraDeckComposition!] }
        : {}),
    },
    opponent: toSideView(state, opponentId),
    turnNumber: state.turnNumber,
    phase: state.phase,
    status: state.status,
    activePlayerId: state.activePlayerId,
    firstPlayerId: state.firstPlayerId,
    result: state.result,
    supportPlacedThisTurn: state.supportPlacedThisTurn,
    cookiesPlayedFromSupportThisTurn: { ...state.cookiesPlayedFromSupportThisTurn },
    arenaCookiesPlacedInBreakThisTurn: { ...(state.arenaCookiesPlacedInBreakThisTurn ?? {}) },
    ...(state.cookiesPlacedFromBattleToDeckBottomThisTurn !== undefined
      ? { cookiesPlacedFromBattleToDeckBottomThisTurn: { ...state.cookiesPlacedFromBattleToDeckBottomThisTurn } }
      : {}),
    arenaCookiesPlacedFromBattleToDeckBottomThisTurn: { ...(state.arenaCookiesPlacedFromBattleToDeckBottomThisTurn ?? {}) },
    attackModifiers: state.attackModifiers,
    damageReceivedModifiers: state.damageReceivedModifiers,
  }
}
