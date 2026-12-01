import { getBattleCookiePositionCostCandidates, payBattleCookiePositionCost } from './battle-position-cost'
import { GameRuleError } from './errors'
import { canReturnToMainDeckAsCost, getNonFaintAttachmentTrash } from './card-destinations'
import { collectBreakEntryCostEffects } from './break-effect-triggers'
import {
  selectEnergyPayment,
  validateEnergyPayment,
} from './energy'
import {
  getBreakCount,
  getBreakToBattleCandidates,
  getBreakToHandBySumCandidates,
  findBreakToHandBySumSelection,
  findRevealHandSelection,
  getEffectSelectionCandidates,
  getEffectTargetCandidates,
  hasRequiredEffectTargets,
  isEffectConditionMet,
  isEffectTargeted,
  selectEffectTargets,
} from './effects/targeting'
import type {
  AbilityCost,
  CardEffect,
  CardSkill,
  CookieCard,
  CookieInBattle,
  EnergyCost,
  GameCard,
  GameState,
  OnPlayReplacement,
  PlayerId,
  PlayerState,
  SkillTrigger,
  SupportCard,
} from './types'
import {
  clearDepartedCookieModifiers,
  continuePendingReplacements,
  recordCookieDepartures,
} from './replacement'
import {
  defaultShuffle,
  getCookieEffectiveHp,
  getCookieEffectiveLevel,
  recordArenaBreakEntries,
  recordArenaCookieDeckBottomEntries,
} from './helpers'
import { resolveBreakLevelVictory } from './victory'
import { getAwakenedFaintTrashCards } from './extra-deck'
import type { Shuffle } from './types'
import {
  executeCardEffect,
  resolveDamageOutcome,
} from './effects/execute'
import { executeDeckToTrash } from './effects/deck-to-trash'

export const getSkillUseKey = (
  source: GameState['players'][PlayerId]['battleArea'][number],
) => source.battleEntryId ?? source.card.instanceId

/** Standby sources may remain in public zones; private-zone movement cancels them. */
export const getPassiveCookieSkillTriggerSource = (
  state: GameState,
  playerId: PlayerId,
  sourceInstanceId: string,
): { card: CookieCard; skillUseKey: string } | undefined => {
  const source = state.players[playerId].battleArea.find(
    cookie => cookie.card.instanceId === sourceInstanceId,
  )
  const pending = state.pendingStageTrigger?.sourceKind === 'cookie-skill' &&
    state.pendingStageTrigger.playerId === playerId &&
    state.pendingStageTrigger.sourceInstanceId === sourceInstanceId
    ? state.pendingStageTrigger : undefined
  const publicCard = source?.card ?? (pending ? Object.values(state.players).flatMap(player => [
    ...player.supportArea.map(support => support.card), ...player.discardPile, ...player.breakArea,
    ...(player.stage ? [player.stage.card] : []),
    ...player.battleArea.flatMap(cookie => [cookie.card, ...(cookie.equippedCards ?? []),
      ...(cookie.awakenedUnderlay ?? []), ...cookie.hpCards.filter(card => cookie.faceUpHpCardInstanceIds?.includes(card.instanceId))]),
  ]).find(card => card.instanceId === sourceInstanceId) : undefined)
  if (publicCard?.type !== 'cookie') return undefined
  const skill = publicCard.skill
  const skillUseKey = pending?.sourceSkillUseKey ?? (source ? getSkillUseKey(source) : publicCard.instanceId)
  return skill?.trigger === 'passive' &&
    (!skill.yourTurn || state.activePlayerId === playerId) &&
    (!skill.restSource || (source && !source.rested)) &&
    (!skill.oncePerTurn || !state.skillUsesThisTurn.includes(skillUseKey))
    ? { card: publicCard, skillUseKey }
    : undefined
}

/** Legacy sourceEnergy on queued passive skills is an optional Support cost. */
export const getPassiveCookieSkillTriggerEnergyCost = (
  state: GameState,
  playerId: PlayerId,
  sourceInstanceId: string,
): EnergyCost => getPassiveCookieSkillTriggerSource(state, playerId, sourceInstanceId)?.card.skill?.sourceEnergy ?? {}

/** 回傳指定觸發時機真正要進入效果佇列的技能效果。 */
export const getCookieSkillEffects = (
  skill: CardSkill,
  trigger: SkillTrigger,
): CardEffect[] =>
  trigger === 'on-play' && skill.onPlayEffects
    ? skill.onPlayEffects
    : skill.effects

/** 回傳指定觸發時機的技能代價；複合卡文的 On Play 預設不支付 Activate 費用。 */
export const getCookieSkillCost = (
  skill: CardSkill,
  trigger: SkillTrigger,
): AbilityCost =>
  trigger === 'on-play'
    ? skill.onPlayCost ?? (skill.onPlayEffects ? { energy: {}, discardHand: 0 } : skill.cost)
    : skill.cost

/** Resolve direct battle-to-trash departure skills after their movement event. */
export const resolveDepartureSkillTriggers = (
  state: GameState,
  playerId: PlayerId,
  departedCookieCards: CookieCard[],
): GameState => {
  let nextState = state
  const makeTrigger = (
    cookie: CookieCard,
    ownerId: PlayerId,
    effects: CardEffect[],
  ) => ({
    playerId: ownerId,
    sourceInstanceId: cookie.instanceId,
    sourceCardName: cookie.name,
    effects,
    ...(nextState.pendingAbilityEffect?.battleContinuation
      ? { battleContinuation: nextState.pendingAbilityEffect.battleContinuation }
      : {}),
  })
  const queueTriggers = (
    currentState: GameState,
    triggers: NonNullable<GameState['pendingDepartureSkillTriggers']>,
  ): GameState => triggers.length > 0
    ? {
        ...currentState,
        pendingDepartureSkillTriggers: [
          ...(currentState.pendingDepartureSkillTriggers ?? []),
          ...triggers,
        ],
      }
    : currentState
  const collectTriggers = (cookies: CookieCard[]) => cookies.flatMap(cookie => {
    const skill = cookie.skill
    if (
      !skill ||
      skill.trigger !== 'departure' ||
      (skill.yourTurn && state.activePlayerId !== playerId)
    ) return []
    return [makeTrigger(cookie, playerId, skill.effects)]
  })
  const hasPendingResolution = Boolean(
    state.pendingDepartureSkillTriggers?.length ||
    state.pendingDrawUpTo ||
    state.pendingOpponentHandDiscard ||
    state.pendingRevealTopDeck ||
    state.pendingRefresh
  )
  if (hasPendingResolution) {
    return queueTriggers(state, collectTriggers(departedCookieCards))
  }
  const laterTriggers = (startAt: number) => departedCookieCards
    .slice(startAt)
    .flatMap(cookie => {
      const skill = cookie.skill
      if (
        !skill ||
        skill.trigger !== 'departure' ||
        (skill.yourTurn && nextState.activePlayerId !== playerId)
      ) return []
      return [makeTrigger(cookie, playerId, skill.effects)]
    })

  for (const [cookieIndex, cookie] of departedCookieCards.entries()) {
    const skill = cookie.skill
    if (
      !skill ||
      skill.trigger !== 'departure' ||
      (skill.yourTurn && nextState.activePlayerId !== playerId)
    ) {
      continue
    }
    const context = {
      sourcePlayerId: playerId,
      sourceInstanceId: cookie.instanceId,
      sourceCardName: cookie.name,
    }
    const needsTargetChoice = skill.effects.some(effect =>
      'target' in effect &&
      effect.target !== undefined &&
      isEffectConditionMet(nextState, context, effect) &&
      getEffectTargetCandidates(nextState, context, effect.target).length > 0,
    )
    if (needsTargetChoice) {
      return queueTriggers(nextState, [
        makeTrigger(cookie, playerId, skill.effects),
        ...laterTriggers(cookieIndex + 1),
      ])
    }
    for (const [effectIndex, effect] of skill.effects.entries()) {
      if (!isEffectConditionMet(nextState, context, effect)) continue
      const beforeEffect = nextState
      nextState = executeCardEffect(nextState, context, effect, [])
      const createdPendingDecision = (
        (nextState.pendingDrawUpTo && nextState.pendingDrawUpTo !== beforeEffect.pendingDrawUpTo) ||
        (nextState.pendingRefresh && nextState.pendingRefresh !== beforeEffect.pendingRefresh) ||
        (nextState.pendingOpponentHandDiscard && nextState.pendingOpponentHandDiscard !== beforeEffect.pendingOpponentHandDiscard) ||
        (nextState.pendingRevealTopDeck && nextState.pendingRevealTopDeck !== beforeEffect.pendingRevealTopDeck)
      )
      if (createdPendingDecision) {
        return queueTriggers(nextState, [
          ...(effectIndex + 1 < skill.effects.length
            ? [makeTrigger(cookie, playerId, skill.effects.slice(effectIndex + 1))]
            : []),
          ...laterTriggers(cookieIndex + 1),
        ])
      }
      if (
        nextState.status !== 'playing' ||
        nextState.pendingRefresh ||
        nextState.pendingDrawUpTo ||
        nextState.pendingOpponentHandDiscard ||
        nextState.pendingRevealTopDeck
      ) {
        break
      }
    }
    if (
      nextState.status !== 'playing' ||
      nextState.pendingRefresh ||
      nextState.pendingDrawUpTo ||
      nextState.pendingOpponentHandDiscard ||
      nextState.pendingRevealTopDeck
    ) break
  }
  return nextState
}

/** True only when a support card satisfies every return-to-hand cost restriction. */
export const isSupportToHandCostCandidate = (
  cost: Pick<AbilityCost, 'supportToHandType' | 'supportToHandColor' | 'supportToHandKeyword'>,
  support: SupportCard,
): boolean =>
  (cost.supportToHandType === undefined ||
    support.card.type === cost.supportToHandType) &&
  (cost.supportToHandColor === undefined ||
    support.card.energyColor === cost.supportToHandColor) &&
  (cost.supportToHandKeyword === undefined ||
    support.card.keywords?.includes(cost.supportToHandKeyword) === true)

/** 卡面是否在登場時有可處理的技能效果。 */
export const hasCookieOnPlayEffects = (card: GameCard): boolean =>
  card.skill?.trigger === 'on-play' || Boolean(card.skill?.onPlayEffects?.length)

export const getActiveOnPlayReplacement = (
  state: GameState,
  playerId: PlayerId,
): OnPlayReplacement | undefined => {
  const replacement = state.onPlayReplacementUntilTurn?.[playerId]
  return replacement?.turn === state.turnNumber ? replacement : undefined
}

/**
 * 官方釋疑：「本場遊戲只能使用 1 次」是每位玩家限定一次，即使同一位玩家的
 * 休息區有多張同名卡（例如兩張 BS3-025），也只能共用這一次額度——不是每張
 * 卡各自的 instanceId 各算一次。因此用 `playerId + card.id`（卡片編號，
 * 同名卡共用）而非 `card.instanceId`（每張實體卡各自不同）當 key。
 */
const getOncePerGameKey = (playerId: PlayerId, cardId: string) =>
  `${playerId}:${cardId}`

/**
 * 尋找要發動技能的來源餅乾。一般技能只能從戰鬥區發動；`fromBreakArea` 技能
 * （BS3-025）額外允許來源在休息區。休息區餅乾包成與 `CookieInBattle` 相容
 * 的形狀以便沿用既有的代價／條件檢查，但休息區沒有「橫置」語意，固定回傳
 * `rested: false`——目前唯一的休息區技能 `restSource` 也是 false，不影響
 * 正確性；若未來新增 `restSource` 且 `fromBreakArea` 都為真的技能，這裡需要
 * 另外設計「已用過仍視為不可用」的判定，而不能只靠 rested。
 */
export const findSkillSource = (
  player: PlayerState,
  sourceInstanceId: string,
): CookieInBattle | undefined => {
  const battleSource = player.battleArea.find(
    (cookie) => cookie.card.instanceId === sourceInstanceId,
  )
  if (battleSource) return battleSource

  const breakCard = player.breakArea.find(
    (card) => card.instanceId === sourceInstanceId,
  )
  return breakCard?.skill?.fromBreakArea
    ? { card: breakCard, hpCards: [], rested: false }
    : undefined
}

/** Returns the live BS11-031 gate for a Cookie Activate skill, if any. */
export const getCookieActivateDiscardRequirement = (
  state: GameState,
  playerId: PlayerId,
  sourceInstanceId: string,
) =>
  state.cookieActivateDiscardRequirements?.[playerId]?.find(
    (requirement) =>
      requirement.cookieInstanceId === sourceInstanceId &&
      requirement.expiresAfterTurn >= state.turnNumber,
  )

/**
 * 記錄支援區減少，並在指定情況下排入「支援卡進入棄牌區」的被動餅乾技能。
 * 共用既有 pendingStageTrigger 通道，讓效果排序、AI、線上同步與 UI 維持同一套待處理協定。
 */
export const markSupportAreaDecreased = (
  state: GameState,
  playerId: PlayerId,
  options: { triggerSkill?: boolean; trashedCount?: number } = {},
): GameState => {
  const trashedCount = Math.max(0, options.trashedCount ?? 0)
  const nextState: GameState = {
    ...state,
    supportAreaDecreasedThisTurn: {
      ...(state.supportAreaDecreasedThisTurn ?? {}),
      [playerId]: true,
    },
    ...(trashedCount > 0
      ? {
          supportCardsTrashedThisTurn: {
            ...(state.supportCardsTrashedThisTurn ?? {}),
            [playerId]:
              (state.supportCardsTrashedThisTurn?.[playerId] ?? 0) +
              trashedCount,
          },
        }
      : {}),
  }

  if (!options.triggerSkill || nextState.pendingStageTrigger) {
    return nextState
  }

  const player = nextState.players[playerId]
  if (nextState.activePlayerId !== playerId) return nextState

  const source = player.battleArea.find((cookie) => {
    const skill = cookie.card.skill
    const triggerEffects = skill?.effects.filter(
      (effect) =>
        'condition' in effect &&
        effect.condition?.kind === 'support-area-decreased-this-turn',
    ) ?? []
    return (
      skill?.trigger === 'passive' &&
      (!skill.yourTurn || nextState.activePlayerId === playerId) &&
      (!skill.restSource || !cookie.rested) &&
      (!skill.oncePerTurn ||
        !nextState.skillUsesThisTurn.includes(getSkillUseKey(cookie))) &&
      triggerEffects.some((effect) =>
        isEffectConditionMet(
          nextState,
          {
            sourcePlayerId: playerId,
            sourceInstanceId: cookie.card.instanceId,
          },
          effect,
        ),
      )
    )
  })

  if (!source?.card.skill) return nextState

  const context = {
    sourcePlayerId: playerId,
    sourceInstanceId: source.card.instanceId,
  }
  const effects = source.card.skill.effects.filter(
    (effect) =>
      'condition' in effect &&
      effect.condition?.kind === 'support-area-decreased-this-turn' &&
      isEffectConditionMet(nextState, context, effect),
  )
  if (effects.length === 0) return nextState

  return {
    ...nextState,
    pendingStageTrigger: {
      playerId,
      sourceInstanceId: source.card.instanceId,
      sourceCardName: source.card.name,
      effectText: source.card.skill.text,
      sourceKind: 'cookie-skill',
      sourceSkillUseKey: getSkillUseKey(source),
      effects,
      ...(source.card.skill.sourceEnergy
        ? { sourceEnergy: source.card.skill.sourceEnergy }
        : {}),
    },
  }
}

/**
 * AI 的「主動發動技能」決策迴圈要考慮的候選來源：戰鬥區照舊，另外加上休息區
 * 帶 `fromBreakArea` 的餅乾（BS3-025），否則 AI 永遠不會發動這類技能。
 */
export const getActivatableSkillSources = (
  player: PlayerState,
): CookieInBattle[] => [
  ...player.battleArea,
  ...player.breakArea
    .filter((card) => card.skill?.fromBreakArea)
    .map((card) => ({ card, hpCards: [], rested: false })),
]

export const canPayEnergyCost = (
  cost: AbilityCost,
  supports: SupportCard[],
): boolean => selectEnergyPayment(cost.energy ?? cost, supports) !== null

/**
 * 某些效果條件讀取同一次啟動支付後才產生的紀錄，不能在支付前把技能
 * 隱藏。BS5-016 的傷害條件就是「剛丟進棄牌區的 HP 卡不是 Cookie」。
 */
export const isSkillEffectConditionDeferredUntilCost = (
  skill: CardSkill,
  effect: CardEffect,
): boolean =>
  Boolean(skill.cost.hpToTrash) &&
  'condition' in effect &&
  effect.condition?.kind === 'last-hp-trash-card-non-cookie'

/**
 * 固定手牌成本支付後的預期張數。只處理張數確定的成本；`discardHandAtLeast`
 * 可由玩家自行多棄，不能在尚未選牌時猜測，因此回傳 undefined。
 */
export const getHandCountAfterFixedSkillCost = (
  player: PlayerState,
  cost: AbilityCost,
): number | undefined => {
  if (cost.discardHandAtLeast) return undefined
  const afterDiscard = cost.discardAllHand
    ? 0
    : player.hand.length - (cost.discardHand ?? 0)
  return Math.max(0, afterDiscard - (cost.handToBreakArea?.count ?? 0)) +
    (cost.supportToHand ?? 0) +
    (cost.battleCookieToHand?.count ?? 0)
}

export const canPaySupportToTrashCost = (
  cost: AbilityCost,
  supports: SupportCard[],
  excludedSupportIds: ReadonlySet<string> = new Set(),
): boolean => {
  if (!cost.supportToTrash) return true
  return (
    supports.filter(
      (support) =>
        !excludedSupportIds.has(support.card.instanceId) &&
        (cost.supportToTrashKeyword === undefined ||
          support.card.keywords?.includes(cost.supportToTrashKeyword)),
    ).length >= cost.supportToTrash
  )
}

export const getTrashToDeckBottomCostCandidates = (
  cost: AbilityCost,
  discardPile: readonly GameCard[],
): GameCard[] => {
  if (!cost.trashToDeckBottom) return []
  const trashCost = cost.trashToDeckBottom
  return discardPile.filter(card =>
    canReturnToMainDeckAsCost(card) &&
    (!trashCost.nonCookieOnly || card.type !== 'cookie') &&
    (!trashCost.cookieOnly || (card.type === 'cookie' && !card.extraDeckOrigin)) &&
    (!trashCost.blockerOnly || card.skill?.trigger === 'block'),
  )
}

export const canPayTrashToDeckBottomCost = (
  cost: AbilityCost,
  discardPile: readonly GameCard[],
): boolean =>
  !cost.trashToDeckBottom ||
  getTrashToDeckBottomCostCandidates(cost, discardPile).length >=
    cost.trashToDeckBottom.count

export const getTrashToDeckCostCandidates = (
  cost: AbilityCost,
  discardPile: readonly GameCard[],
): GameCard[] => {
  const trashCost = cost.trashToDeck
  if (!trashCost) return []
  return discardPile.filter((card) => {
    if (!canReturnToMainDeckAsCost(card)) return false
    if (trashCost.energyColor !== undefined && card.energyColor !== trashCost.energyColor) {
      return false
    }
    if (trashCost.excludeFlip && card.flip) return false
    if (trashCost.cookieOnly && card.type !== 'cookie') return false
    if (trashCost.keyword && !card.keywords?.includes(trashCost.keyword)) {
      return false
    }
    if (trashCost.nonCookieOnly && card.type === 'cookie') return false
    return true
  })
}

export const canPayTrashToDeckCost = (
  cost: AbilityCost,
  discardPile: readonly GameCard[],
): boolean =>
  !cost.trashToDeck ||
  getTrashToDeckCostCandidates(cost, discardPile).length >=
    cost.trashToDeck.count

export const getTrashBattleCookieCostCandidates = (
  cost: AbilityCost,
  battleArea: CookieInBattle[],
  sourceInstanceId?: string,
): CookieInBattle[] => {
  if (!cost.trashBattleCookie) return []
  if (cost.trashBattleCookie.sourceOnly) {
    return battleArea.filter(
      (cookie) => cookie.card.instanceId === sourceInstanceId,
    )
  }
  const { level, minLevel, maxLevel, energyColor, hasSpecialPlay, keyword } =
    cost.trashBattleCookie
  return battleArea.filter((cookie) => {
    if (
      cost.trashBattleCookie?.excludeSource &&
      cookie.card.instanceId === sourceInstanceId
    ) {
      return false
    }
    if (level !== undefined && getCookieEffectiveLevel(cookie) !== level) return false
    if (minLevel !== undefined && getCookieEffectiveLevel(cookie) < minLevel) return false
    if (maxLevel !== undefined && getCookieEffectiveLevel(cookie) > maxLevel) return false
    if (energyColor !== undefined && cookie.card.energyColor !== energyColor) return false
    if (keyword !== undefined && !cookie.card.keywords?.includes(keyword)) return false
    if (hasSpecialPlay && cookie.card.skill?.specialPlayCost === undefined) {
      return false
    }
    return true
  })
}

/** EXTRA payments use the same ruled non-faint attachment disposal as other costs. */
export const getExtraDeckTrashBattleCookieCostCandidates = (
  cost: AbilityCost,
  battleArea: CookieInBattle[],
  sourceInstanceId?: string,
): CookieInBattle[] => getTrashBattleCookieCostCandidates(cost, battleArea, sourceInstanceId)

export const canPayTrashBattleCookieCost = (
  cost: AbilityCost,
  battleArea: CookieInBattle[],
  sourceInstanceId?: string,
): boolean =>
  !cost.trashBattleCookie ||
    getTrashBattleCookieCostCandidates(cost, battleArea, sourceInstanceId).length >=
    cost.trashBattleCookie.count

export const getBattleCookieToHandCostCandidates = (
  cost: AbilityCost,
  battleArea: CookieInBattle[],
  sourceInstanceId?: string,
): CookieInBattle[] => {
  const requirement = cost.battleCookieToHand
  if (!requirement) return []
  if (requirement.sourceOnly) {
    return battleArea.filter(
      (cookie) => cookie.card.instanceId === sourceInstanceId,
    )
  }

  return battleArea.filter((cookie) => {
    if (
      requirement.excludeSource &&
      cookie.card.instanceId === sourceInstanceId
    ) {
      return false
    }
    if (requirement.level !== undefined && getCookieEffectiveLevel(cookie) !== requirement.level) {
      return false
    }
    if (
      requirement.minLevel !== undefined &&
      getCookieEffectiveLevel(cookie) < requirement.minLevel
    ) {
      return false
    }
    if (
      requirement.maxLevel !== undefined &&
      getCookieEffectiveLevel(cookie) > requirement.maxLevel
    ) {
      return false
    }
    if (
      requirement.energyColor !== undefined &&
      cookie.card.energyColor !== requirement.energyColor
    ) {
      return false
    }
    return true
  })
}

export const canPayBattleCookieToHandCost = (
  cost: AbilityCost,
  battleArea: CookieInBattle[],
  sourceInstanceId?: string,
): boolean => {
  if (!cost.battleCookieToHand) return true
  return (
    battleArea.length > cost.battleCookieToHand.count &&
    getBattleCookieToHandCostCandidates(
      cost,
      battleArea,
      sourceInstanceId,
    ).length >= cost.battleCookieToHand.count
  )
}

export const getTrashCookieToBreakAreaCostCandidates = (
  cost: AbilityCost,
  discardPile: readonly GameCard[],
): GameCard[] => {
  if (!cost.trashCookieToBreakArea) return []
  const requirement = cost.trashCookieToBreakArea
  return discardPile.filter(
    (card) =>
      card.type === 'cookie' &&
      (requirement.hp === undefined || card.hp === requirement.hp) &&
      (requirement.minLevel === undefined || card.level >= requirement.minLevel) &&
      (requirement.maxLevel === undefined || card.level <= requirement.maxLevel) &&
      (requirement.energyColor === undefined ||
        card.energyColor === requirement.energyColor) &&
      (!requirement.excludeFlip || !card.flip),
  )
}

export const canPayTrashCookieToBreakAreaCost = (
  cost: AbilityCost,
  discardPile: readonly GameCard[],
): boolean =>
  !cost.trashCookieToBreakArea ||
  getTrashCookieToBreakAreaCostCandidates(cost, discardPile).length >=
    cost.trashCookieToBreakArea.count

export const getHandToBreakAreaCostCandidates = (
  cost: AbilityCost, hand: readonly GameCard[], sourceInstanceId?: string,
): CookieCard[] => {
  const requirement = cost.handToBreakArea
  if (!requirement) return []
  return hand.filter((card): card is CookieCard => card.type === 'cookie' &&
    card.instanceId !== sourceInstanceId &&
    (requirement.minLevel === undefined || card.level >= requirement.minLevel) &&
    (requirement.maxLevel === undefined || card.level <= requirement.maxLevel) &&
    (requirement.energyColor === undefined || card.energyColor === requirement.energyColor) &&
    (requirement.keyword === undefined || Boolean(card.keywords?.includes(requirement.keyword))))
}

export const payHandToBreakAreaCost = (player: PlayerState, cost: AbilityCost, selectedIds: string[], sourceInstanceId: string): PlayerState => {
  const count = cost.handToBreakArea?.count ?? 0
  const candidates = getHandToBreakAreaCostCandidates(cost, player.hand, sourceInstanceId)
  if (new Set(selectedIds).size !== selectedIds.length || selectedIds.length !== count ||
    selectedIds.some((id) => !candidates.some((card) => card.instanceId === id))) {
    throw new GameRuleError(`必須選擇 ${count} 張符合條件的手牌餅乾放入休息區作為技能代價。`)
  }
  return { ...player, hand: player.hand.filter((card) => !selectedIds.includes(card.instanceId)),
    breakArea: [...player.breakArea, ...candidates.filter((card) => selectedIds.includes(card.instanceId))] }
}

/** 以卡面指定的顏色／類型篩選可作為棄手牌代價的卡片。 */
export const isDiscardHandCostCandidate = (
  cost: AbilityCost,
  card: GameCard,
  sourceInstanceId?: string,
): boolean =>
  card.instanceId !== sourceInstanceId &&
  (cost.handCostDestination !== 'deck-bottom' || canReturnToMainDeckAsCost(card)) &&
  (!cost.discardHandColor || card.energyColor === cost.discardHandColor) &&
  (!cost.discardHandType || card.type === cost.discardHandType) &&
  (cost.discardHandLevel === undefined || card.type === 'cookie' && card.level === cost.discardHandLevel) &&
  (!cost.discardHandNonCookie || card.type !== 'cookie') &&
  (!cost.discardHandKeyword || Boolean(card.keywords?.includes(cost.discardHandKeyword))) &&
  (!cost.discardHandHasFlip || (card.type === 'cookie' && Boolean(card.flip)))

export const getDiscardHandCostCandidates = (
  cost: AbilityCost,
  hand: readonly GameCard[],
  sourceInstanceId?: string,
): GameCard[] =>
  hand.filter((card) =>
    isDiscardHandCostCandidate(cost, card, sourceInstanceId),
  )

/**
 * 取得「昏厥技能」尚未由效果本身表示的手牌／支援區代價。
 *
 * BS3-061 與 BS5-026 已把支付動作放在 effects 的第一段；若再把同一筆
 * cost 掛到 pending faint，會被重複支付。因此只把仍停留在 CardSkill.cost、
 * 且 effects 沒有對應支付動作的部分交給昏厥提示框處理。
 */
export const getFaintTriggeredCost = (
  skill: CardSkill,
): Pick<
  AbilityCost,
  | 'discardHand'
  | 'discardHandColor'
  | 'discardHandType'
  | 'discardHandNonCookie'
  | 'discardHandKeyword'
 | 'discardHandHasFlip'
  | 'supportToTrash'
  | 'supportToHand'
  | 'supportToHandType'
  | 'supportToHandColor'
  | 'supportToHandKeyword'
  | 'deckToTrash'
> | undefined => {
  const cost = skill.faintCost ?? skill.cost
  const effects = skill.faintEffects ?? skill.effects
  const discardHand = cost.discardHand ?? 0
  const supportToTrash = cost.supportToTrash ?? 0
  const supportToHand = cost.supportToHand ?? 0
  const deckToTrash = cost.deckToTrash?.amount ?? 0
  const deckToTrashCovered = effects.some(effect => effect.kind === 'deck-to-trash' && effect.amount >= deckToTrash)
  const discardCoveredByHandPlacement =
    discardHand > 0 &&
    effects.some(
      (effect) =>
        effect.kind === 'hand-to-break' &&
        effect.amount >= discardHand &&
        (!cost.discardHandColor ||
          effect.energyColor === cost.discardHandColor) &&
        (!cost.discardHandType || cost.discardHandType === 'cookie'),
    )
  const discardCovered =
    discardHand > 0 &&
    (discardCoveredByHandPlacement ||
      effects.some(
        (effect) => effect.kind === 'discard-hand' && effect.count >= discardHand,
      ))
  const supportCovered =
    supportToTrash > 0 &&
    effects.some(
      (effect) => effect.kind === 'support-to-trash' && effect.amount >= supportToTrash,
    )
  const supportToHandCovered =
    supportToHand > 0 &&
    effects.some(
      (effect) =>
        effect.kind === 'support-to-hand' &&
        effect.amount >= supportToHand &&
        (cost.supportToHandType === undefined ||
          effect.cardType === cost.supportToHandType) &&
        (cost.supportToHandColor === undefined ||
          effect.energyColor === cost.supportToHandColor) &&
        cost.supportToHandKeyword === undefined,
    )

  if (
    (discardHand === 0 || discardCovered) &&
    (supportToTrash === 0 || supportCovered) &&
    (supportToHand === 0 || supportToHandCovered) &&
    (deckToTrash === 0 || deckToTrashCovered)
  ) {
    return undefined
  }

  return {
    ...(deckToTrash > 0 && !deckToTrashCovered ? { deckToTrash: cost.deckToTrash } : {}),
    ...(discardHand > 0 && !discardCovered ? { discardHand } : {}),
    ...(cost.discardHandColor && !discardCovered
      ? { discardHandColor: cost.discardHandColor }
      : {}),
    ...(cost.discardHandType && !discardCovered
      ? { discardHandType: cost.discardHandType }
      : {}),
    ...(cost.discardHandNonCookie && !discardCovered
      ? { discardHandNonCookie: true }
      : {}),
    ...(cost.discardHandKeyword && !discardCovered
      ? { discardHandKeyword: cost.discardHandKeyword }
      : {}),
    ...(cost.discardHandHasFlip && !discardCovered
      ? { discardHandHasFlip: cost.discardHandHasFlip }
      : {}),
    ...(supportToTrash > 0 && !supportCovered ? { supportToTrash } : {}),
    ...(supportToHand > 0 && !supportToHandCovered
      ? { supportToHand }
      : {}),
    ...(cost.supportToHandType && !supportToHandCovered
      ? { supportToHandType: cost.supportToHandType }
      : {}),
    ...(cost.supportToHandColor && !supportToHandCovered
      ? { supportToHandColor: cost.supportToHandColor }
      : {}),
    ...(cost.supportToHandKeyword && !supportToHandCovered
      ? { supportToHandKeyword: cost.supportToHandKeyword }
      : {}),
  }
}

/**
 * 「Discard your entire hand.」類代價（BS5-083）：整副手牌都是合法選擇
 * （不含來源卡自身）；與 `discardHand` 不同，不限制張數與顏色。
 */
export const getDiscardAllHandCostCandidates = (
  cost: AbilityCost,
  hand: readonly GameCard[],
  sourceInstanceId?: string,
): GameCard[] =>
  cost.discardAllHand
    ? hand.filter((card) =>
        isDiscardHandCostCandidate(cost, card, sourceInstanceId),
      )
    : []

export const getHpToTrashCostCandidates = (
  cost: AbilityCost,
  battleArea: CookieInBattle[],
  sourceInstanceId?: string,
): CookieInBattle[] => {
  if (!cost.hpToTrash) return []
  const hpToTrash = cost.hpToTrash
  return battleArea.filter((cookie) => {
    if (
      hpToTrash.sourceOnly &&
      cookie.card.instanceId !== sourceInstanceId
    ) {
      return false
    }
    if (
      hpToTrash.excludeSource &&
      cookie.card.instanceId === sourceInstanceId
    ) {
      return false
    }
    if (
      hpToTrash.energyColor &&
      cookie.card.energyColor !== hpToTrash.energyColor
    ) {
      return false
    }
    if (
      hpToTrash.keyword &&
      !cookie.card.keywords?.includes(hpToTrash.keyword)
    ) {
      return false
    }
    if (
      hpToTrash.minLevel !== undefined &&
      getCookieEffectiveLevel(cookie) < hpToTrash.minLevel
    ) {
      return false
    }
    if (
      hpToTrash.maxLevel !== undefined &&
      getCookieEffectiveLevel(cookie) > hpToTrash.maxLevel
    ) {
      return false
    }
    // 一般 HP 代價是從同一個餅乾的 HP 堆一次移除指定張數；跨餅乾
    // 合計代價則每張入選餅乾至少支付 1 張，總數由支付器分攤。
    if (
      !hpToTrash.totalAcrossCookies &&
      hpToTrash.untilRemainingHp === undefined &&
      cookie.hpCards.length < (hpToTrash.amount ?? 1)
    ) {
      return false
    }
    if (cookie.hpCards.length === 0) return false
    return hpToTrash.totalAcrossCookies || hpToTrash.untilRemainingHp === undefined
      ? true
      : cookie.hpCards.length > hpToTrash.untilRemainingHp
  })
}

export const getHpToHandCostCandidates = (
  cost: AbilityCost,
  battleArea: CookieInBattle[],
  sourceInstanceId?: string,
): CookieInBattle[] => {
  const hpToHand = cost.hpToHand
  if (!hpToHand) return []
  return battleArea.filter((cookie) => {
    if (
      hpToHand.sourceOnly &&
      cookie.card.instanceId !== sourceInstanceId
    ) {
      return false
    }
    if (
      hpToHand.excludeSource &&
      cookie.card.instanceId === sourceInstanceId
    ) {
      return false
    }
    if (
      hpToHand.energyColor &&
      cookie.card.energyColor !== hpToHand.energyColor
    ) {
      return false
    }
    if (
      hpToHand.keyword &&
      !cookie.card.keywords?.includes(hpToHand.keyword)
    ) {
      return false
    }
    if (
      hpToHand.minLevel !== undefined &&
      getCookieEffectiveLevel(cookie) < hpToHand.minLevel
    ) {
      return false
    }
    if (
      hpToHand.maxLevel !== undefined &&
      getCookieEffectiveLevel(cookie) > hpToHand.maxLevel
    ) {
      return false
    }
    return cookie.hpCards.length >= (hpToHand.amount ?? 1)
  })
}

export const payHpToHandCost = (
  player: PlayerState,
  cost: AbilityCost,
  selectedIds: string[],
  sourceInstanceId?: string,
): { player: PlayerState; departedCount: number } => {
  const uniqueIds = [...new Set(selectedIds)]
  if (uniqueIds.length !== selectedIds.length) {
    throw new GameRuleError('HP 回手代價不能重複選同一張餅乾。')
  }
  if (!cost.hpToHand) {
    if (uniqueIds.length > 0) {
      throw new GameRuleError('此攻擊後效果不需要支付 HP 回手代價。')
    }
    return { player, departedCount: 0 }
  }
  if (uniqueIds.length !== 1) {
    throw new GameRuleError('必須選擇 1 張餅乾支付 HP 回手代價。')
  }

  const target = getHpToHandCostCandidates(
    cost,
    player.battleArea,
    sourceInstanceId,
  ).find((cookie) => cookie.card.instanceId === uniqueIds[0])
  if (!target) {
    throw new GameRuleError('選擇的 HP 回手餅乾不合法。')
  }

  const targetIndex = player.battleArea.findIndex(
    (cookie) => cookie.card.instanceId === target.card.instanceId,
  )
  const removeCount = cost.hpToHand.amount ?? 1
  const movedHpCards = target.hpCards.slice(-removeCount)
  const remainingHpCards = target.hpCards.slice(
    0,
    Math.max(0, target.hpCards.length - movedHpCards.length),
  )
  if (remainingHpCards.length === 0) {
    return {
      player: {
        ...player,
        battleArea: player.battleArea.filter((_, index) => index !== targetIndex),
        breakArea: [...player.breakArea, target.card],
        hand: [...player.hand, ...movedHpCards],
      },
      departedCount: 1,
    }
  }
  return {
    player: {
      ...player,
      battleArea: player.battleArea.map((cookie, index) =>
        index === targetIndex
          ? { ...cookie, hpCards: remainingHpCards }
          : cookie,
      ),
      hand: [...player.hand, ...movedHpCards],
    },
    departedCount: 0,
  }
}

export const payHpToTrashCost = (
  player: PlayerState,
  cost: AbilityCost,
  selectedIds: string[],
  sourceInstanceId?: string,
): {
  player: PlayerState
  departedCount: number
  faintedCookieCards?: CookieCard[]
  costRecord?: GameState['costRecord']
} => {
  const uniqueIds = [...new Set(selectedIds)]
  if (uniqueIds.length !== selectedIds.length) {
    throw new GameRuleError('HP 費用不能重複選同一張餅乾。')
  }
  if (!cost.hpToTrash) {
    if (uniqueIds.length > 0) {
      throw new GameRuleError('此能力不需要支付 HP 費用。')
    }
    return { player, departedCount: 0 }
  }
  if (cost.hpToTrash.totalAcrossCookies) {
    const requiredAmount = Math.max(1, cost.hpToTrash.amount ?? 1)
    if (uniqueIds.length === 0 || uniqueIds.length > requiredAmount) {
      throw new GameRuleError(
        `必須選擇 1 至 ${requiredAmount} 張餅乾支付合計 ${requiredAmount} 張 HP 費用。`,
      )
    }

    const candidateById = new Map(
      getHpToTrashCostCandidates(cost, player.battleArea, sourceInstanceId).map(
        (cookie) => [cookie.card.instanceId, cookie] as const,
      ),
    )
    const selectedTargets = uniqueIds.map((id) => candidateById.get(id))
    if (selectedTargets.some((target) => !target)) {
      throw new GameRuleError('選擇的 HP 費用餅乾不合法。')
    }

    let remainingAmount = requiredAmount
    const removalCounts = selectedTargets.map((target, index) => {
      const cookie = target as CookieInBattle
      const minimumForRemainingTargets = selectedTargets.length - index - 1
      const removeCount = Math.min(
        cookie.hpCards.length,
        remainingAmount - minimumForRemainingTargets,
      )
      if (removeCount < 1) {
        throw new GameRuleError('選取的餅乾 HP 不足以支付合計 HP 費用。')
      }
      remainingAmount -= removeCount
      return removeCount
    })
    if (remainingAmount !== 0) {
      throw new GameRuleError('選取的餅乾 HP 不足以支付合計 HP 費用。')
    }

    const removalById = new Map(
      uniqueIds.map((id, index) => [id, removalCounts[index]] as const),
    )
    const nextBattleArea: CookieInBattle[] = []
    const nextBreakArea = [...player.breakArea]
    const removedHpCards: GameCard[] = []
    const faintedCookieCards: CookieCard[] = []
    let departedCount = 0

    for (const cookie of player.battleArea) {
      const removeCount = removalById.get(cookie.card.instanceId)
      if (removeCount === undefined) {
        nextBattleArea.push(cookie)
        continue
      }
      const movedHpCards = cookie.hpCards.slice(-removeCount)
      const remainingHpCards = cookie.hpCards.slice(
        0,
        Math.max(0, cookie.hpCards.length - removeCount),
      )
      removedHpCards.push(...movedHpCards)
      if (remainingHpCards.length === 0) {
        nextBreakArea.push(cookie.card)
        removedHpCards.push(...getAwakenedFaintTrashCards(cookie, false))
        faintedCookieCards.push(cookie.card)
        departedCount += 1
      } else {
        nextBattleArea.push({ ...cookie, hpCards: remainingHpCards })
      }
    }

    const selectedTopCards = selectedTargets.map((target) => {
      const cookie = target as CookieInBattle
      return cookie.hpCards[cookie.hpCards.length - 1]
    })
    const singleTarget = selectedTargets.length === 1
    return {
      player: {
        ...player,
        battleArea: nextBattleArea,
        breakArea: nextBreakArea,
        discardPile: [...player.discardPile, ...removedHpCards],
      },
      departedCount,
      faintedCookieCards,
      costRecord: {
        hpTrashCookieInstanceId: singleTarget ? uniqueIds[0] : undefined,
        hpTrashTopCardInstanceId: singleTarget
          ? selectedTopCards[0]?.instanceId
          : undefined,
        hpTrashTopCardType: singleTarget ? selectedTopCards[0]?.type : undefined,
        hpTrashCookieInstanceIds: uniqueIds,
        hpTrashTopCardInstanceIds: selectedTopCards.map((card) => card?.instanceId),
        hpTrashTopCardTypes: selectedTopCards.map((card) => card?.type),
      },
    }
  }
  if (uniqueIds.length !== 1) {
    throw new GameRuleError('必須選擇 1 張餅乾支付 HP 費用。')
  }

  const target = getHpToTrashCostCandidates(
    cost,
    player.battleArea,
    sourceInstanceId,
  ).find((cookie) => cookie.card.instanceId === uniqueIds[0])
  if (!target) {
    throw new GameRuleError('選擇的 HP 費用餅乾不合法。')
  }

  const targetIndex = player.battleArea.findIndex(
    (cookie) => cookie.card.instanceId === target.card.instanceId,
  )
  const removeCount = Math.max(
    0,
    cost.hpToTrash.untilRemainingHp !== undefined
      ? target.hpCards.length - cost.hpToTrash.untilRemainingHp
      : (cost.hpToTrash.amount ?? 1),
  )
  if (removeCount === 0) {
    return {
      player,
      departedCount: 0,
      costRecord: {
        hpTrashCookieInstanceId: target.card.instanceId,
        hpTrashTopCardType: undefined,
      },
    }
  }

  const removedHpCards = target.hpCards.slice(-removeCount)
  const remainingHpCards = target.hpCards.slice(
    0,
    Math.max(0, target.hpCards.length - removeCount),
  )
  if (remainingHpCards.length === 0) {
    return {
      player: {
        ...player,
        battleArea: player.battleArea.filter((_, index) => index !== targetIndex),
        breakArea: [...player.breakArea, target.card],
        discardPile: [
          ...player.discardPile,
          ...removedHpCards,
          ...getAwakenedFaintTrashCards(target, false),
        ],
      },
      departedCount: 1,
      faintedCookieCards: [target.card],
      costRecord: {
        hpTrashCookieInstanceId: target.card.instanceId,
        hpTrashTopCardInstanceId:
          removedHpCards[removedHpCards.length - 1]?.instanceId,
        hpTrashTopCardType: removedHpCards[removedHpCards.length - 1]?.type,
      },
    }
  }
  return {
    player: {
      ...player,
      battleArea: player.battleArea.map((cookie, index) =>
        index === targetIndex
          ? { ...cookie, hpCards: remainingHpCards }
          : cookie,
      ),
      discardPile: [...player.discardPile, ...removedHpCards],
    },
    departedCount: 0,
    costRecord: {
      hpTrashCookieInstanceId: target.card.instanceId,
      hpTrashTopCardInstanceId:
        removedHpCards[removedHpCards.length - 1]?.instanceId,
      hpTrashTopCardType: removedHpCards[removedHpCards.length - 1]?.type,
    },
  }
}

export const validateBattleCookieCostSelection = (
  player: PlayerState,
  cost: AbilityCost,
  selectedIds: string[],
  sourceInstanceId?: string,
): CookieInBattle[] => {
  const effectiveIds =
    cost.trashBattleCookie?.sourceOnly && sourceInstanceId
      ? [sourceInstanceId]
      : selectedIds
  const uniqueIds = [...new Set(effectiveIds)]
  if (uniqueIds.length !== effectiveIds.length) {
    throw new GameRuleError('不能重複選擇同一張戰鬥區餅乾作為代價。')
  }

  if (!cost.trashBattleCookie) {
    if (uniqueIds.length > 0) {
      throw new GameRuleError('此效果不需要支付戰鬥區餅乾代價。')
    }
    return []
  }

  if (uniqueIds.length !== cost.trashBattleCookie.count) {
    throw new GameRuleError(
      `必須選擇 ${cost.trashBattleCookie.count} 張戰鬥區餅乾作為代價。`,
    )
  }

  const candidateIds = new Set(
    getTrashBattleCookieCostCandidates(cost, player.battleArea, sourceInstanceId).map(
      (cookie) => cookie.card.instanceId,
    ),
  )
  if (uniqueIds.some((id) => !candidateIds.has(id))) {
    throw new GameRuleError('選擇的餅乾不符合代價條件。')
  }

  const selectedSet = new Set(uniqueIds)
  const trashedCookies = player.battleArea.filter((cookie) =>
    selectedSet.has(cookie.card.instanceId),
  )
  return trashedCookies
}

/** Source trash costs move attached HP/equipment without damage or faint triggers. */
export const paySelfToTrashCost = (player: PlayerState, sourceInstanceId: string): PlayerState => {
  const source = player.battleArea.find(cookie => cookie.card.instanceId === sourceInstanceId)
  if (!source) throw new GameRuleError('來源餅乾不在戰鬥區，無法支付棄牌代價。')
  return { ...player,
    battleArea: player.battleArea.filter(cookie => cookie.card.instanceId !== sourceInstanceId),
    discardPile: [...player.discardPile, source.card, ...source.hpCards,
      ...(source.equippedCards ?? []), ...(source.awakenedUnderlay ?? [])],
  }
}

export const payTrashBattleCookieCost = (
  player: PlayerState,
  cost: AbilityCost,
  selectedIds: string[],
  sourceInstanceId?: string,
): { player: PlayerState; departedCount: number } => {
  const trashedCookies = validateBattleCookieCostSelection(player, cost, selectedIds, sourceInstanceId)
  if (cost.trashBattleCookie?.faint) {
    // A PlayerState-only payment cannot resolve faint triggers or victory.
    // Callers must explicitly use the full GameState faint path instead.
    throw new GameRuleError('昏厥代價必須使用完整遊戲狀態結算。')
  }
  if (trashedCookies.length === 0) return { player, departedCount: 0 }
  const selectedSet = new Set(trashedCookies.map(cookie => cookie.card.instanceId))
  return {
    player: {
      ...player,
      battleArea: player.battleArea.filter(
        (cookie) => !selectedSet.has(cookie.card.instanceId),
      ),
      discardPile: [
        ...player.discardPile,
        ...(cost.trashBattleCookie?.toBreakArea ? [] : trashedCookies.map((cookie) => cookie.card)),
        ...trashedCookies.flatMap(getNonFaintAttachmentTrash),
      ],
      ...(cost.trashBattleCookie?.toBreakArea
        ? { breakArea: [...player.breakArea, ...trashedCookies.map(cookie => cookie.card)] } : {}),
    },
    departedCount: trashedCookies.length,
  }
}

export const payBattleCookieToHandCost = (
  player: PlayerState,
  cost: AbilityCost,
  selectedIds: string[],
  sourceInstanceId?: string,
): { player: PlayerState; returnedCards: CookieCard[] } => {
  const effectiveIds =
    cost.battleCookieToHand?.sourceOnly && sourceInstanceId
      ? [sourceInstanceId]
      : selectedIds
  const uniqueIds = [...new Set(effectiveIds)]

  if (uniqueIds.length !== effectiveIds.length) {
    throw new GameRuleError('Cannot select the same Cookie twice for a cost.')
  }
  if (!cost.battleCookieToHand) {
    if (uniqueIds.length > 0) {
      throw new GameRuleError('Unexpected battle Cookie return payment.')
    }
    return { player, returnedCards: [] }
  }
  if (uniqueIds.length !== cost.battleCookieToHand.count) {
    throw new GameRuleError(
      `Must return exactly ${cost.battleCookieToHand.count} battle Cookie(s) to hand.`,
    )
  }
  if (player.battleArea.length <= uniqueIds.length) {
    throw new GameRuleError('A Cookie must remain in the battle area.')
  }

  const candidateIds = new Set(
    getBattleCookieToHandCostCandidates(
      cost,
      player.battleArea,
      sourceInstanceId,
    ).map((cookie) => cookie.card.instanceId),
  )
  if (uniqueIds.some((id) => !candidateIds.has(id))) {
    throw new GameRuleError('Invalid battle Cookie selected for the return cost.')
  }

  const selectedSet = new Set(uniqueIds)
  const returnedCookies = player.battleArea.filter((cookie) =>
    selectedSet.has(cookie.card.instanceId),
  )
  return {
    player: {
      ...player,
      battleArea: player.battleArea.filter(
        (cookie) => !selectedSet.has(cookie.card.instanceId),
      ),
      hand: [
        ...player.hand,
        ...returnedCookies.map((cookie) => cookie.card),
      ],
      discardPile: [
        ...player.discardPile,
        ...returnedCookies.flatMap(getNonFaintAttachmentTrash),
      ],
    },
    returnedCards: returnedCookies.map((cookie) => cookie.card),
  }
}

export const payTrashCookieToBreakAreaCost = (
  player: PlayerState,
  cost: AbilityCost,
  selectedIds: string[],
): PlayerState => {
  const requirement = cost.trashCookieToBreakArea
  const uniqueIds = [...new Set(selectedIds)]
  if (!requirement) {
    if (uniqueIds.length > 0) {
      throw new GameRuleError('Unexpected trash-to-break payment.')
    }
    return player
  }
  if (
    uniqueIds.length !== selectedIds.length ||
    uniqueIds.length !== requirement.count
  ) {
    throw new GameRuleError(
      `Must place exactly ${requirement.count} Cookie from trash into the break area.`,
    )
  }

  const candidateIds = new Set(
    getTrashCookieToBreakAreaCostCandidates(cost, player.discardPile).map(
      (card) => card.instanceId,
    ),
  )
  if (uniqueIds.some((id) => !candidateIds.has(id))) {
    throw new GameRuleError('Invalid Cookie selected for the alternative payment.')
  }

  const selectedSet = new Set(uniqueIds)
  const selectedCards = player.discardPile.filter(
    (card): card is CookieCard =>
      selectedSet.has(card.instanceId) && card.type === 'cookie',
  )
  return {
    ...player,
    discardPile: player.discardPile.filter(
      (card) => !selectedSet.has(card.instanceId),
    ),
    breakArea: [...player.breakArea, ...selectedCards],
  }
}

const validatePayment = (
  cost: AbilityCost,
  supports: SupportCard[],
  paymentIds: string[],
) => {
  const validation = validateEnergyPayment(
    cost.energy ?? cost,
    supports,
    paymentIds,
  )

  if (!validation.valid) {
    throw new GameRuleError(`技能支付無效：${validation.reason}`)
  }
}

export const isPendingEndPhaseSkill = (
  state: GameState, playerId: PlayerId, sourceInstanceId: string,
): boolean => state.phase === 'end' &&
  state.pendingAbilityEffect?.awaitingActivation === true &&
  state.pendingAbilityEffect.trigger === 'passive' &&
  state.pendingAbilityEffect.sourceKind === 'skill' &&
  state.pendingAbilityEffect.playerId === playerId &&
  state.pendingAbilityEffect.sourceInstanceId === sourceInstanceId

export const skipEndPhaseSkill = (
  state: GameState, playerId: PlayerId, sourceInstanceId: string,
): GameState => {
  if (!isPendingEndPhaseSkill(state, playerId, sourceInstanceId)) {
    throw new GameRuleError('目前沒有這張卡等待發動的回合結束技能。')
  }
  return {
    ...state, pendingAbilityEffect: undefined,
    skillUsesThisTurn: [...state.skillUsesThisTurn, sourceInstanceId],
  }
}

const canInterruptAbilityForOnPlay = (state: GameState, playerId: PlayerId, sourceInstanceId: string, trigger: SkillTrigger): boolean =>
  trigger === 'on-play' && state.pendingOnPlay?.playerId === playerId &&
  state.pendingOnPlay.sourceInstanceId === sourceInstanceId && Boolean(state.pendingAbilityEffect) &&
  state.pendingAbilityEffect?.sourceInstanceId !== sourceInstanceId && !state.pendingAbilityEffect?.awaitingActivation

const suspendAbilityForOnPlay = (state: GameState, playerId: PlayerId, sourceInstanceId: string, trigger: SkillTrigger): GameState =>
  canInterruptAbilityForOnPlay(state, playerId, sourceInstanceId, trigger) && state.pendingAbilityEffect
    ? { ...state, pendingAbilityEffect: undefined, suspendedAbilityEffects: [...(state.suspendedAbilityEffects ?? []), state.pendingAbilityEffect] }
    : state

export const canActivateCookieSkill = (
  state: GameState,
  playerId: PlayerId,
  sourceInstanceId: string,
  trigger: SkillTrigger,
): boolean => {
  const player = state.players[playerId]
  const source = findSkillSource(player, sourceInstanceId)
  const skill = source?.card.skill

  if (
    !source ||
    !skill ||
    (skill.trigger !== trigger &&
      !(trigger === 'on-play' && Boolean(skill.onPlayEffects?.length)))
  ) {
    return false
  }

  const cost = getCookieSkillCost(skill, trigger)
  if (cost.selfToDeckBottom && !canReturnToMainDeckAsCost(source.card)) return false
  const skillEffects = getCookieSkillEffects(skill, trigger)
  if (skillEffects.some(effect => effect.kind === 'reveal-bottom-deck' && effect.requireCard) && player.deck.length === 0) return false
  if (skillEffects.some(effect => effect.kind === 'equip-source' && effect.sourceZone === 'battle' &&
    (effect.battleSourceDisposition?.hp !== 'trash' || effect.battleSourceDisposition.replacement !== 'none'))) return false
  const activateRequirement = trigger === 'activate'
    ? getCookieActivateDiscardRequirement(state, playerId, sourceInstanceId)
    : undefined
  if (activateRequirement) {
    const fixedDiscardCount = cost.discardAllHand
      ? player.hand.length
      : cost.discardHand ?? 0
    if (player.hand.length < activateRequirement.count + fixedDiscardCount) {
      return false
    }
  }
  const endPhaseActivation = trigger === 'passive' &&
    isPendingEndPhaseSkill(state, playerId, sourceInstanceId)
  if (trigger === 'passive' && (!endPhaseActivation || !skill.endPhase)) return false

  if (
    state.status !== 'playing' ||
    state.pendingRefresh ||
    state.pendingBattle ||
    state.pendingOpponentHandDiscard ||
    state.pendingInspectDeck ||
    state.pendingOptionalCostAttack ||
    state.pendingStageTrigger ||
    (state.pendingAbilityEffect && !endPhaseActivation && !canInterruptAbilityForOnPlay(state, playerId, sourceInstanceId, trigger)) ||
    state.pendingEffectOrder ||
    (state.pendingFaintEffects && state.pendingFaintEffects.length > 0 &&
      !(trigger === 'on-play' && state.pendingOnPlay?.nestedFaintEffect &&
        state.pendingOnPlay.playerId === playerId && state.pendingOnPlay.sourceInstanceId === sourceInstanceId)) ||
    (state.pendingAfterDamageEffects && state.pendingAfterDamageEffects.length > 0)
  ) {
    return false
  }

  if (state.pendingReplacement && trigger !== 'on-play') {
    return false
  }

  if (
    state.pendingOnPlay
      ? trigger !== 'on-play' ||
        state.pendingOnPlay.playerId !== playerId ||
        state.pendingOnPlay.sourceInstanceId !== sourceInstanceId
      : trigger === 'on-play'
  ) {
    return false
  }

  const onPlayReplacement = trigger === 'on-play'
    ? getActiveOnPlayReplacement(state, playerId)
    : undefined

  if (
    trigger === 'on-play' &&
    !onPlayReplacement &&
    state.onPlayDisabledUntilTurn?.[playerId] === state.turnNumber
  ) {
    return false
  }

  const onPlayMinLevelLock = trigger === 'on-play' && !onPlayReplacement
    ? state.onPlayDisabledMinLevelUntilTurn?.[playerId]
    : undefined
  if (
    onPlayMinLevelLock?.turn === state.turnNumber &&
    getCookieEffectiveLevel(source) >= onPlayMinLevelLock.minLevel
  ) {
    return false
  }

  const onPlayOrigin = state.pendingOnPlay?.origin
  if (trigger === 'activate' && skill.activationOriginThisTurn &&
    (source.enteredFrom !== skill.activationOriginThisTurn || source.enteredTurn !== state.turnNumber)) {
    return false
  }
  if (trigger === 'on-play' && skill.onPlayFromBreakArea && onPlayOrigin !== 'break') {
    return false
  }
  if (skill.fromTrashArea && onPlayOrigin !== 'trash') {
    return false
  }
  if (skill.fromSupportArea && onPlayOrigin !== 'support') {
    return false
  }

  if (onPlayReplacement) {
    return Boolean(selectEnergyPayment(
      onPlayReplacement.cost.energy ?? onPlayReplacement.cost,
      player.supportArea,
    ))
  }

  if (
    trigger === 'activate' &&
    (state.phase !== 'main' || state.activePlayerId !== playerId)
  ) {
    return false
  }

  if (skill.yourTurn && state.activePlayerId !== playerId) {
    return false
  }

  if (
    skill.oncePerTurn &&
    state.skillUsesThisTurn.includes(getSkillUseKey(source))
  ) {
    return false
  }

  if (
    skill.oncePerGame &&
    (state.skillUsesThisGame ?? []).includes(
      getOncePerGameKey(playerId, source.card.id),
    )
  ) {
    return false
  }

  if (skill.restSource && source.rested) {
    return false
  }
  if (cost.battleCookiePosition && getBattleCookiePositionCostCandidates(cost, player.battleArea, sourceInstanceId).length < cost.battleCookiePosition.count) {
    return false
  }

  if (
    cost.selfToTrash &&
    !player.battleArea.some(
      (cookie) => cookie.card.instanceId === sourceInstanceId,
    )
  ) {
    return false
  }

  if (
    cost.selfToFaint &&
    !player.battleArea.some(
      (cookie) => cookie.card.instanceId === sourceInstanceId,
    )
  ) {
    return false
  }

  const discardHandCandidates = cost.discardAllHand
    ? getDiscardAllHandCostCandidates(
        cost,
        player.hand,
        sourceInstanceId,
      )
    : getDiscardHandCostCandidates(cost, player.hand, sourceInstanceId)
  if (
    cost.discardAllHand &&
    (player.hand.length === 0 ||
      discardHandCandidates.length !== player.hand.length)
  ) {
    return false
  }
  if (
    (cost.discardHand ?? 0) > 0 &&
    discardHandCandidates.length < (cost.discardHand ?? 0)
  ) {
    return false
  }

  const energyPayment = selectEnergyPayment(
    cost.energy ?? cost,
    player.supportArea,
  )
  if (!energyPayment) return false

  if (!canPaySupportToTrashCost(
    cost,
    player.supportArea,
    new Set(energyPayment),
  )) {
    return false
  }
  const availableSupportForSecondaryCosts = player.supportArea.filter(
    (support) =>
      !energyPayment.includes(support.card.instanceId) &&
      (cost.supportToTrash === undefined ||
        cost.supportToTrashKeyword === undefined ||
        support.card.keywords?.includes(cost.supportToTrashKeyword)),
  ).length
  if (
    availableSupportForSecondaryCosts <
    (cost.supportToTrash ?? 0) + (cost.supportToHand ?? 0)
  ) {
    return false
  }

  if (!canPayTrashToDeckBottomCost(cost, player.discardPile)) {
    return false
  }

  if (!canPayTrashToDeckCost(cost, player.discardPile)) {
    return false
  }

  // 自動磨牌代價不需要玩家選卡，但牌庫不足時仍可在有合法 Cookie
  // 可供 Refresh 的情況下啟動；這與 attack 的 deckToTrash cost 保持一致。
  if (
    cost.deckToTrash &&
    cost.deckToTrash.amount > player.deck.length &&
    !player.discardPile.some(
      (card) => card.type === 'cookie' && card.level >= 1,
    )
  ) {
    return false
  }

  if (!canPayTrashCookieToBreakAreaCost(cost, player.discardPile)) return false
  if (getHandToBreakAreaCostCandidates(cost, player.hand, sourceInstanceId).length < (cost.handToBreakArea?.count ?? 0)) return false

  if (!canPayTrashBattleCookieCost(cost, player.battleArea, sourceInstanceId)) {
    return false
  }

  if (
    !canPayBattleCookieToHandCost(
      cost,
      player.battleArea,
      sourceInstanceId,
    )
  ) {
    return false
  }
  if (
    (cost.supportToHand ?? 0) > 0 &&
    player.supportArea.filter(
      (support) =>
        !energyPayment.includes(support.card.instanceId) &&
        isSupportToHandCostCandidate(cost, support),
    ).length < (cost.supportToHand ?? 0)
  ) {
    return false
  }

  if (cost.hpToTrash) {
    const hpCandidates = getHpToTrashCostCandidates(
      cost,
      player.battleArea,
      sourceInstanceId,
    )
    const hasEnoughHp = cost.hpToTrash.totalAcrossCookies
      ? hpCandidates.reduce((total, cookie) => total + cookie.hpCards.length, 0) >=
        (cost.hpToTrash.amount ?? 1)
      : hpCandidates.length > 0
    if (!hasEnoughHp) return false
  }

  const context = { sourcePlayerId: playerId, sourceInstanceId }
  for (const effect of skillEffects) {
    if ('target' in effect && effect.target?.countPerPlayer !== undefined &&
      !hasRequiredEffectTargets(state, context, effect)) return false
    if (
      effect.kind === 'trash-to-break' && effect.sourceToTrashFirst &&
      (!player.breakArea.some((card) => card.instanceId === sourceInstanceId) ||
        !hasRequiredEffectTargets(state, context, effect))
    ) {
      return false
    }
    if (!isEffectConditionMet(state, context, effect)) {
      if (skill.effectConditionsAtResolution) continue
      if (
        'condition' in effect &&
        effect.condition?.kind === 'hand-count-at-most'
      ) {
        const handCountAfterCost = getHandCountAfterFixedSkillCost(player, cost)
        if (
          handCountAfterCost !== undefined &&
          handCountAfterCost <= effect.condition.count
        ) {
          continue
        }
      }
      if (!isSkillEffectConditionDeferredUntilCost(skill, effect)) return false
    }
    // BS3-019 / BS6-039 的第一段效果必須先有對手休息區餅乾；
    // 第二段「可選擇高一等級的戰鬥區餅乾」則由 pending effect 處理。
    // 這裡若只檢查 `effect.target`，會把沒有 target 欄位的特殊效果誤判為可發動，
    // 進而在 OnPlay 階段送出沒有目標的 resolve 指令。
    if (
      effect.kind === 'opponent-break-to-trash-then-battle-to-break' &&
      !hasRequiredEffectTargets(state, context, effect)
    ) {
      return false
    }
    if (
      effect.kind === 'field-to-deck-bottom' &&
      !hasRequiredEffectTargets(state, context, effect)
    ) {
      return false
    }
    if (
        (effect.kind === 'damage-by-break-count' ||
          effect.kind === 'modify-attack-by-break-count') &&
        !(effect.kind === 'damage-by-break-count' && effect.groupSize !== undefined) &&
        getBreakCount(state, playerId, effect) <= 0
    ) {
      return false
    }
    if (
      effect.kind === 'break-to-battle' &&
      !cost.selfToBreakArea && !cost.handToBreakArea &&
      getBreakToBattleCandidates(state, context, effect).length === 0
    ) {
      return false
    }
    if (
      effect.kind === 'break-to-hand-by-level-sum' &&
      (effect.cardCount === undefined
        ? getBreakToHandBySumCandidates(state, context, effect).length === 0
        : findBreakToHandBySumSelection(state, context, effect) === null)
    ) {
      return false
    }
    if (
      effect.kind === 'support-to-hand' &&
      getEffectSelectionCandidates(state, context, effect).length <
        (effect.optional ? 0 : effect.amount)
    ) {
      return false
    }
    if (
      effect.kind === 'hand-to-break' &&
      !effect.optional &&
      !effect.revealedCardOnly &&
      getEffectSelectionCandidates(state, context, effect).length < effect.amount
    ) {
      return false
    }
    if (
      effect.kind === 'break-source-to-battle' &&
      (player.battleArea.length >= 2 ||
        !player.breakArea.some((card) => card.instanceId === sourceInstanceId))
    ) {
      return false
    }
    if (
      effect.kind === 'reveal-hand' &&
      effect.selectCard &&
      effect.levelSum !== undefined &&
      findRevealHandSelection(state, context, effect) === null
    ) {
      return false
    }
    if (effect.kind === 'gain-hp' && effect.target?.enteredFrom && effect.target.enteredThisTurn &&
      effect.target.min > 0 && !hasRequiredEffectTargets(state, context, effect)) {
      return false
    }
    if (isEffectTargeted(effect) && effect.target.min > 0) {
      // `costSelected` targets are chosen by the HP-cost payment step and do
      // not exist in costRecord until activation is confirmed. The HP-cost
      // candidate check above already proves that a legal Cookie exists, so
      // do not reject the skill by querying an empty pre-payment record.
      if (effect.target.costSelected) continue
      const candidates = getEffectTargetCandidates(state, context, effect.target)
      if (candidates.length < effect.target.min) {
        return false
      }
    }
  }

  return true
}

/** UI-facing explanation; legality remains owned by canActivateCookieSkill. */
export const getCookieSkillUnavailableReason = (
  state: GameState,
  playerId: PlayerId,
  sourceInstanceId: string,
  trigger: SkillTrigger,
): string | undefined => {
  if (canActivateCookieSkill(state, playerId, sourceInstanceId, trigger)) return undefined
  const source = findSkillSource(state.players[playerId], sourceInstanceId)
  const skill = source?.card.skill
  const context = { sourcePlayerId: playerId, sourceInstanceId }
  if (source && skill && getCookieSkillCost(skill, trigger).selfToDeckBottom && !canReturnToMainDeckAsCost(source.card)) {
    return 'EXTRA 餅乾不能作為回主牌庫的代價。'
  }
  if (skill?.yourTurn && state.activePlayerId !== playerId) {
    return '此技能只能在自己的回合發動。'
  }
  if (source && trigger === 'activate' && skill?.activationOriginThisTurn &&
    (source.enteredFrom !== skill.activationOriginThisTurn || source.enteredTurn !== state.turnNumber)) {
    const area = { hand: '手牌', support: '支援區', trash: '棄牌區', break: '休息區', 'extra-deck': 'EXTRA Deck', deck: '牌庫' }[skill.activationOriginThisTurn]
    return `此技能需要這張餅乾本回合從自己的${area}登場；目前這次登場不符合條件。`
  }
  if (skill && getCookieSkillEffects(skill, trigger).some(effect => effect.kind === 'equip-source' && effect.sourceZone === 'battle' &&
    (effect.battleSourceDisposition?.hp !== 'trash' || effect.battleSourceDisposition.replacement !== 'none'))) {
    return '餅乾裝備的來源 HP 與替補裁定尚未確認，暫不可發動。'
  }
  if (skill && getCookieSkillEffects(skill, trigger).some(effect => effect.kind === 'reveal-bottom-deck' && effect.requireCard) &&
    state.players[playerId].deck.length === 0) return '牌庫沒有卡牌，無法展示恰好一張牌庫底卡。'
  const onPlayReplacement = trigger === 'on-play'
    ? getActiveOnPlayReplacement(state, playerId)
    : undefined
  if (trigger === 'on-play' && skill?.onPlayFromBreakArea && state.pendingOnPlay?.origin !== 'break') {
    return '此技能只在這張餅乾從休息區登場時觸發；本次不是從休息區登場。'
  }
  if (
    trigger === 'on-play' &&
    !onPlayReplacement &&
    state.onPlayDisabledUntilTurn?.[playerId] === state.turnNumber
  ) {
    return '對手效果使你本回合不能發動 On Play。'
  }
  const onPlayMinLevelLock = trigger === 'on-play' && !onPlayReplacement
    ? state.onPlayDisabledMinLevelUntilTurn?.[playerId]
    : undefined
  if (
    onPlayMinLevelLock?.turn === state.turnNumber &&
    source !== undefined &&
    getCookieEffectiveLevel(source) >= onPlayMinLevelLock.minLevel
  ) {
    return `對手效果使你本回合不能發動 LV.${onPlayMinLevelLock.minLevel} 以上 Cookie 的 On Play。`
  }
  if (
    onPlayReplacement &&
    !selectEnergyPayment(
      onPlayReplacement.cost.energy ?? onPlayReplacement.cost,
      state.players[playerId].supportArea,
    )
  ) {
    return '替代 On Play 需要支付 1N，但目前沒有足夠的活躍支援卡。'
  }
  const activateRequirement = trigger === 'activate'
    ? getCookieActivateDiscardRequirement(state, playerId, sourceInstanceId)
    : undefined
  if (activateRequirement && state.players[playerId].hand.length < activateRequirement.count) {
    return `這張餅乾的 Activate 目前需要先棄置 ${activateRequirement.count} 張手牌，但手牌數量不足。`
  }
  if (skill && getCookieSkillEffects(skill, trigger).some((effect) =>
    effect.kind === 'trash-to-break' && effect.sourceToTrashFirst,
  ) && !state.players[playerId].breakArea.some((card) => card.instanceId === sourceInstanceId)) {
    return '來源餅乾必須位於自己的休息區。'
  }
  if (source && skill?.oncePerTurn && state.skillUsesThisTurn.includes(getSkillUseKey(source))) {
    return '此張餅乾本回合已使用過技能（每回合一次）。'
  }
  const positionCost = skill && getCookieSkillCost(skill, trigger).battleCookiePosition
  if (positionCost && getBattleCookiePositionCostCandidates(getCookieSkillCost(skill!, trigger), state.players[playerId].battleArea, sourceInstanceId).length < positionCost.count) {
    return `沒有 ${positionCost.count} 個可${positionCost.position === 'active' ? '設為活躍' : '橫置'}的餅乾支付狀態代價。`
  }
  if (skill && getCookieSkillEffects(skill, trigger).some(effect =>
    'condition' in effect && effect.condition?.kind === 'source-set-active-by-effect-this-turn' &&
    !isEffectConditionMet(state, context, effect),
  )) {
    return '來源餅乾本回合尚未被效果設為活躍。'
  }
  const unmetHpCondition = skill && getCookieSkillEffects(skill, trigger).find((effect) =>
    'condition' in effect && effect.condition?.kind === 'source-hp-less-than' &&
    !isEffectConditionMet(state, context, effect),
  )
  if (skill && getCookieSkillEffects(skill, trigger).some(effect =>
    'condition' in effect && effect.condition?.kind === 'arena-cookie-placed-in-break-this-turn' &&
    !isEffectConditionMet(state, context, effect),
  )) {
    return '本回合尚未有我方【Arena】餅乾進入休息區。'
  }
  if (source && unmetHpCondition && 'condition' in unmetHpCondition && unmetHpCondition.condition?.kind === 'source-hp-less-than') {
    return `來源餅乾的剩餘 HP 必須低於 ${unmetHpCondition.condition.amount}，目前為 ${getCookieEffectiveHp(source)}。`
  }
  const unmetFaintCondition = skill && getCookieSkillEffects(skill, trigger).find((effect) =>
    'condition' in effect && effect.condition?.kind === 'cookies-fainted-this-turn-at-least' &&
    !isEffectConditionMet(state, context, effect),
  )
  if (unmetFaintCondition && 'condition' in unmetFaintCondition && unmetFaintCondition.condition?.kind === 'cookies-fainted-this-turn-at-least') {
    const { side, count } = unmetFaintCondition.condition
    return `本回合${side === 'opponent' ? '對手' : '我方'}餅乾昏厥數尚未達到 ${count} 張。`
  }
  const unmetPreviousTurnFaintCondition = skill && getCookieSkillEffects(skill, trigger).find((effect) =>
    'condition' in effect &&
    effect.condition?.kind === 'cookies-fainted-during-opponent-previous-turn-at-least' &&
    !isEffectConditionMet(state, context, effect),
  )
  if (
    unmetPreviousTurnFaintCondition &&
    'condition' in unmetPreviousTurnFaintCondition &&
    unmetPreviousTurnFaintCondition.condition?.kind ===
      'cookies-fainted-during-opponent-previous-turn-at-least'
  ) {
    const { count, energyColor, minLevel, maxLevel } =
      unmetPreviousTurnFaintCondition.condition
    const colorLabel = energyColor ? `${energyColor} ` : ''
    const levelLabel = minLevel === maxLevel && minLevel !== undefined
      ? `LV.${minLevel} `
      : ''
    return `對手上一回合${colorLabel}${levelLabel}餅乾昏厥數尚未達到 ${count} 張。`
  }
  const unmetSupportTrashCondition = skill && getCookieSkillEffects(skill, trigger).find((effect) =>
    'condition' in effect &&
    effect.condition?.kind === 'support-cards-trashed-this-turn-at-least' &&
    !isEffectConditionMet(state, context, effect),
  )
  if (
    unmetSupportTrashCondition &&
    'condition' in unmetSupportTrashCondition &&
    unmetSupportTrashCondition.condition?.kind ===
      'support-cards-trashed-this-turn-at-least'
  ) {
    return `本回合進入棄牌區的支援卡尚未達到 ${unmetSupportTrashCondition.condition.count} 張。`
  }
  const missingAnotherCookie = skill && getCookieSkillEffects(skill, trigger).find((effect) =>
    'condition' in effect && effect.condition?.kind === 'battle-area-has-another-cookie' &&
    !isEffectConditionMet(state, context, effect),
  )
  if (missingAnotherCookie && 'condition' in missingAnotherCookie && missingAnotherCookie.condition?.kind === 'battle-area-has-another-cookie') {
    return `${missingAnotherCookie.condition.side === 'opponent' ? '對手' : '自己'}的戰鬥區必須有來源以外的另一張餅乾。`
  }
  if (skill && getCookieSkillEffects(skill, trigger).some((effect) =>
    'condition' in effect && effect.condition?.kind === 'cookie-played-from-break-this-turn' && !isEffectConditionMet(state, context, effect),
  )) {
    return '本回合尚未有我方餅乾從休息區登場。'
  }
  const unavailableNamedBattleCondition = skill && getCookieSkillEffects(skill, trigger).find(
    (effect) =>
      'condition' in effect &&
      effect.condition?.kind === 'battle-area-has-named-cookie' &&
      !isEffectConditionMet(state, context, effect),
  )
  if (
    unavailableNamedBattleCondition &&
    'condition' in unavailableNamedBattleCondition &&
    unavailableNamedBattleCondition.condition?.kind === 'battle-area-has-named-cookie'
  ) {
    const { condition } = unavailableNamedBattleCondition
    return condition.negate
      ? `戰鬥區存在${condition.excludeSource ? '另一張' : ''}「${condition.name}」，不符合此技能的發動條件。`
      : `戰鬥區沒有「${condition.name}」，不符合此技能的發動條件。`
  }
  const exchange = skill && getCookieSkillEffects(skill, trigger).find((effect) =>
    effect.kind === 'trash-to-break' && effect.sourceToTrashFirst &&
    !hasRequiredEffectTargets(state, context, effect),
  )
  if (exchange?.kind === 'trash-to-break') {
    return `棄牌區沒有可選擇的${exchange.cardName ? `「${exchange.cardName}」` : '餅乾'}，無法支付選擇目標的代價。`
  }
  const missingHandToBreak = skill && getCookieSkillEffects(skill, trigger).find(
    (effect) =>
      effect.kind === 'hand-to-break' &&
      !effect.optional &&
      !effect.revealedCardOnly &&
      getEffectSelectionCandidates(state, context, effect).length < effect.amount,
  )
  if (missingHandToBreak?.kind === 'hand-to-break') {
    return '手牌沒有可放入休息區的 Cookie，無法支付此技能效果。'
  }
  if (skill && !canPayTrashCookieToBreakAreaCost(getCookieSkillCost(skill, trigger), state.players[playerId].discardPile)) {
    return '棄牌區沒有符合等級、顏色等條件的餅乾可放入休息區，無法支付技能代價。'
  }
  if (skill && getCookieSkillEffects(skill, trigger).some((effect) =>
    'condition' in effect && effect.condition?.kind === 'break-area-has-card' && !isEffectConditionMet(state, context, effect))) {
    return '支付代價前，自己的休息區必須已有餅乾。'
  }
  if (skill) {
    const cost = getCookieSkillCost(skill, trigger)
    if ((cost.discardHand ?? 0) > 0 && getDiscardHandCostCandidates(cost, state.players[playerId].hand, sourceInstanceId).length < (cost.discardHand ?? 0)) {
      return `需要棄置 ${cost.discardHand} 張符合條件的手牌，但可支付手牌不足。`
    }
    if (getHandToBreakAreaCostCandidates(cost, state.players[playerId].hand, sourceInstanceId).length < (cost.handToBreakArea?.count ?? 0)) {
      return '手牌沒有符合等級、顏色等條件的餅乾可放入休息區，無法支付技能代價。'
    }
    const missingBreakEntryTarget = getCookieSkillEffects(skill, trigger).find((effect) =>
      effect.kind === 'gain-hp' && effect.target?.enteredFrom === 'break' && effect.target.enteredThisTurn &&
      effect.target.minLevel !== undefined && effect.target.minLevel === effect.target.maxLevel &&
      !hasRequiredEffectTargets(state, context, effect),
    )
    if (missingBreakEntryTarget?.kind === 'gain-hp') {
      return `場上沒有本回合從休息區登場的 LV.${missingBreakEntryTarget.target?.minLevel} 餅乾。`
    }
    if (!selectEnergyPayment(cost.energy ?? cost, state.players[playerId].supportArea)) {
      return '沒有足夠且顏色符合的活躍支援卡可支付技能能量。'
    }
  }
  return '目前不符合此技能的時機、條件或支付要求。'
}

export const activateOnPlayReplacement = (
  state: GameState,
  playerId: PlayerId,
  sourceInstanceId: string,
  paymentIds: string[],
): GameState => {
  const replacement = getActiveOnPlayReplacement(state, playerId)
  if (!replacement) {
    throw new GameRuleError('目前沒有可替代的 On Play 效果。')
  }
  if (!canActivateCookieSkill(state, playerId, sourceInstanceId, 'on-play')) {
    throw new GameRuleError(
      `目前無法發動這個替代 On Play 效果。${getCookieSkillUnavailableReason(state, playerId, sourceInstanceId, 'on-play') ?? ''}`,
    )
  }

  const player = state.players[playerId]
  const source = findSkillSource(player, sourceInstanceId)
  if (!source?.card.skill) {
    throw new GameRuleError('找不到要替代 On Play 的餅乾技能。')
  }
  validatePayment(replacement.cost, player.supportArea, paymentIds)
  const paymentSet = new Set(paymentIds)
  const paidState: GameState = {
    ...suspendAbilityForOnPlay(state, playerId, sourceInstanceId, 'on-play'),
    pendingOnPlay: null,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        supportArea: player.supportArea.map((support) =>
          paymentSet.has(support.card.instanceId)
            ? { ...support, rested: true }
            : support,
        ),
      },
    },
    skillUsesThisTurn: source.card.skill.oncePerTurn
      ? [...state.skillUsesThisTurn, getSkillUseKey(source)]
      : state.skillUsesThisTurn,
    skillUsesThisGame: source.card.skill.oncePerGame
      ? [
          ...(state.skillUsesThisGame ?? []),
          getOncePerGameKey(playerId, source.card.id),
        ]
      : state.skillUsesThisGame,
  }
  return resolveBreakLevelVictory(paidState)
}

export const activateCookieSkill = (
  state: GameState,
  playerId: PlayerId,
  sourceInstanceId: string,
  trigger: SkillTrigger,
  paymentIds: string[],
  costSupportToTrashIds: string[] = [],
  discardHandIds: string[] = [],
  trashBattleCookieIds: string[] = [],
  trashToDeckBottomIds: string[] = [],
  trashToDeckIds: string[] = [],
  shuffle: Shuffle = defaultShuffle,
  hpToTrashTargetIds: string[] = [],
  supportToHandIds: string[] = [],
  battleToHandIds: string[] = [],
  trashCookieToBreakAreaIds: string[] = [],
  handToBreakAreaIds: string[] = [],
  costTargetIds: string[] = [],
  activationRestrictionDiscardIds: string[] = [],
  positionCostTargetIds: string[] = [],
): GameState => {
  if (
    !canActivateCookieSkill(state, playerId, sourceInstanceId, trigger)
  ) {
    throw new GameRuleError(`目前無法發動這個餅乾技能。${getCookieSkillUnavailableReason(state, playerId, sourceInstanceId, trigger) ?? ''}`)
  }

  const player = state.players[playerId]
  const source = findSkillSource(player, sourceInstanceId)

  if (!source?.card.skill) {
    throw new GameRuleError('找不到要發動的餅乾技能。')
  }

  const activationRequirement = trigger === 'activate'
    ? getCookieActivateDiscardRequirement(state, playerId, sourceInstanceId)
    : undefined
  const uniqueActivationRestrictionDiscardIds = [...new Set(activationRestrictionDiscardIds)]
  if (uniqueActivationRestrictionDiscardIds.length !== activationRestrictionDiscardIds.length) {
    throw new GameRuleError('不能重複選擇同一張手牌作為 Activate 額外代價。')
  }
  if (activationRequirement) {
    if (uniqueActivationRestrictionDiscardIds.length !== activationRequirement.count) {
      throw new GameRuleError(
        `發動這張餅乾的 Activate 前必須棄置 ${activationRequirement.count} 張手牌。`,
      )
    }
    if (uniqueActivationRestrictionDiscardIds.some((id) => !player.hand.some((card) => card.instanceId === id))) {
      throw new GameRuleError('Activate 額外代價只能選擇自己的手牌。')
    }
  } else if (uniqueActivationRestrictionDiscardIds.length > 0) {
    throw new GameRuleError('這張餅乾目前沒有 Activate 額外棄牌代價。')
  }

  const cost = getCookieSkillCost(source.card.skill, trigger)
  // Validate all status-cost targets before constructing the paid state.
  const positionPaidPlayer = payBattleCookiePositionCost(player, cost, positionCostTargetIds, sourceInstanceId)
  const firstEffect = getCookieSkillEffects(source.card.skill, trigger)[0]
  if (firstEffect?.kind === 'damage' && firstEffect.selectionAsCost) {
    selectEffectTargets(state, { sourcePlayerId: playerId, sourceInstanceId }, firstEffect.target, costTargetIds)
  }
  validatePayment(cost, player.supportArea, paymentIds)

  // All cost choices refer to the pre-payment zones, never cards produced by another cost.
  payTrashCookieToBreakAreaCost(player, cost, trashCookieToBreakAreaIds)
  payHandToBreakAreaCost(player, cost, handToBreakAreaIds, sourceInstanceId)
  const breakCostIds = [...trashCookieToBreakAreaIds, ...handToBreakAreaIds]
  const otherCostIds = [
    ...discardHandIds,
    ...uniqueActivationRestrictionDiscardIds,
    ...trashToDeckIds,
    ...trashToDeckBottomIds,
  ]
  if (new Set(breakCostIds).size !== breakCostIds.length || breakCostIds.some((id) => otherCostIds.includes(id))) {
    throw new GameRuleError('同一張卡不能同時支付兩種費用。')
  }

  const uniqueDiscardHandIds = [...new Set(discardHandIds)]
  if (uniqueDiscardHandIds.length !== discardHandIds.length) {
    throw new GameRuleError('不能重複選擇同一張手牌作為代價。')
  }
  if (uniqueDiscardHandIds.some((id) => uniqueActivationRestrictionDiscardIds.includes(id))) {
    throw new GameRuleError('技能代價與 Activate 額外代價不能選擇同一張手牌。')
  }

  const uniqueCostSupportToTrashIds = [...new Set(costSupportToTrashIds)]
  const uniqueCostSupportToHandIds = [...new Set(supportToHandIds)]
  if (cost.supportToHand && uniqueCostSupportToHandIds.length !== supportToHandIds.length) {
    throw new GameRuleError('不能重複選擇同一張支援卡作為回手代價。')
  }

  if (cost.supportToTrash) {
    if (uniqueCostSupportToTrashIds.length !== costSupportToTrashIds.length) {
      throw new GameRuleError('不能重複選擇同一張支援卡作為棄牌代價。')
    }
    if (uniqueCostSupportToTrashIds.length !== cost.supportToTrash) {
      throw new GameRuleError(
        `必須選擇 ${cost.supportToTrash} 張支援卡作為技能代價。`,
      )
    }

    const trashed = player.supportArea.filter((support) =>
      uniqueCostSupportToTrashIds.includes(support.card.instanceId),
    )

    if (trashed.length !== cost.supportToTrash) {
      throw new GameRuleError('只能選擇自己的支援區卡牌作為代價。')
    }
    if (
      cost.supportToTrashKeyword !== undefined &&
      trashed.some(
        (support) =>
          !support.card.keywords?.includes(cost.supportToTrashKeyword!),
      )
    ) {
      throw new GameRuleError('支援區代價卡不符合指定關鍵字。')
    }
  } else if (uniqueCostSupportToTrashIds.length > 0) {
    throw new GameRuleError('此技能不需要支付支援區卡牌代價。')
  }

  if (cost.supportToHand) {
    if (uniqueCostSupportToHandIds.length !== cost.supportToHand) {
      throw new GameRuleError(
        `必須選擇 ${cost.supportToHand} 張支援卡返回手牌。`,
      )
    }
    const returned = player.supportArea.filter((support) =>
      uniqueCostSupportToHandIds.includes(support.card.instanceId),
    )
    if (returned.length !== cost.supportToHand) {
      throw new GameRuleError('只能選擇自己的支援區卡牌返回手牌。')
    }
    if (cost.supportToHandType || cost.supportToHandColor || cost.supportToHandKeyword) {
      const invalidSupport = returned.find(
        (support) => !isSupportToHandCostCandidate(cost, support),
      )
      if (invalidSupport) {
        throw new GameRuleError(
          cost.supportToHandKeyword
            ? `支援區回手費用必須選擇 ${cost.supportToHandKeyword} 卡牌。`
            : cost.supportToHandColor
            ? `支援區回手費用必須選擇 ${cost.supportToHandColor} 能量顏色的卡牌。`
            : `支援區回手費用必須選擇 ${cost.supportToHandType}。`,
        )
      }
    }
  } else if (uniqueCostSupportToHandIds.length > 0) {
    throw new GameRuleError('此技能不需要支付支援區回手代價。')
  }

  if (cost.discardAllHand || cost.discardHandAtLeast) {
    const discardHandCandidates = cost.discardAllHand
      ? getDiscardAllHandCostCandidates(cost, player.hand, sourceInstanceId)
      : getDiscardHandCostCandidates(cost, player.hand, sourceInstanceId)
    const discardCandidateIds = new Set(
      discardHandCandidates.map((card) => card.instanceId),
    )
    if (cost.discardAllHand) {
      if (
        player.hand.length === 0 ||
        uniqueDiscardHandIds.length !== player.hand.length
      ) {
        throw new GameRuleError('必須棄掉整手牌。')
      }
    } else if (
      uniqueDiscardHandIds.length < (cost.discardHand ?? 0)
    ) {
      throw new GameRuleError(
        `至少須棄掉 ${cost.discardHand ?? 0} 張手牌。`,
      )
    }
    if (uniqueDiscardHandIds.some((id) => !discardCandidateIds.has(id))) {
      throw new GameRuleError('手牌不符合棄牌代價條件。')
    }
  } else if ((cost.discardHand ?? 0) > 0) {
    if (uniqueDiscardHandIds.length !== (cost.discardHand ?? 0)) {
      throw new GameRuleError(
        `必須棄置 ${cost.discardHand ?? 0} 張手牌作為技能代價。`,
      )
    }
    const discardCandidateIds = new Set(
      getDiscardHandCostCandidates(cost, player.hand, sourceInstanceId).map(
        (card) => card.instanceId,
      ),
    )
    if (uniqueDiscardHandIds.some((id) => !discardCandidateIds.has(id))) {
      throw new GameRuleError('只能選擇自己的手牌作為代價。')
    }
  } else if (uniqueDiscardHandIds.length > 0) {
    throw new GameRuleError('此技能不需要棄手牌代價。')
  }

  const uniqueTrashToDeckBottomIds = [...new Set(trashToDeckBottomIds)]
  if (uniqueTrashToDeckBottomIds.length !== trashToDeckBottomIds.length) {
    throw new GameRuleError('不能重複選擇同一張棄牌區卡牌作為代價。')
  }
  if (cost.trashToDeckBottom) {
    if (uniqueTrashToDeckBottomIds.length !== cost.trashToDeckBottom.count) {
      throw new GameRuleError(
        `必須選擇 ${cost.trashToDeckBottom.count} 張棄牌區卡牌放到牌庫底作為代價。`,
      )
    }
    const candidateIds = new Set(
      getTrashToDeckBottomCostCandidates(cost, player.discardPile).map(
        (card) => card.instanceId,
      ),
    )
    if (uniqueTrashToDeckBottomIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的棄牌區代價不合法。')
    }
  } else if (uniqueTrashToDeckBottomIds.length > 0) {
    throw new GameRuleError('此技能不需要支付棄牌區代價。')
  }

  const uniqueTrashToDeckIds = [...new Set(trashToDeckIds)]
  if (uniqueTrashToDeckIds.length !== trashToDeckIds.length) {
    throw new GameRuleError('不能重複選擇同一張棄牌區卡牌作為代價。')
  }
  if (cost.trashToDeck) {
    if (uniqueTrashToDeckIds.length !== cost.trashToDeck.count) {
      throw new GameRuleError(
        `必須選擇 ${cost.trashToDeck.count} 張棄牌區卡牌作為代價。`,
      )
    }
    const candidateIds = new Set(
      getTrashToDeckCostCandidates(cost, player.discardPile).map(
        (card) => card.instanceId,
      ),
    )
    if (uniqueTrashToDeckIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('選擇的棄牌區卡牌不符合洗回牌庫代價條件。')
    }
  } else if (uniqueTrashToDeckIds.length > 0) {
    throw new GameRuleError('此技能不需要支付洗回牌庫的棄牌區代價。')
  }

  const hpToTrashPayment = payHpToTrashCost(
    player,
    cost,
    hpToTrashTargetIds,
    sourceInstanceId,
  )
  const departureTrashBattleCookies =
    cost.trashBattleCookie &&
    !cost.trashBattleCookie.faint &&
    !cost.trashBattleCookie.toBreakArea
      ? validateBattleCookieCostSelection(
          hpToTrashPayment.player,
          cost,
          trashBattleCookieIds,
          sourceInstanceId,
        ).map(cookie => cookie.card)
      : []
  const faintCostCookies = cost.trashBattleCookie?.faint
    ? validateBattleCookieCostSelection(
        hpToTrashPayment.player,
        cost,
        trashBattleCookieIds,
        sourceInstanceId,
      )
    : []
  const trashBattlePayment = payTrashBattleCookieCost(
    hpToTrashPayment.player,
    cost.trashBattleCookie?.faint
      ? { ...cost, trashBattleCookie: undefined }
      : cost,
    cost.trashBattleCookie?.faint ? [] : trashBattleCookieIds,
    sourceInstanceId,
  )
  const uniqueTrashBattleCookieIds = cost.trashBattleCookie?.sourceOnly
    ? [sourceInstanceId]
    : [...new Set(trashBattleCookieIds)]
  const battleToHandPayment = payBattleCookieToHandCost(
    trashBattlePayment.player,
    cost,
    battleToHandIds,
    sourceInstanceId,
  )
  const uniqueBattleToHandIds = cost.battleCookieToHand?.sourceOnly
    ? [sourceInstanceId]
    : [...new Set(battleToHandIds)]
  const returnedBattleCards = battleToHandPayment.returnedCards

  let selfToBreakDepartedCount = 0
  let playerAfterCosts = payHandToBreakAreaCost(
    payTrashCookieToBreakAreaCost(battleToHandPayment.player, cost, trashCookieToBreakAreaIds),
    cost, handToBreakAreaIds, sourceInstanceId,
  )
  if (cost.selfToBreakArea) {
    const stillInBattle = playerAfterCosts.battleArea.find(
      (cookie) => cookie.card.instanceId === sourceInstanceId,
    )
    if (stillInBattle) {
      playerAfterCosts = {
        ...playerAfterCosts,
        battleArea: playerAfterCosts.battleArea.filter(
          (cookie) => cookie.card.instanceId !== sourceInstanceId,
        ),
        breakArea: [...playerAfterCosts.breakArea, stillInBattle.card],
        discardPile: [
          ...playerAfterCosts.discardPile,
          ...getNonFaintAttachmentTrash(stillInBattle),
        ],
      }
      selfToBreakDepartedCount = 1
    }
  }

  let selfToDeckBottomDepartedCount = 0
  if (cost.selfToDeckBottom) {
    const stillInBattle = playerAfterCosts.battleArea.find(
      (cookie) => cookie.card.instanceId === sourceInstanceId,
    )
    if (stillInBattle) {
      if (!canReturnToMainDeckAsCost(stillInBattle.card)) {
        throw new GameRuleError('EXTRA 餅乾不能作為回主牌庫的代價。')
      }
      playerAfterCosts = {
        ...playerAfterCosts,
        battleArea: playerAfterCosts.battleArea.filter(
          (cookie) => cookie.card.instanceId !== sourceInstanceId,
        ),
        deck: [...playerAfterCosts.deck, stillInBattle.card],
        discardPile: [
          ...playerAfterCosts.discardPile,
          ...getNonFaintAttachmentTrash(stillInBattle),
        ],
      }
      selfToDeckBottomDepartedCount = 1
    }
  }

  let selfToTrashDepartedCount = 0
  const handDiscardBeforeSelfTrash = cost.selfToTrash && (cost.discardHand ?? 0) > 0
    ? player.hand.filter(card => uniqueDiscardHandIds.includes(card.instanceId))
    : []
  if (cost.selfToTrash) {
    const stillInBattle = playerAfterCosts.battleArea.find(
      (cookie) => cookie.card.instanceId === sourceInstanceId,
    )
    if (stillInBattle) {
      playerAfterCosts = paySelfToTrashCost({ ...playerAfterCosts,
        discardPile: [...playerAfterCosts.discardPile, ...handDiscardBeforeSelfTrash],
      }, sourceInstanceId)
      selfToTrashDepartedCount = 1
    }
  }

  const paymentSet = new Set(paymentIds)
  const costSupportSet = new Set(uniqueCostSupportToTrashIds)
  const supportToHandSet = new Set(uniqueCostSupportToHandIds)
  const trashBattleSet = new Set(uniqueTrashBattleCookieIds)
  const battleToHandSet = new Set(uniqueBattleToHandIds)

  if (
    paymentIds.some(
      (id) =>
        costSupportSet.has(id) ||
        supportToHandSet.has(id) ||
        trashBattleSet.has(id) ||
        battleToHandSet.has(id),
    ) ||
    uniqueCostSupportToTrashIds.some((id) => paymentSet.has(id)) ||
    uniqueCostSupportToHandIds.some(
      (id) => paymentSet.has(id) || costSupportSet.has(id),
    ) ||
    uniqueTrashBattleCookieIds.some(
      (id) =>
        paymentSet.has(id) ||
        costSupportSet.has(id) ||
        supportToHandSet.has(id),
    ) ||
    uniqueBattleToHandIds.some(
      (id) =>
        paymentSet.has(id) ||
        costSupportSet.has(id) ||
        supportToHandSet.has(id) ||
        trashBattleSet.has(id),
    )
  ) {
    throw new GameRuleError('同一張卡不能同時支付兩種費用。')
  }

  const trashedCards = player.supportArea.filter((support) =>
    costSupportSet.has(support.card.instanceId),
  )
  const returnedSupportCards = player.supportArea.filter((support) =>
    supportToHandSet.has(support.card.instanceId),
  )

  // uniqueTrashToDeckBottomIds 的順序就是玩家決定的牌庫底順序。
  const trashToDeckBottomSet = new Set(uniqueTrashToDeckBottomIds)
  const trashToDeckBottomCards = uniqueTrashToDeckBottomIds.flatMap((id) => {
    const card = playerAfterCosts.discardPile.find(
      (candidate) => candidate.instanceId === id,
    )
    return card ? [card] : []
  })
  const trashToDeckSet = new Set(uniqueTrashToDeckIds)
  const trashToDeckCards = uniqueTrashToDeckIds.flatMap((id) => {
    const card = playerAfterCosts.discardPile.find(
      (candidate) => candidate.instanceId === id,
    )
    return card ? [card] : []
  })

  const allDiscardedHandIds = [
    ...uniqueDiscardHandIds,
    ...uniqueActivationRestrictionDiscardIds,
  ]
  const discardedCards = player.hand.filter((card) =>
    allDiscardedHandIds.includes(card.instanceId),
  )

  const onPlayReady = suspendAbilityForOnPlay(state, playerId, sourceInstanceId, trigger)
  const activatedState: GameState = {
    ...onPlayReady,
    ...(activationRequirement
      ? {
          cookieActivateDiscardRequirements: {
            ...(state.cookieActivateDiscardRequirements ?? {}),
            [playerId]: (state.cookieActivateDiscardRequirements?.[playerId] ?? [])
              .filter((requirement) => requirement.cookieInstanceId !== sourceInstanceId),
          },
        }
      : {}),
    costRecord: {
      ...state.costRecord,
      ...hpToTrashPayment.costRecord,
      trashToBreakPayment: cost.trashCookieToBreakArea ? {
        playerId, sourceInstanceId, turnNumber: state.turnNumber,
        cards: player.discardPile.filter((card): card is CookieCard =>
          card.type === 'cookie' && trashCookieToBreakAreaIds.includes(card.instanceId))
          .map((card) => ({ instanceId: card.instanceId, level: card.level })),
      } : undefined,
    },
    pendingOnPlay: trigger === 'on-play' ? null : state.pendingOnPlay,
    pendingAbilityEffect: trigger === 'passive' ? undefined : onPlayReady.pendingAbilityEffect,
    players: {
      ...state.players,
      [playerId]: {
        ...playerAfterCosts,
        battleArea: playerAfterCosts.battleArea
          .map((cookie) =>
            cookie.card.instanceId === sourceInstanceId &&
            trigger !== 'on-play' &&
            source.card.skill?.restSource
              ? { ...cookie, rested: true }
              : cookie,
          ),
        supportArea: playerAfterCosts.supportArea
          .filter(
            (support) =>
              !costSupportSet.has(support.card.instanceId) &&
              !supportToHandSet.has(support.card.instanceId),
          )
          .map((support) =>
            paymentSet.has(support.card.instanceId)
              ? { ...support, rested: true }
              : support,
        ),
        hand: [
          ...player.hand.filter(
            (card) => !allDiscardedHandIds.includes(card.instanceId) && !handToBreakAreaIds.includes(card.instanceId),
          ),
          ...returnedSupportCards.map((support) => support.card),
          ...returnedBattleCards,
        ],
        deck: cost.trashToDeck
          ? shuffle([...playerAfterCosts.deck, ...trashToDeckCards])
          : [...playerAfterCosts.deck, ...trashToDeckBottomCards],
        discardPile: [
          ...playerAfterCosts.discardPile.filter(
            (card) =>
              !trashToDeckBottomSet.has(card.instanceId) &&
              !trashToDeckSet.has(card.instanceId),
          ),
          ...trashedCards.map((support) => support.card),
          ...discardedCards.filter(card => !handDiscardBeforeSelfTrash.some(paid => paid.instanceId === card.instanceId)),
        ],
      },
    },
    skillUsesThisTurn: trigger === 'passive'
      ? [...state.skillUsesThisTurn, sourceInstanceId]
      : source.card.skill.oncePerTurn
      ? [...state.skillUsesThisTurn, getSkillUseKey(source)]
      : state.skillUsesThisTurn,
    skillUsesThisGame: source.card.skill.oncePerGame
      ? [
          ...(state.skillUsesThisGame ?? []),
          getOncePerGameKey(playerId, source.card.id),
        ]
      : state.skillUsesThisGame,
  }

  const totalDepartedCount =
    trashBattlePayment.departedCount +
    selfToBreakDepartedCount +
    selfToDeckBottomDepartedCount +
    selfToTrashDepartedCount

  const positionedState = { ...activatedState, players: { ...activatedState.players,
    [playerId]: { ...activatedState.players[playerId], battleArea: activatedState.players[playerId].battleArea.map(cookie => {
      const paidCookie = positionPaidPlayer.battleArea.find(entry => entry.card.instanceId === cookie.card.instanceId)
      return positionCostTargetIds.includes(cookie.card.instanceId) && paidCookie ? { ...cookie, rested: paidCookie.rested } : cookie
    }) },
  } }
  let paidState = totalDepartedCount > 0
    ? recordCookieDepartures(
        clearDepartedCookieModifiers(positionedState),
        playerId,
        totalDepartedCount,
      )
    : positionedState
  paidState = recordArenaBreakEntries(state, paidState)
  if (selfToDeckBottomDepartedCount > 0) {
    paidState = recordArenaCookieDeckBottomEntries(paidState, playerId, [source])
  }
  if (selfToDeckBottomDepartedCount > 0 || selfToTrashDepartedCount > 0) {
    paidState = {
      ...paidState,
      cookiesPlacedFromBattleToDeckThisTurn: selfToDeckBottomDepartedCount > 0
        ? {
            ...(paidState.cookiesPlacedFromBattleToDeckThisTurn ?? {}),
            [playerId]: true,
          }
      : paidState.cookiesPlacedFromBattleToDeckThisTurn,
    }
  }
  if (cost.selfToFaint) {
    paidState = executeCardEffect(
      paidState,
      { sourcePlayerId: playerId, sourceInstanceId },
      {
        kind: 'make-faint',
        target: {
          side: 'self',
          min: 1,
          max: 1,
          sourceOnly: true,
        },
      },
      [sourceInstanceId],
    )
  }
  // 支援區代價也是本回合「支援卡進入棄牌區」的正式事件。除了累計
  // BS9-050 這類條件外，還要讓既有的支援區減少觸發技能沿用同一入口。
  if (trashedCards.length > 0) {
    paidState = markSupportAreaDecreased(paidState, playerId, {
      triggerSkill: true,
      trashedCount: trashedCards.length,
    })
  }
  if (faintCostCookies.length > 0) {
    paidState = executeCardEffect(
      paidState,
      { sourcePlayerId: playerId, sourceInstanceId },
      {
        kind: 'make-faint',
        target: {
          side: 'self',
          min: faintCostCookies.length,
          max: faintCostCookies.length,
        },
      },
      faintCostCookies.map((cookie) => cookie.card.instanceId),
    )
  }
  if (hpToTrashPayment.faintedCookieCards?.length) {
    paidState = resolveDamageOutcome(
      paidState,
      playerId,
      hpToTrashPayment.faintedCookieCards.length,
      hpToTrashPayment.faintedCookieCards,
    )
  }

  const deckToTrashCost = cost.deckToTrash
  if (deckToTrashCost && deckToTrashCost.amount > 0) {
    paidState = executeDeckToTrash(
      paidState,
      { sourcePlayerId: playerId, sourceInstanceId },
      { kind: 'deck-to-trash', amount: deckToTrashCost.amount, side: 'self' },
    )
  }
  paidState = resolveDepartureSkillTriggers(
    paidState,
    playerId,
    departureTrashBattleCookies,
  )
  return resolveBreakLevelVictory(collectBreakEntryCostEffects(state, paidState, {
    sourcePlayerId: playerId, sourceInstanceId,
  }, cost, { trashBattleCookieIds, trashCookieToBreakAreaIds, handToBreakAreaIds }))
}

export const skipCookieOnPlay = (
  state: GameState,
  playerId: PlayerId,
  sourceInstanceId: string,
): GameState => {
  if (
    state.pendingOnPlay?.playerId !== playerId ||
    state.pendingOnPlay.sourceInstanceId !== sourceInstanceId
  ) {
    throw new GameRuleError('目前沒有可略過的登場效果。')
  }

  return continuePendingReplacements({
    ...state,
    pendingOnPlay: null,
  })
}
