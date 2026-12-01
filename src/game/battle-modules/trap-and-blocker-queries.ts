import { GameRuleError } from '../errors'
import { getBattleCookiePositionCostCandidates } from '../battle-position-cost'
import {
  executeCardEffect,
  getEffectTargetCandidates,
  getEffectTargetCandidatesForEffect,
  getTargetPlayerId,
  isEffectConditionMet,
  isEffectTargeted,
  selectEffectTargets,
} from '../effects'
import { selectEnergyPayment } from '../energy'
import {
  getCookieEffectiveHp,
  getCookieEffectiveLevel,
  getOpponentId,
} from '../helpers'
import {
  canPayTrashBattleCookieCost,
  canPayTrashCookieToBreakAreaCost,
  getDiscardHandCostCandidates,
} from '../skills'
import type {
  AbilityCost,
  CardEffect,
  CookieInBattle,
  EffectContext,
  EffectTargetSelector,
  GameCard,
  GameState,
  PendingBattle,
  PlayerId,
  PlayerState,
  TrapAbility,
} from '../types'
import { getBreakAreaLevel } from '../victory'

export const requirePendingBattle = (state: GameState): PendingBattle => {
  if (!state.pendingBattle) {
    throw new GameRuleError('目前沒有進行中的戰鬥。')
  }
  return state.pendingBattle
}

export const isTrapConditionMet = (
  state: GameState,
  playerId: PlayerId,
  trap: TrapAbility,
): boolean => {
  const battle = requirePendingBattle(state)

  if (trap.effects.some(effect => effect.kind === 'reveal-bottom-deck' && effect.requireCard) &&
    state.players[playerId].deck.length === 0) return false

  const condition = trap.condition
  if (!condition) return true

  if (condition.kind === 'break-level-at-least') {
    return getBreakAreaLevel(state, playerId) >= condition.level
  }

  if (condition.kind === 'break-area-card-count-at-least') {
    return state.players[playerId].breakArea.filter(card =>
      (condition.color === undefined || card.energyColor === condition.color) &&
      (condition.keyword === undefined || card.keywords?.includes(condition.keyword)),
    ).length >= condition.count
  }

  if (condition.kind === 'attacker-attack-more-than') {
    return battle.declaredDamage > condition.amount
  }

  if (condition.kind === 'self-cookie-hp-equals') {
    return state.players[playerId].battleArea.some(
      (cookie) => cookie.hpCards.length === condition.amount,
    )
  }

  if (condition.kind === 'opponent-trash-count-at-least') {
    // 名稱雖是「opponent」，但陷阱語意檢查的是 playerId（陷阱擁有者／防守方）
    // 自己的棄牌區，對應官方文字「if there are N cards or more in your
    // trash」的「your」。見 types.ts TrapCondition 上方註解；不要改成
    // getOpponentId(playerId)，那會破壞 BS2-080 等既有卡牌。
    return state.players[playerId].discardPile.length >= condition.count
  }

  if (condition.kind === 'attacker-trash-count-at-least') {
    const attackerPlayerId = battle.attackerPlayerId
    return state.players[attackerPlayerId].discardPile.length >= condition.count
  }

  if (condition.kind === 'trash-count-at-least') {
    return state.players[playerId].discardPile.length >= condition.count
  }

  if (condition.kind === 'friendly-color-fainted-this-battle') {
    return true
  }

  if (condition.kind === 'friendly-cookie-fainted-this-battle') {
    return true
  }

  if (condition.kind === 'battle-area-has-cookie-with-level') {
    // 陷阱擁有者自己的戰鬥區（官方文字的「your battle area」）。
    return state.players[playerId].battleArea.some(
      (cookie) => getCookieEffectiveLevel(cookie) === condition.level,
    )
  }

  if (condition.kind === 'battle-area-has-level-or-special-play-cookie') {
    return state.players[playerId].battleArea.some(
      (cookie) =>
        getCookieEffectiveLevel(cookie) >= 5 ||
        cookie.card.skill?.specialPlayCost !== undefined,
    )
  }

  if (condition.kind === 'battle-area-has-cookie-with-level-and-remaining-hp') {
    return state.players[playerId].battleArea.some(
      (cookie) =>
        getCookieEffectiveLevel(cookie) >= condition.minLevel &&
        (condition.maxLevel === undefined || getCookieEffectiveLevel(cookie) <= condition.maxLevel) &&
        getCookieEffectiveHp(cookie) === condition.remainingHp,
    )
  }

  if (condition.kind === 'battle-area-has-keyword') {
    return state.players[playerId].battleArea.some((cookie) =>
      cookie.card.keywords?.includes(condition.keyword),
    )
  }

  if (condition.kind === 'support-count-less-than-opponent') {
    return (
      state.players[playerId].supportArea.length + condition.difference <=
      state.players[getOpponentId(playerId)].supportArea.length
    )
  }

  if (condition.kind === 'opponent-support-count-at-least') {
    return state.players[getOpponentId(playerId)].supportArea.length >= condition.count
  }

  return true
}

export const hasRequiredTrapTargets = (
  state: GameState,
  playerId: PlayerId,
  card: GameCard,
): boolean => {
  const context = {
    sourcePlayerId: playerId,
    sourceInstanceId: card.instanceId,
  }

  return card.trap!.effects.every((effect) => {
    if (effect.kind === 'trash-to-battle') {
      const available = state.players[playerId].discardPile.filter(
        (discarded) =>
          discarded.type === 'cookie' &&
          (effect.energyColor === undefined ||
            discarded.energyColor === effect.energyColor) &&
          (effect.exactLevel === undefined || discarded.level === effect.exactLevel) &&
          (effect.maxLevel === undefined || discarded.level <= effect.maxLevel) &&
          (effect.maxHp === undefined || discarded.hp <= effect.maxHp),
      ).length
      return effect.optional || available >= effect.amount
    }

    const isTargetedGainHp =
      effect.kind === 'gain-hp' && Boolean(effect.target) && !effect.target?.sourceOnly
    if ((!isEffectTargeted(effect) && !isTargetedGainHp) || !effect.target) {
      return true
    }

    // An optional printed Blocker buff can resolve with zero selections even
    // when none of the defender's current Cookies has Blocker.
    if (effect.kind === 'modify-attack' && effect.target.blockerOnly && effect.target.min === 0) {
      return true
    }

    // Movement effects have additional legality constraints (for example a
    // return-to-deck-bottom effect cannot empty a battle area).  Use the
    // effect-aware candidate helper here so the trap candidate list cannot
    // advertise BS2-050 when its remaining-HP target is not movable.
    const battleCandidateCount =
      effect.kind === 'return-to-hand' || effect.kind === 'return-to-deck-bottom'
        ? getEffectTargetCandidatesForEffect(state, context, effect).length
        : getEffectTargetCandidates(state, context, effect.target).length
    const stageCandidateCount =
      effect.kind === 'field-to-trash' &&
      effect.allowStage &&
      state.players[getTargetPlayerId(context, effect.target)].stage !== null
        ? 1
        : 0

    // A trap with an optional target still needs at least one legal movement
    // target to be offered. Once the trap is played, min=0 continues to let
    // the player skip target selection; this gate only prevents a trap whose
    // effect cannot do anything from appearing in the trap window.
    return (
      battleCandidateCount + stageCandidateCount > 0 &&
      battleCandidateCount + stageCandidateCount >= effect.target.min
    )
  })
}

export type TrapUnavailableReason =
  | 'not-trap-stage'
  | 'traps-disabled'
  | 'condition-not-met'
  | 'no-legal-targets'
  | 'not-enough-support-to-trash'
  | 'not-enough-hand-to-discard'
  | 'cannot-pay-energy'
  | 'cannot-trash-battle-cookie'
  | 'unknown'

export interface UnavailableTrap {
  instanceId: string
  cardId: string
  reason: TrapUnavailableReason
}

/**
 * 逐一說明手上的陷阱卡為什麼進不了 `getTrapCandidates`。
 *
 * 檢查順序必須與 `getTrapCandidates` 的 filter 完全一致，回報的才會是「真正
 * 第一個擋下它的那道關卡」。若所有已知關卡都通過卻仍不在候選名單，回報
 * `unknown`——那才代表引擎真的有問題，值得示警。
 *
 * 存在的理由：被攻擊時支援卡多半還是橫置的（支援區要到自己回合的活躍階段
 * 才會重置），所以「手上有陷阱但付不出代價」是再正常不過的日常狀況，不該
 * 每次都對主控台大喊。
 */
export const explainUnavailableTraps = (
  state: GameState,
  playerId: PlayerId,
): UnavailableTrap[] => {
  const player = state.players[playerId]
  const available = new Set(
    getTrapCandidates(state, playerId).map((card) => card.instanceId),
  )
  const battle = state.pendingBattle
  const inTrapStage =
    battle?.stage === 'trap' &&
    !battle.trapUsed &&
    battle.defenderPlayerId === playerId

  return player.hand
    .filter((card) => card.type === 'trap' && Boolean(card.trap))
    .filter((card) => !available.has(card.instanceId))
    .map((card) => {
      const trap = card.trap!
      const reason: TrapUnavailableReason = !inTrapStage
        ? 'not-trap-stage'
        : battle?.trapsDisabled
          ? 'traps-disabled'
        : !isTrapConditionMet(state, playerId, trap)
          ? 'condition-not-met'
          : !hasRequiredTrapTargets(state, playerId, card)
            ? 'no-legal-targets'
            : player.supportArea.length <
                trap.effects.reduce(
                  (total, effect) =>
                    effect.kind === 'support-to-trash'
                      ? total + effect.amount
                      : total,
                  0,
                )
              ? 'not-enough-support-to-trash'
              : player.hand.filter(
                    (handCard) =>
                      handCard.instanceId !== card.instanceId &&
                      (!trap.cost.discardHandColor ||
                        handCard.energyColor === trap.cost.discardHandColor),
                  ).length < (trap.cost.discardHand ?? 0)
                ? 'not-enough-hand-to-discard'
                : getTrapCostOptions(trap, state, playerId).some((cost) =>
                    canPayTrapCost(state, playerId, cost, card.instanceId),
                  )
                  ? 'unknown'
                  : selectEnergyPayment(
                        trap.cost.energy ?? trap.cost,
                        player.supportArea,
                      ) === null
                    ? 'cannot-pay-energy'
                    : !canPayTrashBattleCookieCost(trap.cost, player.battleArea)
                      ? 'cannot-trash-battle-cookie'
                      : 'unknown'
      return { instanceId: card.instanceId, cardId: card.id, reason }
    })
}

export const getTrapCandidates = (
  state: GameState,
  playerId: PlayerId,
): GameCard[] => {
  const battle = state.pendingBattle
  if (
    !battle ||
    battle.stage !== 'trap' ||
    battle.trapUsed ||
    battle.trapsDisabled ||
    battle.defenderPlayerId !== playerId
  ) {
    return []
  }

  const player = state.players[playerId]
  return player.hand.filter(
    (card) =>
      card.type === 'trap' &&
      Boolean(card.trap) &&
      isTrapConditionMet(state, playerId, card.trap!) &&
      hasRequiredTrapTargets(state, playerId, card) &&
      player.supportArea.length >=
        card.trap!.effects.reduce(
          (total, effect) =>
            effect.kind === 'support-to-trash' ? total + effect.amount : total,
          0,
        ) &&
      player.hand.filter(
        (handCard) =>
          handCard.instanceId !== card.instanceId &&
          (!card.trap!.cost.discardHandColor ||
            handCard.energyColor === card.trap!.cost.discardHandColor),
      ).length >= (card.trap!.cost.discardHand ?? 0) &&
      getTrapCostOptions(card.trap!, state, playerId).some((cost) =>
        canPayTrapCost(state, playerId, cost, card.instanceId),
      ),
  )
}

export const isBlockDisabled = (
  state: GameState,
  playerId: PlayerId,
): boolean => state.blockDisabledUntilTurn?.[playerId] === state.turnNumber ||
  state.pendingBattle?.blockerPrevention?.playerId === playerId

export const getBlockerCandidates = (
  state: GameState,
  playerId: PlayerId,
): CookieInBattle[] => {
  const battle = state.pendingBattle
  if (
    !battle ||
    battle.stage !== 'trap' ||
    battle.defenderPlayerId !== playerId ||
    isBlockDisabled(state, playerId)
  ) {
    return []
  }

  return state.players[playerId].battleArea.filter((cookie) => {
    const skill = cookie.card.skill
    if (!skill || skill.trigger !== 'block') return false
    if (skill.restSource && cookie.rested) return false
    if (cookie.card.instanceId === battle.targetInstanceId) return false
    if (!skill.effects.some((effect) => effect.kind === 'redirect-attack')) {
      return false
    }
    if (getDiscardHandCostCandidates(skill.cost, state.players[playerId].hand, cookie.card.instanceId).length < (skill.cost.discardHand ?? 0)) return false
    return (
      selectEnergyPayment(
        skill.cost.energy ?? skill.cost,
        state.players[playerId].supportArea,
      ) !== null
    )
  })
}

/**
 * 陷阱／攻擊後續效果的目標 ID 解析：AI 與部分 UI 呼叫端只會替整張卡（或整次
 * 攻擊後續）算出「一組」targetIds（例如取自第一個符合條件的子效果），但像
 * BS3-117 這種一張陷阱掛兩個子效果、且各自 target selector 不同（modify-attack
 * 沒有 remainingHp 限制、field-to-trash 要求 remainingHp<=2）時，直接把同一組
 * targetIds 套進後面每個子效果，遇到不滿足該子效果 selector 的目標就會被
 * selectEffectTargets 判定為不合法目標而拋錯，讓整個 playTrap 中止。
 * 這裡跟本來就存在、只用在 self-target 分支的 fallback 邏輯一致：先過濾出
 * 這個子效果自己候選裡有效的 ID，過濾完是空的再退而求其次選它自己的最佳候選。
 * validateTrapTargets（送出指令前的預先檢查）跟 playTrap 主迴圈（真正結算）
 * 都要用同一套邏輯，否則前者可能比後者更嚴格，在後者本來能靠 fallback
 * 正常結算的情況下就先擋下來拋錯。
 *
 * 非 self 目標刻意保留「明確送 0 個 ID」＝略過這個選填效果（例如 ST2-021
 * Pretzel Snare 的「最多選 1」允許不選），只有在呼叫端送了非空但對「這個
 * 子效果」而言不合法的 ID 時，才 fallback 選這個子效果自己候選裡的最佳
 * 選項。self 目標維持原本行為：沒有專屬 selfTargetIds 時一律自動代選，
 * 不受 requestedIds 是否為空影響（self 目標本來就不是玩家自由選擇的）。
 */
export const resolveTrapEffectTargetIds = (
  state: GameState,
  context: EffectContext,
  target: EffectTargetSelector | undefined,
  requestedIds: string[],
  selfTargetIds: string[] | undefined,
  explicitEffectTargets = false,
): string[] => {
  if (!target) return requestedIds

  // `effectTargets` is an explicit per-effect selection.  Unlike the legacy
  // shared targetIds path, an empty array deliberately skips an optional
  // effect and a non-empty array must contain only legal candidates.  Never
  // silently substitute another candidate: that would make a later effect
  // hit a Cookie the player did not select.
  if (explicitEffectTargets) {
    if (requestedIds.length === 0) return []
    const candidates = getEffectTargetCandidates(state, context, target)
    const candidateIds = new Set(candidates.map((c) => c.card.instanceId))
    if (requestedIds.some((id) => !candidateIds.has(id))) {
      throw new GameRuleError('Invalid battle action.')
    }
    return requestedIds
  }

  if (target.side === 'self') {
    if (selfTargetIds && selfTargetIds.length > 0) return selfTargetIds
    // An explicitly supplied empty selfTargetIds means the UI deliberately
    // skipped an optional self effect (for example BS6-020's "up to 1" HP
    // return). Older callers omit selfTargetIds and still use targetIds for
    // self-only traps such as BS1-051, so keep that compatibility path.
    if (selfTargetIds && target.min === 0) return []
  } else if (requestedIds.length === 0) {
    return requestedIds
  }
  const candidates = getEffectTargetCandidates(state, context, target)
  const candidateIds = new Set(candidates.map((c) => c.card.instanceId))
  const validIds = requestedIds.filter((id) => candidateIds.has(id))
  if (validIds.length > 0) return validIds
  return candidates.length > 0 ? [candidates[0].card.instanceId] : []
}

export const validateTrapTargets = (
  state: GameState,
  playerId: PlayerId,
  effects: CardEffect[],
  targetIds: string[],
  selfTargetIds?: string[],
  effectTargets?: string[][],
  supportTrashIds?: string[],
) => {
  const isTargetEffect = (effect: CardEffect) =>
      effect.kind === 'trash-to-hand' ||
      effect.kind === 'trash-to-support' ||
      effect.kind === 'support-to-trash' ||
      (effect.kind === 'support-to-hp' && effect.selectTarget) ||
      effect.kind === 'damage' ||
      (effect.kind === 'damage-all' && effect.sequential === true) ||
      effect.kind === 'damage-by-break-count' ||
      effect.kind === 'damage-by-break-level-difference' ||
      effect.kind === 'modify-attack' ||
      effect.kind === 'modify-damage-received' ||
      effect.kind === 'modify-attack-cost' ||
      effect.kind === 'modify-attack-by-break-count' ||
      effect.kind === 'prevent-knockout' ||
      effect.kind === 'field-to-trash' ||
      effect.kind === 'redirect-attack' ||
      effect.kind === 'return-to-hand' ||
      effect.kind === 'return-to-deck-bottom' ||
      effect.kind === 'transfer-hp' ||
      effect.kind === 'hp-to-hand' ||
      effect.kind === 'hp-to-trash' ||
      (effect.kind === 'gain-hp' && Boolean(effect.target) && !effect.target?.sourceOnly)

  if (effects.every((effect) => !isTargetEffect(effect))) {
    if (targetIds.length > 0 || effectTargets?.some((ids) => ids.length > 0)) {
      throw new GameRuleError('Invalid battle action.')
    }
    return
  }

  const context: EffectContext = {
    sourcePlayerId: playerId,
    sourceInstanceId: 'pending-trap',
  }
  for (const [effectIndex, effect] of effects.entries()) {
    if (!isTargetEffect(effect)) continue
    // Inactive conditional Then effects are skipped by playTrap as well.
    // Their selection validation must not attempt to execute them first.
    if (!isEffectConditionMet(state, context, effect)) continue
    if (effect.kind === 'damage-all' && effect.sequential) {
      const ids = effectTargets?.[effectIndex] ?? targetIds
      const candidates = getEffectTargetCandidatesForEffect(state, context, effect)
      if (new Set(ids).size !== ids.length || ids.length !== candidates.length ||
          ids.some(id => !candidates.some(cookie => cookie.card.instanceId === id))) {
        throw new GameRuleError('Select every legal damage target exactly once, in resolution order.')
      }
      continue
    }
    if (
      effect.kind === 'trash-to-hand' ||
      effect.kind === 'trash-to-support' ||
      effect.kind === 'support-to-trash' ||
      (effect.kind === 'support-to-hp' && effect.selectTarget)
    ) {
      const explicitIds = effectTargets?.[effectIndex]
      const firstSupportTrashIndex = effects.findIndex(
        (candidate) => candidate.kind === 'support-to-trash',
      )
      const fallbackIds = effect.kind === 'support-to-trash' &&
        effectIndex === firstSupportTrashIndex && supportTrashIds !== undefined
        ? supportTrashIds
        : targetIds
      if (explicitIds !== undefined || fallbackIds.length > 0) {
        executeCardEffect(state, context, effect, explicitIds ?? fallbackIds)
      }
      continue
    }
    const target = 'target' in effect ? effect.target : undefined
    if (!target) continue
    const explicitTargetIds = effectTargets?.[effectIndex]
    const requestedTargetIds = explicitTargetIds ?? targetIds
    const effectiveIds = resolveTrapEffectTargetIds(
      state,
      context,
      target,
      requestedTargetIds,
      selfTargetIds,
      explicitTargetIds !== undefined,
    )
    selectEffectTargets(state, context, target, effectiveIds)
    if (effect.kind === 'transfer-hp' && effect.receiverTarget) {
      const receiverIds = selfTargetIds ?? []
      if (receiverIds.length < (effect.receiverTarget.min ?? 0) ||
          receiverIds.length > effect.receiverTarget.max) {
        throw new GameRuleError('Invalid battle action.')
      }
      if (receiverIds.length > 0) {
        selectEffectTargets(state, context, effect.receiverTarget, receiverIds)
      }
    }
  }
}

export const moveSupportsToHand = (
  player: PlayerState,
  selectedIds: string[],
  amount: number,
): PlayerState => {
  const uniqueIds = [...new Set(selectedIds)]
  if (uniqueIds.length !== amount) {
    throw new GameRuleError(`必須選擇 ${amount} 張支援卡。`)
  }
  const selected = player.supportArea.filter((support) =>
    uniqueIds.includes(support.card.instanceId),
  )
  if (selected.length !== amount) {
    throw new GameRuleError('選擇的卡片不在支援區。')
  }
  return {
    ...player,
    supportArea: player.supportArea.filter(
      (support) => !uniqueIds.includes(support.card.instanceId),
    ),
    hand: [...player.hand, ...selected.map((support) => support.card)],
  }
}

export interface PlayTrapOptions {
  positionCostTargetIds?: string[]
  trapInstanceId: string
  /** 選取陷阱的第幾種支付方式；0 為卡面主支付。 */
  costOptionIndex?: number
  paymentIds: string[]
  targetIds: string[]
  /**
   * Optional per-effect target selections aligned with trap.effects indexes.
   * An omitted entry falls back to targetIds; an explicit [] skips that
   * optional target effect without falling back to another Cookie.
   */
  effectTargets?: string[][]
  supportTrashIds?: string[]
  supportToHandIds?: string[]
  handToSupportIds?: string[]
  discardHandIds?: string[]
  /** 放進自己休息區的手牌餅乾代價（BS3-046）。 */
  handToBreakIds?: string[]
  trashBattleCookieIds?: string[]
  trashCookieToBreakAreaIds?: string[]
  /**
   * trash-to-deck 效果的獨立目標欄位（例如 BS2-079 第二段「洗回牌庫」）。
   * trash-to-deck 與戰鬥區目標式效果（如 modify-attack）語意不同、選擇
   * 對象也不同，因此仍需要自己的欄位，才能與 targetIds/effectTargets
   * 並存而不互相覆蓋。
   */
  trashToDeckIds?: string[]
  /**
   * 自身目標效果的獨立目標欄位（例如 BS3-021 的「1 of your Cookies takes
   * 1 damage」）。與 targetIds（通常瞄準對手）的目標側不同，不能共用。
   */
  selfTargetIds?: string[]
}

export const getTrapCostOptions = (
  trap: TrapAbility,
  state?: GameState,
  playerId?: PlayerId,
): AbilityCost[] => {
  if (
    trap.conditionalCost &&
    state &&
    playerId &&
    isTrapConditionMet(state, playerId, {
      ...trap,
      condition: trap.conditionalCost.condition,
    })
  ) {
    return [trap.conditionalCost.cost]
  }
  return [trap.cost, ...(trap.alternativeCosts ?? [])]
}

export const canPayTrapCost = (
  state: GameState,
  playerId: PlayerId,
  cost: AbilityCost,
  trapInstanceId?: string,
): boolean => {
  const player = state.players[playerId]
  const handCandidates = getDiscardHandCostCandidates(
    cost,
    player.hand,
    trapInstanceId,
  )
  const handToBreakCost = cost.handToBreakArea
  const handToBreakCandidates = handToBreakCost
    ? player.hand.filter(
        (card) =>
          card.instanceId !== trapInstanceId &&
          card.type === 'cookie' &&
          (handToBreakCost.energyColor === undefined ||
            card.energyColor === handToBreakCost.energyColor),
      )
    : []
  return (
    selectEnergyPayment(cost.energy ?? cost, player.supportArea) !== null &&
    handCandidates.length >= (cost.discardHand ?? 0) &&
    handToBreakCandidates.length >= (handToBreakCost?.count ?? 0) &&
    canPayTrashBattleCookieCost(cost, player.battleArea) &&
    canPayTrashCookieToBreakAreaCost(cost, player.discardPile)
    && getBattleCookiePositionCostCandidates(cost, player.battleArea, trapInstanceId).length >= (cost.battleCookiePosition?.count ?? 0)
  )
}


export const getTrapTargetCandidates = (
  state: GameState,
  playerId: PlayerId,
  trapInstanceId: string,
) => {
  const card = state.players[playerId].hand.find(
    (candidate) => candidate.instanceId === trapInstanceId,
  )
  const targetEffects = card?.trap?.effects.filter(effect => isEffectConditionMet(state, {
    sourcePlayerId: playerId,
    sourceInstanceId: card.instanceId,
  }, effect)).filter(
    (effect) =>
      effect.kind === 'damage' ||
      effect.kind === 'damage-by-break-count' ||
      effect.kind === 'damage-by-break-level-difference' ||
      effect.kind === 'modify-attack' ||
      effect.kind === 'modify-attack-by-break-count' ||
      effect.kind === 'prevent-knockout' ||
      effect.kind === 'field-to-trash' ||
      effect.kind === 'redirect-attack' ||
      effect.kind === 'return-to-hand' ||
      effect.kind === 'return-to-deck-bottom' ||
       effect.kind === 'transfer-hp' ||
       effect.kind === 'hp-to-trash' ||
       (effect.kind === 'gain-hp' && Boolean(effect.target) && !effect.target?.sourceOnly),
  )
  // The guided trap UI has separate channels for opponent/either targets and
  // explicit self targets. Prefer the former when a trap targets both sides
  // (for example P-082), while retaining the first-target fallback for traps
  // that only target one of the defender's own Cookies.
  const targetEffect =
    targetEffects?.find(
      (effect) => 'target' in effect && effect.target?.side !== 'self',
    ) ?? targetEffects?.[0]
  const target =
    targetEffect && 'target' in targetEffect ? targetEffect.target : undefined
  return target
    ? getEffectTargetCandidates(
        state,
        {
          sourcePlayerId: playerId,
          sourceInstanceId: card!.instanceId,
        },
        target,
      )
    : []
}

export const getTrapSelfTargetCandidates = (
  state: GameState,
  playerId: PlayerId,
  trapInstanceId: string,
): CookieInBattle[] => {
  const card = state.players[playerId].hand.find(
    (candidate) => candidate.instanceId === trapInstanceId,
  )
  const selfEffects = card?.trap?.effects.filter(
    (effect) =>
      (effect.kind === 'damage' ||
        effect.kind === 'gain-hp' ||
        effect.kind === 'hp-to-hand' ||
        (effect.kind === 'transfer-hp' && Boolean(effect.receiverTarget))) &&
      'target' in effect &&
      ((effect.target?.side === 'self' && effect.target.max > 0) ||
        (effect.kind === 'transfer-hp' && effect.receiverTarget?.side === 'self' && effect.receiverTarget.max > 0)),
  )
  const hasNonSelfTarget = card?.trap?.effects.some(
    (effect) =>
      'target' in effect &&
      effect.target !== undefined &&
      effect.target.side !== 'self',
  )
  // A self-only trap is already represented by getTrapTargetCandidates. Do
  // not expose the same Cookie again in a second guided phase.
  if (!selfEffects || selfEffects.length === 0 || !hasNonSelfTarget) return []
  const firstSelfEffect = selfEffects[0]
  const target =
    firstSelfEffect && 'target' in firstSelfEffect
      ? firstSelfEffect.kind === 'transfer-hp'
        ? firstSelfEffect.receiverTarget
        : firstSelfEffect.target
      : undefined
  return target
    ? getEffectTargetCandidates(
        state,
        {
          sourcePlayerId: playerId,
          sourceInstanceId: card!.instanceId,
        },
        target,
      )
    : []
}

