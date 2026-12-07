import {
  activateStage,
  canActivateStage,
  getStageActivationSource,
} from '../card-abilities'
import { canPlayExtraDeckCookie } from '../actions'
import { applyGameCommand } from '../commands'
import {
  getAttackDiscardRequirement,
  isCookieAttackRestricted,
} from '../battle'
import { getAttackEnergyCostForState, selectEnergyPayment } from '../energy'
import { materializeExtraDeckCookie } from '../extra-deck'
import { getRefreshCandidates } from '../refresh'
import { getCurrentReplacementTask } from '../replacement'
import { hasPendingCardResolution } from '../pending'
import { advancePhase, canAttack } from '../turn'
import { createPlayerView } from '../player-view'
import type { NextTurnBreakThreatMode } from './strategy/next-turn-break-threat'
import { selectSafeOptionalDrawCount } from './optional-draw-refresh-safety'
import { chooseReplacementAvoidingFatalRefresh, shouldSkipFatalSelfMillOnPlay } from './pending-refresh-candidate'
import {
  getActivatableSkillSources,
  getDiscardAllHandCostCandidates,
  getDiscardHandCostCandidates,
  isSupportToHandCostCandidate,
  getTrashBattleCookieCostCandidates,
  getTrashToDeckBottomCostCandidates,
} from '../skills'
import { createSeededShuffle } from '../helpers'
import { chooseAiHpToTrashIds } from './hp-cost-selection'
import { simulateAbilityEffects } from './ability-effects'
import type {
  CardEffect,
  CookieInBattle,
  EffectContext,
  GameCard,
  GameState,
  PlayerId,
  AbilityCost,
} from '../types'
import type { KnowledgeState } from './strategy/knowledge-state'
import type { AiStrategyMemory } from './strategy/session'
import type { AiTournamentExperienceProfile } from './strategy/tournament-experience'
import type { PendingSelectionStrategy } from './strategy/pending-selection'
import type { MaskedPpoModel } from './strategy/ppo'
import { selectColorRoutedValueModel, type ColorValueModels } from './strategy/color-value-router'
import { evaluateBraversePpoValue } from './strategy/ppo-braverse'
import { evaluatePlayerView } from './strategy/state-evaluation'
import type { AiDecision, AiLevel } from './types'
import {
  evaluateHandQuality,
  chooseBestCookieToDeploy,
  getMatchupProfile,
} from './bs2MatchupProfiles'
import {
  shouldAvoidFlipDeployment,
  shouldAvoidLv5SecondDeployment,
} from './deployment-policy'

export interface AiTurnStrategy {
  searchNow?: () => number
  currentLevel?: AiLevel
  /** Lv.5 fallback 仍保留「先下一張」節奏；Lv.4 對照組維持原策略。 */
  conservativeDeployment?: boolean
  /** 由 takeAiStep 注入，供 AI Refresh commandLog 重播。 */
  shuffleSeed?: number
  knowledgeState?: KnowledgeState
  strategyMemory?: AiStrategyMemory
  /** Lv.5 only: bounded public-information prior learned from BS9 matches. */
  tournamentExperienceProfile?: AiTournamentExperienceProfile | null
  /** Benchmark-only Lv.5 ordinary-search override for attack tempo. */
  attackTempoPenalty?: number
  nextTurnBreakThreat?: NextTurnBreakThreatMode
  /** Optional trained PPO/Value Net model for leaf evaluation. */
  valueModel?: MaskedPpoModel
  /** Optional per-color Value Net routing table. */
  valueModels?: ColorValueModels
  chooseEffectTargets: (
    state: GameState,
    context: EffectContext,
    effect: CardEffect,
  ) => string[]
  chooseEffectMode?: (
    state: GameState,
    context: EffectContext,
    effect: Extract<CardEffect, { kind: 'choose-one' }>,
  ) => number
  chooseStageCostIds?: (
    state: GameState,
    playerId: PlayerId,
    cost: AbilityCost,
    sourceInstanceId: string,
  ) => AiStageCostIds | null
  resolveCardAbility: (
    state: GameState,
    playerId: PlayerId,
    card: GameCard,
  ) => AiDecision | null
  resolveSkill: (
    state: GameState,
    playerId: PlayerId,
    source: CookieInBattle,
    trigger: 'activate' | 'on-play',
  ) => AiDecision | null
  chooseReplacement: (
    state: GameState,
    playerId: PlayerId,
    level?: AiLevel,
  ) => GameCard | undefined
  /**
   * G5 可提供公開資訊導出的 Refresh 偏好；未提供時維持既有首張候選行為，
   * 讓 Lv.1/2 與既有測試策略不受影響。
   */
  chooseRefresh?: (
    state: GameState,
    playerId: PlayerId,
    level?: AiLevel,
  ) => GameCard | undefined
  chooseAttackTarget: (
    state: GameState,
    playerId: PlayerId,
  ) => CookieInBattle | undefined
}

export interface AiStageCostIds {
  paymentIds: string[]
  supportToTrashIds: string[]
  supportToHandIds: string[]
  discardHandIds: string[]
  hpToTrashTargetIds: string[]
  trashBattleCookieIds: string[]
  trashToDeckBottomIds?: string[]
}

export const chooseAiStageCostIds = (
  state: GameState,
  playerId: PlayerId,
  cost: AbilityCost,
  sourceInstanceId: string,
  universal?: PendingSelectionStrategy,
): AiStageCostIds | null => {
  const player = state.players[playerId]
  const orderedSupports = universal?.enabled
    ? universal.orderPaymentIds(
        player.supportArea.map((support) => support.card.instanceId),
      ).map((instanceId) => player.supportArea.find(
        (support) => support.card.instanceId === instanceId,
      )!)
    : player.supportArea
  const paymentIds = selectEnergyPayment(
    cost.energy ?? cost,
    orderedSupports,
  )
  if (!paymentIds) return null

  const paymentSet = new Set(paymentIds)
  const remainingSupports = player.supportArea.filter(
    (support) => !paymentSet.has(support.card.instanceId),
  )
  const supportToTrashCandidateIds = remainingSupports
    .filter(
      (support) =>
        cost.supportToTrashKeyword === undefined ||
        support.card.keywords?.includes(cost.supportToTrashKeyword),
    )
    .map((support) => support.card.instanceId)
  const supportToTrashIds = universal?.enabled
    ? universal.orderCostIds(
        supportToTrashCandidateIds,
        cost.supportToTrash ?? 0,
      )
    : supportToTrashCandidateIds.slice(0, cost.supportToTrash ?? 0)
  if (supportToTrashIds.length < (cost.supportToTrash ?? 0)) return null

  const supportToTrashSet = new Set(supportToTrashIds)
  const supportToHandCandidateIds = remainingSupports
    .filter(
      (support) =>
        !supportToTrashSet.has(support.card.instanceId) &&
        isSupportToHandCostCandidate(cost, support),
    )
    .map((support) => support.card.instanceId)
  const supportToHandIds = universal?.enabled
    ? universal.orderCostIds(
        supportToHandCandidateIds,
        cost.supportToHand ?? 0,
      )
    : supportToHandCandidateIds.slice(0, cost.supportToHand ?? 0)
  if (supportToHandIds.length < (cost.supportToHand ?? 0)) return null

  const discardCandidates = cost.discardAllHand
    ? getDiscardAllHandCostCandidates(cost, player.hand, sourceInstanceId)
    : getDiscardHandCostCandidates(cost, player.hand, sourceInstanceId)
  const discardHandIds = cost.discardAllHand
    ? []
    : universal?.enabled
      ? universal.orderCostIds(
          discardCandidates.map((card) => card.instanceId),
          cost.discardHand ?? 0,
        )
      : discardCandidates
          .slice(0, cost.discardHand ?? 0)
          .map((card) => card.instanceId)
  if (
    (!cost.discardAllHand &&
      discardHandIds.length < (cost.discardHand ?? 0)) ||
    (cost.discardAllHand && discardCandidates.length === 0)
  ) {
    return null
  }

  const hpToTrashTargetIds = chooseAiHpToTrashIds(cost, player.battleArea, sourceInstanceId, universal)
  if (!hpToTrashTargetIds) return null

  const trashBattleCookieCandidateIds = cost.trashBattleCookie
    ? getTrashBattleCookieCostCandidates(
        cost,
        player.battleArea,
        sourceInstanceId,
      )
        .map((cookie) => cookie.card.instanceId)
    : []
  const trashBattleCookieIds = cost.trashBattleCookie
    ? universal?.enabled
      ? universal.orderCostIds(
          trashBattleCookieCandidateIds,
          cost.trashBattleCookie.count,
        )
      : trashBattleCookieCandidateIds.slice(0, cost.trashBattleCookie.count)
    : []
  if (
    cost.trashBattleCookie &&
    trashBattleCookieIds.length < cost.trashBattleCookie.count
  ) {
    return null
  }

  const bottomCandidateIds = getTrashToDeckBottomCostCandidates(cost, player.discardPile).map(card => card.instanceId)
  const bottomCount = cost.trashToDeckBottom?.count ?? 0
  const trashToDeckBottomIds = universal?.enabled
    ? universal.orderCostIds(bottomCandidateIds, bottomCount)
    : bottomCandidateIds.slice(0, bottomCount)
  if (trashToDeckBottomIds.length !== bottomCount) return null

  return {
    paymentIds,
    supportToTrashIds,
    supportToHandIds,
    discardHandIds,
    hpToTrashTargetIds,
    trashBattleCookieIds,
    ...(cost.trashToDeckBottom ? { trashToDeckBottomIds } : {}),
  }
}

export const handleAiTurnState = (
  state: GameState,
  playerId: PlayerId,
  strategy: AiTurnStrategy,
): AiDecision => {
  const resolveOnPlay = (current: GameState, source: CookieInBattle): AiDecision | null =>
    strategy.currentLevel === 5 && shouldSkipFatalSelfMillOnPlay(current, playerId, source)
      ? null : strategy.resolveSkill(current, playerId, source, 'on-play')
  if (state.pendingRefresh?.playerId === playerId) {
    const candidate = strategy.chooseRefresh?.(
      state,
      playerId,
      strategy.currentLevel,
    ) ?? getRefreshCandidates(state, playerId)[0]
    if (!candidate) {
      return {
        state,
        action: 'error',
        description: 'AI 找不到可用的 Refresh 餅乾。',
        error: 'refresh-candidate-unavailable',
      }
    }
    return {
      state: applyGameCommand(state, {
        kind: 'refresh-deck',
        playerId,
        cookieInstanceId: candidate.instanceId,
        ...(strategy.shuffleSeed === undefined
          ? {}
          : { shuffleSeed: strategy.shuffleSeed }),
      }),
      action: 'refresh',
      description: `${state.players[playerId].name}使用${candidate.name}完成 Refresh。`,
    }
  }

  const replacementTask = getCurrentReplacementTask(state)
  if (
    !state.pendingOnPlay &&
    !hasPendingCardResolution(state) &&
    replacementTask?.playerId === playerId
  ) {
    const preferredReplacement = strategy.chooseReplacement(state, playerId, strategy.currentLevel)
    let replacement = strategy.currentLevel === 5 && preferredReplacement
      ? chooseReplacementAvoidingFatalRefresh(state, playerId, preferredReplacement) : preferredReplacement
    if (strategy.currentLevel === 5 && replacement) {
      const beforeView = createPlayerView(state, playerId)
      const activeModel = selectColorRoutedValueModel(beforeView, strategy.valueModels, strategy.valueModel)
      if (activeModel) {
        const candidates = state.players[playerId].hand.filter(
          (card) => card.type === 'cookie' && !card.extraDeckOrigin,
        )
        let bestCard = replacement
        let bestScore = Number.NEGATIVE_INFINITY
        for (const candidate of candidates) {
          const safeCandidate = chooseReplacementAvoidingFatalRefresh(state, playerId, candidate)
          if (!safeCandidate || safeCandidate.instanceId !== candidate.instanceId) continue
          try {
            const after = applyGameCommand(state, {
              kind: 'replace-cookie',
              playerId,
              instanceId: candidate.instanceId,
            })
            if (after === state) continue
            const afterView = createPlayerView(after, playerId)
            const domainAnchor = candidate.instanceId === replacement.instanceId ? 12 : 0
            const score =
              evaluatePlayerView(afterView) +
              domainAnchor +
              Math.tanh(evaluateBraversePpoValue(afterView, activeModel)) * 8
            if (score > bestScore) {
              bestScore = score
              bestCard = candidate
            }
          } catch {
            // ignore illegal replacement candidate
          }
        }
        replacement = bestCard
      }
    }
    if (!replacement) {
      return {
        state: applyGameCommand(state, { kind: 'skip-replacement', playerId }),
        action: 'skip-replacement',
        description: `${state.players[playerId].name}選擇不補餅乾。`,
      }
    }
    const replacedState = applyGameCommand(state, {
      kind: 'replace-cookie',
      playerId,
      instanceId: replacement.instanceId,
    })
    const replaced = replacedState.players[playerId].battleArea.find(
      (cookie) => cookie.card.instanceId === replacement.instanceId,
    )
    const onPlay =
      replaced && !replacedState.pendingRefresh
        ? resolveOnPlay(replacedState, replaced)
        : null
    return {
      state:
        onPlay?.state ??
        (replacedState.pendingOnPlay && !replacedState.pendingRefresh
          ? applyGameCommand(replacedState, {
              kind: 'skip-on-play',
              playerId,
              sourceInstanceId: replacement.instanceId,
            })
          : replacedState),
      action: 'replace-cookie',
      effectSelections: onPlay?.effectSelections,
      description: `${state.players[playerId].name}補充${replacement.name}到戰鬥區。`,
    }
  }

  if (state.pendingOnPlay?.playerId === playerId) {
    const source = state.players[playerId].battleArea.find(
      (cookie) =>
        cookie.card.instanceId === state.pendingOnPlay?.sourceInstanceId,
    )
    const onPlay = source
      ? resolveOnPlay(state, source)
      : null
    return (
      onPlay ?? {
        state: applyGameCommand(state, {
          kind: 'skip-on-play',
          playerId,
          sourceInstanceId: state.pendingOnPlay.sourceInstanceId,
        }),
        action: 'idle',
        description: `${state.players[playerId].name}未發動登場效果。`,
      }
    )
  }

  if (
    state.pendingRefresh ||
    hasPendingCardResolution(state) ||
    state.pendingReplacement ||
    state.activePlayerId !== playerId
  ) {
    return {
      state,
      action: 'idle',
      description: `${state.players[playerId].name}等待行動。`,
    }
  }

  if (state.phase === 'active' || state.phase === 'draw') {
    return {
      state: applyGameCommand(state, { kind: 'advance-phase', playerId }),
      action: 'advance-phase',
      description: `${state.players[playerId].name}推進回合階段。`,
    }
  }

  const player = state.players[playerId]
  if (state.phase === 'support') {
    if (!state.supportPlacedThisTurn && player.hand.length > 0) {
      // 評估哪張手牌最適合放到支援區
      // 優先放非餅乾卡（物品、陷阱、階段），再考慮能量需求
      const nonCookieCards = player.hand.filter((card) => card.type !== 'cookie')
      let supportCard: GameCard

      if (nonCookieCards.length > 0) {
        // 計算目前支援區每種能量的數量
        const energyCount: Record<string, number> = {}
        for (const s of player.supportArea) {
          const color = s.card.energyColor ?? 'wild'
          energyCount[color] = (energyCount[color] || 0) + 1
        }

        // 找出手牌中能量顏色最稀缺的非餅乾卡
        supportCard = nonCookieCards.sort((a, b) => {
          const aColor = a.energyColor ?? 'wild'
          const bColor = b.energyColor ?? 'wild'
          const aCount = energyCount[aColor] ?? 0
          const bCount = energyCount[bColor] ?? 0
          return aCount - bCount // 稀缺的排前面
        })[0]
      } else {
        supportCard = player.hand[0]
      }

      return {
        state: applyGameCommand(state, {
          kind: 'place-support',
          playerId,
          instanceId: supportCard.instanceId,
        }),
        action: 'place-support',
        description: `${player.name}將${supportCard.name}配置到支援區。`,
      }
    }
    return {
      state: applyGameCommand(state, { kind: 'advance-phase', playerId }),
      action: 'advance-phase',
      description: `${player.name}進入主要階段。`,
    }
  }

  if (state.phase === 'main') {
    const stageCard = player.hand.find((card) => card.type === 'stage' && card.stageAbility)
    if (stageCard?.stageAbility) {
      const paymentIds = selectEnergyPayment(
        stageCard.stageAbility.placementCost,
        player.supportArea,
      )
      if (paymentIds) {
        return {
          state: applyGameCommand(state, {
            kind: 'play-stage',
            playerId,
            instanceId: stageCard.instanceId,
            paymentIds,
          }),
          action: 'play-stage',
          description: `${player.name}放置${stageCard.name}。`,
        }
      }
    }

    const stageSource = getStageActivationSource(state, playerId)
    if (stageSource && canActivateStage(state, playerId)) {
      const { stage, ability } = stageSource
      const costIds = strategy.chooseStageCostIds
        ? strategy.chooseStageCostIds(
            state,
            playerId,
            ability.cost,
            stage.card.instanceId,
          )
        : chooseAiStageCostIds(
            state,
            playerId,
            ability.cost,
            stage.card.instanceId,
          )
      if (costIds) {
        const context = {
          sourcePlayerId: playerId,
          sourceInstanceId: stage.card.instanceId,
        }
        const activated = activateStage(
          state,
          playerId,
          costIds.paymentIds,
          costIds.supportToTrashIds,
          costIds.supportToHandIds,
          costIds.discardHandIds,
          costIds.hpToTrashTargetIds,
          costIds.trashBattleCookieIds,
          costIds.trashToDeckBottomIds ?? [],
        )
        const stageShuffle =
          strategy.shuffleSeed === undefined
            ? undefined
            : createSeededShuffle(strategy.shuffleSeed)
        const sim = simulateAbilityEffects(
          activated,
          context,
          ability.effects,
          strategy.chooseEffectTargets,
          (effect, targetIds) => {
            // An HP-cost Cookie may leave play during payment. A required
            // cost-selected target then has no recipient; do not execute this
            // hypothetical Stage with an illegal empty target list.
            if ('target' in effect && effect.target?.costSelected &&
                targetIds.length < effect.target.min) return false
            return !(
              (effect.kind === 'support-to-hand' ||
                effect.kind === 'support-to-trash' ||
                effect.kind === 'trash-to-support') &&
              targetIds.length < effect.amount
            )
          },
          {
            sourceInstanceId: stage.card.instanceId,
            paymentIds: costIds.paymentIds,
          },
          stageShuffle,
          strategy.chooseEffectMode,
        )
        // Attack permission does not constrain stages. Still preserve resources
        // when a simple energy payment produces no effect or no safe draw.
        // Other costs may themselves have useful zone/HP consequences.
        const simpleCost = Object.entries(ability.cost).every(([key, value]) =>
          value === undefined || key === 'energy' || (key === 'discardHand' && value === 0))
        const hasNoEffect = simpleCost && sim.effectSelections.length === 0 && !ability.specialVictory
        const onlyDraw = ability.effects.length === 1 && ability.effects[0].kind === 'draw-up-to'
          ? ability.effects[0] : undefined
        const hasNoSafeDraw = simpleCost && onlyDraw &&
          selectSafeOptionalDrawCount(createPlayerView(activated, playerId), onlyDraw.max) === 0
        if (!sim.aborted && !hasNoEffect && !hasNoSafeDraw) {
          return {
            state: applyGameCommand(
              state,
              {
                kind: 'activate-stage',
                playerId,
                paymentIds: costIds.paymentIds,
                supportToTrashIds: costIds.supportToTrashIds,
                supportToHandIds: costIds.supportToHandIds,
                discardHandIds: costIds.discardHandIds,
                hpToTrashTargetIds: costIds.hpToTrashTargetIds,
                trashBattleCookieIds: costIds.trashBattleCookieIds,
                ...(costIds.trashToDeckBottomIds ? { trashToDeckBottomIds: costIds.trashToDeckBottomIds } : {}),
                effectTargets: sim.effectTargets,
                chooseOneModes: sim.chooseOneModes,
              },
              { shuffleSeed: strategy.shuffleSeed },
            ),
            action: 'activate-stage',
            description: `${player.name}啟動${stage.card.name}。`,
            effectSelections: sim.effectSelections,
          }
        }
      }
    }

    for (const card of player.hand) {
      const itemDecision = strategy.resolveCardAbility(
        state,
        playerId,
        card,
      )
      if (itemDecision) return itemDecision
    }

    if (player.battleArea.length < 2) {
      const profile = getMatchupProfile(state, playerId)
      const handQuality = evaluateHandQuality(player.hand, profile)

      // 只有手牌品質足夠時才部署
      if (handQuality >= 30) {
        const deployable = chooseBestCookieToDeploy(
          player.hand.filter(
            (card) =>
              !(card.type === 'cookie' && card.extraDeckOrigin) &&
              !shouldAvoidFlipDeployment(state, playerId, card) &&
              !(
                strategy.conservativeDeployment &&
                shouldAvoidLv5SecondDeployment(state, playerId, card, {
                  confirmedCombo:
                    strategy.strategyMemory?.activeCombo?.payoffCardId === card.id,
                })
              ),
          ),
          profile,
        )
        if (deployable) {
          const deployedState = applyGameCommand(state, {
            kind: 'deploy-cookie',
            playerId,
            instanceId: deployable.instanceId,
          })
          const deployed = deployedState.players[playerId].battleArea.find(
            (cookie) => cookie.card.instanceId === deployable.instanceId,
          )
          const onPlay = deployed
            ? resolveOnPlay(deployedState, deployed)
            : null
          return {
            state:
              onPlay?.state ??
              (deployedState.pendingOnPlay
                ? applyGameCommand(deployedState, {
                    kind: 'skip-on-play',
                    playerId,
                    sourceInstanceId: deployable.instanceId,
                  })
                : deployedState),
            action: 'deploy-cookie',
            description: onPlay
              ? `${player.name}讓${deployable.name}登場並發動 OnPlay。`
              : `${player.name}讓${deployable.name}登場。`,
            effectSelections: onPlay?.effectSelections,
          }
        }
      }

      // EXTRA Deck 與手牌不共用資訊區或牌組額度。當一般手牌沒有可取用的
      // 部署時，依既有的通用 Cookie 評分選擇一張已通過規則層條件檢查的
      // 直接登場 EXTRA；不以 BS8 卡號硬編碼策略。
      const eligibleExtraCards = (player.extraDeck ?? []).filter((card) =>
        canPlayExtraDeckCookie(state, playerId, card.instanceId),
      )
      const selectedExtraCookie = chooseBestCookieToDeploy(
        eligibleExtraCards.map(materializeExtraDeckCookie),
        profile,
      )
      const selectedExtraCard = selectedExtraCookie
        ? eligibleExtraCards.find(
            (card) => card.instanceId === selectedExtraCookie.instanceId,
          )
        : undefined
      if (selectedExtraCard) {
        const deployedState = applyGameCommand(state, {
          kind: 'play-extra-deck-cookie',
          playerId,
          instanceId: selectedExtraCard.instanceId,
        })
        const deployed = deployedState.players[playerId].battleArea.find(
          (cookie) => cookie.card.instanceId === selectedExtraCard.instanceId,
        )
        const onPlay = deployed
          ? resolveOnPlay(deployedState, deployed)
          : null
        return {
          state:
            onPlay?.state ??
            (deployedState.pendingOnPlay
              ? applyGameCommand(deployedState, {
                  kind: 'skip-on-play',
                  playerId,
                  sourceInstanceId: selectedExtraCard.instanceId,
                })
              : deployedState),
          action: 'deploy-cookie',
          description: onPlay
            ? `${player.name}從 EXTRA Deck 讓${selectedExtraCard.name}登場並發動 OnPlay。`
            : `${player.name}從 EXTRA Deck 讓${selectedExtraCard.name}登場。`,
          effectSelections: onPlay?.effectSelections,
        }
      }
    }

    for (const source of getActivatableSkillSources(player)) {
      const skillDecision = strategy.resolveSkill(
        state,
        playerId,
        source,
        'activate',
      )
      if (skillDecision) return skillDecision
    }

    if (canAttack(state)) {
      const target = strategy.chooseAttackTarget(state, playerId)
      if (target) {
        // 選擇最適合攻擊此目標的餅乾（優先選能一擊擊殺的）
        const eligibleAttackers = player.battleArea.filter((attacker) => {
          if (
            attacker.rested ||
            attacker.card.nonAttackable ||
            isCookieAttackRestricted(state, playerId, attacker)
          ) return false
          if (
            state.attackDisabledUntilTurn?.[attacker.card.instanceId] ===
            state.turnNumber
          )
            return false
          const discardRequirement = getAttackDiscardRequirement(
            state,
            playerId,
            attacker.card.instanceId,
          )
          if (discardRequirement && player.hand.length < discardRequirement.count) return false
          const paymentIds = selectEnergyPayment(
            getAttackEnergyCostForState(state, attacker.card.instanceId),
            player.supportArea,
          )
          return !!paymentIds
        })

        if (eligibleAttackers.length > 0) {
          // 按攻擊力排序，優先選能一擊擊殺的
          const sortedAttackers = [...eligibleAttackers].sort((a, b) => {
            const aCanKill = (a.card.attack ?? 0) >= target.hpCards.length
            const bCanKill = (b.card.attack ?? 0) >= target.hpCards.length
            if (aCanKill && !bCanKill) return -1
            if (!aCanKill && bCanKill) return 1
            return (b.card.attack ?? 0) - (a.card.attack ?? 0)
          })

          for (const attacker of sortedAttackers) {
            const paymentIds = selectEnergyPayment(
              getAttackEnergyCostForState(state, attacker.card.instanceId),
              player.supportArea,
            )
            if (paymentIds) {
              return {
                state: applyGameCommand(state, {
                  kind: 'declare-attack',
                  playerId,
                  attackerInstanceId: attacker.card.instanceId,
                  targetInstanceId: target.card.instanceId,
                  supportPaymentIds: paymentIds,
                }),
                action: 'attack',
                description: `${player.name}以${attacker.card.name}攻擊${target.card.name}。`,
              }
            }
          }
        }
      }
    }

    return {
      state: applyGameCommand(state, { kind: 'advance-phase', playerId }),
      action: 'advance-phase',
      description: `${player.name}結束主要階段。`,
    }
  }

  if (state.phase === 'end') {
    const advanced = advancePhase(state)
    // 結束階段效果可能先建立 pendingAbilityEffect（例如 BS5-066）。
    // 預覽結果若已產生新狀態，必須真正送出 advance-phase，讓 dispatcher
    // 下一步接手 AI 的效果決策；只把它視為 idle 會遺失 pending 狀態並卡死。
    if (advanced === state) {
      return {
        state,
        action: 'idle',
        description: `${player.name}等待結算結束階段效果。`,
      }
    }
    return {
      state: applyGameCommand(state, { kind: 'advance-phase', playerId }),
      action: 'advance-phase',
      description: `${player.name}結束回合。`,
    }
  }

  return {
    state: applyGameCommand(state, { kind: 'advance-phase', playerId }),
    action: 'advance-phase',
    description: `${player.name}結束回合。`,
  }
}
