import {selectSafeOptionalDrawCount} from './optional-draw-refresh-safety'
import { avoidFatalDrawBeforeFaint } from './pending-refresh-candidate'
import {paysForZeroSafeDraw} from './optional-draw-cost-safety'
import {
  getAfterDamageEffectCandidates,
  getFaintEffectCardCandidates,
  getFaintEffectCandidates,
  getFaintSourceCostUnavailableReason,
  hasPendingFaintModeCost,
} from '../battle'
import {
  applyGameCommand as executeGameCommand,
  getPendingDecision,
  hasActiveEffectOrder,
} from '../commands'
import { getRemainingEnergyCost, selectEnergyPayment } from '../energy'
import {
  getEffectSelectionCandidates,
  getPlaceHandHpCandidates,
  getEffectSelectionLimits,
  findRevealHandSelection,
  getSupportEffectCandidates,
  requiresEffectCardSelection,
} from '../effects'
import { getRefreshCandidates } from '../refresh'
import {
  canActivateCookieSkill,
  getPassiveCookieSkillTriggerSource,
  getPassiveCookieSkillTriggerEnergyCost,
  getDiscardHandCostCandidates,
  getHpToHandCostCandidates,
  isSupportToHandCostCandidate,
  getTrashToDeckCostCandidates,
  getTrashToDeckBottomCostCandidates,
  getExtraDeckTrashBattleCookieCostCandidates,
  payHpToTrashCost,
} from '../skills'
import { chooseAiHpToTrashIds } from './hp-cost-selection'
import { getBattleCookiePositionCostCandidates } from '../battle-position-cost'
import { chooseAiEffectMode } from './choose-one-mode'
import { createPlayerView } from '../player-view'
import { maskGameStateForViewer } from '../masked-state'
import {
  createKnowledgeStateFromPlayerView,
  synchronizeKnowledgeWithPlayerView,
  type KnowledgeState,
} from './strategy/knowledge-state'
import { createPendingSelectionStrategy } from './strategy/pending-selection'
import { getPublicEffectDamageByTarget } from './public-effect-damage'
import { assessLv5OptionalCostDefense } from './strategy/defensive-reserve'
import { chooseSharedEffectTargets } from './shared-selection'
import { chooseAiStageCostIds } from './turn-handler'
import { getDamageSequenceAbilityController } from '../pending'
import type { EffectContext } from '../types'
import type { GameState, PlayerId } from '../types'
import type { AiDecision, AiLevel } from './types'

/**
 * 與 commands.ts 的 resolvePendingAbilityEffect 前置檢查一致。
 *
 * 不含 `pendingBattle`：BS3-076 這類「攻擊後可選代價 → reveal-top-deck →
 * 巢狀 damage(attackTargetOnly)」的效果，規則層會刻意保留 `pendingBattle`
 * 讓 attackTargetOnly 找得到攻擊目標；列進來的話 AI 會判定自己不能結算
 * pendingAbilityEffect，整個 AI 迴圈就卡在攻擊後階段。
 *
 * 例外：攻擊者擊倒觸發的佇列（trigger: 'attacker-faint'，例如 BS4-011）依
 * 規則必須等本次戰鬥收尾後才能結算；補位任務若已排入，仍要等這條效果鏈
 * 完成後才可執行。AI 在 pendingBattle 期間仍不得搶先結算（規則層會拒絕）。
 */
const hasBlockingAbilityPending = (state: GameState): boolean => {
  // A nested FLIP or faint continuation can own the next decision while the
  // damage handler waits for it to finish.
  const canResolveSequenceInterruption = getDamageSequenceAbilityController(state) !== null

  return Boolean(
    state.pendingRefresh ||
      // 逐點效果傷害結束後仍須由 battle handler 收尾，才可續接技能。
      // 否則技能控制者與最後受傷者不同時，會用 idle 遮住收尾指令。
      (state.pendingBattle?.stage === 'damage' &&
        !canResolveSequenceInterruption) ||
      state.pendingOnPlay ||
      hasActiveEffectOrder(state) ||
      (state.pendingFaintEffects && state.pendingFaintEffects.length > 0) ||
      (state.pendingAfterDamageEffects &&
        state.pendingAfterDamageEffects.length > 0 &&
        getPendingDecision(state)?.kind === 'after-damage-effect') ||
      state.pendingOpponentHandDiscard ||
      state.pendingOpponentRestSupport ||
      state.pendingInspectDeck ||
      state.pendingRevealTopDeck ||
      state.pendingOptionalCostAttack ||
      state.pendingExtraDeckAttack ||
      state.pendingDrawUpTo ||
      state.pendingStageTrigger ||
      // 效果傷害序列由既有的 battle/FLIP handler 逐點結算；
      // 不能在中途搶先執行同一條 pendingAbilityEffect。
      (state.pendingBattle?.effectDamageSequence &&
        !canResolveSequenceInterruption) ||
      // cycle-hp（BS4-030）第二階段等待放回手牌時，不能重跑第一階段。
      state.pendingAbilityEffect?.pendingPlace ||
      state.pendingAbilityEffect?.pendingReorderHp ||
      (state.pendingBattle &&
        state.pendingAbilityEffect?.trigger === 'attacker-faint'),
  )
}

export interface AiPendingDecisionOptions {
  level?: AiLevel
  knowledgeState?: KnowledgeState
  shuffleSeed?: number
}

export const handleAiPendingDecision = (
  state: GameState,
  playerId: PlayerId,
  options: AiPendingDecisionOptions = {},
): AiDecision | null => {
  const applyGameCommand: typeof executeGameCommand = (current, command, commandOptions) =>
    executeGameCommand(current, command, { ...commandOptions, shuffleSeed: options.shuffleSeed })
  const pendingDecision = getPendingDecision(state)
  const view = createPlayerView(state, playerId)
  const knowledgeState = options.knowledgeState?.observerId === playerId
    ? synchronizeKnowledgeWithPlayerView(options.knowledgeState, view)
    : createKnowledgeStateFromPlayerView(view)
  const universal = createPendingSelectionStrategy(
    view,
    knowledgeState,
    options.level,
  )
  const withPendingReason = (
    decision: AiDecision,
    kind: Parameters<typeof universal.telemetry>[0],
    sourceInstanceId?: string,
    effect?: import('../types').CardEffect,
  ): AiDecision => universal.enabled
    ? {
        ...decision,
        reason: {
          ...(decision.reason ?? { level: options.level ?? 2 }),
          pendingStrategy: universal.telemetry(kind, sourceInstanceId, effect),
        },
      }
    : decision

  // 陷阱的延遲效果會留下 pendingAbilityEffect（BS3-046 的休息區登場）。
  // 技能／物品走的是批次的 activate-skill／play-item，只有這條路徑會讓 AI
  // 面對逐步的效果佇列，沒有處理的話 AI 迴圈會卡住。
  const pendingAbility = state.pendingAbilityEffect
  if (pendingAbility && !hasBlockingAbilityPending(state)) {
    if (pendingAbility.playerId !== playerId) {
      // 攻擊後效果屬於攻擊者，必須先由 battle handler 結算；被擊倒餅乾
      // 的延遲效果可能同時掛在防守者身上，不能用「等待效果持有者」的
      // idle 決策遮住這個更高優先級的戰鬥階段。
      const battleOwnsCurrentStep = (
        state.pendingBattle?.stage === 'attack-effect' &&
        state.pendingBattle.attackerPlayerId === playerId
      ) || (
        state.pendingBattle?.stage === 'flip' &&
        (state.pendingBattle.damagePlayerId ?? state.pendingBattle.defenderPlayerId) === playerId
      )
      if (battleOwnsCurrentStep) return null
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingAbility.playerId].name} 處理卡牌效果。`,
      }
    }
    if (pendingAbility.awaitingActivation) {
      const card = state.players[playerId].battleArea.find(
        (cookie) => cookie.card.instanceId === pendingAbility.sourceInstanceId,
      )?.card
      const costs = card?.type === 'cookie' && card.skill &&
        canActivateCookieSkill(state, playerId, card.instanceId, 'passive')
        ? chooseAiStageCostIds(state, playerId, card.skill.cost, card.instanceId, universal)
        : null
      return withPendingReason({
        state: applyGameCommand(state, costs ? {
          kind: 'begin-activate-skill', playerId,
          sourceInstanceId: pendingAbility.sourceInstanceId, trigger: 'passive',
          paymentIds: costs.paymentIds,
          costSupportToTrashIds: costs.supportToTrashIds,
          supportToHandIds: costs.supportToHandIds,
          discardHandIds: costs.discardHandIds,
          hpToTrashTargetIds: costs.hpToTrashTargetIds,
          trashBattleCookieIds: costs.trashBattleCookieIds,
          ...(costs.trashToDeckBottomIds ? { trashToDeckBottomIds: costs.trashToDeckBottomIds } : {}),
        } : {
          kind: 'skip-end-phase-skill', playerId,
          sourceInstanceId: pendingAbility.sourceInstanceId,
        }),
        action: costs ? 'activate-skill' : 'idle',
        description: costs
          ? `${state.players[playerId].name}支付${pendingAbility.sourceCardName ?? '餅乾'}的回合結束效果代價。`
          : `${state.players[playerId].name}不發動${pendingAbility.sourceCardName ?? '餅乾'}的回合結束效果。`,
      }, 'payment', pendingAbility.sourceInstanceId)
    }
    const effect = pendingAbility.effects[pendingAbility.effectIndex]
    const context: EffectContext = {
      sourcePlayerId: pendingAbility.sourcePlayerId,
      sourceInstanceId: pendingAbility.sourceInstanceId,
      sourceCardName: pendingAbility.sourceCardName,
    }
    if (effect.kind === 'choose-one') {
      return withPendingReason({
        state: applyGameCommand(state, {
          kind: 'resolve-choose-one',
          playerId,
          modeIndex: chooseAiEffectMode(
            state,
            context,
            effect,
            universal.enabled
              ? universal.preferredModeIndices(effect, pendingAbility.sourceInstanceId)
              : [],
          ),
        }),
        action: 'idle',
        description: `${state.players[playerId].name}選擇${pendingAbility.sourceCardName ?? '卡牌'}的一項效果。`,
      }, 'choose-one', pendingAbility.sourceInstanceId, effect)
    }
    if (effect.kind === 'reorder-hp') {
      // G2 禁止 AI 讀取未翻開 HP 身分，因此不能組出 orderedCardIds。
      // BS6-034 的目標是「最多 1」；以空目標宣告略過是既有規則層接受的
      // 合法 command，保留玩家可重排的流程但不讓 AI 偷看 HP 卡面。
      return withPendingReason({
        state: applyGameCommand(state, {
          kind: 'resolve-ability-effect',
          playerId,
          targetIds: [],
        }),
        action: 'idle',
        description: `${state.players[playerId].name}略過未翻開 HP 的重排效果。`,
      }, 'multi-stage', pendingAbility.sourceInstanceId, effect)
    }
    const candidates = requiresEffectCardSelection(effect)
      ? getEffectSelectionCandidates(state, context, effect)
          .map((card) => card.instanceId)
      : []
    const targetIds =
      effect.kind === 'reveal-hand' &&
      effect.selectCard &&
      effect.levelSum !== undefined
        ? findRevealHandSelection(state, context, effect) ?? []
        : universal.enabled
          ? universal.selectEffectTargetIds(
              effect,
              candidates,
              getEffectSelectionLimits(effect)?.max ?? 0,
              getPublicEffectDamageByTarget(state, playerId, context, effect, candidates),
            )
          : candidates.slice(0, getEffectSelectionLimits(effect)?.max ?? 0)
    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-ability-effect',
        playerId,
        targetIds,
      }),
      action: 'idle',
      description: `${state.players[playerId].name}結算${pendingAbility.sourceCardName ?? '卡牌'}的效果。`,
    }, 'effect-target', pendingAbility.sourceInstanceId, effect)
  }

  if (pendingDecision?.kind === 'extra-deck-attack') {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 選擇 EXTRA ${pendingDecision.resolution === 'play' ? '登場' : pendingDecision.resolution === 'skill' ? '技能' : '攻擊'}效果。`,
      }
    }
    const selectedId = pendingDecision.candidateIds
      .slice()
      .sort((left, right) => left.localeCompare(right))[0]
    return withPendingReason({
      state: applyGameCommand(state, selectedId
        ? {
            kind: 'resolve-extra-deck-attack',
            playerId,
            extraDeckInstanceId: selectedId,
          }
        : {
            kind: 'resolve-extra-deck-attack',
            playerId,
          }),
      action: 'resolve-extra-deck-attack',
      description: selectedId
        ? `${state.players[playerId].name}選擇 EXTRA 的「${pendingDecision.cardName}」${pendingDecision.resolution === 'play' ? '登場' : pendingDecision.resolution === 'skill' ? '技能' : '攻擊'}效果。`
        : `${state.players[playerId].name}略過 EXTRA 的「${pendingDecision.cardName}」${pendingDecision.resolution === 'play' ? '登場' : pendingDecision.resolution === 'skill' ? '技能' : '攻擊'}效果。`,
    }, 'extra-deck-attack', pendingDecision.sourceInstanceId)
  }

  if (pendingDecision?.kind === 'effect-order') {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 決定同時觸發效果順序。`,
      }
    }

    const orderedIds = universal.enabled
      ? universal.orderEffectIds(pendingDecision.items)
      : pendingDecision.items
      .slice()
      .sort((left, right) => {
        const priority = {
          'draw-up-to': 0,
          'inspect-deck': 1,
          'reveal-top-deck': 2,
          'faint-effect': 3,
          'after-damage-effect': 4,
          'stage-trigger': 5,
        } as const
        return priority[left.kind] - priority[right.kind]
      })
      .map((item) => item.id)

    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-effect-order',
        playerId,
        orderedIds,
      }),
      action: 'resolve-effect-order',
      description: `${state.players[playerId].name}決定同時觸發效果順序。`,
    }, 'effect-order', pendingDecision.sourceInstanceId)
  }

  if (
    pendingDecision?.kind === 'faint-effect' &&
    !state.pendingRefresh &&
    !state.pendingOnPlay
  ) {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 選擇昏厥效果目標。`,
      }
    }
    const deckCost = state.pendingFaintEffects?.[0]?.cost?.deckToTrash?.amount ?? 0
    if (deckCost > 0) {
      const unavailable = getFaintSourceCostUnavailableReason(state)
      return withPendingReason({
        state: applyGameCommand(state, { kind: 'resolve-faint-effect', playerId, targetIds: [],
          ...(unavailable ? {} : { payDeckToTrash: true }),
        }),
        action: 'resolve-faint',
        description: unavailable ?? `${state.players[playerId].name}支付牌庫頂 ${deckCost} 張昏厥代價，再選擇後續目標。`,
      }, 'effect-target', pendingDecision.sourceInstanceId)
    }
    const modeFaint = state.pendingFaintEffects?.[0]
    if (modeFaint?.effect.kind === 'choose-one' && !hasPendingFaintModeCost(state)) {
      return withPendingReason({
        state: applyGameCommand(state, {
          kind: 'resolve-choose-one', playerId,
          modeIndex: chooseAiEffectMode(state, modeFaint.context, modeFaint.effect,
            universal.enabled
              ? universal.preferredModeIndices(modeFaint.effect, modeFaint.sourceInstanceId)
              : []),
        }),
        action: 'idle',
        description: `${state.players[playerId].name}選擇昏厥效果的一個項目。`,
      }, 'choose-one', modeFaint.sourceInstanceId, modeFaint.effect)
    }
    const cardCandidates = getFaintEffectCardCandidates(state)
    const candidates = getFaintEffectCandidates(state)
    const ordered = [...candidates].sort(
      (left, right) => left.hpCards.length - right.hpCards.length,
    )
    const orderedCards = [...cardCandidates].sort((left, right) =>
      left.name.localeCompare(right.name),
    )
    const faintEffect = state.pendingFaintEffects?.[0]?.effect
    const pendingFaint = state.pendingFaintEffects?.[0]
    const faintEnergyCost =
      pendingFaint?.sourceEnergy ??
      ((faintEffect?.kind === 'hand-to-battle' ||
        faintEffect?.kind === 'trash-to-battle')
        ? faintEffect.energyCost
        : undefined)
    const faintTriggeredCost = pendingFaint?.cost
    const faintCostHandCandidates = faintTriggeredCost
      ? getDiscardHandCostCandidates(
          faintTriggeredCost,
          state.players[playerId].hand,
          pendingFaint.sourceInstanceId,
        )
      : []
    const faintCostSupportCandidates = faintTriggeredCost
      ? getSupportEffectCandidates(state, pendingFaint.context)
      : []
    const faintPaymentSupports = universal.enabled
      ? universal.orderPaymentIds(
          state.players[playerId].supportArea.map((support) => support.card.instanceId),
        ).map((instanceId) => state.players[playerId].supportArea.find(
          (support) => support.card.instanceId === instanceId,
        )!)
      : state.players[playerId].supportArea
    const selectedPaymentIds = faintEnergyCost
      ? selectEnergyPayment(faintEnergyCost, faintPaymentSupports)
      : []
    // 同一張支援卡不能同時支付能量又作為送棄牌區代價；先由規則層付款
    // 選擇排除已選能量，再交給通用選擇器決定剩餘合法成本。
    const faintSupportToTrashCandidates = faintCostSupportCandidates.filter(
      (support) => !selectedPaymentIds?.includes(support.card.instanceId),
    )
    const faintSupportToHandCandidates = faintSupportToTrashCandidates.filter(
      (support) =>
        !faintTriggeredCost || isSupportToHandCostCandidate(faintTriggeredCost, support),
    )
    const canPayTriggeredCost =
      !faintTriggeredCost ||
      (faintCostHandCandidates.length >= (faintTriggeredCost.discardHand ?? 0) &&
        faintSupportToTrashCandidates.length >=
          (faintTriggeredCost.supportToTrash ?? 0) &&
        faintSupportToHandCandidates.length >=
          (faintTriggeredCost.supportToHand ?? 0))
    const canPayFaintCost = selectedPaymentIds !== null
    const shouldPayFaintCost =
      Boolean(faintEnergyCost) && (cardCandidates.length > 0 || hasPendingFaintModeCost(state)) && canPayFaintCost
    const shouldPayTriggeredCost = Boolean(faintTriggeredCost) && canPayTriggeredCost
    const faintDiscardHandIds = universal.enabled
      ? universal.orderCostIds(
          faintCostHandCandidates.map((card) => card.instanceId),
          faintTriggeredCost?.discardHand ?? 0,
        )
      : faintCostHandCandidates
          .slice(0, faintTriggeredCost?.discardHand ?? 0)
          .map((card) => card.instanceId)
    const faintSupportToTrashIds = universal.enabled
      ? universal.orderCostIds(
          faintSupportToTrashCandidates.map((support) => support.card.instanceId),
          faintTriggeredCost?.supportToTrash ?? 0,
        )
      : faintSupportToTrashCandidates
          .slice(0, faintTriggeredCost?.supportToTrash ?? 0)
          .map((support) => support.card.instanceId)
    const faintSupportToHandIds = universal.enabled
      ? universal.orderCostIds(
          faintSupportToHandCandidates
            .filter((support) => !faintSupportToTrashIds.includes(support.card.instanceId))
            .map((support) => support.card.instanceId),
          faintTriggeredCost?.supportToHand ?? 0,
        )
      : faintSupportToHandCandidates
          .filter((support) => !faintSupportToTrashIds.includes(support.card.instanceId))
          .slice(0, faintTriggeredCost?.supportToHand ?? 0)
          .map((support) => support.card.instanceId)
    const legalTargetIds =
      canPayTriggeredCost &&
      cardCandidates.length > 0 && (!faintEnergyCost || shouldPayFaintCost)
        ? orderedCards
            .map((card) => card.instanceId)
        : candidates.length >= pendingDecision.min
          ? ordered
              .map((cookie) => cookie.card.instanceId)
          : []
    const fallbackTargetIds = legalTargetIds.slice(0, pendingDecision.max)
    const targetIds = universal.enabled && faintEffect
      ? universal.selectEffectTargetIds(
          faintEffect,
          legalTargetIds,
          pendingDecision.max,
          pendingFaint && getPublicEffectDamageByTarget(state, playerId, pendingFaint.context, faintEffect, legalTargetIds),
        )
      : fallbackTargetIds
    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-faint-effect',
        playerId,
        targetIds,
        ...(shouldPayFaintCost
          ? { paymentIds: selectedPaymentIds ?? [] }
          : {}),
        ...(shouldPayTriggeredCost
          ? {
              discardHandIds: faintDiscardHandIds,
              supportToTrashIds: faintSupportToTrashIds,
              supportToHandIds: faintSupportToHandIds,
            }
          : {}),
      }),
      action: 'resolve-faint',
      description:
        hasPendingFaintModeCost(state)
          ? `${state.players[playerId].name}${shouldPayTriggeredCost ? '支付昏厥代價，再選擇效果項目。' : '不支付昏厥代價，略過效果。'}`
          : targetIds.length > 0
          ? `${state.players[playerId].name}發動對${ordered[0]?.card.name ?? orderedCards[0]?.name ?? '目標'}的昏厥效果。`
          : `${state.players[playerId].name}略過昏厥效果。`,
    }, 'effect-target', pendingDecision.sourceInstanceId, faintEffect)
  }

  if (
    pendingDecision?.kind === 'after-damage-effect' &&
    !state.pendingRefresh
  ) {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 選擇受傷後效果目標。`,
      }
    }
    const candidates = getAfterDamageEffectCandidates(state)
    const ordered = [...candidates].sort(
      (left, right) => left.hpCards.length - right.hpCards.length,
    )
    const legalTargetIds =
      candidates.length >= pendingDecision.min
        ? ordered
            .map((cookie) => cookie.card.instanceId)
        : []
    const fallbackTargetIds = legalTargetIds.slice(0, pendingDecision.max)
    const afterDamageEffect = state.pendingAfterDamageEffects?.[0]?.effect
    const targetIds = universal.enabled && afterDamageEffect
      ? universal.selectEffectTargetIds(
          afterDamageEffect,
          legalTargetIds,
          pendingDecision.max,
          state.pendingAfterDamageEffects?.[0] && getPublicEffectDamageByTarget(state, playerId,
            state.pendingAfterDamageEffects[0].context, afterDamageEffect, legalTargetIds),
        )
      : fallbackTargetIds
    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-after-damage-effect',
        playerId,
        targetIds,
      }),
      action: 'resolve-after-damage',
      description:
        targetIds.length > 0
          ? `${state.players[playerId].name}發動對${ordered[0].card.name}的受傷後效果。`
          : `${state.players[playerId].name}略過受傷後效果。`,
    }, 'effect-target', pendingDecision.sourceInstanceId, afterDamageEffect)
  }

  if (
    pendingDecision?.kind === 'place-hand-hp' &&
    !state.pendingRefresh
  ) {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 選擇放回 HP 的手牌。`,
      }
    }
    const handCards = getPlaceHandHpCandidates(state, playerId)
    const handCard = universal.enabled
      ? handCards.find((card) =>
          universal.orderCostIds(handCards.map((candidate) => candidate.instanceId), 1)
            .includes(card.instanceId),
        )
      : handCards[0]
    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-place-hand-hp',
        playerId,
        handCardInstanceId: handCard?.instanceId,
      }),
      action: 'idle',
      description: handCard
        ? `${state.players[playerId].name}將 1 張手牌放回目標餅乾的 HP。`
        : `${state.players[playerId].name}略過放置 HP。`,
    }, 'multi-stage', pendingDecision.sourceInstanceId)
  }

  if (
    pendingDecision?.kind === 'opponent-hand-discard' &&
    !state.pendingRefresh
  ) {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 選擇棄置手牌。`,
      }
    }
    const hand = state.players[playerId].hand.filter(
      (card) =>
        !(pendingDecision.excludedCardIds ?? []).includes(card.instanceId) &&
        (pendingDecision.energyColor === undefined ||
          card.energyColor === pendingDecision.energyColor) &&
        (!pendingDecision.cookieOnly || card.type === 'cookie') &&
        (!pendingDecision.hasFlip || Boolean(card.flip)),
    )
    const discardedCards = universal.enabled
      ? universal.orderCostIds(
          hand.map((card) => card.instanceId),
          pendingDecision.drawEqualDiscarded ? hand.length : pendingDecision.count,
        ).map((instanceId) => hand.find((card) => card.instanceId === instanceId)!)
      : hand.slice(0, pendingDecision.drawEqualDiscarded ? hand.length : pendingDecision.count)
    const discardIds = discardedCards.map((card) => card.instanceId)
    const placementByCardId = pendingDecision.destination === 'deck-top-or-bottom'
      ? Object.fromEntries(discardIds.map((id) => [id, 'top' as const]))
      : undefined
    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-opponent-hand-discard',
        playerId,
        cardIds: discardIds,
        ...(placementByCardId ? { placementByCardId } : {}),
      }),
      action: 'idle',
      revealedCards: discardedCards,
      description: `${state.players[playerId].name}棄置 ${discardIds.length} 張手牌。`,
    }, 'discard', pendingDecision.sourceInstanceId)
  }

  if (
    pendingDecision?.kind === 'opponent-rest-support' &&
    !state.pendingRefresh
  ) {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 選擇橫置支援卡。`,
      }
    }
    const candidates = state.players[playerId].supportArea
      .filter((support) => !pendingDecision.activeOnly || !support.rested)
    const candidateIds = candidates.map((support) => support.card.instanceId)
    const selectedIds = universal.enabled
      ? universal.orderCostIds(candidateIds, pendingDecision.count)
      : candidateIds.slice(0, pendingDecision.count)
    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-opponent-rest-support',
        playerId,
        cardIds: selectedIds,
      }),
      action: 'idle',
      description: `${state.players[playerId].name}橫置 ${pendingDecision.count} 張支援卡。`,
    }, 'effect-target', pendingDecision.sourceInstanceId)
  }

  if (pendingDecision?.kind === 'inspect-deck' && !state.pendingRefresh) {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 處理牌庫檢視。`,
      }
    }
    const allIds = pendingDecision.revealedCardIds
    const revealed = state.pendingInspectDeck?.revealedCards ?? []
    const hasFilter =
      pendingDecision.filterColor !== undefined ||
      pendingDecision.filterType !== undefined ||
      pendingDecision.filterKeyword !== undefined ||
      pendingDecision.filterHasSpecialPlay !== undefined
    // pickCount 為 0 的檢視（例如只重排牌庫頂）不選任何一張。
    const candidateCards = hasFilter
      ? revealed.filter(
          (card) =>
            (pendingDecision.filterColor === undefined ||
              card.energyColor === pendingDecision.filterColor) &&
            (pendingDecision.filterType === undefined ||
              card.type === pendingDecision.filterType) &&
            (pendingDecision.filterKeyword === undefined ||
              card.keywords?.includes(pendingDecision.filterKeyword)) &&
            (!pendingDecision.filterHasSpecialPlay ||
              (card.type === 'cookie' && card.skill?.specialPlayCost !== undefined)),
        )
      : revealed
    const candidateIds = candidateCards.map((card) => card.instanceId)
    const pickedIds: string[] =
      pendingDecision.pickCount === 0
        ? []
        : universal.enabled
          ? universal.selectRevealedCardIds(
              revealed,
              candidateIds,
              pendingDecision.pickCount,
            )
          : candidateIds.slice(0, pendingDecision.pickCount)
    const pickedSet = new Set(pickedIds)
    const restIds = allIds.filter((id) => !pickedSet.has(id))
    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-inspect-deck',
        playerId,
        pickedCardIds: pickedIds,
        restOrder: restIds,
        ...(pendingDecision.restDestination === 'top-or-bottom'
          ? { restDestination: 'top' as const }
          : {}),
      }),
      action: 'resolve-inspect-deck',
      description:
        pendingDecision.restDestination === 'top-or-bottom'
          ? `${state.players[playerId].name}將檢視牌放回牌庫頂。`
          : `${state.players[playerId].name}從檢視牌中選取卡片。`,
    }, 'multi-stage', pendingDecision.sourceInstanceId)
  }

  if (pendingDecision?.kind === 'reveal-top-deck') {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 確認翻牌展示。`,
      }
    }
    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-reveal-top-deck',
        playerId,
      }),
      action: 'resolve-reveal-top-deck',
      description: `${state.players[playerId].name}確認翻牌展示結果。`,
    }, 'multi-stage', pendingDecision.sourceInstanceId)
  }

  if (
    pendingDecision?.kind === 'optional-cost-attack' &&
    !state.pendingRefresh
  ) {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 決定是否支付代價。`,
      }
    }
    const hand = state.players[playerId].hand
    const discardHandAmount = pendingDecision.cost.discardHand ?? 0
    const discardHandCandidateIds = getDiscardHandCostCandidates(
      pendingDecision.cost,
      hand,
      pendingDecision.sourceInstanceId,
    ).map((card) => card.instanceId)
    const effectiveEnergyCost = getRemainingEnergyCost(
      pendingDecision.cost.energy ?? pendingDecision.cost,
      pendingDecision.sourceEnergy,
    )
    const supports = state.players[playerId].supportArea
    const orderedSupports = universal.enabled
      ? universal.orderPaymentIds(supports.map((support) => support.card.instanceId))
          .map((instanceId) => supports.find(
            (support) => support.card.instanceId === instanceId,
          )!)
      : supports
    const paymentIds = selectEnergyPayment(effectiveEnergyCost, orderedSupports)
    const supportToTrashAmount = pendingDecision.cost.supportToTrash ?? 0
    const supportToTrashCandidateIds = state.players[playerId].supportArea
      .filter(
        (support) =>
          !paymentIds?.includes(support.card.instanceId) &&
          (pendingDecision.cost.supportToTrashKeyword === undefined ||
            support.card.keywords?.includes(
              pendingDecision.cost.supportToTrashKeyword,
            )),
      )
      .map((support) => support.card.instanceId)
    const supportToTrashIds = universal.enabled
      ? universal.orderCostIds(
          supportToTrashCandidateIds,
          supportToTrashAmount,
        )
      : supportToTrashCandidateIds.slice(0, supportToTrashAmount)
    const supportToHandAmount = pendingDecision.cost.supportToHand ?? 0
    const supportToHandCandidateIds = state.players[playerId].supportArea
      .filter(
        (support) =>
          !paymentIds?.includes(support.card.instanceId) &&
          !supportToTrashIds.includes(support.card.instanceId) &&
          isSupportToHandCostCandidate(pendingDecision.cost, support),
      )
      .map((support) => support.card.instanceId)
    const supportToHandIds = universal.enabled
      ? universal.orderCostIds(supportToHandCandidateIds, supportToHandAmount)
      : supportToHandCandidateIds.slice(0, supportToHandAmount)
    const positionCostCount = pendingDecision.cost.battleCookiePosition?.count ?? 0
    const cookieBreakCount = pendingDecision.cost.cookieToBreakArea?.count ?? 0
    const cookieToBreakAreaIds = getCookieToBreakCostCandidates(pendingDecision.cost, state.players[playerId], pendingDecision.sourceInstanceId)
      .slice(0, cookieBreakCount).map(candidate => candidate.instanceId)
    const positionCandidates = getBattleCookiePositionCostCandidates(
      pendingDecision.cost, state.players[playerId].battleArea, pendingDecision.sourceInstanceId,
    ).map(cookie => cookie.card.instanceId)
    const positionCostTargetIds = universal.enabled
      ? universal.orderCostIds(positionCandidates, positionCostCount)
      : positionCandidates.slice(0, positionCostCount)
    const canPay =
      cookieToBreakAreaIds.length === cookieBreakCount &&
      positionCostTargetIds.length === positionCostCount &&
      discardHandCandidateIds.length >= discardHandAmount &&
      Boolean(paymentIds) &&
      supportToTrashIds.length >= supportToTrashAmount &&
      supportToHandIds.length >= supportToHandAmount
    const selectedHpToTrashIds = chooseAiHpToTrashIds(
      pendingDecision.cost, state.players[playerId].battleArea,
      pendingDecision.sourceInstanceId, universal,
    )
    const hpToTrashIds = selectedHpToTrashIds ?? []
    const canPayHpToTrash = selectedHpToTrashIds !== null
    const hpToHandCandidateIds = pendingDecision.cost.hpToHand
      ? getHpToHandCostCandidates(
          pendingDecision.cost,
          state.players[playerId].battleArea,
          pendingDecision.sourceInstanceId,
        ).map((cookie) => cookie.card.instanceId)
      : []
    const hpToHandIds = universal.enabled
      ? universal.orderCostIds(hpToHandCandidateIds, 1)
      : hpToHandCandidateIds.slice(0, 1)
    const canPayHpToHand = pendingDecision.cost.hpToHand
      ? hpToHandIds.length === 1
      : true
    const trashCost = pendingDecision.cost.trashToDeckBottom ?? pendingDecision.cost.trashToDeck
    const trashToDeckCandidateIds = trashCost
      ? (pendingDecision.cost.trashToDeckBottom ? getTrashToDeckBottomCostCandidates : getTrashToDeckCostCandidates)(
          pendingDecision.cost,
          state.players[playerId].discardPile,
        )
          .map((card) => card.instanceId)
      : []
    const trashToDeckIds = trashCost
      ? universal.enabled
        ? universal.orderCostIds(
            trashToDeckCandidateIds,
            trashCost.count,
          )
        : trashToDeckCandidateIds.slice(0, trashCost.count)
      : []
    const canPayTrashToDeck = trashCost
      ? trashToDeckIds.length === trashCost.count
      : true
    const context: EffectContext = {
      sourcePlayerId: playerId,
      sourceInstanceId: pendingDecision.sourceInstanceId,
    }
    const isAbilityResolution = pendingDecision.resolution === 'ability'
    const extraBattleCost = !isAbilityResolution || state.pendingOptionalCostAttack?.extraDeckPlayInstanceId ? pendingDecision.cost.trashBattleCookie : undefined
    const extraBattleCostIds = extraBattleCost
      ? getExtraDeckTrashBattleCookieCostCandidates(pendingDecision.cost, state.players[playerId].battleArea, pendingDecision.sourceInstanceId).slice(0, extraBattleCost.count).map(cookie => cookie.card.instanceId)
      : []
    // Preview only a plain optional HP payment followed by public battle-area
    // healing. The real command still pays against the original state. Mask
    // first, and do not infer conditions from the unknown HP costRecord.
    const previewsHpRecoveryCost = !isAbilityResolution && !extraBattleCost &&
      !pendingDecision.mandatory && canPayHpToTrash &&
      Boolean(pendingDecision.cost.hpToTrash) &&
      Object.entries(pendingDecision.cost).every(([key, value]) =>
        key === 'hpToTrash' || value === undefined || value === 0 || value === false ||
        (key === 'energy' && typeof value === 'object' && value !== null &&
          Object.values(value).every(amount => amount === 0 || amount === undefined)),
      ) &&
      pendingDecision.effects.length > 0 && pendingDecision.effects.every(effect =>
        effect.kind === 'gain-hp' && Number.isInteger(effect.amount) && effect.amount > 0 &&
        !effect.condition && !effect.perBreakCard && !effect.thenEffects?.length &&
        effect.target?.side === 'self' && !effect.target.costSelected &&
        !effect.target.previousEffectTargetOnly && !effect.target.sameLevelAsPreviousEffectTarget,
      )
    let targetSelectionState = !isAbilityResolution && !extraBattleCost && cookieBreakCount &&
      cookieToBreakAreaIds.length === cookieBreakCount
      ? { ...state, players: { ...state.players, [playerId]: payCookieToBreakCost(pendingDecision.cost, state.players[playerId], cookieToBreakAreaIds, pendingDecision.sourceInstanceId).player } }
      : state
    if (previewsHpRecoveryCost) {
      const publicState = maskGameStateForViewer(state, playerId)
      const paid = payHpToTrashCost(publicState.players[playerId], pendingDecision.cost,
        hpToTrashIds, pendingDecision.sourceInstanceId)
      targetSelectionState = { ...publicState, players: { ...publicState.players,
        [playerId]: { ...paid.player, battleArea: paid.player.battleArea.map(cookie =>
          ({ ...cookie, publicHp: cookie.hpCards.length })) },
      } }
    }
    const sharedSelection = extraBattleCost ? { targetIds: extraBattleCostIds, valid: extraBattleCostIds.length === extraBattleCost.count } : isAbilityResolution
      ? { targetIds: [], valid: true }
      : chooseSharedEffectTargets(
          targetSelectionState,
          context,
          pendingDecision.effects,
          universal,
        )
    const targetIds = sharedSelection.targetIds ?? []
    const hasTarget = sharedSelection.valid
    const targetedEffect = isAbilityResolution
      ? undefined
      : pendingDecision.effects.find((effect) =>
          requiresEffectCardSelection(effect),
        )
    const optionalDefense = options.level === 5
      ? assessLv5OptionalCostDefense(
          state,
          playerId,
          pendingDecision,
          paymentIds ?? [],
          targetIds,
        )
      : undefined
    // Paying for an optional movement with no selected Cookie cannot move
    // anything. Keep the resources for later actions instead.
    const emptyOptionalMovement =
      (options.level ?? 2) >= 3 &&
      !isAbilityResolution &&
      targetIds.length === 0 &&
      pendingDecision.effects.length > 0 &&
      pendingDecision.effects.every((effect) => effect.kind === 'battle-to-support')
    const emptySafeDraw = (options.level ?? 2) >= 3 && !isAbilityResolution &&
      canPay && canPayHpToTrash && canPayHpToHand && canPayTrashToDeck && hasTarget &&
      paysForZeroSafeDraw(state,playerId,universal.enabled
        ? universal.orderCostIds(discardHandCandidateIds,discardHandAmount)
        : discardHandCandidateIds.slice(0,discardHandAmount),paymentIds??[])
    const emptyOptionalHpRecovery = previewsHpRecoveryCost && targetIds.length === 0
    const canResolveOptionalEffect =
      !emptySafeDraw && !emptyOptionalMovement && !emptyOptionalHpRecovery &&
      canPay &&
      canPayHpToTrash &&
      canPayHpToHand &&
      canPayTrashToDeck &&
      hasTarget &&
      !optionalDefense?.preserve
    if (canResolveOptionalEffect) {
      const discardCardIds = universal.enabled
        ? universal.orderCostIds(
            discardHandCandidateIds,
            discardHandAmount,
          )
        : discardHandCandidateIds.slice(0, discardHandAmount)
      const payCommand = {
        kind: 'resolve-optional-cost-attack' as const,
        playerId,
        action: 'pay' as const,
        discardCardIds,
        targetIds,
        paymentIds: paymentIds ?? [],
        supportToHandIds,
        supportToTrashIds,
        hpToTrashIds,
        positionCostTargetIds,
        cookieToBreakAreaIds,
        trashToDeckIds,
        hpToHandIds,
      }
      const wouldSelfLose = options.level === 5 && (() => {
        try {
          const preview = applyGameCommand(
            maskGameStateForViewer({ ...state, commandLog: undefined }, playerId),
            payCommand,
          )
          return preview.status === 'finished' && preview.result?.winnerId !== playerId
        } catch {
          return false
        }
      })()
      if (!wouldSelfLose) {
        const decision = withPendingReason({
          state: applyGameCommand(state, payCommand),
          action: 'resolve-optional-cost-attack',
          description: isAbilityResolution
            ? `${state.players[playerId].name}支付技能 Then 代價。`
            : `${state.players[playerId].name}支付攻擊後續效果代價。`,
        }, 'payment', pendingDecision.sourceInstanceId, targetedEffect)
        return optionalDefense
          ? {
              ...decision,
              reason: {
                ...(decision.reason ?? { level: options.level ?? 2 }),
                optionalCostDefense: optionalDefense,
              },
            }
          : decision
      }
    }
    const decision = withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-optional-cost-attack',
        playerId,
        action: 'skip',
      }),
      action: 'resolve-optional-cost-attack',
      description: isAbilityResolution
        ? `${state.players[playerId].name}略過技能 Then 可選效果。`
        : optionalDefense?.preserve
          ? `${state.players[playerId].name}略過攻擊後續可選代價，保留唯一防守陷阱。`
          : `${state.players[playerId].name}略過攻擊後續可選代價效果。`,
    }, 'payment', pendingDecision.sourceInstanceId, targetedEffect)
    return optionalDefense
      ? {
          ...decision,
          reason: {
            ...(decision.reason ?? { level: options.level ?? 2 }),
            optionalCostDefense: optionalDefense,
          },
        }
      : decision
  }

  if (
    pendingDecision?.kind === 'draw-up-to' &&
    !state.pendingRefresh
  ) {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 選擇抽牌數量。`,
      }
    }
    const proposedDrawCount = (options.level ?? 2) >= 3
      ? selectSafeOptionalDrawCount(view,pendingDecision.max,state.pendingBattle?.revealedHpCard)
      : Math.min(pendingDecision.max,view.self.deckCount)
    const drawCount = options.level === 5 ? avoidFatalDrawBeforeFaint(state, playerId, proposedDrawCount) : proposedDrawCount
    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-draw-up-to',
        playerId,
        drawCount,
      }),
      action: 'idle',
      description: `${state.players[playerId].name}從牌庫抽取 ${drawCount} 張牌。`,
    }, 'multi-stage', pendingDecision.sourceInstanceId)
  }

  if (
    pendingDecision?.kind === 'stage-trigger' &&
    !state.pendingRefresh
  ) {
    if (pendingDecision.playerId !== playerId) {
      return {
        state,
        action: 'idle',
        description: `等待 ${state.players[pendingDecision.playerId].name} 決定是否發動觸發效果。`,
      }
    }
    const player = state.players[playerId]
    const canDraw =
      player.deck.length > 0 || getRefreshCandidates(state, playerId).length > 0
    const triggerPayment = state.pendingStageTrigger?.sourceKind === 'cookie-skill'
      ? selectEnergyPayment(getPassiveCookieSkillTriggerEnergyCost(state, playerId, pendingDecision.sourceInstanceId), player.supportArea)
      : []
    // Costs/effects can move a queued passive source before this decision.
    // Use the command's own source validation rather than retrying activation.
    const canActivate = canDraw && triggerPayment !== null && (
      state.pendingStageTrigger?.sourceKind !== 'cookie-skill' ||
      getPassiveCookieSkillTriggerSource(state, playerId, pendingDecision.sourceInstanceId) !== undefined
    )
    return withPendingReason({
      state: applyGameCommand(state, {
        kind: 'resolve-stage-trigger',
        playerId,
        action: canActivate ? 'activate' : 'skip',
        ...(canActivate && triggerPayment?.length ? { paymentIds: triggerPayment } : {}),
      }),
      action: 'resolve-stage-trigger',
      description: canActivate
        ? `${state.players[playerId].name}發動${pendingDecision.sourceCardName}觸發效果。`
        : `${state.players[playerId].name}略過${pendingDecision.sourceCardName}效果。`,
    }, 'multi-stage', pendingDecision.sourceInstanceId)
  }

  return null
}
import { getCookieToBreakCostCandidates, payCookieToBreakCost } from '../cookie-break-cost'
