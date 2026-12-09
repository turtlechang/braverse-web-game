import { commandFromLogEntry } from '../replay'
import { applyGameCommand, getPendingDecision, hasActiveEffectOrder, type AttackCommand, type PlayerActionCommand } from '../commands'
import { canActivateStage, getStageActivationSource } from '../card-abilities'
import { createPublicAttackAllocationForecast, hasKnownColorComposition } from './attack-allocation'
import { forecastPublicAttackAftereffectValue } from './optional-attack-aftereffect'
import { previewMandatoryExtraPlay, previewMandatoryExtraState } from './mandatory-extra-preview'
import { improvesPublicExtraSurvival } from './strategy/extra-survival-exchange'
import { scoreNextTurnBreakThreat } from './strategy/next-turn-break-threat'
import { evaluatePublicMinimaxCounterplay } from './strategy/lv5-minimax'
import { getAttackEnergyCost, selectEnergyPayment } from '../energy'
import { addsPaidExtraKnockout, extraMayReachBreakLimit, losesAvailableAttackCost, losesAvailableSkill, losesReadyAttacker } from './strategy/extra-attack-cost-conflict'
import { searchAwakenOpportunityCost } from './strategy/awaken-opportunity'
import { publicMillPressure, publicMillRefreshValue } from './strategy/mill-pressure'
import { purpleDeploymentOpportunityCost, purpleUnreadyDeploymentRisk } from './purple-deployment-opportunity'
import { mandatorySelfMillAttackRisk } from './strategy/self-mill-risk'
import { YELLOW_BLACK_ARENA_EXPERIMENT } from './yellow-black-arena-experiment'
import { forecastPublicSupportReentry } from './support-reentry-followup'
import { getAttackDamageAgainst, isOpponentDamagePrevented } from '../effects'
import { getPlayableTrapCostOption } from '../battle'
import { getCookieEffectiveLevel, getOpponentId } from '../helpers'
import { getLegalTurnCommands } from '../legal-actions'
import { canActivateCookieSkill, getActivatableSkillSources } from '../skills'
import { maskGameStateForViewer } from '../masked-state'
import { getRefreshCandidates, refreshDeck } from '../refresh'
import { createPlayerView } from '../player-view'
import { hasBlockingPending } from '../pending'
import type { PlayerView } from '../player-view'
import type { GameState, PlayerId } from '../types'
import type { AiDecision } from './types'
import { scoreAction, type ActionScoreBreakdown } from './strategy/action-score'
import {
  applyChosenTurnCommand,
  commandActionTypes,
  describeCommand,
} from './random-turn-handler'
import {
  actionIdentityFromCommand,
  capabilityTimingFromCommand,
  createLv3ContextForView,
  legalActionIdentityKey,
  scoreLv3ActionCandidate,
  selectBestLv3Action,
  type ScoredLv3ActionCandidate,
} from './strategy/lv3-strategy'
import {
  createKnowledgeStateFromPlayerView,
  getKnownDeckFacts,
  synchronizeKnowledgeWithPlayerView,
  type KnowledgeState,
} from './strategy/knowledge-state'
import {
  DEFAULT_LV4_SEARCH_OPTIONS,
  DEFAULT_LV5_SEARCH_OPTIONS,
  searchLv4Commands,
  selectLv4StrategicContribution,
  type Lv4SearchHooks,
} from './strategy/lv4-search'
import { createLv4SearchTelemetry } from './strategy/search-telemetry'
import { handleAiTurnState, type AiTurnStrategy } from './turn-handler'
import {
  assessLv5Deployment,
  isAllowedAiDeploymentCommand,
} from './deployment-policy'
import {
  evaluatePublicResponseMinimax,
  type OpponentResponseEstimate,
} from './strategy/opponent-response'
import { assessLv5DefensiveReserve } from './strategy/defensive-reserve'
import {
  assessLv5EndgameSurvival,
  type EndgameSurvivalAssessment,
} from './strategy/endgame-survival'
import { scoreIntentContinuity } from './strategy/session'
import { scoreTournamentExperience } from './strategy/tournament-experience'
import { assessResourceReservation, deriveResourceReservation } from './strategy/resource-reservation'
import { createGreenSupportRaceScorer } from './strategy/green-support-race'
import {
  forecastOpponentEndgame,
  type OpponentEndgameForecast,
} from './strategy/endgame-forecast'
import {
  capabilitiesForVisibleCard,
  deriveTacticalPlan,
  findVisibleSelfCard,
  isPotentialSetupCandidateEligible,
  isPotentialSetupPlanSelected,
  type ActionablePayoffSource,
  type TacticalPlan,
} from './strategy/tactical-plans'
import { isLowOutputCardActionEligible } from './strategy/low-output-card-action'
import { assessBreakHandoffRoot } from './strategy/break-handoff'
import { isHandPressureRootCandidateEligible } from './strategy/hand-pressure'
import { evaluateBraversePpoValue } from './strategy/ppo-braverse'
import { selectColorRoutedValueModel } from './strategy/color-value-router'
import type { AiRootCandidateScore } from './strategy/tournament-experience'
import {
  evaluatePlayerView,
  evaluatePlayerViewBreakdown,
  type PublicStateEvaluationBreakdown,
} from './strategy/state-evaluation'

// 保留既有公開匯出，讓 Lv.3 測試與其他呼叫端不必改變 import 路徑。
export { evaluatePlayerView, evaluatePlayerViewBreakdown }
export type { PublicStateEvaluationBreakdown }

/** 僅使用觀察者可見狀態，補足核心 command 列舉未包含的場景能力。 */
export const publicStageActivationPayoffs = (
  state: GameState,
  playerId: PlayerId,
): ActionablePayoffSource[] => {
  const masked = maskGameStateForViewer(state, playerId)
  const source = getStageActivationSource(masked, playerId)
  if (!source || source.ownerId !== playerId || !canActivateStage(masked, playerId)) return []
  return [{ cardId: source.stage.card.id, sourceInstanceId: source.stage.card.instanceId,
    actionKind: 'activate-stage', timing: 'activate' }]
}

/**
 * 攻擊指令採期望值啟發式：套用後戰局停在待回應階段，直接評分
 * 會低估攻擊價值，因此以「預期傷害／斬殺」加成計分。攻擊力與
 * 目標剩餘 HP 張數皆為公開資訊。
 */
const attackBonus = (
  state: GameState,
  playerId: PlayerId,
  command: AttackCommand,
  lv5TargetScoring = false,
): number => {
  const opponentId: PlayerId =
    playerId === 'player-one' ? 'player-two' : 'player-one'
  const target = state.players[opponentId].battleArea.find(
    (cookie) => cookie.card.instanceId === command.targetInstanceId,
  )
  if (!target) return 0
  const damage = getAttackDamageAgainst(state, command.attackerInstanceId, command.targetInstanceId)
  const lethal = target.hpCards.length <= damage
  const bonus = lethal
    ? 350 + getCookieEffectiveLevel(target) * 30
    : Math.min(damage, target.hpCards.length) * 30
  const priorDamage = Math.max(0, target.card.hp - target.hpCards.length)
  const focusFireBonus = lethal ? 0 : Math.min(priorDamage, 3)
  let lv5Bonus = 0
  if (lv5TargetScoring && damage > 0) {
    const targetAtk = target.card.nonAttackable ? 0 : (target.card.attack ?? 0)
    const multiTarget = state.players[opponentId].battleArea.length >= 2
    if (lethal) {
      const overkill = Math.max(0, damage - target.hpCards.length)
      const oppBreak = state.players[opponentId].breakArea.reduce((s, c) => s + c.level, 0)
      const nearWinBonus = oppBreak + getCookieEffectiveLevel(target) >= 8 ? 35 : 0
      lv5Bonus += targetAtk * 8 - overkill * 4 + nearWinBonus
    } else if (multiTarget) {
      lv5Bonus += Math.min(priorDamage, 4) * 5 + targetAtk * 3
      if (target.hpCards.length - damage === 1) {
        lv5Bonus += 8
      }
    }
  }
  return bonus + focusFireBonus + lv5Bonus - command.supportPaymentIds.length * 6
}

/**
 * 技能效果加成：比較技能發動前後的場面差異，回傳與 attackBonus
 * 同量級的效果價值，讓技能候選能與攻擊候選公平競爭。
 *
 * 只使用公開資訊（PlayerView 內的 self/opponent 戰鬥區）。
 */
const skillEffectBonus = (
  preState: GameState,
  postState: GameState,
  playerId: PlayerId,
  settledSelfResourcesAlreadyScored = false,
): number => {
  const opponentId: PlayerId =
    playerId === 'player-one' ? 'player-two' : 'player-one'
  const preSelf = preState.players[playerId].battleArea
  const postSelf = postState.players[playerId].battleArea
  const preOpp = preState.players[opponentId].battleArea
  const postOpp = postState.players[opponentId].battleArea

  let bonus = 0

  // 移除對手戰鬥區餅乾（每個 +70：含 60 board + 10 initiative）
  const removedOpp = preOpp.filter(
    (c) => !postOpp.find((p) => p.card.instanceId === c.card.instanceId),
  )
  bonus += removedOpp.length * 70

  // Lv.5 resolved root abilities already include HP and hand changes in the
  // state delta. Adding them again rewards support-return costs as card draw
  // and can repeatedly trade the sole support for non-urgent HP padding.
  // Forecasts and legacy levels retain their existing effect valuation.
  if (!settledSelfResourcesAlreadyScored) {
    const selfHpBefore = preSelf.reduce((s, c) => s + c.hpCards.length, 0)
    const selfHpAfter = postSelf.reduce((s, c) => s + c.hpCards.length, 0)
    bonus += Math.max(0, selfHpAfter - selfHpBefore) * 25

    const handBefore = preState.players[playerId].hand.length
    const handAfter = postState.players[playerId].hand.length
    bonus += Math.max(0, handAfter - handBefore) * 6
  }

  // 對手破壞區推進（每級 +20）
  const oppBreakBefore = preState.players[opponentId].breakArea.reduce(
    (s, c) => s + c.level,
    0,
  )
  const oppBreakAfter = postState.players[opponentId].breakArea.reduce(
    (s, c) => s + c.level,
    0,
  )
  bonus += Math.max(0, oppBreakAfter - oppBreakBefore) * 20

  // 清除所有對手戰鬥區餅乾（額外 +40 戰略價值）
  if (preOpp.length > 0 && postOpp.length === 0) {
    bonus += 40
  }

  // 計算對手戰鬥區受到的總傷害（剩餘 HP 差異）
  let totalDamage = 0
  for (const pre of preOpp) {
    const post = postOpp.find(
      (p) => p.card.instanceId === pre.card.instanceId,
    )
    if (post) {
      totalDamage += Math.max(0, pre.hpCards.length - post.hpCards.length)
    } else {
      // 被移除 = 傷害至少等於其剩餘 HP
      totalDamage += pre.hpCards.length
    }
  }
  // 非擊倒傷害每點 +15（接近擊倒的累積價值，與 attackBonus 同量級）
  bonus += totalDamage * 15

  return bonus
}

/** Value an affordable public On Play continuation without settling real state. */
export const forecastPaidExtraAttack = (
  state: GameState, playerId: PlayerId, command: PlayerActionCommand,
  knowledgeState?: KnowledgeState,
  before?: GameState,
): ActionScoreBreakdown['contributions'][number] | null => {
  if (command.kind !== 'play-extra-deck-cookie') return null
  const extra = state.players[playerId].extraDeck?.find(card => card.instanceId === command.instanceId)
  const blueHandExtra = extra?.cardColor === 'blue' && (extra.extraDeckPlayCost?.discardHand ?? 0) > 0 &&
    !extra.extraDeckPlayCost?.trashBattleCookie
  if (!extra || (extra.cardColor !== 'purple' && !blueHandExtra)) return null
  if (blueHandExtra && (typeof extra.hp !== 'number' || extra.hp <= 0 ||
      state.players[playerId].deck.length <= extra.hp)) return null
  const paid = previewMandatoryExtraState(state, playerId, knowledgeState, { requireAttackPayment: true })
  if (!paid || hasBlockingPending(paid) || (blueHandExtra && hasActiveEffectOrder(paid))) return null
  let amount = 0
  for (const attack of getLegalTurnCommands(paid, playerId)) {
    if (attack.kind !== 'attack' || attack.attackerInstanceId !== command.instanceId ||
        isOpponentDamagePrevented(paid, attack.targetInstanceId, playerId)) continue
    amount = Math.max(amount, attackBonus(paid, playerId, attack) + lethalDetectionBonus(paid, playerId, attack))
  }
  // This is an alternative first attack, not a second free attack added to
  // an existing winning line. Credit only the improvement over attacks that
  // are already legal before paying away the material.
  let priorAttack = 0
  // The new blue path only compares attacks using the same information that
  // the player can observe. Keep the existing purple path unchanged.
  const prior = before && blueHandExtra ? maskGameStateForViewer(before, playerId) : before
  if (prior) for (const attack of getLegalTurnCommands(prior, playerId)) {
    if (attack.kind !== 'attack' || isOpponentDamagePrevented(prior, attack.targetInstanceId, playerId)) continue
    priorAttack = Math.max(priorAttack, attackBonus(prior, playerId, attack) + lethalDetectionBonus(prior, playerId, attack))
  }
  // A pending EXTRA entry still precedes the opponent's actual responses.
  // Keep the speculative continuation below a directly available knockout.
  amount = Math.min(120, Math.max(0, amount - priorAttack))
  return amount > 0 ? { id: 'on-play-followup', amount,
    detail: '強制 EXTRA 付款後首次普通攻擊相對現有可支付攻擊的增量；未執行攻擊、陷阱、FLIP 或 Then，非保證擊倒／勝利。' } : null
}

const forecastOnPlayResourceFollowup = (
  state: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
  resolveSkill: AiTurnStrategy['resolveSkill'],
  before?: GameState,
): ActionScoreBreakdown['contributions'][number] | null => {
  if (command.kind !== 'deploy-cookie' ||
      state.pendingOnPlay?.sourceInstanceId !== command.instanceId ||
      state.pendingOnPlay.playerId !== playerId) return null
  // Resolve only a masked forecast. Hidden HP can contain a rescuing FLIP;
  // this estimates a continuation, never a guaranteed win or actual settlement.
  const masked = maskGameStateForViewer({ ...state, commandLog: undefined }, playerId)
  const source = masked.players[playerId].battleArea.find(
    cookie => cookie.card.instanceId === command.instanceId,
  )
  const skill = source?.card.skill
  if (!source || skill?.trigger !== 'on-play' || skill.effects.length === 0 ||
      skill.effects.some(effect => {
        if (effect.kind === 'damage') return effect.condition !== undefined
        const publicResource = effect.kind === 'draw-up-to' || effect.kind === 'trash-to-hand' ||
          (effect.kind === 'draw' && (effect.side === undefined || effect.side === 'self'))
        return !publicResource || (effect.condition !== undefined && effect.condition.kind !== 'hand-count-at-most')
      })) return null
  const allowedCosts = new Set(['energy', 'discardHand', 'discardHandColor', 'discardHandCookieOnly'])
  if (Object.entries(skill.cost).some(([key, value]) =>
    value !== undefined && !allowedCosts.has(key),
  ) || !canActivateCookieSkill(masked, playerId, command.instanceId, 'on-play')) return null
  let followup = resolveSkill(masked, playerId, source, 'on-play')
  if (!followup || followup.action !== 'activate-skill') return null
  if (followup.state.pendingRefresh) return null
  const pendingDraw = followup.state.pendingDrawUpTo
  if (pendingDraw) {
    // Drawing unknown backs values quantity only. Do not model a Refresh or
    // its additional costs as if the whole resource continuation had settled.
    if (pendingDraw.playerId !== playerId || pendingDraw.max >= masked.players[playerId].deck.length) return null
    followup = { ...followup, state: applyGameCommand(followup.state, {
      kind: 'resolve-draw-up-to', playerId, drawCount: pendingDraw.max,
    }) }
  }
  if (followup.state.pendingRefresh) return null
  // Deployment already has its own score. Value the net resource change of
  // deployment + On Play, rather than treating a spent hand card as free.
  const effectBonus = before
    ? skillEffectBonus(before, followup.state, playerId) - skillEffectBonus(before, masked, playerId)
    : skillEffectBonus(masked, followup.state, playerId)
  const amount = Math.min(200, Math.max(0,
    evaluatePlayerView(createPlayerView(followup.state, playerId)) -
    evaluatePlayerView(createPlayerView(masked, playerId)) +
    effectBonus + onPlayHandPenaltyRefund(before, masked, followup.state, playerId, command.kind),
  ))
  return amount > 0 ? {
    id: 'on-play-followup', amount,
    detail: '條件式登場續接：按公開資源估計傷害、抽牌張數與棄牌回收，合併登場消耗計分；未知牌面與 HP／FLIP 不視為保證收益，實際效果仍另行結算。',
  } : null
}

// Root-only support reservation, assessed from the current visible state.
const purpleLastReplacementPenalty = (before: GameState, playerId: PlayerId, command: PlayerActionCommand): number => {
  if (before.phase !== 'support' || command.kind !== 'place-support') return 0
  const own = before.players[playerId], known = [...own.hand, ...own.battleArea.map(cookie => cookie.card),
    ...own.supportArea.map(support => support.card), ...own.breakArea, ...own.discardPile, ...(own.stage ? [own.stage.card] : [])]
  const colored = known.filter(card => (card.cardColor ?? card.energyColor) !== undefined)
  if (colored.length < 3 || colored.filter(card => (card.cardColor ?? card.energyColor) === 'purple').length / colored.length < .6) return 0
  const cookies = own.hand.filter(card => card.type === 'cookie' && !card.extraDeckOrigin)
  if (cookies.length !== 1 || !own.hand.some(card => card.type !== 'cookie')) return 0
  if (own.battleArea.length !== 1 || own.battleArea[0].hpCards.length !== 1) return 0
  if (own.breakArea.reduce((sum, card) => sum + card.level, 0) + getCookieEffectiveLevel(own.battleArea[0]) >= 10) return 0
  const opponent = createPlayerView(before, playerId).opponent
  const threatened = opponent.battleArea.some(cookie => {
    if (cookie.card.nonAttackable || cookie.card.attack <= 0) return false
    if (!cookie.rested) return true
    if (cookie.nextActivePhasePrevented || cookie.activePhasePreventedBySkill) return false
    return cookie.nextActivePhaseDiscardToActivate === undefined || cookie.nextActivePhaseDiscardToActivate <= opponent.handCount
  })
  if (!threatened) return 0
  if (cookies[0].instanceId === command.instanceId) return 180
  const publicState = maskGameStateForViewer(before, playerId)
  const payableTraps = publicState.players[playerId].hand.filter(card =>
    card.type === 'trap' && card.trap && getPlayableTrapCostOption(publicState, playerId, card.trap, card.instanceId) !== null)
  return payableTraps.length === 1 && payableTraps[0].instanceId === command.instanceId ? 240 : 0
}

// Only count a Refresh as certain defeat when every actual legal choice
// immediately loses in the masked rules state. Normal Refresh exceptions,
// including passive prevention and altered counts, remain rule-owned.
const guaranteedFatalRefresh = (before: GameState, after: GameState, playerId: PlayerId): boolean => {
  if (before.phase !== 'main' || after.pendingRefresh?.playerId !== playerId) return false
  if (after.players[playerId].breakArea.reduce((n, card) => n + card.level, 0) < 9) return false
  const masked = maskGameStateForViewer(after, playerId), choices = getRefreshCandidates(masked, playerId)
  if (masked.players[playerId].deck.length > 0 || choices.length === 0) return false
  // Any higher-priority pending decision could change the Refresh state first.
  if (getPendingDecision(masked) !== null) return false
  const passives = (id: PlayerId) => masked.players[id].battleArea.flatMap(cookie => {
    const skill = cookie.card.skill
    return skill?.trigger === 'passive' ? [...skill.effects, ...(skill.passiveEffects ?? [])] : []
  })
  if (passives(playerId).some(effect => effect.kind === 'prevent-refresh-cookie-break')) return false
  const override = passives(getOpponentId(playerId)).find(effect => effect.kind === 'refresh-cookie-break-count')
  const count = override?.kind === 'refresh-cookie-break-count' ? Math.max(1, override.count) : 1
  if (choices.length < count) return false
  return choices.every(cookie => {
    const result = refreshDeck(masked, playerId, cookie.instanceId, cards => cards)
    return result.status === 'finished' && result.result?.loserId === playerId && result.result.reason === 'break-level-limit'
  })
}

/** Keep the adopted black guard's public composition and proof unchanged. */
export const blackFatalRefresh = (before: GameState, after: GameState, playerId: PlayerId): boolean => {
  const own = before.players[playerId]
  const known = [...own.hand, ...own.battleArea.map(cookie => cookie.card), ...own.supportArea.map(support => support.card),
    ...own.breakArea, ...own.discardPile, ...(own.stage ? [own.stage.card] : [])]
  const colored = known.filter(card => (card.cardColor ?? card.energyColor) !== undefined)
  return colored.length >= 3 && colored.filter(card => (card.cardColor ?? card.energyColor) === 'black').length / colored.length >= .6 &&
    guaranteedFatalRefresh(before, after, playerId)
}

/** A voluntary blue/purple deployment must not pay HP with a proven fatal Refresh. */
export const bluePurpleFatalRefresh = (before: GameState, after: GameState, playerId: PlayerId): boolean =>
  (hasKnownColorComposition(before, playerId, 'blue') || hasKnownColorComposition(before, playerId, 'purple')) &&
  guaranteedFatalRefresh(before, after, playerId)

/** Conditional Special Play payoff after the real On Play/replacement decisions.
 * Only the masked forecast is advanced; real Trap/FLIP responses remain open.
 */
export const forecastOnPlayFollowup = (
  state: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
  resolveSkill: AiTurnStrategy['resolveSkill'],
  before?: GameState,
): ActionScoreBreakdown['contributions'][number] | null => {
  const resource = forecastOnPlayResourceFollowup(state, playerId, command, resolveSkill, before)
  if (command.kind !== 'deploy-cookie' || !command.specialPlayCookieInstanceIds?.length ||
      state.pendingOnPlay?.playerId !== playerId ||
      state.pendingOnPlay.sourceInstanceId !== command.instanceId) return resource

  let forecast = maskGameStateForViewer({ ...state, commandLog: undefined }, playerId)
  const opponentId = playerId === 'player-one' ? 'player-two' : 'player-one'
  const breakLevel = forecast.players[opponentId].breakArea.reduce((sum, card) => sum + card.level, 0)
  if (!forecast.players[opponentId].battleArea.some(target =>
    breakLevel + getCookieEffectiveLevel(target) >= 10,
  )) return resource
  const source = forecast.players[playerId].battleArea.find(cookie => cookie.card.instanceId === command.instanceId)
  const skill = source?.card.skill
  // Exclude conditional/mixed effects and attacks whose Then needs more choices.
  if (!source || skill?.trigger !== 'on-play' || skill.effects.length !== 1 ||
      skill.effects[0].kind !== 'damage' || skill.effects[0].condition ||
      source.card.attackEffects?.length) return resource
  const knownCosts = new Set(['energy', 'discardHand', 'discardHandColor', 'discardHandCookieOnly'])
  if (Object.entries(skill.cost).some(([key, value]) =>
    value !== undefined && !knownCosts.has(key),
  )) return resource
  const resolved = canActivateCookieSkill(forecast, playerId, command.instanceId, 'on-play')
    ? resolveSkill(forecast, playerId, source, 'on-play') : null
  forecast = resolved?.action === 'activate-skill' ? resolved.state : applyGameCommand(forecast, {
    kind: 'skip-on-play', playerId, sourceInstanceId: command.instanceId,
  })
  for (let count = 0; forecast.pendingReplacement && count < 4; count++) {
    const skip = getLegalTurnCommands(forecast, playerId).find(candidate => candidate.kind === 'skip-replacement')
    if (!skip) return resource
    forecast = applyGameCommand(forecast, skip)
  }
  if (hasBlockingPending(forecast) || forecast.status !== 'playing') return resource
  let amount = 0
  for (const attack of getLegalTurnCommands(forecast, playerId)) {
    if (attack.kind !== 'attack' || attack.attackerInstanceId !== command.instanceId) continue
    const target = forecast.players[opponentId].battleArea.find(cookie => cookie.card.instanceId === attack.targetInstanceId)
    if (!target || breakLevel + getCookieEffectiveLevel(target) < 10 ||
        target.hpCards.length > getAttackDamageAgainst(forecast, command.instanceId, attack.targetInstanceId)) continue
    amount = Math.max(amount, attackBonus(forecast, playerId, attack) + lethalDetectionBonus(forecast, playerId, attack))
  }
  return amount > 0 ? {
    id: 'on-play-followup', amount: Math.max(resource?.amount ?? 0, amount),
    detail: '條件式特殊登場續接：依公開 HP 與實際剩餘支付資源預估後續補刀，真正陷阱／FLIP 回應仍另行結算。',
  } : resource
}

/** An attack can rest supports that a later Activate removes as its cost.
 * Forecast only the same visible source's simple follow-up. The real battle
 * still stops for responses; no forecast state is returned to the game.
 */
const forecastSupportCostFollowup = (
  before: GameState,
  afterAttack: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
  resolveSkill: AiTurnStrategy['resolveSkill'],
): ActionScoreBreakdown['contributions'][number] | null => {
  if (command.kind !== 'attack') return null
  const source = afterAttack.players[playerId].battleArea.find(
    cookie => cookie.card.instanceId === command.attackerInstanceId,
  )
  const skill = source?.card.skill
  if (!source || skill?.trigger !== 'activate' || skill.restSource ||
      (source.card.attackEffects?.length ?? 0) > 0 ||
      (skill.cost.supportToHand ?? 0) + (skill.cost.supportToTrash ?? 0) === 0) return null
  // Limit this forecast to known support/hand costs and simple public HP
  // effects. Mixed HP costs, draws and unmodelled conditions must not expose
  // hidden card faces while estimating an otherwise legal continuation.
  const knownCostFields = new Set([
    'energy', 'red', 'yellow', 'green', 'blue', 'purple', 'black', 'neutral',
    'discardHand', 'supportToHand', 'supportToHandColor', 'supportToHandType',
    'supportToHandKeyword', 'supportToTrash', 'supportToTrashKeyword',
  ])
  if (Object.entries(skill.cost).some(([key, value]) =>
    value !== undefined && !knownCostFields.has(key),
  ) || skill.effects.length === 0 || skill.effects.some(effect =>
    (effect.kind !== 'hp-to-trash' && effect.kind !== 'gain-hp') ||
    (effect.condition !== undefined &&
      effect.condition.kind !== 'battle-area-has-named-cookie'),
  )) return null
  // This is a conditional forecast after the response window, not a simulated
  // choice of Trap/FLIP. Unknown draws and further pending decisions are excluded.
  const forecast = { ...afterAttack, pendingBattle: null }
  const followup = resolveSkill(forecast, playerId, source, 'activate')
  if (!followup || followup.state.status !== 'playing' ||
      hasBlockingPending(followup.state)) return null
  const knownHandIds = new Set([
    ...before.players[playerId].hand.map(card => card.instanceId),
    ...before.players[playerId].supportArea.map(support => support.card.instanceId),
  ])
  if (followup.state.players[playerId].hand.some(card => !knownHandIds.has(card.instanceId))) return null
  const amount = Math.min(200, Math.max(0,
    evaluatePlayerView(createPlayerView(followup.state, playerId)) -
    evaluatePlayerView(createPlayerView(forecast, playerId)) +
    skillEffectBonus(forecast, followup.state, playerId),
  ))
  return amount > 0 ? {
    id: 'support-cost-followup', amount,
    detail: '條件式續接：若攻擊回應後來源與支援仍在場，可支付 Activate 能量並回收／棄置已疲勞支援；未替對手略過回應。',
  } : null
}

/**
 * R9: 致命傷害偵測加分（Lv.4 專用）
 *
 * 幫助 Lv.4 在「公開資訊下已經明顯可以收尾」時，不要錯過致命攻擊。
 * 僅偵測明顯致命，不模擬完整多步連招。
 *
 * 只使用公開資訊：雙方戰鬥區、破壞區、HP 數量。
 */
const lethalDetectionBonus = (
  state: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
): number => {
  if (command.kind !== 'attack') return 0

  const opponentId: PlayerId =
    playerId === 'player-one' ? 'player-two' : 'player-one'
  const attacker = state.players[playerId].battleArea.find(
    (c) => c.card.instanceId === command.attackerInstanceId,
  )
  const target = state.players[opponentId].battleArea.find(
    (c) => c.card.instanceId === command.targetInstanceId,
  )
  if (!attacker || !target) return 0

  const damage = getAttackDamageAgainst(state, command.attackerInstanceId, command.targetInstanceId)
  const targetHp = target.hpCards.length
  const isLethal = targetHp <= damage

  let bonus = 0

  // 1. 直接致勝：擊倒後對手 break area 達到勝利條件（>=10）
  const oppBreakLevel = state.players[opponentId].breakArea.reduce(
    (sum, c) => sum + c.level, 0,
  )
  const projectedBreak = oppBreakLevel + getCookieEffectiveLevel(target)
  if (isLethal && projectedBreak >= 10) {
    bonus += 500
  } else if (isLethal && projectedBreak >= 8) {
    bonus += 80
  }

  // 2. 對手 break area 偏高時，擊倒價值提高
  if (isLethal && oppBreakLevel >= 8) {
    bonus += 50
  } else if (isLethal && oppBreakLevel >= 6) {
    bonus += 25
  }

  // 3. 多攻擊者聯合致命偵測
  //    如果非休息的攻擊者總傷害 >= 目標 HP，且目標是最高價值目標
  if (!isLethal) {
    const totalDamage = state.players[playerId].battleArea
      .filter((c) => !c.rested && c.card.instanceId !== command.attackerInstanceId)
      .reduce((sum, c) => sum + getAttackDamageAgainst(state, c.card.instanceId, command.targetInstanceId), 0)
    const combinedDamage = damage + totalDamage
    if (combinedDamage >= targetHp) {
      bonus += 40
    }
  }

  // 4. 我方 break area 偏高時，收尾更急迫
  const myBreakLevel = state.players[playerId].breakArea.reduce(
    (sum, c) => sum + c.level, 0,
  )
  if (isLethal && myBreakLevel >= 8) {
    bonus += 30
  }

  return bonus
}

/**
 * R8: 手牌數量管理加分
 *
 * 讓 Lv.3+ 在評估行動時考慮手牌資源節奏：
 * - 手牌過低時，低價值出牌扣分
 * - 手牌過低時，抽牌效果加分
 * - 手牌充足時，有效進攻不因消耗手牌被過度扣分
 * - 不讓 AI 囤牌到不行動
 */
const handManagementBonus = (
  preState: GameState,
  postState: GameState,
  playerId: PlayerId,
  actionKind: string,
): number => {
  const preHand = preState.players[playerId].hand.length
  const postHand = postState.players[playerId].hand.length
  const handDelta = postHand - preHand

  let bonus = 0

  // 手牌極低（<=2）且行動後更低 → 扣分（避免耗盡手牌）
  if (postHand <= 1 && handDelta < 0) {
    bonus -= 40
  } else if (postHand <= 2 && handDelta < 0) {
    bonus -= 20
  }

  // 抽牌效果加分（手牌增加，且手牌偏低時更重視）
  if (handDelta > 0) {
    const drawBonus = handDelta * 12
    bonus += preHand <= 3 ? drawBonus + 15 : drawBonus
  }

  // 支援放置（place-support）：消耗手牌但增加能量
  // 手牌低時放置能量應鼓勵（建立資源基礎）
  if (actionKind === 'place-support') {
    if (preHand <= 2) {
      bonus += 25
    } else if (preHand <= 3) {
      bonus += 10
    }
  }

  // 部署餅乾（deploy-cookie）：消耗手牌但增加戰鬥力
  // 手牌極低時需謹慎，但不應完全阻止部署
  if (actionKind === 'deploy-cookie') {
    if (preHand <= 1) {
      bonus -= 15
    } else if (preHand <= 2) {
      bonus -= 5
    }
  }

  // 手牌過多（>=6）且未消耗 → 小扣分（避免囤牌）
  if (preHand >= 6 && handDelta >= 0 && actionKind !== 'attack') {
    bonus -= 8
  }

  return bonus
}

/** Refund only a temporary depletion penalty that the same On Play repairs.
 * Cap the hand at its original size so this does not award draw value twice,
 * and never introduce a new hoarding penalty into an otherwise useful draw.
 */
const onPlayHandPenaltyRefund = (
  before: GameState | undefined,
  deployed: GameState,
  settled: GameState,
  playerId: PlayerId,
  actionKind: string,
): number => {
  if (!before || settled.players[playerId].hand.length <= deployed.players[playerId].hand.length) return 0
  const restored = { ...settled, players: { ...settled.players, [playerId]: {
    ...settled.players[playerId],
    hand: settled.players[playerId].hand.slice(0, before.players[playerId].hand.length),
  } } }
  return Math.max(0,
    Math.min(0, handManagementBonus(before, restored, playerId, actionKind)) -
    Math.min(0, handManagementBonus(before, deployed, playerId, actionKind)),
  )
}

/**
 * 目標能量數：低於此值時，AI 應優先鋪能量以維持運作。
 */
const RAMP_ENERGY_TARGET = 5

/**
 * 餅乾放到支援區的懲罰。
 *
 * 原意是避免把還能登場的餅乾浪費成能量，但無條件 -12 會讓
 * 以餅乾為主的牌組（例如 bs2-red）在手上全是餅乾時，因為
 * 「放餅乾當能量」分數為負而寧可整個支援階段不填能，造成能量匱乏。
 *
 * 改為：能量已足夠（>= RAMP_ENERGY_TARGET）才施加懲罰以保留餅乾；
 * 能量不足時不懲罰，確保 AI 會先把能量鋪起來。
 */
const cookieSupportPenalty = (
  state: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
): number => {
  if (command.kind !== 'place-support') return 0
  const placed = state.players[playerId].hand.find(
    (card) => card.instanceId === command.instanceId,
  )
  if (placed?.type !== 'cookie') return 0
  const currentEnergy = state.players[playerId].supportArea.length
  return currentEnergy >= RAMP_ENERGY_TARGET ? 12 : 0
}

/**
 * Lv.4 的 beam 只展開自己的回合，若沒有額外節奏修正，容易把「保留
 * 支援卡與未休息攻擊者」高估成優勢，直接結束主階段而放棄已可支付的
 * 攻擊。只在主階段仍存在合法 attack command 時處罰 advance-phase；
 * 攻擊者都已休息、能量不足或沒有對手目標時不產生懲罰。
 */
const unspentAttackOpportunityPenalty = (
  state: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
): number => {
  if (command.kind !== 'advance-phase' || state.phase !== 'main') return 0

  const attacks = getLegalTurnCommands(state, playerId).filter(
    (candidate): candidate is AttackCommand => candidate.kind === 'attack',
  )
  if (attacks.length === 0) return 0

  const bestDamage = Math.max(
    ...attacks.map((attack) =>
      getAttackDamageAgainst(state, attack.attackerInstanceId, attack.targetInstanceId),
    ),
  )
  return -(50 + Math.min(bestDamage, 3) * 10)
}

const commandCandidate = (
  state: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
  beforeView: PlayerView,
  context: ReturnType<typeof createLv3ContextForView>,
  legalAttackCountBefore: number,
  strategy: AiTurnStrategy,
  includeSupportCostFollowup = false,
): ScoredLv3ActionCandidate<AiDecision> | null => {
  if (!isAllowedAiDeploymentCommand(state, playerId, command)) return null
  if (
    strategy.conservativeDeployment &&
    command.kind === 'deploy-cookie' &&
    command.instanceId
  ) {
    const card = state.players[playerId].hand.find(
      (candidate) => candidate.instanceId === command.instanceId,
    )
    if (card && assessLv5Deployment(state, playerId, card, {
      confirmedCombo:
        strategy.strategyMemory?.activeCombo?.payoffCardId === card.id,
    }).reason === 'single-cookie-discipline') {
      return null
    }
  }

  try {
    const nextState = applyChosenTurnCommand(state, command)
    const afterView = createPlayerView(nextState, playerId)
    const decision: AiDecision = {
        state: nextState,
        action: commandActionTypes[command.kind],
        description: describeCommand(state, playerId, command),
    }
    const scored = scoreLv3ActionCandidate(context, beforeView, {
      value: decision,
      identity: actionIdentityFromCommand(command),
      afterView,
      // 攻擊進入 pending battle，尚未翻開 HP；以攻擊前公開盤面為基準，
      // 傷害與致命價值由純 PlayerView 評分模組加入。
      postActionBoardScore: command.kind === 'attack'
        ? evaluatePlayerView(beforeView)
        : evaluatePlayerView(afterView),
      legalAttackCountBefore,
      legalAttackCountAfter: command.kind === 'attack'
        ? 0
        : getLegalTurnCommands(nextState, playerId).filter(
          (candidate) => candidate.kind === 'attack',
        ).length,
      publicAttackDamage: command.kind === 'attack'
        ? getAttackDamageAgainst(
          state,
          command.attackerInstanceId,
          command.targetInstanceId,
        )
        : undefined,
      conditionalAttackAftereffectValue: command.kind === 'attack'
        ? forecastPublicAttackAftereffectValue(state, nextState, command)
        : undefined,
    })
    const supportCostFollowup = includeSupportCostFollowup
      ? forecastSupportCostFollowup(
        state,
        nextState,
        playerId,
        command,
        strategy.resolveSkill,
      )
      : null
    return supportCostFollowup ? {
      ...scored,
      breakdown: {
        ...scored.breakdown,
        total: scored.breakdown.total + supportCostFollowup.amount,
        contributions: [...scored.breakdown.contributions, supportCostFollowup],
      },
    } : scored
  } catch {
    return null
  }
}

const visibleCardInstanceIds = (view: PlayerView): Set<string> => new Set([
  ...view.hand,
  ...(view.extraDeck ?? []),
  ...[view.self, view.opponent].flatMap(side => [
    ...side.battleArea.flatMap(cookie => [
      cookie.card,
      ...(cookie.faceUpHpCards ?? []).map(hp => hp.card),
    ]),
    ...side.supportArea.map(support => support.card),
    ...side.breakArea,
    ...side.discardPile,
    ...(side.stage ? [side.stage.card] : []),
  ]),
].map(card => card.instanceId))

/**
 * A Lv.3 setup may have little immediate board value while making a real
 * follow-up command legal (for example, lowering a Cookie's level so it can
 * pay a Special Play cost). Value only commands newly exposed by the setup,
 * using the same public-state scorer as ordinary root candidates.
 */
const addNewlyLegalFollowupValue = (
  scored: ScoredLv3ActionCandidate<AiDecision>,
  beforeState: GameState,
  afterState: GameState,
  playerId: PlayerId,
  context: ReturnType<typeof createLv3ContextForView>,
  strategy: AiTurnStrategy,
): ScoredLv3ActionCandidate<AiDecision> => {
  const reentry = scorePublicSupportReentry(scored.breakdown, beforeState, afterState, playerId, strategy)
  if (reentry) return {
    ...scored,
    breakdown: {
      ...scored.breakdown,
      total: scored.breakdown.total + reentry.amount,
      contributions: [...scored.breakdown.contributions, reentry],
    },
  }
  if (
    beforeState.status !== 'playing' || afterState.status !== 'playing' ||
    beforeState.phase !== 'main' || afterState.phase !== 'main' ||
    beforeState.activePlayerId !== playerId || afterState.activePlayerId !== playerId ||
    beforeState.turnNumber !== afterState.turnNumber ||
    hasBlockingPending(afterState) || afterState.pendingEffectOrder
  ) return scored

  const beforeView = createPlayerView(beforeState, playerId)
  const afterView = createPlayerView(afterState, playerId)
  const knownIds = visibleCardInstanceIds(beforeView)
  if ([...visibleCardInstanceIds(afterView)].some(id => !knownIds.has(id))) return scored

  // A reveal may return a card to its hidden zone, and a shuffle may happen to
  // reveal a previously known card. Neither outcome is known before acting.
  const source = findVisibleSelfCard(beforeView, scored.candidate.identity.sourceInstanceId)
  const capabilities = capabilitiesForVisibleCard(context, source?.id)
  if (capabilities.some(capability =>
    capability.kind === 'inspect-deck' ||
    capability.effectKind === 'hand-to-deck-and-draw' ||
    capability.effectKind === 'trash-to-deck-all' ||
    capability.effectKind === 'opponent-random-discard' ||
    (capability.effectKind === 'trash-to-deck' && capability.destinationZone !== 'deck-bottom') ||
    Boolean(capability.cost?.trashToDeck),
  )) return scored

  const beforeCommands = new Set(
    getLegalTurnCommands(beforeState, playerId).map(legalActionIdentityKey),
  )
  const afterCommands = getLegalTurnCommands(afterState, playerId)
  const legalAttackCount = afterCommands.filter((command) => command.kind === 'attack').length
  const currentBoardScore = evaluatePlayerView(afterView)
  let bestFollowupValue = 0

  for (const command of afterCommands) {
    if (beforeCommands.has(legalActionIdentityKey(command))) continue
    const candidate = commandCandidate(
      afterState,
      playerId,
      command,
      afterView,
      context,
      legalAttackCount,
      strategy,
    )
    if (candidate) {
      bestFollowupValue = Math.max(
        bestFollowupValue,
        candidate.breakdown.total - currentBoardScore,
      )
    }
  }

  if (bestFollowupValue <= 0) return scored
  const followup = {
    id: 'legal-action-followup' as const,
    amount: bestFollowupValue,
    detail: '此技能使下一步新增合法行動；依公開局面估計其中最高後續價值。',
  }
  return {
    ...scored,
    breakdown: {
      ...scored.breakdown,
      total: scored.breakdown.total + followup.amount,
      contributions: [...scored.breakdown.contributions, followup],
    },
  }
}

const scorePublicSupportReentry = (
  breakdown: ActionScoreBreakdown,
  before: GameState,
  after: GameState,
  owner: PlayerId,
  strategy: AiTurnStrategy,
): ActionScoreBreakdown['contributions'][number] | null => {
  let value = 0
  for (const forecast of forecastPublicSupportReentry(before, after, owner, strategy)) {
    const boardRestoration = evaluatePlayerView(createPlayerView(forecast.reentryState, owner)) -
      evaluatePlayerView(createPlayerView(forecast.parentState, owner))
    for (const attack of forecast.attacks) {
      // Existing attack value includes its actual energy payment. Discount and
      // cap the attack portion because hidden FLIPs/responses remain unresolved.
      const attackValue = Math.min(250, Math.floor(0.75 * (
        attackBonus(forecast.reentryState, owner, attack) +
        lethalDetectionBonus(forecast.reentryState, owner, attack)
      )))
      value = Math.max(value, boardRestoration + attackValue)
    }
  }
  const overlap = breakdown.contributions.reduce((sum, contribution) =>
    contribution.id === 'tactical-setup' || contribution.id === 'tactical-payoff' ||
    contribution.id === 'legal-action-followup' || contribution.id === 'support-cost-followup'
      ? sum + Math.max(0, contribution.amount) : sum, 0)
  const amount = Math.max(0, value - overlap)
  return amount > 0 ? {
    id: 'support-reentry-followup', amount,
    detail: '公開條件式續接：支付移入支援及再登場的代價後，同張餅乾有合法普通攻擊；未結算隱藏 FLIP。',
  } : null
}

/**
 * A speculative post-attack skill must not erase the value of an available
 * public knockout. Keep the forecast when it fits below the strongest lethal
 * attack, and cap only the portion that would make a nonlethal attack win.
 */
const capSupportFollowupAgainstPublicLethal = (
  candidates: readonly ScoredLv3ActionCandidate<AiDecision>[],
): ScoredLv3ActionCandidate<AiDecision>[] => {
  const bestLethalScore = candidates.reduce((best, candidate) =>
    candidate.candidate.identity.kind === 'attack' &&
      candidate.breakdown.calibrated.publicLethal
      ? Math.max(best, candidate.breakdown.total)
      : best,
  Number.NEGATIVE_INFINITY)
  if (!Number.isFinite(bestLethalScore)) return [...candidates]

  return candidates.map((candidate) => {
    if (candidate.candidate.identity.kind !== 'attack' ||
        candidate.breakdown.calibrated.publicLethal) return candidate
    const followup = candidate.breakdown.contributions.find(
      (contribution) => contribution.id === 'support-cost-followup',
    )
    if (!followup) return candidate

    const scoreWithoutFollowup = candidate.breakdown.total - followup.amount
    const allowedFollowup = Math.max(
      0,
      bestLethalScore - scoreWithoutFollowup - 1,
    )
    if (allowedFollowup >= followup.amount) return candidate

    const contributions = candidate.breakdown.contributions.flatMap((contribution) => {
      if (contribution.id !== 'support-cost-followup') return [contribution]
      if (allowedFollowup <= 0) return []
      return [{
        ...contribution,
        amount: allowedFollowup,
        detail: `${contribution.detail}；受公開致命攻擊的同局評分限制。`,
      }]
    })
    return {
      ...candidate,
      breakdown: {
        ...candidate.breakdown,
        total: scoreWithoutFollowup + allowedFollowup,
        contributions,
      },
    }
  })
}

/**
 * Lv.3 評估式 AI：在支援／主要階段對每個候選動作打分後取最高分；
 * 其餘強制流程（Refresh、補位、OnPlay、戰鬥回應、非行動回合）
 * 委派給 Lv.2 的 turn handler。
 */
export const handleAiEvaluatedTurnState = (
  state: GameState,
  playerId: PlayerId,
  strategy: AiTurnStrategy,
): AiDecision => {
  const isFreeChoiceState =
    state.status === 'playing' &&
    !state.pendingRefresh &&
    !state.pendingReplacement &&
    !state.pendingOnPlay &&
    !state.pendingBattle &&
    state.activePlayerId === playerId &&
    (state.phase === 'support' || state.phase === 'main')

  if (!isFreeChoiceState) {
    const delegated = handleAiTurnState(state, playerId, strategy)
    return delegated.reason
      ? delegated
      : { ...delegated, reason: { level: 3 } }
  }

  const beforeView = createPlayerView(state, playerId)
  const knowledgeState = strategy.knowledgeState?.observerId === playerId
    ? synchronizeKnowledgeWithPlayerView(strategy.knowledgeState, beforeView)
    : createKnowledgeStateFromPlayerView(beforeView)
  // KnowledgeState 只從 PlayerView 與已知事件建立；不把 GameState 暴露給策略。
  strategy.knowledgeState = knowledgeState
  const context = createLv3ContextForView(beforeView, knowledgeState)
  const legalAttackCountBefore = getLegalTurnCommands(state, playerId).filter(
    (candidate) => candidate.kind === 'attack',
  ).length
  const candidates: ScoredLv3ActionCandidate<AiDecision>[] = []
  const attackAllocation = createPublicAttackAllocationForecast()

  for (const command of getLegalTurnCommands(state, playerId)) {
    const candidate = commandCandidate(
      state,
      playerId,
      command,
      beforeView,
      context,
      legalAttackCountBefore,
      strategy,
      true,
    )
    if (candidate) {
      const allocation = attackAllocation(state, playerId, command)
      const allocated = allocation ? { ...candidate, breakdown: {
        ...candidate.breakdown,
        total: candidate.breakdown.total + allocation.amount,
        contributions: [...candidate.breakdown.contributions, allocation],
      } } : candidate
      const opensMainPhaseFollowup = state.phase === 'main' &&
        (command.kind === 'deploy-cookie' || command.kind === 'play-extra-deck-cookie')
      candidates.push(opensMainPhaseFollowup
        ? addNewlyLegalFollowupValue(
            allocated,
            state,
            candidate.candidate.value.state,
            playerId,
            context,
            strategy,
          )
        : allocated)
    }
  }

  if (state.phase === 'main') {
    for (const source of getActivatableSkillSources(state.players[playerId])) {
      try {
        const decision = strategy.resolveSkill(state, playerId, source, 'activate')
        if (decision) {
          const afterView = createPlayerView(decision.state, playerId)
          const scored = scoreLv3ActionCandidate(context, beforeView, {
            value: decision,
            identity: {
              kind: 'activate-skill',
              sourceInstanceId: source.card.instanceId,
            },
            afterView,
            postActionBoardScore: evaluatePlayerView(afterView),
            legalAttackCountBefore,
            legalAttackCountAfter: getLegalTurnCommands(
              decision.state,
              playerId,
            ).filter((candidate) => candidate.kind === 'attack').length,
          })
          candidates.push(addNewlyLegalFollowupValue(
            scored,
            state,
            decision.state,
            playerId,
            context,
            strategy,
          ))
        }
      } catch {
        // skip invalid skill resolution
      }
    }
    for (const card of state.players[playerId].hand) {
      try {
        const decision = strategy.resolveCardAbility(state, playerId, card)
        if (decision) {
          const afterView = createPlayerView(decision.state, playerId)
          const scored = scoreLv3ActionCandidate(context, beforeView, {
            value: decision,
            identity: {
              kind: `activate-${card.type}`,
              sourceInstanceId: card.instanceId,
            },
            afterView,
            postActionBoardScore: evaluatePlayerView(afterView),
            legalAttackCountBefore,
            legalAttackCountAfter: getLegalTurnCommands(
              decision.state,
              playerId,
            ).filter((candidate) => candidate.kind === 'attack').length,
          })
          candidates.push(addNewlyLegalFollowupValue(
            scored,
            state,
            decision.state,
            playerId,
            context,
            strategy,
          ))
        }
      } catch {
        // skip invalid card ability resolution
      }
    }

    // `getLegalTurnCommands` deliberately excludes stage activation because
    // it may contain target／choose-one effects.  Evaluate the already legal
    // turn-handler decision as an additional root candidate so Lv.3 does not
    // treat `advance-phase` as the only option when a stage ability is ready.
    const stageSource = getStageActivationSource(state, playerId)
    const stageDecision = stageSource
      ? handleAiTurnState(state, playerId, strategy)
      : null
    if (stageDecision?.action === 'activate-stage' && stageSource) {
      const afterView = createPlayerView(stageDecision.state, playerId)
      const scored = scoreLv3ActionCandidate(context, beforeView, {
        value: stageDecision,
        identity: {
          kind: 'activate-stage',
          sourceInstanceId: stageSource.stage.card.instanceId,
        },
        afterView,
        postActionBoardScore: evaluatePlayerView(afterView),
        legalAttackCountBefore,
        legalAttackCountAfter: getLegalTurnCommands(
          stageDecision.state,
          playerId,
        ).filter((candidate) => candidate.kind === 'attack').length,
      })
      candidates.push(addNewlyLegalFollowupValue(
        scored,
        state,
        stageDecision.state,
        playerId,
        context,
        strategy,
      ))
    }
  }

  if (candidates.length === 0) {
    const fallback = handleAiTurnState(state, playerId, strategy)
    return fallback.reason ? fallback : { ...fallback, reason: { level: 3 } }
  }

  const best = selectBestLv3Action(capSupportFollowupAgainstPublicLethal(candidates))
  if (!best) {
    const fallback = handleAiTurnState(state, playerId, strategy)
    return fallback.reason ? fallback : { ...fallback, reason: { level: 3 } }
  }

  return {
    ...best.candidate.value,
    reason: {
      level: 3,
      consideredCommands: candidates.length,
      chosenCommandKind: best.candidate.identity.kind,
      actionScore: best.breakdown,
    },
  }
}

// ---------------------------------------------------------------------------
// R10 tracking (module-level counter, reset per match)
// ---------------------------------------------------------------------------

let r10PenaltyAppliedCount = 0
let r10BreakRaceRiskCount = 0
let r10ExposureRiskCount = 0

export const resetR10Counters = () => {
  r10PenaltyAppliedCount = 0
  r10BreakRaceRiskCount = 0
  r10ExposureRiskCount = 0
}

export const getR10Counters = () => ({
  penaltyApplied: r10PenaltyAppliedCount,
  breakRaceRisk: r10BreakRaceRiskCount,
  exposureRisk: r10ExposureRiskCount,
})

/**
 * R8～R11 的公開單步風險／機會修正。G4 會在每個合法 command 過渡
 * 套用此分數，但攻擊一建立 pending battle 就停止搜尋；不會自動略過
 * 防守方的 blocker、陷阱、FLIP 或 replacement 決策。
 */
const beamStepBonus = (
  preState: GameState,
  postState: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
  lv5TargetScoring = false,
): number => {
  if (postState.status === 'finished') return 0

  let bonus = 0
  if (command.kind === 'attack') {
    bonus += attackBonus(preState, playerId, command, lv5TargetScoring)
    bonus += lethalDetectionBonus(preState, playerId, command)
  }
  bonus += responseRiskPenalty(preState, postState, playerId, command)
  bonus += handManagementBonus(preState, postState, playerId, command.kind)
  bonus -= cookieSupportPenalty(preState, playerId, command)
  bonus += unspentAttackOpportunityPenalty(preState, playerId, command)
  return bonus
}

/**
 * Lv.4 既有核心風險評分（不可刪除）。
 * 所有因子均只使用 PlayerView 公開資訊。
 * 此函式是 Lv.4 兩層前瞻的基礎風險管理，不屬於 R10。
 * R10 只能疊加在此函式之上，不可取代或刪除。
 */
const lv4RiskBonus = (
  view: PlayerView,
  _playerId: PlayerId,
): number => {
  if (view.status === 'finished') return 0

  const { self, opponent } = view
  let bonus = 0

  const selfBreakSum = self.breakArea.reduce((s, c) => s + c.level, 0)
  const oppBreakSum = opponent.breakArea.reduce((s, c) => s + c.level, 0)

  // 破壞區接近 10 時的懲罰（越接近越重）
  if (selfBreakSum >= 8) {
    bonus -= (selfBreakSum - 7) * 25
  } else if (selfBreakSum >= 6) {
    bonus -= (selfBreakSum - 5) * 8
  }

  // 對手破壞區高時加分（我方優勢）
  if (oppBreakSum >= 8) {
    bonus += (oppBreakSum - 7) * 20
  } else if (oppBreakSum >= 6) {
    bonus += (oppBreakSum - 5) * 6
  }

  // 戰鬥區低 HP 餅乾暴露懲罰
  for (const cookie of self.battleArea) {
    if (cookie.hpCount <= 1) {
      bonus -= 15
    }
  }

  // 對手戰鬥區高威脅餅乾（高等級 + 多 HP）的清除價值
  for (const cookie of opponent.battleArea) {
    if (cookie.card.level >= 3 && cookie.hpCount >= 3) {
      bonus -= 10
    }
  }

  // 戰鬥區數量優勢 / 劣勢修正
  const boardDelta = self.battleArea.length - opponent.battleArea.length
  if (boardDelta >= 2) {
    bonus += 15
  } else if (boardDelta <= -2) {
    bonus -= 15
  }

  // 無戰鬥區餅乾且手牌也無餅乾的風險
  if (self.battleArea.length === 0) {
    const hasCookieInHand = self.handCount > 0
    if (!hasCookieInHand) {
      bonus -= 40
    } else {
      bonus -= 20
    }
  }

  return bonus
}

/**
 * R10: 對手回應風險扣分（Lv.4 專用）
 *
 * 完整版——逐步落實 docs/ai-training-rules-refined.md R10 的四項 ACTION：
 * 1) Break race risk：我方 break area 偏高時，行動導致 break 惡化 → 扣分（保留原有 guardrail）
 * 2) 攻擊者反擊暴露：攻擊動作讓 attacker 休息、且為高 Level（>=2）餅乾；
 *    若對手公開可見之反擊潛力（未休息戰鬥區攻擊力 + 手牌張數）足以擊倒
 *    該 attacker，且我方 break 中等以上（被反擊破會擴大 break race）→ 扣分。
 *
 * 此項補 lv4RiskBonus 的缺口：lv4RiskBonus 只看靜態戰鬥區 HP/數量，
 * 不讀對手 hand 與未休息 attacker 攻擊力作為「下一步反擊潛力」。
 *
 * 約定：以「負值＝風險」回傳，caller 以 `+= responseRiskPenalty(...)` 疊加，
 * score 自然被往下扣。不要在 caller 用 `-= responseRiskPenalty(...)`—
 * 那會把負號反過來、把風險變加分（歷史方向 bug 已於完整版修正）。
 *
 * 不讀取對手隱藏資訊（只讀 break area、戰鬥區、手牌張數等公開資訊）。
 * 以 penalty 為主，不做正向加分。只疊加在 lv4RiskBonus 之上，不取代。
 */
export const responseRiskPenalty = (
  preState: GameState,
  postState: GameState,
  playerId: PlayerId,
  command: PlayerActionCommand,
): number => {
  let penalty = 0
  const opponentId: PlayerId =
    playerId === 'player-one' ? 'player-two' : 'player-one'

  const preMyBreak = preState.players[playerId].breakArea.reduce(
    (s, c) => s + c.level, 0,
  )
  const postMyBreak = postState.players[playerId].breakArea.reduce(
    (s, c) => s + c.level, 0,
  )
  const breakWorsened = postMyBreak - preMyBreak

  // F0 — Break race risk（保留既有 guardrail）
  if (preMyBreak >= 8 && breakWorsened > 0) {
    penalty -= breakWorsened * 12
    r10BreakRaceRiskCount++
  }

  // F1 — 攻擊者反擊暴露（完整版新增；covers the action '短期賺分但長期崩盤'）
  if (command.kind === 'attack') {
    const postAttacker = postState.players[playerId].battleArea.find(
      (c) => c.card.instanceId === command.attackerInstanceId,
    )
    // 攻擊者若已破壞則無後續反擊窗口；F1 只關心「活著但休息且高價值」的 attacker
    if (postAttacker && postAttacker.rested && getCookieEffectiveLevel(postAttacker) >= 2) {
      const oppUnrestedAtk = postState.players[opponentId].battleArea
        .filter((c) => !c.rested)
        .reduce((s, c) => s + c.card.attack, 0)
      const oppHandCount = postState.players[opponentId].hand.length

      // 觸發條件全部用公開資訊：
      //  - 我方 break 中等以上（反擊破會擴大 break race）
      //  - 對手有足夠未休息攻擊力可擊倒 attacker
      //  - 對手手牌資源 proxy 達到門檻（暗示有 FLIP/trap 加碼反擊）
      const attackerHp = postAttacker.hpCards.length
      if (
        preMyBreak >= 6 &&
        oppUnrestedAtk >= attackerHp &&
        oppHandCount >= 3
      ) {
        // 罰分幅度刻意保守：基礎 12、level>=3 再加 6、opp 手牌每多 1 張加 2（最多 +6）
        penalty -= 12
        penalty -= (getCookieEffectiveLevel(postAttacker) - 2) * 6
        penalty -= Math.min(oppHandCount - 3, 3) * 2
        r10ExposureRiskCount++
      }
    }
  }

  if (penalty !== 0) {
    r10PenaltyAppliedCount++
  }

  return penalty
}

const isLv4SearchTerminal = (
  state: GameState,
  playerId: PlayerId,
): boolean =>
  state.status !== 'playing' ||
  state.activePlayerId !== playerId ||
  hasBlockingPending(state) ||
  !!state.pendingEffectOrder ||
  state.phase === 'end' ||
  state.phase === 'active'

const canContinueFromKnownHand = (
  beforeView: PlayerView,
  afterView: PlayerView,
): boolean => {
  const beforeHandIds = new Set(beforeView.hand.map((card) => card.instanceId))
  return afterView.hand.every((card) => beforeHandIds.has(card.instanceId))
}

/** Evaluate the actual command chosen by the information-set search. */
export const scoreAppliedSearchCommand = (
  before: GameState,
  after: GameState,
  command: PlayerActionCommand,
  strategy: AiTurnStrategy,
): NonNullable<AiDecision['reason']> => {
  const playerId = command.playerId
  const beforeView = createPlayerView(before, playerId)
  const afterView = createPlayerView(after, playerId)
  const knowledge = strategy.knowledgeState?.observerId === playerId
    ? synchronizeKnowledgeWithPlayerView(strategy.knowledgeState, beforeView)
    : createKnowledgeStateFromPlayerView(beforeView)
  const maskedBefore = maskGameStateForViewer(before, playerId)
  const commandsBefore = getLegalTurnCommands(maskedBefore, playerId)
  const canContinue = canContinueFromKnownHand(beforeView, afterView) && !isLv4SearchTerminal(after, playerId)
  const commandsAfter = canContinue ? getLegalTurnCommands(maskGameStateForViewer(after, playerId), playerId) : []
  const context = createLv3ContextForView(beforeView, knowledge,
    hasKnownColorComposition(before, playerId, 'blue') || hasKnownColorComposition(before, playerId, 'purple'))
  const identity = actionIdentityFromCommand(command, beforeView)
  const source = findVisibleSelfCard(beforeView, identity.sourceInstanceId)
  const payoffs = commandsAfter.flatMap(next => {
    const action = actionIdentityFromCommand(next, afterView)
    const card = findVisibleSelfCard(afterView, action.sourceInstanceId)
    return card ? [{ cardId: card.id, sourceInstanceId: card.instanceId, actionKind: action.kind,
      timing: capabilityTimingFromCommand(next) }] : []
  })
  const tacticalPlan = deriveTacticalPlan(context, beforeView, source?.id, afterView, command.kind, {
    actionablePayoffSources: [...payoffs, ...(canContinue ? publicStageActivationPayoffs(after, playerId) : [])],
    preferredComboPlanId: strategy.strategyMemory?.activeCombo?.planId,
    sourceInstanceId: identity.sourceInstanceId,
    sourceTiming: capabilityTimingFromCommand(command),
  })
  const publicEvaluation = evaluatePlayerViewBreakdown(afterView)
  const actionScore = scoreAction({
    identity, beforeView, afterView, tacticalPlan, postActionBoardScore: publicEvaluation.total,
    deckProfile: context.deckProfile,
    sourceCapabilities: capabilitiesForVisibleCard(context, source?.id),
    knownDeckFactCount: getKnownDeckFacts(knowledge, playerId).length,
    legalAttackCountBefore: commandsBefore.filter(next => next.kind === 'attack').length,
    legalAttackCountAfter: commandsAfter.filter(next => next.kind === 'attack').length,
    publicAttackDamage: command.kind === 'attack'
      ? getAttackDamageAgainst(maskedBefore, command.attackerInstanceId, command.targetInstanceId)
      : undefined,
  })
  return { level: 5, chosenCommandKind: command.kind, consideredCommands: commandsBefore.length,
    tacticalPlan, actionScore, publicEvaluation }
}

const terminalRankForDecision = (
  decision: AiDecision,
  playerId: PlayerId,
): number => {
  if (decision.state.status !== 'finished') return 1
  return decision.state.result?.winnerId === playerId ? 2 : 0
}

interface Lv4RootCandidate {
  decision: AiDecision
  relativeScore: number
  tieBreakKey: string
  actionScore: ActionScoreBreakdown
  telemetry: ReturnType<typeof createLv4SearchTelemetry>
  opponentResponse: OpponentResponseEstimate
  opponentEndgame: OpponentEndgameForecast
  endgameSurvival?: EndgameSurvivalAssessment
  tacticalPlan?: TacticalPlan
  lowOutputCardActionEligible?: boolean
  handPressureEligible?: boolean
}

const compareLv4RootCandidates = (
  left: Lv4RootCandidate,
  right: Lv4RootCandidate,
  playerId: PlayerId,
): number => {
  const terminalRankDelta =
    terminalRankForDecision(left.decision, playerId) -
    terminalRankForDecision(right.decision, playerId)
  if (terminalRankDelta !== 0) return terminalRankDelta
  if (left.relativeScore !== right.relativeScore) return left.relativeScore - right.relativeScore
  return right.tieBreakKey.localeCompare(left.tieBreakKey)
}

const rankLv4RootCandidates = (
  candidates: readonly Lv4RootCandidate[],
  playerId: PlayerId,
): Lv4RootCandidate[] => [...candidates].sort((left, right) =>
  compareLv4RootCandidates(right, left, playerId))

const summarizeLv4RootCandidate = (
  candidate: Lv4RootCandidate,
  beforeView: PlayerView,
  playerId: PlayerId,
  scoreSearchView: (view: PlayerView) => number,
): AiRootCandidateScore => {
  const afterView = createPlayerView(candidate.decision.state, playerId)
  return {
    actionKind: candidate.decision.action,
    relativeScore: candidate.relativeScore,
    publicEvaluationDelta: scoreSearchView(afterView) - scoreSearchView(beforeView),
    contributions: candidate.actionScore.contributions.map(({ id, amount }) => ({ id, amount })),
  }
}

export const handleAiTwoPlyTurnState = (
  state: GameState,
  playerId: PlayerId,
  strategy: AiTurnStrategy,
): AiDecision => {
  const decisionLevel = strategy.currentLevel === 5 ? 5 : 4
  const isFreeChoiceState =
    state.status === 'playing' &&
    !state.pendingRefresh &&
    !state.pendingReplacement &&
    !state.pendingOnPlay &&
    !state.pendingBattle &&
    state.activePlayerId === playerId &&
    (state.phase === 'support' || state.phase === 'main')

  if (!isFreeChoiceState) {
    const delegated = handleAiTurnState(state, playerId, strategy)
    if (delegated.reason) {
      return {
        ...delegated,
        reason: { ...delegated.reason, level: decisionLevel },
      }
    }
    return {
      ...delegated,
      reason: {
        level: decisionLevel,
        consideredCommands: 0,
        chosenCommandKind: delegated.action,
      },
    }
  }

  // Lv.4 預算中斷回退 G3；Lv.5 回退 Lv.4。reason 保持呼叫層級，讓
  // benchmark 能辨識安全降階，而不是把 fallback 誤當成低階對局。
  const previousLevel = strategy.currentLevel
  strategy.currentLevel = decisionLevel === 5 ? 4 : 3
  let baseline: AiDecision
  try {
    baseline = decisionLevel === 5
      ? handleAiTwoPlyTurnState(state, playerId, strategy)
      : handleAiEvaluatedTurnState(state, playerId, strategy)
  } finally {
    strategy.currentLevel = previousLevel
  }

  const beforeView = createPlayerView(state, playerId)
  const knowledgeState = strategy.knowledgeState?.observerId === playerId
    ? synchronizeKnowledgeWithPlayerView(strategy.knowledgeState, beforeView)
    : createKnowledgeStateFromPlayerView(beforeView)
  strategy.knowledgeState = knowledgeState
  const rootLegalCommands = getLegalTurnCommands(state, playerId)
  const breakHandoffRootExposure = assessBreakHandoffRoot(
    beforeView,
    rootLegalCommands,
    decisionLevel,
  )
  const withBreakHandoffTelemetry = (telemetry: ReturnType<typeof createLv4SearchTelemetry>) =>
    decisionLevel === 5
      ? {
          ...telemetry,
          breakHandoffEligibleRootCommands: breakHandoffRootExposure.eligibleCommandCount,
          breakHandoffEligibleRootDecision: breakHandoffRootExposure.eligibleRootDecision,
        }
      : telemetry
  const ordinaryRootScoreExposureForDecision = (
    diagnostics: ReturnType<typeof searchLv4Commands>['rootCommandScoreDiagnostics'],
  ) => {
    if (!diagnostics) return undefined
    if (diagnostics.rootCommandEnumerationComplete) return diagnostics
    return {
      evaluatedRootCommandCount: diagnostics.evaluatedRootCommandCount,
      rootCommandEnumerationComplete: false,
      topCommands: [],
      selectedCommandInTop8: false,
    }
  }
  const opponentMillControl = decisionLevel === 5 && state.phase === 'main' &&
    (hasKnownColorComposition(state, playerId, 'blue') || hasKnownColorComposition(state, playerId, 'purple'))
  const rootContext = createLv3ContextForView(beforeView, knowledgeState, opponentMillControl)
  const supportRaceScore = createGreenSupportRaceScorer(beforeView, decisionLevel)
  const scoreMillPressure = decisionLevel === 5 && state.phase === 'main' &&
    hasKnownColorComposition(state, playerId, 'purple')
    ? publicMillPressure : () => 0
  const nextTurnBreakThreat = decisionLevel === 5 && state.phase === 'main' ? strategy.nextTurnBreakThreat : undefined
  const valueNetLeafScore = (view: PlayerView): number => {
    if (decisionLevel !== 5 || view.status !== 'playing') return 0
    const activeModel = selectColorRoutedValueModel(view, strategy.valueModels, strategy.valueModel)
    return activeModel ? Math.tanh(evaluateBraversePpoValue(view, activeModel)) * 20 : 0
  }
  const lv5PublicBoardRefinement = (view: PlayerView): number => {
    if (decisionLevel !== 5 || view.status !== 'playing') return 0
    const selfBreak = view.self.breakArea.reduce((sum, card) => sum + card.level, 0)
    const oppBreak = view.opponent.breakArea.reduce((sum, card) => sum + card.level, 0)
    const handExcessPenalty = Math.max(0, view.self.handCount - 6) * 4
    const deckDangerPenalty =
      (view.self.deckCount <= 6 ? (7 - view.self.deckCount) * 4 : 0) +
      (view.self.deckCount <= 3 ? (4 - view.self.deckCount) * 8 : 0)
    const fragileSelfPenalty =
      view.self.battleArea.length >= 2
        ? view.self.battleArea.filter((c) => c.hpCount <= 1).length * 16
        : 0
    return (
      (oppBreak >= 6 ? (oppBreak - 5) * 14 : 0) -
      (selfBreak >= 6 ? (selfBreak - 5) * 14 : 0) -
      handExcessPenalty -
      deckDangerPenalty -
      fragileSelfPenalty
    )
  }
  const scoreSearchView = (view: PlayerView): number =>
    evaluatePlayerView(view) + lv4RiskBonus(view, playerId) + supportRaceScore(view) + scoreMillPressure(view) +
    valueNetLeafScore(view) + lv5PublicBoardRefinement(view) +
    (nextTurnBreakThreat ? scoreNextTurnBreakThreat(view, nextTurnBreakThreat) : 0)
  const rootReservation = decisionLevel === 5
    ? deriveResourceReservation(beforeView, rootLegalCommands)
    : undefined
  const searchOptions = {
    ...(decisionLevel === 5 ? DEFAULT_LV5_SEARCH_OPTIONS : DEFAULT_LV4_SEARCH_OPTIONS),
    ...(strategy.searchNow ? { now: strategy.searchNow } : {}),
  }
  const deadlineMs = (searchOptions.now ?? Date.now)() + searchOptions.timeBudgetMs
  const attackAllocation = createPublicAttackAllocationForecast({
    rewardGreenContinuation: decisionLevel === 5,
    // Budget-dependent yellow attack bridges must not choose which
    // hand card to spend during the preceding support phase.
    rewardYellowContinuation: decisionLevel === 5 && state.phase === 'main',
    rewardGeneralContinuation: decisionLevel === 5 && state.phase === 'main',
    shouldStop: () => (searchOptions.now ?? Date.now)() >= deadlineMs,
  })
  // The public hand-discard decision stops beam expansion. Withholding the
  // paid EXTRA preview alone does not withhold its unpaid board score, so it
  // could still outrank the control action that must resolve first. Keep this
  // ordering at the actual MAIN root; future MAIN nodes must not select the
  // preceding support card. A publicly winning EXTRA retains priority.
  const deferRootPurpleExtra = (command: PlayerActionCommand): boolean => {
    if (decisionLevel !== 5 || state.phase !== 'main' ||
        command.kind !== 'play-extra-deck-cookie' ||
        !hasKnownColorComposition(state, playerId, 'purple')) return false
    const opponentId = getOpponentId(playerId)
    if ([playerId, opponentId].some(id =>
      state.players[id].breakArea.reduce((sum, card) => sum + card.level, 0) < 7)) return false
    const extra = state.players[playerId].extraDeck?.find(card => card.instanceId === command.instanceId)
    if (extra?.cardColor !== 'purple' || !extra.extraDeckPlayCost?.trashBattleCookie) return false
    const hasDisruption = getActivatableSkillSources(state.players[playerId]).some(source => {
      if (!source.card.skill?.effects.some(effect => effect.kind === 'opponent-discard-hand')) return false
      const resolved = strategy.resolveSkill(state, playerId, source, 'activate')?.state
      const pending = resolved?.pendingOpponentHandDiscard
      return resolved?.status === 'playing' && pending?.playerId === opponentId &&
        pending.sourcePlayerId === playerId && pending.count > 0 && !pending.optional &&
        !pending.drawEqualDiscarded && state.players[opponentId].hand.length > 0
    })
    if (!hasDisruption) return false
    const after = applyChosenTurnCommand(state, command)
    const ready = previewMandatoryExtraPlay(after, playerId, knowledgeState, { requireAttackPayment: true })
    return !ready || !extraMayReachBreakLimit(ready, command.instanceId)
  }
  const searchHooks: Lv4SearchHooks = {
    compareEqualRootCommands: decisionLevel === 5 && state.phase === 'main' && hasKnownColorComposition(state, playerId, 'purple')
      ? (left, right) => {
        if (!left || !right || left.kind !== 'attack' || right.kind !== 'attack' || left.attackerInstanceId !== right.attackerInstanceId ||
            JSON.stringify([...left.supportPaymentIds].sort()) !== JSON.stringify([...right.supportPaymentIds].sort())) return 0
        const masked = maskGameStateForViewer(state, playerId)
        const targets = masked.players[getOpponentId(playerId)].battleArea
        const a = targets.find(c => c.card.instanceId === left.targetInstanceId)
        const b = targets.find(c => c.card.instanceId === right.targetInstanceId)
        if (!a || !b || a.hpCards.length !== b.hpCards.length) return 0
        const da = getAttackDamageAgainst(masked, left.attackerInstanceId, left.targetInstanceId)
        const db = getAttackDamageAgainst(masked, right.attackerInstanceId, right.targetInstanceId)
        if (da <= 0 || da !== db || da >= a.hpCards.length) return 0
        return b.card.level - a.card.level
      } : undefined,
    opponentMillControl,
    getAdditionalActionablePayoffs: decisionLevel === 5 ? publicStageActivationPayoffs : undefined,
    attackAllocation,
    getLegalCommands: (nextState: GameState, nextPlayerId: PlayerId) =>
      getLegalTurnCommands(nextState, nextPlayerId).filter((command) =>
        isAllowedAiDeploymentCommand(nextState, nextPlayerId, command) &&
          (nextState !== state || !deferRootPurpleExtra(command)),
      ),
    applyCommand: applyChosenTurnCommand,
    createPlayerView,
    previewMandatoryExtraView: decisionLevel === 5 && state.phase === 'main'
      ? (before, after, nextPlayerId, command) => {
          if (command.kind !== 'play-extra-deck-cookie') return null
          if (before.players[nextPlayerId].extraDeck?.some(card =>
            card.instanceId === command.instanceId && card.cardColor === 'purple' &&
            Boolean(card.extraDeckPlayCost?.trashBattleCookie))) {
            const attackReady = previewMandatoryExtraPlay(after, nextPlayerId, knowledgeState, { requireAttackPayment: true })
            const needsLateSkillFirst = (view: PlayerView): boolean => {
              const opponentId = getOpponentId(nextPlayerId)
              const breakLevel = (id: PlayerId) => before.players[id].breakArea.reduce((sum, card) => sum + card.level, 0)
              if (breakLevel(nextPlayerId) < 7 || breakLevel(opponentId) < 7) return false
              if (view.self.battleArea.length === 0) return false
              const paid = previewMandatoryExtraState(after, nextPlayerId, knowledgeState)
              if (!paid) return true
              try {
                // Resolve available hand disruption before the new pending
                // EXTRA sequence: the search cannot carry that interaction
                // across its payment/HP boundary. Other retained skills do
                // not by themselves justify rejecting the paid preview.
                if (getActivatableSkillSources(before.players[nextPlayerId]).some(source =>
                  source.card.skill?.effects.some(effect => effect.kind === 'opponent-discard-hand') &&
                  Boolean(strategy.resolveSkill(before, nextPlayerId, source, 'activate')))) return true
                return losesAvailableSkill(before, paid, nextPlayerId, (value, source) =>
                  Boolean(strategy.resolveSkill(value, nextPlayerId, source, 'activate')))
              } catch { return true }
            }
            if (attackReady) {
              const paid = previewMandatoryExtraState(after, nextPlayerId, knowledgeState, { requireAttackPayment: true })
              const losesAttacker = losesReadyAttacker(before, attackReady, nextPlayerId) &&
                (!paid || !addsPaidExtraKnockout(before, paid, nextPlayerId, command.instanceId))
              return (losesAvailableAttackCost(before, attackReady, nextPlayerId) ||
                needsLateSkillFirst(attackReady) || losesAttacker) &&
                !extraMayReachBreakLimit(attackReady, command.instanceId) ? null : attackReady
            }
            const ownBreak = before.players[nextPlayerId].breakArea.reduce((sum, card) => sum + card.level, 0)
            if (ownBreak < 4) return null
            const paid = previewMandatoryExtraPlay(after, nextPlayerId, knowledgeState)
            return paid && !losesAvailableAttackCost(before, paid, nextPlayerId) && !needsLateSkillFirst(paid) &&
              improvesPublicExtraSurvival(createPlayerView(before, nextPlayerId), paid, command) ? paid : null
          }
          // A blue EXTRA with an actual mandatory hand-only cost must be
          // evaluated after payment, not as an empty pending state. The shared
          // preview validates all supported costs on a masked state, stops on
          // Refresh, and requires a legal energy payment for its own attack.
          const blueHandExtra = before.players[nextPlayerId].extraDeck?.find(card =>
            card.instanceId === command.instanceId && card.cardColor === 'blue' &&
            (card.extraDeckPlayCost?.discardHand ?? 0) > 0 &&
            !card.extraDeckPlayCost?.trashBattleCookie)
          if (hasKnownColorComposition(before, nextPlayerId, 'blue') && blueHandExtra &&
              typeof blueHandExtra.hp === 'number' && blueHandExtra.hp > 0 &&
              before.players[nextPlayerId].deck.length > blueHandExtra.hp) {
            const paid = previewMandatoryExtraState(after, nextPlayerId, knowledgeState, { requireAttackPayment: true })
            return paid && !hasBlockingPending(paid) && !hasActiveEffectOrder(paid) &&
              getLegalTurnCommands(paid, nextPlayerId).some(candidate =>
                candidate.kind === 'attack' && candidate.attackerInstanceId === command.instanceId)
              ? createPlayerView(paid, nextPlayerId) : null
          }
          return YELLOW_BLACK_ARENA_EXPERIMENT && hasKnownColorComposition(before, nextPlayerId, 'yellow')
            ? previewMandatoryExtraPlay(after, nextPlayerId, knowledgeState, { requireAttackPayment: true })
            : null
        }
      : undefined,
    scorePublicView: scoreSearchView,
    legacyStepBonus: (
      beforeState: GameState,
      afterState: GameState,
      nextPlayerId: PlayerId,
      command: PlayerActionCommand,
    ) => {
      if (decisionLevel !== 5) {
        return beamStepBonus(beforeState, afterState, nextPlayerId, command)
      }
      const before = createPlayerView(beforeState, nextPlayerId)
      const identity = actionIdentityFromCommand(command)
      const effectiveDamage = command.kind === 'attack'
        ? getAttackDamageAgainst(beforeState, command.attackerInstanceId, command.targetInstanceId)
        : 0
      let deferredExtraHandCost = 0
      if (YELLOW_BLACK_ARENA_EXPERIMENT && state.phase === 'main' && command.kind === 'play-extra-deck-cookie' &&
          hasKnownColorComposition(beforeState, nextPlayerId, 'yellow')) {
        const paid = previewMandatoryExtraPlay(afterState, nextPlayerId, knowledgeState)
        const attackAffordable = paid && previewMandatoryExtraPlay(afterState, nextPlayerId, knowledgeState, { requireAttackPayment: true })
        const own = beforeState.players[nextPlayerId].battleArea
        const exposedToKnockout = own.length === 1 && beforeState.players[getOpponentId(nextPlayerId)].battleArea.some(opponent =>
          getAttackDamageAgainst(beforeState, opponent.card.instanceId, own[0]!.card.instanceId) >= own[0]!.hpCards.length,
        )
        if (paid && !attackAffordable && !exposedToKnockout) {
          // The pending state still contains cards that must be discarded.
          // Use the existing hand-value scale while deferring the unready body.
          deferredExtraHandCost = evaluatePlayerViewBreakdown(paid).hand -
            evaluatePlayerViewBreakdown(createPlayerView(afterState, nextPlayerId)).hand
        }
      }
      // A support-root forecast may retain a payable defense after entering
      // MAIN. The strategic scorer already suppresses its generic end penalty;
      // refund the legacy copy too, or gaining energy can score worse than
      // skipping support merely because it makes an attack legal. Keep actual
      // MAIN decisions and other color policies unchanged.
      // The added refund requires a trap's known public trash threshold to
      // hold; payment alone does not establish a usable defensive response.
      const supportDefenseTempoRefund = state.phase === 'support' && beforeState.phase === 'main' &&
        command.kind === 'advance-phase' && hasKnownColorComposition(state, nextPlayerId, 'purple') &&
        assessLv5DefensiveReserve({ ...before, hand: before.hand.filter(card => {
          const condition = card.trap?.condition
          if (condition?.kind === 'attacker-trash-count-at-least') {
            return before.opponent.discardPile.length >= condition.count
          }
          // The legacy TrapCondition name "opponent-trash" means the
          // defending trap owner's trash, as in the battle rule evaluator.
          if (condition?.kind === 'opponent-trash-count-at-least' || condition?.kind === 'trash-count-at-least') {
            return before.self.discardPile.length >= condition.count
          }
          return true
        }) }, createPlayerView(afterState, nextPlayerId), command,
          beforeState, state.phase, false).adjustment > 0
        ? -unspentAttackOpportunityPenalty(beforeState, nextPlayerId, command) : 0
      const supportCookieOpportunityPenalty =
        beforeState === state && state.phase === 'support' && command.kind === 'place-support' &&
        hasKnownColorComposition(state, nextPlayerId, 'blue')
          ? (() => {
              const placed = beforeState.players[nextPlayerId].hand.find(
                (card) => card.instanceId === command.instanceId,
              )
              if (placed?.type !== 'cookie') return 0
              return placed.attack * 2 + Math.max(0, placed.hp - 2)
            })()
          : 0
      const lv5SupportSelectionBonus =
        beforeState === state && state.phase === 'support' && command.kind === 'place-support'
          ? (() => {
              const placed = before.hand.find((card) => card.instanceId === command.instanceId)
              if (!placed) return 0
              let bonus = 0
              const supportsBefore = before.self.supportArea
              const supportsAfter = [...supportsBefore, { card: placed, rested: false }]
              // Ramp to 6-7 supports so Lv.5 can double-attack with 3-cost cookies
              // and still hold defensive trap energy (fixes P2 support starvation).
              if (supportsBefore.length < 4 && before.hand.length >= 2) {
                bonus += 26
              } else if (supportsBefore.length < 6 && before.hand.length >= 3) {
                bonus += 28
              } else if (supportsBefore.length === 6 && before.hand.length >= 5) {
                bonus += 18
              }
              const remainingHand = before.hand.filter((card) => card.instanceId !== placed.instanceId)
              const costsToCheck = [
                ...before.self.battleArea
                  .filter((cookie) => !cookie.card.nonAttackable && cookie.card.attack > 0)
                  .map((cookie) => getAttackEnergyCost(cookie.card)),
                ...remainingHand.flatMap((card) => {
                  if (card.type === 'trap' && card.trap) return [card.trap.cost.energy ?? card.trap.cost]
                  if (card.type === 'item' && card.item) return [card.item.cost.energy ?? card.item.cost]
                  if (card.type === 'cookie' && !card.nonAttackable && card.attack > 0) {
                    return [getAttackEnergyCost(card)]
                  }
                  return []
                }),
              ]
              const unlockedCount = costsToCheck.filter(
                (cost) =>
                  selectEnergyPayment(cost, supportsBefore) === null &&
                  selectEnergyPayment(cost, supportsAfter) !== null,
              ).length
              if (unlockedCount > 0) {
                bonus += Math.min(36, unlockedCount * 18)
              }
              const nonExtraCookiesInHand = before.hand.filter(
                (card) => card.type === 'cookie' && !card.extraDeckOrigin,
              )
              if (placed.type === 'cookie' && !placed.extraDeckOrigin) {
                if (nonExtraCookiesInHand.length === 1 && before.hand.length > 1) {
                  bonus -= 55
                } else if (placed.officialType === 'flip' || Boolean(placed.flip)) {
                  bonus += 12
                } else if ((placed.hp >= 4 || placed.attack >= 3) && before.hand.length > 1) {
                  bonus -= supportsBefore.length < 6 ? 6 : 16
                }
              }
              return bonus
            })()
          : 0
      const projectedAttackCounterplayGain =
        command.kind === 'attack' && effectiveDamage > 0
          ? (() => {
              const target = before.opponent.battleArea.find(
                (cookie) => cookie.card.instanceId === command.targetInstanceId,
              )
              if (!target) return 0
              const knockedOut = effectiveDamage >= target.hpCount
              const paidIds = new Set(command.supportPaymentIds)
              const projectedView: PlayerView = {
                ...before,
                self: {
                  ...before.self,
                  battleArea: before.self.battleArea.map((cookie) =>
                    cookie.card.instanceId === command.attackerInstanceId
                      ? { ...cookie, rested: true }
                      : cookie,
                  ),
                  supportArea: before.self.supportArea.map((support) =>
                    paidIds.has(support.card.instanceId)
                      ? { ...support, rested: true }
                      : support,
                  ),
                },
                opponent: {
                  ...before.opponent,
                  battleArea: before.opponent.battleArea.flatMap((cookie) =>
                    cookie.card.instanceId !== target.card.instanceId
                      ? [cookie]
                      : knockedOut
                        ? []
                        : [{ ...cookie, hpCount: Math.max(0, cookie.hpCount - effectiveDamage) }],
                  ),
                  breakArea: knockedOut
                    ? [...before.opponent.breakArea, target.card]
                    : before.opponent.breakArea,
                },
              }
              const beforeCounter = evaluatePublicMinimaxCounterplay(before).worstCaseScore
              const afterCounter = evaluatePublicMinimaxCounterplay(projectedView).worstCaseScore
              return Math.max(0, Math.round((afterCounter - beforeCounter) * 0.4))
            })()
          : 0
      return beamStepBonus(beforeState, afterState, nextPlayerId, command, true) + supportDefenseTempoRefund +
        forecastOpponentEndgame(before, identity, effectiveDamage).score + deferredExtraHandCost +
        lv5SupportSelectionBonus + projectedAttackCounterplayGain -
        supportCookieOpportunityPenalty -
        (beforeState === state && command.kind === 'deploy-cookie' &&
          (blackFatalRefresh(beforeState, afterState, nextPlayerId) || bluePurpleFatalRefresh(beforeState, afterState, nextPlayerId)) ? 10000 : 0) -
        (beforeState === state ? purpleLastReplacementPenalty(beforeState, nextPlayerId, command) : 0) -
        (beforeState === state && state.phase === 'main' && command.kind === 'attack' &&
          (hasKnownColorComposition(beforeState, nextPlayerId, 'blue') || hasKnownColorComposition(beforeState, nextPlayerId, 'purple'))
          ? mandatorySelfMillAttackRisk(beforeState, nextPlayerId, command) : 0) -
        searchAwakenOpportunityCost(state.phase, beforeState, afterState, nextPlayerId, command, knowledgeState)
    },
    getPublicAttackDamage: (nextState, command) =>
      command.kind === 'attack'
        ? getAttackDamageAgainst(
          nextState,
          command.attackerInstanceId,
          command.targetInstanceId,
        )
        : undefined,
    conditionalAttackAftereffectValue: (beforeState, declaredState, command) =>
      command.kind === 'attack'
        ? forecastPublicAttackAftereffectValue(beforeState, declaredState, command, {
          yellowPaidPublicThen: YELLOW_BLACK_ARENA_EXPERIMENT && decisionLevel === 5 && state.phase === 'main' && hasKnownColorComposition(beforeState, playerId, 'yellow'),
        })
        : undefined,
    persistentIntentBonus: decisionLevel === 5
      ? (plan, _identity, depth) =>
          depth === 0
            ? scoreIntentContinuity(strategy.strategyMemory, plan)
            : 0
      : undefined,
    preferredComboPlanId: decisionLevel === 5
      ? strategy.strategyMemory?.activeCombo?.planId
      : undefined,
    strictComboActionability: decisionLevel === 5,
    onPlayFollowup: decisionLevel === 5
      ? (after, nextPlayerId, command, before) => {
          if (state.phase === 'main' && before && command.kind === 'play-extra-deck-cookie' &&
              searchHooks.previewMandatoryExtraView?.(before, after, nextPlayerId, command)) {
            return forecastPaidExtraAttack(after, nextPlayerId, command, knowledgeState, before)
          }
          return forecastOnPlayFollowup(after, nextPlayerId, command, strategy.resolveSkill, before)
        }
      : undefined,
    supportCostFollowup: decisionLevel >= 4
      ? (before, after, nextPlayerId, command) =>
          forecastSupportCostFollowup(before, after, nextPlayerId, command, strategy.resolveSkill)
      : undefined,
    opponentResponseMinimax: decisionLevel === 5
      ? (view, identity) => {
          const estimate = evaluatePublicResponseMinimax(view, identity)
          if (identity.kind !== 'attack' || estimate.worstCasePenalty === 0) return estimate
          const attacker = view.self.battleArea.find(
            (cookie) => cookie.card.instanceId === identity.sourceInstanceId,
          )
          const target = view.opponent.battleArea.find(
            (cookie) => cookie.card.instanceId === identity.targetInstanceId,
          )
          if (attacker && target) {
            const oppBreak = view.opponent.breakArea.reduce((sum, card) => sum + card.level, 0)
            const targetLevel = target.printedLevel ?? target.card.level
            if (attacker.card.attack >= target.hpCount && oppBreak + targetLevel >= 10) {
              return { ...estimate, worstCasePenalty: 0 }
            }
          }
          const hasBoardBlocker = view.opponent.battleArea.some(
            (cookie) => cookie.card.skill?.trigger === 'block' && (!cookie.card.skill.restSource || !cookie.rested),
          )
          const isLowValueScratch = Boolean(attacker && target && attacker.card.attack <= 1 && target.hpCount >= 4)
          const scale = isLowValueScratch
            ? 0.85
            : estimate.activeSupportCount === 0 && !hasBoardBlocker
              ? 0.15
              : 0.35
          return {
            ...estimate,
            worstCasePenalty: Math.round(estimate.worstCasePenalty * scale),
          }
        }
      : undefined,
    defensiveReserveAssessment: decisionLevel === 5
      ? (before, after, command, beforeState) =>
          assessLv5DefensiveReserve(before, after, command, beforeState, state.phase, beforeState === state)
      : undefined,
    endgameSurvivalAssessment: decisionLevel === 5
      ? (before, after, actionKind) => {
          const assessment = assessLv5EndgameSurvival(before, after, actionKind)
          if (actionKind !== 'play-extra-deck-cookie') return assessment
          const extra = after.self.battleArea.find(entry =>
            !before.self.battleArea.some(old => old.card.instanceId === entry.card.instanceId))
          if (!extra || !improvesPublicExtraSurvival(before, after, {
            kind: 'play-extra-deck-cookie', playerId: before.viewerId, instanceId: extra.card.instanceId,
          })) return assessment
          return { ...assessment, adjustment: 0,
              detail: `${assessment.detail} 支付後的新餅乾改善公開普通攻擊下的相對生存評估，取消保留舊 Blocker 的扣分；未知效果仍未結算。` }
        }
      : undefined,
    tournamentExperienceBonus: decisionLevel === 5
      ? (view, identity) =>
          scoreTournamentExperience(
            strategy.tournamentExperienceProfile,
            view,
            identity,
          )
      : undefined,
    deploymentTempoBonus: decisionLevel === 5
      ? (beforeState, _afterState, nextPlayerId, command, tacticalPlan) => {
          if (command.kind !== 'deploy-cookie' || !command.instanceId) return 0
          const card = beforeState.players[nextPlayerId].hand.find(
            (candidate) => candidate.instanceId === command.instanceId,
          )
          if (!card) return 0
          const confirmedCombo =
            tacticalPlan.status === 'confirmed' &&
            (tacticalPlan.kind === 'setup' || tacticalPlan.kind === 'payoff') &&
            tacticalPlan.validity === 'same-turn'
          return assessLv5Deployment(beforeState, nextPlayerId, card, {
            confirmedCombo,
          }).penalty + (beforeState === state && state.phase === 'main'
            ? purpleDeploymentOpportunityCost(beforeState, _afterState, nextPlayerId, command, confirmedCombo) +
              purpleUnreadyDeploymentRisk(beforeState, _afterState, nextPlayerId, command, confirmedCombo)
            : 0)
        }
      : undefined,
    attackTempoPenalty: decisionLevel === 5 ? strategy.attackTempoPenalty : undefined,
    isTerminal: isLv4SearchTerminal,
  }
  const searchResult = searchLv4Commands(
    state,
    playerId,
    knowledgeState,
    searchHooks,
    { ...searchOptions, deadlineMs },
  )
  let potentialSetupEligibleRootCommands =
    decisionLevel === 5 ? searchResult.telemetry.potentialSetupEligibleRootCommands ?? 0 : 0
  let lowOutputCardActionEligibleRootCommands =
    decisionLevel === 5 ? searchResult.telemetry.lowOutputCardActionEligibleRootCommands ?? 0 : 0
  let lowOutputCardActionEligibleRootDecision =
    decisionLevel === 5 ? searchResult.telemetry.lowOutputCardActionEligibleRootDecision ?? false : false
  let handPressureEligibleRootCandidateCount = 0

  const fallbackToBaseline = (telemetry = searchResult.telemetry): AiDecision => {
    const chosenCommandKind = baseline.reason?.chosenCommandKind ?? baseline.action
    return {
      ...baseline,
      reason: {
        level: decisionLevel,
        consideredCommands: telemetry.nodesGenerated,
        chosenCommandKind,
        actionScore: baseline.reason?.actionScore,
        lv4Search: { ...withBreakHandoffTelemetry(telemetry), fallbackUsed: true },
        breakHandoffExposure: decisionLevel === 5
          ? {
              eligibleCommands: breakHandoffRootExposure.eligibleCommandCount,
              eligibleRootDecision: breakHandoffRootExposure.eligibleRootDecision,
              selected: breakHandoffRootExposure.eligibleRootDecision &&
                chosenCommandKind === 'advance-phase',
            }
          : undefined,
        ordinaryRootScoreExposure: decisionLevel === 5 && state.phase === 'main'
          ? ordinaryRootScoreExposureForDecision(searchResult.rootCommandScoreDiagnostics)
          : undefined,
        publicEvaluation: evaluatePlayerViewBreakdown(beforeView),
      },
    }
  }

  if (searchResult.telemetry.stopReason === 'time-budget') {
    return fallbackToBaseline()
  }

  const candidates: Lv4RootCandidate[] = []
  if (searchResult.firstCommand && searchResult.firstStep) {
    try {
      const command = searchResult.firstCommand
      const afterState = applyChosenTurnCommand(state, command)
      const afterView = createPlayerView(afterState, playerId)
      const lowOutputCardActionEligible = decisionLevel === 5 && isLowOutputCardActionEligible(
        command.kind,
        afterState,
        beforeView,
        afterView,
        searchHooks.getLegalCommands(state, playerId),
        searchHooks.getLegalCommands(afterState, playerId),
        searchResult.firstStep.tacticalPlan,
        canContinueFromKnownHand(beforeView, afterView) && !isLv4SearchTerminal(afterState, playerId),
      )
      const handPressureEligible = decisionLevel === 5 && isHandPressureRootCandidateEligible(
        beforeView,
        afterView,
        command.kind,
        searchResult.firstStep.tacticalPlan,
      )
      if (handPressureEligible) handPressureEligibleRootCandidateCount += 1
      candidates.push({
        decision: {
          state: afterState,
          action: commandActionTypes[command.kind],
          description: describeCommand(state, playerId, command),
        },
        relativeScore: searchResult.relativeScore,
        tieBreakKey: searchResult.firstStep.actionScore.tieBreakKey,
        actionScore: searchResult.firstStep.actionScore,
        telemetry: searchResult.telemetry,
        opponentResponse: searchResult.firstStep.opponentResponse ??
          evaluatePublicResponseMinimax(
            beforeView,
            actionIdentityFromCommand(command),
          ),
        opponentEndgame: forecastOpponentEndgame(
          beforeView,
          actionIdentityFromCommand(command),
          command.kind === 'attack'
            ? getAttackDamageAgainst(state, command.attackerInstanceId, command.targetInstanceId)
            : 0,
        ),
        endgameSurvival: searchResult.firstStep.endgameSurvival,
        tacticalPlan: searchResult.firstStep.tacticalPlan,
        lowOutputCardActionEligible,
        handPressureEligible,
      })
    } catch {
      // 搜尋後再次由規則層驗證；若狀態已不適用就保守回退 G3。
    }
  }

  const addAbilityCandidate = (
    decision: AiDecision,
    kind: string,
    sourceInstanceId: string,
  ): boolean => {
    // Ability candidates bypass the ordinary command-search penalty. Reuse
    // its masked, all-legal-choices proof rather than rewarding a doomed
    // inspection/draw/skill at a pending Refresh boundary.
    if (decisionLevel === 5 && state.phase === 'main' &&
        hasKnownColorComposition(state, playerId, 'purple') &&
        decision.state.status === 'playing' &&
        guaranteedFatalRefresh(state, decision.state, playerId)) return false
    const afterView = createPlayerView(decision.state, playerId)
    const canContinue = canContinueFromKnownHand(beforeView, afterView) &&
      !isLv4SearchTerminal(decision.state, playerId)
    const afterCommands = canContinue
      ? getLegalTurnCommands(decision.state, playerId)
      : []
    const afterActionablePayoffs: ActionablePayoffSource[] = afterCommands
      .flatMap((command) => {
        const commandIdentity = actionIdentityFromCommand(command, afterView)
        const source = findVisibleSelfCard(afterView, commandIdentity.sourceInstanceId)
        return source
          ? [{ cardId: source.id, actionKind: commandIdentity.kind,
            sourceInstanceId: source.instanceId, timing: capabilityTimingFromCommand(command) }]
          : []
      })
    if (canContinue && decisionLevel === 5) {
      afterActionablePayoffs.push(...publicStageActivationPayoffs(decision.state, playerId))
    }
    const identity = { kind, sourceInstanceId }
    const scored = scoreLv3ActionCandidate(rootContext, beforeView, {
      value: decision,
      identity,
      afterView,
      postActionBoardScore:
        scoreSearchView(afterView),
      legalAttackCountBefore: getLegalTurnCommands(state, playerId)
        .filter((command) => command.kind === 'attack').length,
      legalAttackCountAfter: afterCommands
        .filter((command) => command.kind === 'attack').length,
      tacticalPlanOptions: decisionLevel === 5
        ? {
            actionablePayoffSources: afterActionablePayoffs,
            sourceTiming: 'activate',
            sourceInstanceId,
            preferredComboPlanId: strategy.strategyMemory?.activeCombo?.planId,
          }
        : undefined,
    })
    const endgameSurvival = decisionLevel === 5
      ? assessLv5EndgameSurvival(beforeView, afterView, identity.kind)
      : undefined
    const endgameSurvivalAdjustment = endgameSurvival?.adjustment ?? 0
    const tournamentExperience = decisionLevel === 5
      ? scoreTournamentExperience(
          strategy.tournamentExperienceProfile,
          beforeView,
          identity,
        )
      : undefined
    const reentry = !canContinue
      ? scorePublicSupportReentry(scored.breakdown, state, decision.state, playerId, strategy)
      : null
    const selfReplacement = decisionLevel === 5 && state.phase === 'main' && hasKnownColorComposition(state, playerId, 'purple')
      ? publicSelfTrashReplacementValue(state, decision.state, playerId, strategy, scoreSearchView) : 0
    const pendingDiscard = decision.state.pendingOpponentHandDiscard
    const forcedOpponentDiscard = decisionLevel === 5 && state.phase === 'main' &&
      hasKnownColorComposition(state, playerId, 'purple') &&
      pendingDiscard?.sourcePlayerId === playerId && pendingDiscard.playerId === beforeView.opponent.id &&
      !pendingDiscard.optional && !pendingDiscard.drawEqualDiscarded &&
      !pendingDiscard.energyColor && !pendingDiscard.cookieOnly && !pendingDiscard.hasFlip &&
      !pendingDiscard.excludedCardIds?.length && (pendingDiscard.destination ?? 'trash') === 'trash'
        ? Math.min(pendingDiscard.count, afterView.opponent.handCount) : 0
    // The opponent must choose the card, so search stops before the hand-count
    // change. Value only its public count (at most our own hand-card weight),
    // without inventing a discarded identity or any hand-to-trash trigger.
    // Carry the reservation across this barrier once either side has reached
    // endgame. Before that, the pending choice has neither ended MAIN nor
    // proved the later reservation, and the bonus can displace an attack.
    // This is broader than the two-sided control-before-EXTRA window: a real
    // defensive hand exchange can matter even when only one Break is >=7.
    const retainedDefense = forcedOpponentDiscard > 0 &&
      [beforeView.self, beforeView.opponent].some(side =>
        side.breakArea.reduce((sum, card) => sum + card.level, 0) >= 7)
      ? assessLv5DefensiveReserve(beforeView, afterView,
          { kind: 'advance-phase', playerId }, state, state.phase, true)
      : null
    const extraContributions: ActionScoreBreakdown['contributions'][number][] = [
      ...(forcedOpponentDiscard > 0
        ? [{ id: 'pending-hand-disruption' as const, amount: forcedOpponentDiscard * 6,
            detail: '強制對手選牌前，以公開待棄張數估值；不讀手牌卡面或預計觸發收益。' }]
        : []),
      ...(retainedDefense && retainedDefense.adjustment > 0
        ? [{ id: 'defensive-reserve' as const, amount: retainedDefense.adjustment,
            detail: `干擾付款後仍可支付原防守：${retainedDefense.detail}` }]
        : []),
      ...(decisionLevel === 5 && state.phase === 'main' &&
          hasKnownColorComposition(state, playerId, 'purple') && getPendingDecision(decision.state) === null
        ? [{ id: 'mill-refresh' as const,
            amount: publicMillRefreshValue(beforeView, afterView, decision.state.pendingRefresh?.playerId),
            detail: '以原已公開棄牌證明對手 Refresh 的最低 Break 代價；不查看新噴出的卡面。' }]
        : []),
      ...(reentry ? [reentry] : []),
      ...(selfReplacement > 0 ? [{ id: 'self-trash-replacement-followup' as const, amount: selfReplacement,
        detail: 'Masked official self-trash and actual replacement policy; public restored board and legal attack allocation only.' }] : []),
      ...(endgameSurvivalAdjustment === 0
        ? []
        : [{
            id: 'endgame-survival' as const,
            amount: endgameSurvivalAdjustment,
            detail: endgameSurvival?.detail ?? 'Break 6–9 終局生存保留修正。',
          }]),
      ...(tournamentExperience && tournamentExperience.amount !== 0
        ? [{
            id: 'tournament-experience' as const,
            amount: tournamentExperience.amount,
            detail: tournamentExperience.detail,
          }]
        : []),
    ]
    const extraTotal = extraContributions.reduce(
      (total, contribution) => total + contribution.amount,
      0,
    )
    const actionScore = extraTotal === 0
      ? scored.breakdown
      : {
          ...scored.breakdown,
          total: scored.breakdown.total + extraTotal,
          contributions: [
            ...scored.breakdown.contributions,
            ...extraContributions,
          ],
        }
    let relativeScore =
      scoreSearchView(afterView) - scoreSearchView(beforeView) +
      selectLv4StrategicContribution(actionScore) +
      skillEffectBonus(state, decision.state, playerId, decisionLevel === 5) +
      // Unknown draws stop expansion, but do not imply all attacks became
      // unaffordable. Use the same public energy assessment as beam nodes.
      (rootReservation ? assessResourceReservation(rootReservation, afterView, identity.kind).amount : 0)
    if (decisionLevel === 5 && state.phase === 'main' && decision.state.status === 'playing') {
      const publicBefore = maskGameStateForViewer(state, playerId)
      const publicAfter = maskGameStateForViewer(decision.state, playerId)
      const oppId = getOpponentId(playerId)
      const oppBreakBefore = beforeView.opponent.breakArea.reduce((sum, card) => sum + card.level, 0)
      const oppBreakAfter = afterView.opponent.breakArea.reduce((sum, card) => sum + card.level, 0)
      const analyzeLethalAttacks = (targetState: GameState, oppBreak: number) => {
        let hasBreak10 = false
        let hasKo = false
        for (const cmd of getLegalTurnCommands(targetState, playerId)) {
          if (cmd.kind !== 'attack') continue
          const target = targetState.players[oppId].battleArea.find(
            (cookie) => cookie.card.instanceId === cmd.targetInstanceId,
          )
          if (!target) continue
          const dmg = getAttackDamageAgainst(targetState, cmd.attackerInstanceId, cmd.targetInstanceId)
          if (dmg >= target.hpCards.length) {
            hasKo = true
            if (oppBreak + getCookieEffectiveLevel(target) >= 10) hasBreak10 = true
          }
        }
        return { hasBreak10, hasKo }
      }
      const beforeLethal = analyzeLethalAttacks(publicBefore, oppBreakBefore)
      const afterLethal = analyzeLethalAttacks(publicAfter, oppBreakAfter)
      const removedOpp = beforeView.opponent.battleArea.filter(
        (cookie) => !afterView.opponent.battleArea.some((post) => post.card.instanceId === cookie.card.instanceId),
      ).length
      if (beforeLethal.hasBreak10 && !afterLethal.hasBreak10) {
        relativeScore -= 500
      } else if (beforeLethal.hasKo && !afterLethal.hasKo && removedOpp === 0) {
        relativeScore -= 220
      }
      // Do not destroy our own support area when we are still ramping (<= 6 supports)
      // just to draw extra cards or trigger non-KO utility skills.
      const supportsLost = beforeView.self.supportArea.length - afterView.self.supportArea.length
      const supportsDestroyed = Math.min(
        supportsLost,
        Math.max(0, afterView.self.discardPile.length - beforeView.self.discardPile.length),
      )
      if (supportsDestroyed > 0 && beforeView.self.supportArea.length <= 6 && removedOpp === 0) {
        relativeScore -= supportsDestroyed * (beforeView.self.supportArea.length <= 4 ? 48 : 28)
        if (beforeView.self.handCount >= 5) {
          relativeScore -= supportsDestroyed * 24
        }
      }
    }
    let telemetry = createLv4SearchTelemetry()
    const sourceCard = findVisibleSelfCard(beforeView, sourceInstanceId)
    const tacticalPlan = deriveTacticalPlan(
      rootContext,
      beforeView,
      sourceCard?.id,
      afterView,
      identity.kind,
      decisionLevel === 5
        ? {
            actionablePayoffSources: afterActionablePayoffs,
            sourceTiming: 'activate',
            sourceInstanceId,
            preferredComboPlanId: strategy.strategyMemory?.activeCombo?.planId,
          }
        : undefined,
    )
    const lowOutputCardActionEligible = decisionLevel === 5 && isLowOutputCardActionEligible(
      kind,
      decision.state,
      beforeView,
      afterView,
      searchHooks.getLegalCommands(state, playerId),
      afterCommands,
      tacticalPlan,
      canContinue,
    )
    if (lowOutputCardActionEligible) {
      lowOutputCardActionEligibleRootCommands += 1
      lowOutputCardActionEligibleRootDecision = true
    }
    if (decisionLevel === 5 && isPotentialSetupCandidateEligible(tacticalPlan)) {
      potentialSetupEligibleRootCommands += 1
    }
    const handPressureEligible = decisionLevel === 5 && isHandPressureRootCandidateEligible(
      beforeView,
      afterView,
      kind,
      tacticalPlan,
    )
    if (handPressureEligible) handPressureEligibleRootCandidateCount += 1
    const intentContinuity = decisionLevel === 5
      ? scoreIntentContinuity(strategy.strategyMemory, tacticalPlan)
      : 0
    relativeScore += intentContinuity

    if (canContinue) {
      const continuation = searchLv4Commands(
        decision.state,
        playerId,
        knowledgeState,
        searchHooks,
        { ...searchOptions, deadlineMs },
      )
      telemetry = continuation.telemetry
      if (telemetry.stopReason === 'time-budget') return false
      relativeScore += continuation.relativeScore
    }

    if (endgameSurvival) {
      telemetry.endgameSurvivalEvaluations += 1
      telemetry.endgameSurvivalAdjustment += endgameSurvival.adjustment
    }

    candidates.push({
      decision,
      relativeScore,
      tieBreakKey: actionScore.tieBreakKey,
      actionScore,
      telemetry,
      opponentResponse: evaluatePublicResponseMinimax(beforeView, { kind }),
      opponentEndgame: forecastOpponentEndgame(beforeView, identity, 0),
      endgameSurvival,
      tacticalPlan,
      lowOutputCardActionEligible,
      handPressureEligible,
    })
    return true
  }

  if (state.phase === 'main') {
    for (const source of getActivatableSkillSources(state.players[playerId])) {
      try {
        const decision = strategy.resolveSkill(state, playerId, source, 'activate')
        if (decision && !addAbilityCandidate(
          decision,
          'activate-skill',
          source.card.instanceId,
        )) {
          return fallbackToBaseline()
        }
      } catch {
        // skip invalid skill resolution
      }
    }
    for (const card of state.players[playerId].hand) {
      try {
        const decision = strategy.resolveCardAbility(state, playerId, card)
        if (decision && !addAbilityCandidate(
          decision,
          `activate-${card.type}`,
          card.instanceId,
        )) {
          return fallbackToBaseline()
        }
      } catch {
        // skip invalid card ability resolution
      }
    }
    const stageSource = getStageActivationSource(state, playerId)
    const stageDecision = stageSource
      ? handleAiTurnState(state, playerId, strategy)
      : null
    if (
      stageDecision?.action === 'activate-stage' &&
      stageSource &&
      !addAbilityCandidate(
        stageDecision,
        'activate-stage',
        stageSource.stage.card.instanceId,
      )
    ) {
      return fallbackToBaseline()
    }
  }

  if (candidates.length === 0) {
    return fallbackToBaseline({
      ...searchResult.telemetry,
      stopReason: 'no-candidate',
      fallbackUsed: true,
    })
  }

  const rankedCandidates = rankLv4RootCandidates(candidates, playerId)
  const best = rankedCandidates[0]
  if (!best) return fallbackToBaseline()
  const runnerUp = rankedCandidates[1]
  const rootCandidateScoreExposure = decisionLevel === 5 && state.phase === 'main'
    ? {
        candidateCount: candidates.length,
        selected: summarizeLv4RootCandidate(best, beforeView, playerId, evaluatePlayerView),
        ...(runnerUp
          ? {
              runnerUp: summarizeLv4RootCandidate(
                runnerUp,
                beforeView,
                playerId,
                evaluatePlayerView,
              ),
              relativeScoreMargin: best.relativeScore - runnerUp.relativeScore,
            }
          : {}),
      }
    : undefined

  return {
    ...best.decision,
    reason: {
      level: decisionLevel,
      consideredCommands: searchResult.telemetry.nodesGenerated + candidates.length,
      chosenCommandKind: best.decision.action,
      actionScore: best.actionScore,
      lv4Search: withBreakHandoffTelemetry(best.telemetry),
      opponentResponse: decisionLevel === 5 ? best.opponentResponse : undefined,
      opponentEndgame: decisionLevel === 5 ? best.opponentEndgame : undefined,
      endgameSurvival: decisionLevel === 5 ? best.endgameSurvival : undefined,
      tacticalPlan: decisionLevel === 5 ? best.tacticalPlan : undefined,
      potentialSetupExposure: decisionLevel === 5
        ? {
            eligible: potentialSetupEligibleRootCommands,
            selected: isPotentialSetupPlanSelected(best.tacticalPlan, best.decision.action),
          }
        : undefined,
      lowOutputCardActionExposure: decisionLevel === 5
        ? {
            eligibleCommands: lowOutputCardActionEligibleRootCommands,
            eligibleRootDecision: lowOutputCardActionEligibleRootDecision,
            selected: best.lowOutputCardActionEligible ?? false,
          }
        : undefined,
      breakHandoffExposure: decisionLevel === 5
        ? {
            eligibleCommands: breakHandoffRootExposure.eligibleCommandCount,
            eligibleRootDecision: breakHandoffRootExposure.eligibleRootDecision,
            selected: breakHandoffRootExposure.eligibleRootDecision &&
              best.decision.action === 'advance-phase',
          }
        : undefined,
      handPressureExposure: decisionLevel === 5
        ? {
            eligibleRootCandidateCount: handPressureEligibleRootCandidateCount,
            selected: best.handPressureEligible ?? false,
          }
        : undefined,
      rootCandidateScoreExposure,
      ordinaryRootScoreExposure: decisionLevel === 5 && state.phase === 'main'
        ? ordinaryRootScoreExposureForDecision(searchResult.rootCommandScoreDiagnostics)
        : undefined,
      publicEvaluation: evaluatePlayerViewBreakdown(beforeView),
    },
  }
}

const publicSelfTrashReplacementValue = (
  before: GameState, after: GameState, owner: PlayerId, strategy: AiTurnStrategy,
  score: (view: PlayerView) => number,
): number => {
  if (before.phase !== 'main' || before.activePlayerId !== owner || hasBlockingPending(before) ||
      !after.pendingReplacement || after.status !== 'playing' || after.turnNumber !== before.turnNumber) return 0
  const log = after.commandLog?.slice(before.commandLog?.length ?? 0) ?? []
  if (log.length !== 1) return 0
  const command = commandFromLogEntry(log[0])
  if (command.kind !== 'activate-skill' || command.playerId !== owner || command.trigger !== 'activate') return 0
  const source = before.players[owner].battleArea.find(c => c.card.instanceId === command.sourceInstanceId)
  if (!source?.rested) return 0
  const skill = source.card.skill
  if (!skill?.cost.selfToTrash || !skill.effects.length ||
      !Object.entries(skill.cost).every(([key, value]) => key === 'selfToTrash' ||
        (key === 'energy' ? Object.values(value ?? {}).every(n => n === 0) : value === undefined || value === false || value === 0)) ||
      !skill.effects.every(effect => effect.kind === 'deck-to-trash' && effect.side === 'opponent' &&
        !('thenEffects' in effect && Array.isArray(effect.thenEffects) && effect.thenEffects.length > 0) &&
        (!effect.condition || effect.condition.kind === 'support-color-count-at-least'))) return 0
  try {
    const masked = maskGameStateForViewer({ ...before, commandLog: [] }, owner)
    const parent = applyGameCommand(masked, command)
    if (!parent.pendingReplacement || hasBlockingPending({ ...parent, pendingReplacement: null }) || parent.pendingEffectOrder) return 0
    const decision = handleAiTurnState(parent, owner, strategy)
    const filled = decision.state
    if (decision.action !== 'replace-cookie' || filled.status !== 'playing' || filled.phase !== 'main' ||
        filled.activePlayerId !== owner || filled.turnNumber !== before.turnNumber || hasBlockingPending(filled) || filled.pendingEffectOrder) return 0
    const added = filled.players[owner].battleArea.filter(c => !parent.players[owner].battleArea.some(old => old.card.instanceId === c.card.instanceId))
    if (added.length !== 1 || !before.players[owner].hand.some(c => c.instanceId === added[0].card.instanceId) ||
        added[0].card.skill?.trigger === 'on-play' || added[0].card.skill?.onPlayEffects?.length ||
        filled.players[owner].hand.some(c => !before.players[owner].hand.some(old => old.instanceId === c.instanceId))) return 0
    const restoration = score(createPlayerView(filled, owner)) - score(createPlayerView(parent, owner))
    const attacks = getLegalTurnCommands(filled, owner).filter((c): c is AttackCommand => c.kind === 'attack' && c.attackerInstanceId === added[0].card.instanceId)
    if (!attacks.length) return 0
    return Math.max(0, restoration + Math.max(...attacks.map(c => Math.min(250, Math.floor(0.75 * (
      attackBonus(filled, owner, c) + lethalDetectionBonus(filled, owner, c)
    ))))))
  } catch {
    return 0
  }
}
