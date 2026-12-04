import { getActingPlayerId } from './controller'
import { getCookieEffectiveLevel } from './helpers'
import { getLegalTurnCommands } from './legal-actions'
import { getAttackDamageAgainst } from './effects'
import type { AttackCommand } from './commands'
import { calculateReplacementBaseScore } from './ai/bs2MatchupProfiles'
import { takeAiStep } from './ai'
import { createPlayerView } from './player-view'
import { resetR10Counters, getR10Counters } from './ai/evaluated-turn-handler'
import {
  aggregateLv4SearchTelemetry,
  type Lv4SearchTelemetry,
} from './ai/strategy/search-telemetry'
import {
  aggregatePendingStrategyTelemetry,
  type PendingStrategyTelemetry,
} from './ai/strategy/pending-selection'
import type {
  AiMatchMetrics,
  AiDetailedResult,
  ReplacementEvent,
  AttackEvent,
  TurnProgression,
  EndInfo,
  BehaviorMetrics,
  PlayerBehaviorMetrics,
  AiDecision,
  AiFailureContext,
  PublicLegalAttackSkipDiagnostic,
  SimulateAiMatchOptions,
} from './ai/types'
import type { GameState, PendingBattle, PlayerId } from './types'
import type { AiStrategyMemory } from './ai/strategy/session'
import type {
  AiDecisionProfile,
  AiOrdinaryRootCommandScore,
  AiOrdinaryRootScoreAggregate,
  AiOrdinaryRootScoreProfile,
  AiRootCandidateScore,
  AiRootCandidateScoreAggregate,
  AiRootCandidateScoreProfile,
} from './ai/strategy/tournament-experience'
import type { MaskedPpoTransition } from './ai/strategy/ppo'
import type { BraverseSearchTrace } from './ai/strategy/braverse-search'
import { createMccfrRegretStore, type MccfrRegretStore } from './ai/strategy/mccfr'
import {
  braversePpoShapingReward,
  evaluateBraversePpoPotential,
} from './ai/strategy/ppo-braverse'

const countBreakLevel = (state: GameState, playerId: PlayerId): number =>
  state.players[playerId].breakArea.reduce((sum, c) => sum + c.level, 0)

const countBattleAreaHp = (state: GameState, playerId: PlayerId): number =>
  state.players[playerId].battleArea.reduce(
    (sum, cookie) => sum + cookie.hpCards.length,
    0,
  )

const PUBLIC_SKIP_REASON_IDS: ReadonlySet<string> = new Set([
  'attack-tempo',
  'defensive-reserve',
  'endgame-survival',
  'opponent-response-minimax',
  'tactical-payoff',
  'tactical-setup',
  'deployment-tempo',
  'attack-allocation',
  'support-cost-followup',
  'on-play-followup',
  'tournament-experience',
])

/** 只以目前公開宣告傷害／HP 找出可立即擊倒的合法 attack command。 */
const publicLethalAttackCommands = (
  state: GameState,
  playerId: PlayerId,
): AttackCommand[] => getLegalTurnCommands(state, playerId).filter((command): command is AttackCommand => {
  if (command.kind !== 'attack') return false
  const opponentId: PlayerId = playerId === 'player-one'
    ? 'player-two'
    : 'player-one'
  const target = state.players[opponentId].battleArea.find(
    (cookie) => cookie.card.instanceId === command.targetInstanceId,
  )
  return target !== undefined &&
    getAttackDamageAgainst(
      state,
      command.attackerInstanceId,
      command.targetInstanceId,
    ) >= target.hpCards.length
})

interface PendingPublicLethalOpportunity {
  playerId: PlayerId
  turnNumber: number
  targetInstanceIds: readonly string[]
}

interface PlayerBehaviorAccumulator {
  invalidActionCount: number
  deadlockCount: number
  skillUsageCount: number
  r7TrapSkippedCount: number
  legalAttackSkippedCount: number
  lethalOpportunityCount: number
  lethalConversionCount: number
  directWinCount: number
  endgameForecastCount: number
  refreshForecastCount: number
  emptyBattleForecastCount: number
  lv4SearchTelemetry: Lv4SearchTelemetry[]
  pendingStrategyTelemetry: PendingStrategyTelemetry[]
}

const createPlayerBehaviorAccumulator = (): PlayerBehaviorAccumulator => ({
  invalidActionCount: 0,
  deadlockCount: 0,
  skillUsageCount: 0,
  r7TrapSkippedCount: 0,
  legalAttackSkippedCount: 0,
  lethalOpportunityCount: 0,
  lethalConversionCount: 0,
  directWinCount: 0,
  endgameForecastCount: 0,
  refreshForecastCount: 0,
  emptyBattleForecastCount: 0,
  lv4SearchTelemetry: [],
  pendingStrategyTelemetry: [],
})

const createRootCandidateScoreAggregate = (): AiRootCandidateScoreAggregate => ({
  exposure: 0,
  actionKinds: {},
  relativeScoreTotal: 0,
  publicEvaluationDeltaTotal: 0,
  contributionCounts: {},
  contributionAmounts: {},
})

const createOrdinaryRootScoreAggregate = (): AiOrdinaryRootScoreAggregate => ({
  exposure: 0,
  actionKinds: {},
  relativeScoreTotal: 0,
  publicViewScoreDeltaTotal: 0,
  contributionCounts: {},
  contributionAmounts: {},
  selectedCount: 0,
})

const createOrdinaryRootScoreProfile = (): AiOrdinaryRootScoreProfile => ({
  decisionCount: 0,
  evaluatedRootCommandCount: 0,
  completeRootEnumerationCount: 0,
  incompleteRootEnumerationCount: 0,
  selectedCommandCount: 0,
  selectedCommandInTop8Count: 0,
  selectedCommandOutsideTop8Count: 0,
  selectedRankCounts: {},
  selectedVsTopScoreMarginCount: 0,
  selectedVsTopScoreMarginTotal: 0,
  topCommands: createOrdinaryRootScoreAggregate(),
  selectedInTop8: createOrdinaryRootScoreAggregate(),
  selectedOutsideTop8: createOrdinaryRootScoreAggregate(),
})

const createRootCandidateScoreProfile = (): AiRootCandidateScoreProfile => ({
  decisionCount: 0,
  candidateCount: 0,
  relativeScoreMarginCount: 0,
  relativeScoreMarginTotal: 0,
  selected: createRootCandidateScoreAggregate(),
  runnerUp: createRootCandidateScoreAggregate(),
})

const addRootCandidateScore = (
  aggregate: AiRootCandidateScoreAggregate,
  candidate: AiRootCandidateScore,
): void => {
  aggregate.exposure += 1
  aggregate.actionKinds[candidate.actionKind] = (aggregate.actionKinds[candidate.actionKind] ?? 0) + 1
  aggregate.relativeScoreTotal += candidate.relativeScore
  aggregate.publicEvaluationDeltaTotal += candidate.publicEvaluationDelta
  for (const contribution of candidate.contributions) {
    aggregate.contributionCounts[contribution.id] =
      (aggregate.contributionCounts[contribution.id] ?? 0) + 1
    aggregate.contributionAmounts[contribution.id] =
      (aggregate.contributionAmounts[contribution.id] ?? 0) + contribution.amount
  }
}

const addOrdinaryRootScore = (
  aggregate: AiOrdinaryRootScoreAggregate,
  candidate: AiOrdinaryRootCommandScore,
): void => {
  aggregate.exposure += 1
  aggregate.actionKinds[candidate.actionKind] = (aggregate.actionKinds[candidate.actionKind] ?? 0) + 1
  aggregate.relativeScoreTotal += candidate.relativeScore
  aggregate.publicViewScoreDeltaTotal += candidate.publicViewScoreDelta
  aggregate.selectedCount += Number(candidate.selected)
  for (const contribution of candidate.contributions) {
    aggregate.contributionCounts[contribution.id] =
      (aggregate.contributionCounts[contribution.id] ?? 0) + 1
    aggregate.contributionAmounts[contribution.id] =
      (aggregate.contributionAmounts[contribution.id] ?? 0) + contribution.amount
  }
}

const createDecisionProfile = (): AiDecisionProfile => ({
  totalDecisions: 0,
  byAction: {},
  byCardAction: {},
  level5MainDecisionCount: 0,
  potentialSetupSelectedCount: 0,
  potentialSetupEligibleRootCommandCount: 0,
  lowOutputCardActionEligibleRootCommandCount: 0,
  lowOutputCardActionEligibleRootDecisionCount: 0,
  lowOutputCardActionSelectedCount: 0,
  handPressureEligibleRootCandidateCount: 0,
  handPressureSelectedCount: 0,
  breakHandoffEligibleRootCommandCount: 0,
  breakHandoffEligibleRootDecisionCount: 0,
  breakHandoffSelectedCount: 0,
  rootCandidateScore: createRootCandidateScoreProfile(),
  ordinaryRootScore: createOrdinaryRootScoreProfile(),
})

const sourceCardIdFromDecision = (
  state: GameState,
  nextState: GameState,
  playerId: PlayerId,
  decision: AiDecision,
): string | undefined => {
  const pendingSource = decision.reason?.pendingStrategy?.sourceCardId
  if (pendingSource) return pendingSource

  const tieBreakKey = decision.reason?.actionScore?.tieBreakKey
  const sourceInstanceId = tieBreakKey?.split('|')[1]
  if (sourceInstanceId) {
    const view = createPlayerView(state, playerId)
    const source = [
      ...view.hand,
      ...(view.extraDeck ?? []),
      ...view.self.battleArea.map((cookie) => cookie.card),
      ...view.self.supportArea.map((support) => support.card),
      ...view.self.breakArea,
      ...view.self.discardPile,
      ...(view.self.stage ? [view.self.stage.card] : []),
    ].find((card) => card.instanceId === sourceInstanceId)
    if (source) return source.id
  }

  // Replacement is a forced-flow decision and has no action-score tie-break
  // key.  The newly entered Cookie is still public in the post-command state.
  const previousIds = new Set(
    state.players[playerId].battleArea.map((cookie) => cookie.card.instanceId),
  )
  const replacement = nextState.players[playerId].battleArea.find(
    (cookie) => !previousIds.has(cookie.card.instanceId),
  )
  return replacement?.card.id
}

const recordDecisionProfile = (
  profiles: Record<PlayerId, AiDecisionProfile>,
  state: GameState,
  nextState: GameState,
  playerId: PlayerId,
  decision: AiDecision,
): void => {
  const profile = profiles[playerId]
  const action = decision.reason?.chosenCommandKind ?? decision.action
  profile.totalDecisions += 1
  profile.byAction[action] = (profile.byAction[action] ?? 0) + 1
  if (decision.reason?.level === 5 && state.phase === 'main') {
    profile.level5MainDecisionCount = (profile.level5MainDecisionCount ?? 0) + 1
    const exposure = decision.reason.potentialSetupExposure
    if (exposure) {
      profile.potentialSetupEligibleRootCommandCount =
        (profile.potentialSetupEligibleRootCommandCount ?? 0) + exposure.eligible
      profile.potentialSetupSelectedCount =
        (profile.potentialSetupSelectedCount ?? 0) + Number(exposure.selected)
    }
    const lowOutputExposure = decision.reason.lowOutputCardActionExposure
    if (lowOutputExposure) {
      profile.lowOutputCardActionEligibleRootCommandCount =
        (profile.lowOutputCardActionEligibleRootCommandCount ?? 0) + lowOutputExposure.eligibleCommands
      profile.lowOutputCardActionEligibleRootDecisionCount =
        (profile.lowOutputCardActionEligibleRootDecisionCount ?? 0) + Number(lowOutputExposure.eligibleRootDecision)
      profile.lowOutputCardActionSelectedCount =
        (profile.lowOutputCardActionSelectedCount ?? 0) + Number(lowOutputExposure.selected)
    }
    const handPressureExposure = decision.reason.handPressureExposure
    if (handPressureExposure) {
      profile.handPressureEligibleRootCandidateCount =
        (profile.handPressureEligibleRootCandidateCount ?? 0) +
        handPressureExposure.eligibleRootCandidateCount
      profile.handPressureSelectedCount =
        (profile.handPressureSelectedCount ?? 0) + Number(handPressureExposure.selected)
    }
    const breakHandoffExposure = decision.reason.breakHandoffExposure
    if (breakHandoffExposure) {
      profile.breakHandoffEligibleRootCommandCount =
        (profile.breakHandoffEligibleRootCommandCount ?? 0) + breakHandoffExposure.eligibleCommands
      profile.breakHandoffEligibleRootDecisionCount =
        (profile.breakHandoffEligibleRootDecisionCount ?? 0) + Number(breakHandoffExposure.eligibleRootDecision)
      profile.breakHandoffSelectedCount =
        (profile.breakHandoffSelectedCount ?? 0) + Number(breakHandoffExposure.selected)
    }
    const rootCandidateScoreExposure = decision.reason.rootCandidateScoreExposure
    if (rootCandidateScoreExposure) {
      const rootCandidateScore = profile.rootCandidateScore ?? createRootCandidateScoreProfile()
      rootCandidateScore.decisionCount += 1
      rootCandidateScore.candidateCount += rootCandidateScoreExposure.candidateCount
      if (rootCandidateScoreExposure.relativeScoreMargin !== undefined) {
        rootCandidateScore.relativeScoreMarginCount += 1
        rootCandidateScore.relativeScoreMarginTotal += rootCandidateScoreExposure.relativeScoreMargin
      }
      addRootCandidateScore(rootCandidateScore.selected, rootCandidateScoreExposure.selected)
      if (rootCandidateScoreExposure.runnerUp) {
        addRootCandidateScore(rootCandidateScore.runnerUp, rootCandidateScoreExposure.runnerUp)
      }
      profile.rootCandidateScore = rootCandidateScore
    }
    const ordinaryRootScoreExposure = decision.reason.ordinaryRootScoreExposure
    if (ordinaryRootScoreExposure) {
      const ordinaryRootScore = profile.ordinaryRootScore ?? createOrdinaryRootScoreProfile()
      ordinaryRootScore.decisionCount += 1
      ordinaryRootScore.evaluatedRootCommandCount +=
        ordinaryRootScoreExposure.evaluatedRootCommandCount
      if (ordinaryRootScoreExposure.rootCommandEnumerationComplete) {
        ordinaryRootScore.completeRootEnumerationCount += 1
      } else {
        ordinaryRootScore.incompleteRootEnumerationCount += 1
      }
      const topCommand = ordinaryRootScoreExposure.topCommands[0]
      const selectedTopCommand = ordinaryRootScoreExposure.topCommands.find((candidate) => candidate.selected)
      const selectedCommand = selectedTopCommand ?? ordinaryRootScoreExposure.selectedCommand
      if (selectedTopCommand || ordinaryRootScoreExposure.selectedCommand) {
        ordinaryRootScore.selectedCommandCount += 1
        if (selectedTopCommand) {
          ordinaryRootScore.selectedCommandInTop8Count += 1
          addOrdinaryRootScore(ordinaryRootScore.selectedInTop8, selectedTopCommand)
          const selectedRank = ordinaryRootScoreExposure.selectedRank ??
            ordinaryRootScoreExposure.topCommands.indexOf(selectedTopCommand) + 1
          const rankKey = String(selectedRank)
          ordinaryRootScore.selectedRankCounts[rankKey] =
            (ordinaryRootScore.selectedRankCounts[rankKey] ?? 0) + 1
        } else {
          ordinaryRootScore.selectedCommandOutsideTop8Count += 1
        }
      }
      if (ordinaryRootScoreExposure.selectedVsTopScoreMargin !== undefined) {
        ordinaryRootScore.selectedVsTopScoreMarginCount += 1
        ordinaryRootScore.selectedVsTopScoreMarginTotal +=
          ordinaryRootScoreExposure.selectedVsTopScoreMargin
      } else if (topCommand && selectedCommand) {
        ordinaryRootScore.selectedVsTopScoreMarginCount += 1
        ordinaryRootScore.selectedVsTopScoreMarginTotal +=
          selectedCommand.relativeScore - topCommand.relativeScore
      }
      for (const candidate of ordinaryRootScoreExposure.topCommands) {
        addOrdinaryRootScore(ordinaryRootScore.topCommands, candidate)
      }
      if (ordinaryRootScoreExposure.selectedCommand) {
        addOrdinaryRootScore(
          ordinaryRootScore.selectedOutsideTop8,
          ordinaryRootScoreExposure.selectedCommand,
        )
      }
      profile.ordinaryRootScore = ordinaryRootScore
    }
  }
  const cardId = sourceCardIdFromDecision(state, nextState, playerId, decision)
  if (!cardId) return
  const cardActions = profile.byCardAction[cardId] ?? {}
  cardActions[action] = (cardActions[action] ?? 0) + 1
  profile.byCardAction[cardId] = cardActions
}

const summarizePlayerBehavior = (
  counters: PlayerBehaviorAccumulator,
  lowQualityReplacementCount: number,
): PlayerBehaviorMetrics => ({
  invalidActionCount: counters.invalidActionCount,
  deadlockCount: counters.deadlockCount,
  skillUsageCount: counters.skillUsageCount,
  r7TrapSkippedCount: counters.r7TrapSkippedCount,
  legalAttackSkippedCount: counters.legalAttackSkippedCount,
  lethalOpportunityCount: counters.lethalOpportunityCount,
  lethalConversionCount: counters.lethalConversionCount,
  directWinCount: counters.directWinCount,
  endgameForecastCount: counters.endgameForecastCount,
  refreshForecastCount: counters.refreshForecastCount,
  emptyBattleForecastCount: counters.emptyBattleForecastCount,
  lowQualityReplacementCount,
  lv4Search: aggregateLv4SearchTelemetry(counters.lv4SearchTelemetry),
  pendingStrategy: aggregatePendingStrategyTelemetry(counters.pendingStrategyTelemetry),
})

const detectReplacement = (
  prevState: GameState,
  nextState: GameState,
  playerId: PlayerId,
  turn: number,
): ReplacementEvent | null => {
  if (nextState.players[playerId].battleArea.length <= prevState.players[playerId].battleArea.length) {
    return null
  }

  const prevIds = new Set(
    prevState.players[playerId].battleArea.map((c) => c.card.instanceId),
  )
  const newCookie = nextState.players[playerId].battleArea.find(
    (c) => !prevIds.has(c.card.instanceId),
  )
  if (!newCookie) return null

  const score = calculateReplacementBaseScore(newCookie.card)
  const candidateCount = nextState.players[playerId].hand.filter(
    (c) => c.type === 'cookie',
  ).length + 1

  return {
    turn,
    player: playerId,
    cardId: newCookie.card.instanceId,
    cardName: newCookie.card.name,
    level: getCookieEffectiveLevel(newCookie),
    hp: newCookie.card.hp,
    score,
    candidateCount,
    rank: 1,
  }
}

interface AttackStartInfo {
  attackerPlayerId: PlayerId
  defenderPlayerId: PlayerId
  attackerInstanceId: string
  attackerName: string
  attackerLevel: number
  declaredTargetInstanceId: string
  targetHpBefore: number
  breakAreaBefore: number
}

const buildAttackStartInfo = (
  prevState: GameState,
  battle: PendingBattle,
): AttackStartInfo => {
  const attackerCookie = prevState.players[battle.attackerPlayerId].battleArea.find(
    (c) => c.card.instanceId === battle.attackerInstanceId,
  )
  const targetCookie = prevState.players[battle.defenderPlayerId].battleArea.find(
    (c) => c.card.instanceId === battle.targetInstanceId,
  )

  return {
    attackerPlayerId: battle.attackerPlayerId,
    defenderPlayerId: battle.defenderPlayerId,
    attackerInstanceId: battle.attackerInstanceId,
    attackerName: attackerCookie?.card.name ?? 'unknown',
    attackerLevel: attackerCookie ? getCookieEffectiveLevel(attackerCookie) : 0,
    declaredTargetInstanceId: battle.targetInstanceId,
    targetHpBefore: targetCookie?.hpCards.length ?? 0,
    breakAreaBefore: prevState.players[battle.defenderPlayerId].breakArea.length,
  }
}

const finalizeAttackEvent = (
  prevState: GameState,
  nextState: GameState,
  startInfo: AttackStartInfo,
  pendingBattle: PendingBattle,
): AttackEvent => {
  const defenderId = startInfo.defenderPlayerId

  const finalTargetCookie = nextState.players[defenderId].battleArea.find(
    (c) => c.card.instanceId === pendingBattle.targetInstanceId,
  )
  const targetHpAfter = finalTargetCookie?.hpCards.length ?? null
  const breakAreaAfter = nextState.players[defenderId].breakArea.length
  const breakAreaDelta = breakAreaAfter - startInfo.breakAreaBefore

  const rawDamage = targetHpAfter !== null
    ? Math.max(0, startInfo.targetHpBefore - targetHpAfter)
    : startInfo.targetHpBefore

  const targetCookieBefore = prevState.players[defenderId].battleArea.find(
    (c) => c.card.instanceId === startInfo.declaredTargetInstanceId,
  )
  const isKill = targetHpAfter === null ||
    (targetCookieBefore !== undefined && targetHpAfter <= 0)
  const isOverkill = isKill && rawDamage > startInfo.targetHpBefore
  const overkillAmount = isOverkill ? rawDamage - startInfo.targetHpBefore : 0

  const wasRedirected = startInfo.declaredTargetInstanceId !== pendingBattle.targetInstanceId

  return {
    turn: prevState.turnNumber,
    attackerPlayerId: startInfo.attackerPlayerId,
    defenderPlayerId: defenderId,
    attackerId: startInfo.attackerInstanceId,
    attackerName: startInfo.attackerName,
    declaredTargetId: startInfo.declaredTargetInstanceId,
    finalTargetId: pendingBattle.targetInstanceId,
    targetName: targetCookieBefore?.card.name ?? finalTargetCookie?.card.name ?? 'unknown',
    targetLevel: targetCookieBefore
      ? getCookieEffectiveLevel(targetCookieBefore)
      : finalTargetCookie
        ? getCookieEffectiveLevel(finalTargetCookie)
        : 0,
    damage: rawDamage,
    targetHpBefore: startInfo.targetHpBefore,
    targetHpAfter,
    isKill,
    isOverkill,
    overkillAmount,
    wasRedirected,
    breakAreaBefore: startInfo.breakAreaBefore,
    breakAreaAfter,
    breakAreaDelta,
  }
}

const computeEndInfo = (
  state: GameState,
  turnCapReached: boolean,
): EndInfo => ({
  winner: state.result?.winnerId ?? null,
  loser: state.result?.loserId ?? null,
  reason: state.result?.reason ?? null,
  playerOneBreakLevel: countBreakLevel(state, 'player-one'),
  playerTwoBreakLevel: countBreakLevel(state, 'player-two'),
  turnCapReached,
})

const computeBehaviorMetrics = (
  replacementEvents: ReplacementEvent[],
  attackEvents: AttackEvent[],
  metrics: AiMatchMetrics,
  turnProgression: TurnProgression,
  invalidActionCount: number,
  deadlockCount: number,
  r7TrapSkipCount: number,
  lethalOpportunityCount: number,
  lethalConversionCount: number,
  directWinCount: number,
  r10PenaltyAppliedCount: number,
  r10BreakRaceRiskCount: number,
  r10ExposureRiskCount: number,
  r6cReplacementCount: number,
  r6cLowQualityCount: number,
  r6cForcedCount: number,
  r6cBreakWorsenedCount: number,
  legalAttackSkippedCount: number,
  lv4SearchTelemetry: readonly Lv4SearchTelemetry[],
  pendingStrategyTelemetry: readonly PendingStrategyTelemetry[],
  strategyMemories: Partial<Record<PlayerId, AiStrategyMemory>>,
  endgameForecastCount: number,
  refreshForecastCount: number,
  emptyBattleForecastCount: number,
  playerBehavior: Record<PlayerId, PlayerBehaviorAccumulator>,
): BehaviorMetrics => {
  const lowQualityCount = replacementEvents.filter((e) => e.level <= 1 && e.hp <= 1).length

  const p1Events = replacementEvents.filter((e) => e.player === 'player-one')
  const p2Events = replacementEvents.filter((e) => e.player === 'player-two')
  const p1LowQuality = p1Events.filter((e) => e.level <= 1 && e.hp <= 1).length
  const p2LowQuality = p2Events.filter((e) => e.level <= 1 && e.hp <= 1).length

  const avgScore = replacementEvents.length > 0
    ? replacementEvents.reduce((sum, e) => sum + e.score, 0) / replacementEvents.length
    : 0
  const avgRank = replacementEvents.length > 0
    ? replacementEvents.reduce((sum, e) => sum + e.rank, 0) / replacementEvents.length
    : 0
  const p1AvgScore = p1Events.length > 0
    ? p1Events.reduce((sum, e) => sum + e.score, 0) / p1Events.length
    : 0
  const p2AvgScore = p2Events.length > 0
    ? p2Events.reduce((sum, e) => sum + e.score, 0) / p2Events.length
    : 0

  const killEvents = attackEvents.filter((e) => e.isKill)
  const overkillEvents = attackEvents.filter((e) => e.isOverkill)
  const killRate = attackEvents.length > 0 ? killEvents.length / attackEvents.length : 0
  const overkillRatio = attackEvents.length > 0 ? overkillEvents.length / attackEvents.length : 0
  const avgOverkill = overkillEvents.length > 0
    ? overkillEvents.reduce((sum, e) => sum + e.overkillAmount, 0) / overkillEvents.length
    : 0
  const comboTelemetry = Object.values(strategyMemories).reduce(
    (total, memory) => ({
      started: total.started + (memory?.comboTelemetry.started ?? 0),
      completed: total.completed + (memory?.comboTelemetry.completed ?? 0),
      abandoned: total.abandoned + (memory?.comboTelemetry.abandoned ?? 0),
    }),
    { started: 0, completed: 0, abandoned: 0 },
  )

  return {
    lowQualityReplacementCount: lowQualityCount,
    playerOneLowQualityReplacements: p1LowQuality,
    playerTwoLowQualityReplacements: p2LowQuality,
    replacementAvgScore: avgScore,
    replacementAvgRank: avgRank,
    playerOneReplacementAvgScore: p1AvgScore,
    playerTwoReplacementAvgScore: p2AvgScore,
    playerOneTotalReplacements: p1Events.length,
    playerTwoTotalReplacements: p2Events.length,
    attackKillRate: killRate,
    overkillRatio,
    avgOverkillAmount: avgOverkill,
    skillUsageCount: metrics.skillActivations,
    invalidActionCount,
    deadlockCount,
    noDamageTurns: turnProgression.noDamageTurns,
    noBoardChangeTurns: turnProgression.noBoardChangeTurns,
    consecutiveNoProgressMax: turnProgression.consecutiveNoProgressMax,
    r7TrapSkippedCount: r7TrapSkipCount,
    lethalOpportunityCount,
    lethalConversionCount,
    directWinCount,
    r10PenaltyAppliedCount,
    r10BreakRaceRiskCount,
    r10ExposureRiskCount,
    r6cReplacementCount,
    r6cLowQualityCount,
    r6cForcedCount,
    r6cBreakWorsenedCount,
    legalAttackSkippedCount,
    comboIntentsStarted: comboTelemetry.started,
    comboIntentsCompleted: comboTelemetry.completed,
    comboIntentsAbandoned: comboTelemetry.abandoned,
    endgameForecastCount,
    refreshForecastCount,
    emptyBattleForecastCount,
    lv4Search: aggregateLv4SearchTelemetry(lv4SearchTelemetry),
    pendingStrategy: aggregatePendingStrategyTelemetry(pendingStrategyTelemetry),
    byPlayer: {
      'player-one': summarizePlayerBehavior(playerBehavior['player-one'], p1LowQuality),
      'player-two': summarizePlayerBehavior(playerBehavior['player-two'], p2LowQuality),
    },
  }
}

export const simulateAiMatchDetailed = (
  initialState: GameState,
  maxActions = 500,
  options: SimulateAiMatchOptions = {},
): AiDetailedResult => {
  let state = initialState
  const logs: string[] = []
  const metrics: AiMatchMetrics = {
    skillActivations: 0,
    refreshes: 0,
    replacements: 0,
  }
  let error: string | null = null
  let failureContext: AiFailureContext | undefined
  let lastDecisionContext: AiFailureContext | undefined
  const replacementEvents: ReplacementEvent[] = []
  const attackEvents: AttackEvent[] = []

  let prevTurnNumber = state.turnNumber
  let prevPlayerOneBattleHp = countBattleAreaHp(state, 'player-one')
  let prevPlayerTwoBattleHp = countBattleAreaHp(state, 'player-two')
  let noDamageTurns = 0
  let noBoardChangeTurns = 0
  let consecutiveNoProgress = 0
  let consecutiveNoProgressMax = 0
  let turnCapReached = false
  let r7TrapSkipCount = 0
  let directWinCount = 0
  let r6cReplacementCount = 0
  let r6cLowQualityCount = 0
  let r6cForcedCount = 0
  let r6cBreakWorsenedCount = 0
  let invalidActionCount = 0
  let deadlockCount = 0
  let legalAttackSkippedCount = 0
  let lethalOpportunityCount = 0
  let lethalConversionCount = 0
  const pendingPublicLethalOpportunities: PendingPublicLethalOpportunity[] = []
  let endgameForecastCount = 0
  let refreshForecastCount = 0
  let emptyBattleForecastCount = 0
  const lv4SearchTelemetry: Lv4SearchTelemetry[] = []
  const pendingStrategyTelemetry: PendingStrategyTelemetry[] = []
  const legalAttackSkipDiagnosticsByPlayer: Record<PlayerId, PublicLegalAttackSkipDiagnostic[]> = {
    'player-one': [],
    'player-two': [],
  }
  const playerBehavior: Record<PlayerId, PlayerBehaviorAccumulator> = {
    'player-one': createPlayerBehaviorAccumulator(),
    'player-two': createPlayerBehaviorAccumulator(),
  }
  const ppoTransitionsByPlayer: Record<PlayerId, MaskedPpoTransition[]> = {
    'player-one': [],
    'player-two': [],
  }
  const ppoLastDecisionPotential: Record<PlayerId, number | null> = {
    'player-one': null,
    'player-two': null,
  }
  const advancedSearchTracesByPlayer: Record<PlayerId, BraverseSearchTrace[]> = {
    'player-one': [],
    'player-two': [],
  }
  const strategyMemories: Partial<Record<PlayerId, AiStrategyMemory>> = {}
  const mccfrRegretStores: Partial<Record<PlayerId, MccfrRegretStore<PlayerId>>> = {}
  const decisionProfileByPlayer: Record<PlayerId, AiDecisionProfile> = {
    'player-one': createDecisionProfile(),
    'player-two': createDecisionProfile(),
  }

  resetR10Counters()

  let prevPendingBattle: PendingBattle | null = state.pendingBattle ?? null
  let currentAttackStart: AttackStartInfo | null = null

  for (let actionCount = 0; actionCount < maxActions; actionCount += 1) {
    if (state.status === 'finished') {
      break
    }

    const prevState = state
    const controller = getActingPlayerId(state)
    const legalCommands = getLegalTurnCommands(state, controller)
    const legalAttacks = legalCommands.filter((command) => command.kind === 'attack')
    const publicLethals = publicLethalAttackCommands(state, controller)
    const playerExperienceProfile = options.experienceProfileByPlayer?.[controller]
    const experienceProfile = playerExperienceProfile === undefined
      ? options.experienceProfile
      : playerExperienceProfile
    const advancedSearch = options.advancedSearchByPlayer?.[controller]
    const mccfrRegretStore = advancedSearch?.algorithm === 'mccfr' &&
      advancedSearch.mccfrMemory === 'match'
      ? (mccfrRegretStores[controller] ??= createMccfrRegretStore<PlayerId>())
      : undefined
    const decision = takeAiStep(state, controller, {
      level: options.levels?.[controller] ?? 2,
      seed: options.seed,
      memory: strategyMemories[controller],
      experienceProfile,
      searchNow: options.searchNow,
      ppoModel: options.ppoModelByPlayer?.[controller],
      valueModel: options.valueModelByPlayer?.[controller],
      valueModels: options.valueModelsByPlayer?.[controller],
      ppoPreserveOpeningSupport: options.ppoPreserveOpeningSupport,
      recordPpoTrace: options.recordPpoTrace,
      advancedSearch,
      mccfrRegretStore,
      attackTempoPenalty: options.attackTempoPenaltyByPlayer?.[controller],
      nextTurnBreakThreat: options.nextTurnBreakThreatByPlayer?.[controller],
    })
    const decisionContext: AiFailureContext = {
      playerId: controller,
      turnNumber: state.turnNumber,
      phase: state.phase,
      action: decision.action,
    }
    if (decision.reason?.advancedSearchTrace) {
      advancedSearchTracesByPlayer[controller].push(decision.reason.advancedSearchTrace)
    }
    if (decision.reason?.ppoTrace) {
      const transitions = ppoTransitionsByPlayer[controller]
      const currentPotential = evaluateBraversePpoPotential(createPlayerView(prevState, controller))
      const previousTransitionIndex = transitions.length - 1
      const previousPotential = ppoLastDecisionPotential[controller]
      if (previousTransitionIndex >= 0 && previousPotential !== null) {
        const previousTransition = transitions[previousTransitionIndex]!
        transitions[previousTransitionIndex] = {
          ...previousTransition,
          reward: previousTransition.reward + braversePpoShapingReward(previousPotential, currentPotential),
        }
      }
      ppoLastDecisionPotential[controller] = currentPotential
      transitions.push({
        ...decision.reason.ppoTrace,
        reward: 0,
      })
    }
    recordDecisionProfile(
      decisionProfileByPlayer,
      prevState,
      decision.state,
      controller,
      decision,
    )
    if (decision.reason?.strategyMemory) {
      strategyMemories[controller] = decision.reason.strategyMemory
    }
    if (decision.reason?.lv4Search) {
      lv4SearchTelemetry.push(decision.reason.lv4Search)
      playerBehavior[controller].lv4SearchTelemetry.push(decision.reason.lv4Search)
    }
    if (decision.reason?.pendingStrategy) {
      pendingStrategyTelemetry.push(decision.reason.pendingStrategy)
      playerBehavior[controller].pendingStrategyTelemetry.push(decision.reason.pendingStrategy)
    }
    if ((decision.reason?.opponentEndgame?.score ?? 0) > 0) {
      endgameForecastCount += 1
      playerBehavior[controller].endgameForecastCount += 1
      refreshForecastCount += Number(
        (decision.reason?.opponentEndgame?.refreshProbability ?? 0) > 0,
      )
      playerBehavior[controller].refreshForecastCount += Number(
        (decision.reason?.opponentEndgame?.refreshProbability ?? 0) > 0,
      )
      emptyBattleForecastCount += Number(
        (decision.reason?.opponentEndgame?.noReplacementProbability ?? 0) > 0,
      )
      playerBehavior[controller].emptyBattleForecastCount += Number(
        (decision.reason?.opponentEndgame?.noReplacementProbability ?? 0) > 0,
      )
    }
    if (legalAttacks.length > 0 && decision.action === 'advance-phase') {
      legalAttackSkippedCount += 1
      playerBehavior[controller].legalAttackSkippedCount += 1
      if (options.recordPublicDecisionDiagnostics) {
        const reason = decision.reason
        const advancedSearch = reason?.advancedSearchTrace
        const standardSearch = reason?.lv4Search
        const selectionPath = advancedSearch
          ? 'advanced-search'
          : standardSearch?.fallbackUsed
            ? 'standard-fallback'
            : standardSearch
              ? 'standard-search'
              : 'baseline'
        legalAttackSkipDiagnosticsByPlayer[controller].push({
          playerId: controller,
          turnNumber: state.turnNumber,
          phase: state.phase,
          decisionLevel: reason?.level ?? options.levels?.[controller] ?? 2,
          legalAttackCount: legalAttacks.length,
          publicLethalCount: publicLethals.length,
          maxPublicDamage: Math.max(
            0,
            ...legalAttacks.map((command) =>
              getAttackDamageAgainst(state, command.attackerInstanceId, command.targetInstanceId),
            ),
          ),
          selectionPath,
          reasonContributions: (reason?.actionScore?.contributions ?? [])
            .filter((contribution) => PUBLIC_SKIP_REASON_IDS.has(contribution.id))
            .map(({ id, amount }) => ({ id, amount })),
          ...(advancedSearch ? {
            advancedSearch: {
              algorithm: advancedSearch.algorithm,
              selected: advancedSearch.selected,
              reason: advancedSearch.reason,
              completedIterations: advancedSearch.completedIterations,
              stoppedByTimeBudget: advancedSearch.stoppedByTimeBudget,
            },
          } : {}),
          ...(standardSearch ? {
            standardSearch: {
              stopReason: standardSearch.stopReason,
              fallbackUsed: standardSearch.fallbackUsed,
              nodesGenerated: standardSearch.nodesGenerated,
              elapsedMs: standardSearch.elapsedMs,
            },
          } : {}),
        })
      }
    }
    const declaredLethalTargetId =
      decision.action === 'attack'
        ? decision.state.pendingBattle?.targetInstanceId
        : undefined
    if (declaredLethalTargetId) {
      for (let index = pendingPublicLethalOpportunities.length - 1; index >= 0; index -= 1) {
        const opportunity = pendingPublicLethalOpportunities[index]
        if (
          opportunity.playerId === controller &&
          opportunity.turnNumber === state.turnNumber &&
          opportunity.targetInstanceIds.includes(declaredLethalTargetId)
        ) {
          lethalConversionCount += 1
          playerBehavior[opportunity.playerId].lethalConversionCount += 1
          pendingPublicLethalOpportunities.splice(index, 1)
        }
      }
    }
    if (publicLethals.length > 0) {
      lethalOpportunityCount += 1
      playerBehavior[controller].lethalOpportunityCount += 1
      const targetInstanceIds = [
        ...new Set(publicLethals.map((command) => command.targetInstanceId)),
      ]
      if (declaredLethalTargetId && targetInstanceIds.includes(declaredLethalTargetId)) {
        lethalConversionCount += 1
        playerBehavior[controller].lethalConversionCount += 1
      } else {
        pendingPublicLethalOpportunities.push({
          playerId: controller,
          turnNumber: state.turnNumber,
          targetInstanceIds,
        })
      }
    }
    for (let index = pendingPublicLethalOpportunities.length - 1; index >= 0; index -= 1) {
      const opportunity = pendingPublicLethalOpportunities[index]
      if (decision.state.turnNumber !== opportunity.turnNumber) {
        pendingPublicLethalOpportunities.splice(index, 1)
      }
    }
    logs.push(
      `#${actionCount + 1} T${state.turnNumber} ${decision.description}`,
    )

    if (decision.action === 'activate-skill') {
      metrics.skillActivations += 1
      playerBehavior[controller].skillUsageCount += 1
    } else if (decision.action === 'refresh') {
      metrics.refreshes += 1
    } else     if (decision.action === 'replace-cookie') {
      metrics.replacements += 1
      const event = detectReplacement(prevState, decision.state, controller, prevState.turnNumber)
      if (event) replacementEvents.push(event)

      // R6c audit: track replacement risk for player-one
      if (controller === 'player-one') {
        r6cReplacementCount++
        if (event && event.level <= 1 && event.hp <= 1) {
          r6cLowQualityCount++
          if (event.candidateCount <= 2) {
            r6cForcedCount++
          }
        }
        // Check if break area worsened after replacement
        const preBreak = prevState.players['player-one'].breakArea.reduce(
          (s, c) => s + c.level, 0,
        )
        const postBreak = decision.state.players['player-one'].breakArea.reduce(
          (s, c) => s + c.level, 0,
        )
        if (postBreak > preBreak) {
          r6cBreakWorsenedCount++
        }
      }
    }

    if (decision.r7TrapSkip) {
      r7TrapSkipCount++
      playerBehavior[controller].r7TrapSkippedCount += 1
    }

    // Direct win tracking
    if (decision.state.status === 'finished' && decision.state.result?.winnerId === 'player-one') {
      directWinCount++
    }
    if (decision.state.status === 'finished' && decision.state.result?.winnerId === controller) {
      playerBehavior[controller].directWinCount += 1
    }

    if (decision.action === 'attack' && decision.state.pendingBattle) {
      currentAttackStart = buildAttackStartInfo(prevState, decision.state.pendingBattle)
    }

    const nextPendingBattle = decision.state.pendingBattle ?? null
    if (prevPendingBattle && !nextPendingBattle && currentAttackStart) {
      const event = finalizeAttackEvent(prevState, decision.state, currentAttackStart, prevPendingBattle)
      attackEvents.push(event)
      currentAttackStart = null
    }
    prevPendingBattle = nextPendingBattle

    const turnChanged = decision.state.turnNumber !== prevTurnNumber
    if (turnChanged) {
      const currentP1Hp = countBattleAreaHp(state, 'player-one')
      const currentP2Hp = countBattleAreaHp(state, 'player-two')
      if (currentP1Hp === prevPlayerOneBattleHp && currentP2Hp === prevPlayerTwoBattleHp) {
        noDamageTurns += 1
      }
      if (state.players['player-one'].battleArea.length === decision.state.players['player-one'].battleArea.length &&
          state.players['player-two'].battleArea.length === decision.state.players['player-two'].battleArea.length) {
        noBoardChangeTurns += 1
        consecutiveNoProgress += 1
        consecutiveNoProgressMax = Math.max(consecutiveNoProgressMax, consecutiveNoProgress)
      } else {
        consecutiveNoProgress = 0
      }
      prevTurnNumber = decision.state.turnNumber
      prevPlayerOneBattleHp = countBattleAreaHp(decision.state, 'player-one')
      prevPlayerTwoBattleHp = countBattleAreaHp(decision.state, 'player-two')
    }

    if (decision.action === 'error') {
      invalidActionCount += 1
      playerBehavior[controller].invalidActionCount += 1
      failureContext = decisionContext
      error =
        decision.error ??
        `AI 未推進狀態：${decision.description}`
      break
    }
    if (decision.state === state) {
      deadlockCount += 1
      playerBehavior[controller].deadlockCount += 1
      failureContext = decisionContext
      error = `AI 未推進狀態：${decision.description}`
      break
    }
    lastDecisionContext = decisionContext
    state = decision.state
  }

  if (state.status !== 'finished' && !error) {
    turnCapReached = true
    failureContext = lastDecisionContext ?? {
      playerId: getActingPlayerId(state),
      turnNumber: state.turnNumber,
      phase: state.phase,
      action: 'unknown',
    }
    error = `超過最大行動數 ${maxActions}。`
  }

  const totalTurns = state.turnNumber - initialState.turnNumber
  const turnProgression: TurnProgression = {
    totalTurns,
    noDamageTurns,
    noBoardChangeTurns,
    consecutiveNoProgressMax,
    turnCapReached,
  }

  const endInfo = computeEndInfo(state, turnCapReached)
  if (state.status === 'finished') {
    for (const playerId of ['player-one', 'player-two'] as const) {
      const transitions = ppoTransitionsByPlayer[playerId]
      const last = transitions.at(-1)
      if (last) {
        const winnerId = state.result?.winnerId
        const outcomeReward = winnerId === undefined ? 0 : winnerId === playerId ? 1 : -1
        const lastPotential = ppoLastDecisionPotential[playerId] ?? 0
        transitions[transitions.length - 1] = {
          ...last,
          reward: last.reward + braversePpoShapingReward(lastPotential, 0) + outcomeReward,
          done: true,
        }
      }
    }
  }
  const behavior = computeBehaviorMetrics(
    replacementEvents,
    attackEvents,
    metrics,
    turnProgression,
    invalidActionCount,
    deadlockCount,
    r7TrapSkipCount,
    lethalOpportunityCount,
    lethalConversionCount,
    directWinCount,
    getR10Counters().penaltyApplied,
    getR10Counters().breakRaceRisk,
    getR10Counters().exposureRisk,
    r6cReplacementCount,
    r6cLowQualityCount,
    r6cForcedCount,
    r6cBreakWorsenedCount,
    legalAttackSkippedCount,
    lv4SearchTelemetry,
    pendingStrategyTelemetry,
    strategyMemories,
    endgameForecastCount,
    refreshForecastCount,
    emptyBattleForecastCount,
    playerBehavior,
  )

  return {
    state,
    actions: state.status === 'finished' ? logs.length : logs.length,
    logs: logs.slice(-20),
    metrics,
    stuck: !!error && state.status !== 'finished',
    error,
    replacementEvents,
    attackEvents,
    turnProgression,
    endInfo,
    behavior,
    lv4SearchTelemetry,
    lv4SearchTelemetryByPlayer: {
      'player-one': playerBehavior['player-one'].lv4SearchTelemetry,
      'player-two': playerBehavior['player-two'].lv4SearchTelemetry,
    },
    pendingStrategyTelemetry,
    pendingStrategyTelemetryByPlayer: {
      'player-one': playerBehavior['player-one'].pendingStrategyTelemetry,
      'player-two': playerBehavior['player-two'].pendingStrategyTelemetry,
    },
    decisionProfileByPlayer,
    ppoTransitionsByPlayer,
    advancedSearchTracesByPlayer,
    ...(options.recordPublicDecisionDiagnostics ? { legalAttackSkipDiagnosticsByPlayer } : {}),
    ...(failureContext ? { failureContext } : {}),
  }
}
