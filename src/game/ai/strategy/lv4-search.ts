import type { PlayerActionCommand } from '../../commands'
import type { PlayerView } from '../../player-view'
import type { GameState, PlayerId } from '../../types'
import {
  applyAttackTempoPenalty,
  type ActionIdentity,
  type ActionScoreBreakdown,
} from './action-score'
import type { OpponentResponseEstimate } from './opponent-response'
import type { DefensiveReserveAssessment } from './defensive-reserve'
import type { EndgameSurvivalAssessment } from './endgame-survival'
import type { TournamentExperienceAdjustment } from './tournament-experience'
import {
  actionIdentityFromCommand,
  capabilityTimingFromCommand,
  createLv3ContextForView,
  scoreLv3ActionCandidate,
} from './lv3-strategy'
import type { KnowledgeState } from './knowledge-state'
import { isLowOutputCardActionEligible } from './low-output-card-action'
import {
  assessResourceReservation,
  deriveResourceReservation,
  type ResourceReservationAssessment,
} from './resource-reservation'
import {
  createLv4SearchTelemetry,
  type Lv4PlanTelemetry,
  type Lv4SearchTelemetry,
} from './search-telemetry'
import {
  deriveTacticalPlan,
  findVisibleSelfCard,
  isPotentialSetupCandidateEligible,
  type ActionablePayoffSource,
  type TacticalPlan,
} from './tactical-plans'

export interface Lv4SearchOptions {
  beamWidth: number
  maxDepth: number
  maxNodes: number
  timeBudgetMs: number
  /** 測試可注入時鐘；正式執行使用 Date.now。 */
  now?: () => number
  /** 多個 root candidate 共用同一預算時使用。 */
  deadlineMs?: number
}

export const DEFAULT_LV4_SEARCH_OPTIONS: Readonly<Lv4SearchOptions> = {
  beamWidth: 5,
  maxDepth: 5,
  maxNodes: 240,
  timeBudgetMs: 150,
}

/** Lv.5 維持同一個隱藏資訊安全搜尋器，只擴大選擇性 command 預算。 */
export const DEFAULT_LV5_SEARCH_OPTIONS: Readonly<Lv4SearchOptions> = {
  beamWidth: 6,
  maxDepth: 6,
  maxNodes: 360,
  timeBudgetMs: 180,
}

export interface Lv4SearchHooks {
  /** Public root policy, applied only after equal primary scores. */
  compareEqualRootCommands?: (
    left: PlayerActionCommand | null,
    right: PlayerActionCommand | null,
  ) => number
  /** Root policy opt-in; never inferred from a later simulated phase. */
  opponentMillControl?: boolean
  /** 規則層確認可用、但核心 command 列舉未包含的公開能力。 */
  getAdditionalActionablePayoffs?: (state: GameState, playerId: PlayerId) => readonly ActionablePayoffSource[]
  getLegalCommands: (
    state: GameState,
    playerId: PlayerId,
  ) => readonly PlayerActionCommand[]
  applyCommand: (
    state: GameState,
    command: PlayerActionCommand,
  ) => GameState
  createPlayerView: (state: GameState, playerId: PlayerId) => PlayerView
  /** 僅以 PlayerView 給出公開盤面值。 */
  scorePublicView: (view: PlayerView) => number
  /** 保留 R8～R11／既有風險修正；不得讀取隱藏卡面。 */
  legacyStepBonus: (
    beforeState: GameState,
    afterState: GameState,
    playerId: PlayerId,
    command: PlayerActionCommand,
  ) => number
  /**
   * 已合法 attack command 的公開宣告傷害。由規則層提供，避免 action
   * score 遺漏公開攻防修正，並保持搜尋器不直接依賴規則引擎實作。
   */
  getPublicAttackDamage?: (
    state: GameState,
    command: PlayerActionCommand,
  ) => number | undefined
  /** Bounded public estimate of one optional attack Then after normal damage. */
  conditionalAttackAftereffectValue?: (
    beforeState: GameState,
    declaredState: GameState,
    command: PlayerActionCommand,
  ) => number | undefined
  /** Optional public-only snapshot after a mandatory EXTRA payment; the real
   * search state remains pending and is never advanced through this preview. */
  previewMandatoryExtraView?: (
    beforeState: GameState,
    afterState: GameState,
    playerId: PlayerId,
    command: PlayerActionCommand,
  ) => PlayerView | null
  /** Conditional public normal-damage allocation; never settles response effects. */
  attackAllocation?: (
    state: GameState,
    playerId: PlayerId,
    command: PlayerActionCommand,
  ) => ActionScoreBreakdown['contributions'][number] | null
  /** Lv.5 可在根節點延續上一個公開策略意圖；Lv.4 不提供此 hook。 */
  persistentIntentBonus?: (
    plan: TacticalPlan,
    identity: ActionIdentity,
    depth: number,
  ) => number
  /** Lv.5 上一步已確認的同回合 Combo；只能來自合法 PlayerView 記憶。 */
  preferredComboPlanId?: string
  /** Lv.5 的單張部署節奏修正；Lv.4 對照組不提供此 hook。 */
  deploymentTempoBonus?: (
    beforeState: GameState,
    afterState: GameState,
    playerId: PlayerId,
    command: PlayerActionCommand,
    tacticalPlan: TacticalPlan,
  ) => number
  /** Optional benchmark-only override for Lv.5's existing attack-tempo signal. */
  attackTempoPenalty?: number
  /** Lv.5 的公開回應 Min 節點；Lv.4 對照組不提供此 hook。 */
  opponentResponseMinimax?: (
    view: PlayerView,
    identity: ActionIdentity,
  ) => OpponentResponseEstimate
  /** Lv.5 的活躍支援保留評估；Lv.4 對照組不提供此 hook。 */
  defensiveReserveAssessment?: (
    beforeView: PlayerView,
    afterView: PlayerView,
    command: PlayerActionCommand,
    beforeState: GameState,
  ) => DefensiveReserveAssessment
  /** Lv.5 的 Break 6–9 公開終局生存評估；Lv.4 對照組不提供此 hook。 */
  endgameSurvivalAssessment?: (
    beforeView: PlayerView,
    afterView: PlayerView,
    actionKind: string,
  ) => EndgameSurvivalAssessment
  /** Lv.5 only: bounded prior learned from public BS9 tournament decisions. */
  tournamentExperienceBonus?: (
    view: PlayerView,
    identity: ActionIdentity,
  ) => TournamentExperienceAdjustment
  /**
   * 只有 Lv.5 使用「收益卡真實可動作」與同一 plan ID 的嚴格生命週期；
   * Lv.4 維持既有的單步通用評分基線，作為 challenger 的對照組。
   */
  strictComboActionability?: boolean
  /** Conditional public-resource forecast; never resolves the defender's response. */
  supportCostFollowup?: (
    beforeState: GameState,
    afterState: GameState,
    playerId: PlayerId,
    command: PlayerActionCommand,
  ) => ActionScoreBreakdown['contributions'][number] | null
  onPlayFollowup?: (
    afterState: GameState,
    playerId: PlayerId,
    command: PlayerActionCommand,
    beforeState: GameState,
  ) => ActionScoreBreakdown['contributions'][number] | null
  /** pending、換人、結束階段等不應在本回合搜尋繼續展開的狀態。 */
  isTerminal: (state: GameState, playerId: PlayerId) => boolean
}

export interface Lv4PlanProgress extends Lv4PlanTelemetry {
  sharedTags: readonly string[]
  activeComboPlanIds: readonly string[]
}

export interface Lv4SearchStep {
  command: PlayerActionCommand
  tacticalPlan: TacticalPlan
  actionScore: ActionScoreBreakdown
  actionScoreTotal: number
  unsupportedEffectCount: number
  unknownInformationPenalty: number
  strategicScore: number
  reservation: ResourceReservationAssessment
  relativeScore: number
  /** Score delta from the search hook's public-view evaluator for this step. */
  publicViewScoreDelta: number
  opponentResponse?: OpponentResponseEstimate
  defensiveReserve?: DefensiveReserveAssessment
  endgameSurvival?: EndgameSurvivalAssessment
  tournamentExperience?: TournamentExperienceAdjustment
}

export interface Lv4RootCommandScore {
  actionKind: string
  relativeScore: number
  /** Score delta from the search hook's public-view evaluator. */
  publicViewScoreDelta: number
  contributions: readonly Pick<ActionScoreBreakdown['contributions'][number], 'id' | 'amount'>[]
  selected: boolean
}

export interface Lv4RootCommandScoreDiagnostics {
  evaluatedRootCommandCount: number
  rootCommandEnumerationComplete: boolean
  topCommands: readonly Lv4RootCommandScore[]
  selectedCommandInTop8: boolean
  selectedRank?: number
  selectedVsTopScoreMargin?: number
  selectedCommand?: Lv4RootCommandScore
}

interface SearchNode {
  state: GameState
  view: PlayerView
  score: number
  depth: number
  firstCommand: PlayerActionCommand | null
  firstStep: Lv4SearchStep | null
  plan: Lv4PlanProgress
  pathTieBreakKey: string
  isTerminal: boolean
  canExpand: boolean
}

interface RootCommandScoreCandidate {
  command: PlayerActionCommand
  commandKey: string
  actionKind: string
  relativeScore: number
  publicViewScoreDelta: number
  contributions: readonly Pick<ActionScoreBreakdown['contributions'][number], 'id' | 'amount'>[]
}

export interface Lv4SearchResult {
  firstCommand: PlayerActionCommand | null
  firstStep: Lv4SearchStep | null
  relativeScore: number
  plan: Lv4PlanProgress
  telemetry: Lv4SearchTelemetry
  rootCommandScoreDiagnostics?: Lv4RootCommandScoreDiagnostics
}

const initialPlan = (): Lv4PlanProgress => ({
  setupSteps: 0,
  payoffSteps: 0,
  completedPayoffs: 0,
  abandonedCombos: 0,
  sharedTags: [],
  activeComboPlanIds: [],
})

const compareNodes = (left: SearchNode, right: SearchNode, hooks?: Lv4SearchHooks): number => {
  if (left.score !== right.score) return right.score - left.score
  const tie = hooks?.compareEqualRootCommands?.(left.firstCommand, right.firstCommand) ?? 0
  return tie || left.pathTieBreakKey.localeCompare(right.pathTieBreakKey)
}

const compareRootCommandScores = (
  left: RootCommandScoreCandidate,
  right: RootCommandScoreCandidate,
): number => {
  if (left.relativeScore !== right.relativeScore) return right.relativeScore - left.relativeScore
  return left.commandKey.localeCompare(right.commandKey)
}

const sourceCardId = (
  view: PlayerView,
  sourceInstanceId: string | undefined,
): string | undefined => {
  if (!sourceInstanceId) return undefined
  return [
    ...view.hand,
    ...(view.extraDeck ?? []),
    ...view.self.battleArea.map((cookie) => cookie.card),
    ...view.self.supportArea.map((support) => support.card),
    ...view.self.breakArea,
    ...view.self.discardPile,
    ...(view.self.stage ? [view.self.stage.card] : []),
  ].find((card) => card.instanceId === sourceInstanceId)?.id
}

/**
 * 策略不能因搜尋套用抽牌而得知原本未知的手牌身分。新增手牌一律停止
 * 後續 command 列舉；這是保守終端，不改變已套用行動本身的規則結果。
 */
const canSafelyExpand = (
  beforeView: PlayerView,
  afterView: PlayerView,
): boolean => {
  const knownBefore = new Set(beforeView.hand.map((card) => card.instanceId))
  return afterView.hand.every((card) => knownBefore.has(card.instanceId))
}

export const selectLv4StrategicContribution = (
  breakdown: ReturnType<typeof scoreLv3ActionCandidate>['breakdown'],
): number => {
  // `attack-tempo` 是「沒有其他公開理由時不要白白結束主要階段」的預設。
  // Lv.5 若已明確因唯一 Trap／Blocker 或可支付防守而給 advance 正向保留值，
  // 則該保留判斷比泛用節奏規則更具體；不能讓 -70 把它完全壓過。
  const hasDefensiveReserveOverride = breakdown.contributions.some(
    (contribution) =>
      contribution.id === 'defensive-reserve' && contribution.amount > 0,
  )
  return breakdown.contributions
  .filter((contribution) =>
    (contribution.id === 'attack-tempo' && !hasDefensiveReserveOverride) ||
    contribution.id === 'tactical-payoff' ||
    contribution.id === 'tactical-setup' ||
    contribution.id === 'deployment-tempo' ||
    contribution.id === 'opponent-response-minimax' ||
    contribution.id === 'defensive-reserve' ||
    contribution.id === 'endgame-survival' ||
    contribution.id === 'mill-refresh' ||
    contribution.id === 'pending-hand-disruption' ||
    contribution.id === 'support-cost-followup' ||
    contribution.id === 'support-reentry-followup' ||
    contribution.id === 'self-trash-replacement-followup' ||
    contribution.id === 'on-play-followup' ||
    contribution.id === 'attack-allocation' ||
    contribution.id === 'conditional-attack-aftereffect' ||
    contribution.id === 'strategy-profile' ||
    contribution.id === 'tournament-experience' ||
    contribution.id === 'intent-continuity' ||
    contribution.id === 'unsupported-effect' ||
    contribution.id === 'unknown-information',
  )
  .reduce((total, contribution) => total + contribution.amount, 0)
}

export const advanceLv4Plan = (
  previous: Lv4PlanProgress,
  tacticalPlan: TacticalPlan,
  actionKind?: string,
  options: {
    onlyTrackSameTurn?: boolean
    /** Lv.5 only: reward a confirmed setup whose legal payoff is already visible. */
    rewardConfirmedSetup?: boolean
  } = {},
): { plan: Lv4PlanProgress; completionBonus: number } => {
  if (
    tacticalPlan.kind === 'setup' &&
    tacticalPlan.status === 'confirmed' &&
    tacticalPlan.comboPlanId &&
    (!options.onlyTrackSameTurn || (tacticalPlan.validity ?? 'same-turn') === 'same-turn')
  ) {
    return {
      plan: {
        ...previous,
        setupSteps: previous.setupSteps + 1,
        sharedTags: tacticalPlan.sharedTags,
        activeComboPlanIds: [
          ...new Set([...previous.activeComboPlanIds, tacticalPlan.comboPlanId]),
        ],
      },
      // A confirmed same-turn setup is not itself a payoff, but it is a
      // concrete opportunity only when the rules layer has already exposed a
      // legal payoff source. Give Lv.5 a bounded opportunity bonus so a
      // generic setup can compete with an ordinary tempo action without
      // overriding a public lethal attack. Lv.4 keeps the historical zero.
      completionBonus: options.rewardConfirmedSetup
        ? Math.min(18, Math.max(6, tacticalPlan.relativeValue))
        : 0,
    }
  }
  if (
    tacticalPlan.kind === 'payoff' &&
    tacticalPlan.status === 'confirmed' &&
    tacticalPlan.comboPlanId &&
    (!options.onlyTrackSameTurn || (tacticalPlan.validity ?? 'same-turn') === 'same-turn')
  ) {
    const completesKnownSetup = previous.activeComboPlanIds.includes(
      tacticalPlan.comboPlanId,
    )
    return {
      plan: {
        ...previous,
        payoffSteps: previous.payoffSteps + 1,
        completedPayoffs: previous.completedPayoffs + Number(completesKnownSetup),
        sharedTags: tacticalPlan.sharedTags,
        activeComboPlanIds: completesKnownSetup
          ? previous.activeComboPlanIds.filter((id) => id !== tacticalPlan.comboPlanId)
          : previous.activeComboPlanIds,
      },
      completionBonus: completesKnownSetup ? 24 : 0,
    }
  }
  if (actionKind === 'advance-phase' && previous.activeComboPlanIds.length > 0) {
    return {
      plan: {
        ...previous,
        abandonedCombos: previous.abandonedCombos + previous.activeComboPlanIds.length,
        activeComboPlanIds: [],
      },
      completionBonus: -previous.activeComboPlanIds.length * 12,
    }
  }
  return { plan: previous, completionBonus: 0 }
}

const actionablePayoffSources = (
  view: PlayerView,
  commands: readonly PlayerActionCommand[],
): ActionablePayoffSource[] => commands.flatMap((command) => {
  const identity = actionIdentityFromCommand(command, view)
  const source = findVisibleSelfCard(view, identity.sourceInstanceId)
  return source ? [{ cardId: source.id, actionKind: identity.kind, timing: capabilityTimingFromCommand(command), sourceInstanceId: identity.sourceInstanceId }] : []
})

const updateTelemetryForStep = (
  telemetry: Lv4SearchTelemetry,
  step: Lv4SearchStep,
  plan: Lv4PlanProgress,
) => {
  telemetry.unsupportedEffectCount += step.unsupportedEffectCount
  telemetry.unknownInformationPenalty += step.unknownInformationPenalty
  if (!step.reservation.reserved) telemetry.resourceReservationMisses += 1
  if (step.opponentResponse) {
    telemetry.publicResponseEvaluations += 1
    telemetry.publicResponseBranches += step.opponentResponse.responseBranches.length
    telemetry.publicResponseMinPenalty += step.opponentResponse.worstCasePenalty
  }
  if (step.defensiveReserve) {
    telemetry.defensiveReserveEvaluations += 1
    telemetry.defensiveReserveAdjustment += step.defensiveReserve.adjustment
  }
  if (step.endgameSurvival) {
    telemetry.endgameSurvivalEvaluations += 1
    telemetry.endgameSurvivalAdjustment += step.endgameSurvival.adjustment
  }
  telemetry.plan = {
    setupSteps: Math.max(telemetry.plan.setupSteps, plan.setupSteps),
    payoffSteps: Math.max(telemetry.plan.payoffSteps, plan.payoffSteps),
    completedPayoffs: Math.max(telemetry.plan.completedPayoffs, plan.completedPayoffs),
    abandonedCombos: Math.max(telemetry.plan.abandonedCombos, plan.abandonedCombos),
  }
}

/**
 * 有限的 Lv.4 command 搜尋。搜尋本身只透過 hooks 請規則層列舉／套用
 * command；策略值只由 PlayerView、G2 KnowledgeState、結構化 capability
 * 與公開支援資源產生。任何時間預算中斷均回傳 time-budget，caller 必須
 * 使用 G3，而不是挑選半截 frontier。
 */
export const searchLv4Commands = (
  state: GameState,
  playerId: PlayerId,
  knowledgeState: KnowledgeState,
  hooks: Lv4SearchHooks,
  options: Partial<Lv4SearchOptions> = {},
): Lv4SearchResult => {
  const config = { ...DEFAULT_LV4_SEARCH_OPTIONS, ...options }
  const now = config.now ?? Date.now
  const startedAt = now()
  const deadline = config.deadlineMs ?? startedAt + config.timeBudgetMs
  const telemetry = createLv4SearchTelemetry()
  const rootView = hooks.createPlayerView(state, playerId)
  let frontier: SearchNode[] = [{
    state,
    view: rootView,
    score: 0,
    depth: 0,
    firstCommand: null,
    firstStep: null,
    plan: initialPlan(),
    pathTieBreakKey: '',
    isTerminal: hooks.isTerminal(state, playerId),
    canExpand: true,
  }]
  let best: SearchNode | null = null
  let nodeLimitReached = false
  let evaluatedRootCommandCount = 0
  let rootCommandEnumerationComplete = false
  const rootCommandScoreCandidates: RootCommandScoreCandidate[] = []

  const rootCommandScoreDiagnostics = (
    selectedCommand: PlayerActionCommand | null,
    selectedStep: Lv4SearchStep | null,
  ): Lv4RootCommandScoreDiagnostics | undefined => {
    if (evaluatedRootCommandCount === 0) return undefined
    const retainedSelectedCandidate = selectedCommand
      ? rootCommandScoreCandidates.find((candidate) => candidate.command === selectedCommand)
      : undefined
    const selectedFallbackCandidate = selectedCommand && selectedStep
      ? {
          command: selectedCommand,
          commandKey: selectedStep.actionScore.tieBreakKey,
          actionKind: selectedCommand.kind,
          relativeScore: selectedStep.relativeScore,
          publicViewScoreDelta: selectedStep.publicViewScoreDelta,
          contributions: selectedStep.actionScore.contributions.map(({ id, amount }) => ({ id, amount })),
        }
      : undefined
    const selectedCandidate = retainedSelectedCandidate ?? selectedFallbackCandidate
    const selectedKey = selectedCandidate?.commandKey
    const toSummary = (candidate: RootCommandScoreCandidate): Lv4RootCommandScore => ({
      actionKind: candidate.actionKind,
      relativeScore: candidate.relativeScore,
      publicViewScoreDelta: candidate.publicViewScoreDelta,
      contributions: candidate.contributions,
      selected: candidate === selectedCandidate ||
        (selectedKey !== undefined && candidate.commandKey === selectedKey),
    })
    const topCommands = rootCommandScoreCandidates
      .slice()
      .sort(compareRootCommandScores)
      .slice(0, 8)
    const selectedRank = topCommands.findIndex((candidate) =>
      candidate === selectedCandidate ||
      (selectedKey !== undefined && candidate.commandKey === selectedKey),
    ) + 1
    const selectedCommandInTop8 = selectedRank > 0
    const topCommand = topCommands[0]
    return {
      evaluatedRootCommandCount,
      rootCommandEnumerationComplete,
      topCommands: topCommands.map(toSummary),
      selectedCommandInTop8,
      ...(selectedCommandInTop8 ? { selectedRank } : {}),
      ...(selectedCandidate && topCommand
        ? { selectedVsTopScoreMargin: selectedCandidate.relativeScore - topCommand.relativeScore }
        : {}),
      ...(selectedCandidate && !selectedCommandInTop8
        ? { selectedCommand: toSummary(selectedCandidate) }
        : {}),
    }
  }

  const timedOut = (): boolean => now() >= deadline

  for (let depth = 0; depth < config.maxDepth; depth += 1) {
    if (timedOut()) {
      telemetry.stopReason = 'time-budget'
      telemetry.fallbackUsed = true
      telemetry.elapsedMs = now() - startedAt
      return {
        firstCommand: null,
        firstStep: null,
        relativeScore: 0,
        plan: initialPlan(),
        telemetry,
        rootCommandScoreDiagnostics: rootCommandScoreDiagnostics(null, null),
      }
    }

    const next: SearchNode[] = []
    for (const node of frontier) {
      if (node.isTerminal || !node.canExpand) {
        next.push(node)
        continue
      }
      if (timedOut()) {
        telemetry.stopReason = 'time-budget'
        telemetry.fallbackUsed = true
        telemetry.elapsedMs = now() - startedAt
        return {
          firstCommand: null,
          firstStep: null,
          relativeScore: 0,
          plan: initialPlan(),
          telemetry,
          rootCommandScoreDiagnostics: rootCommandScoreDiagnostics(null, null),
        }
      }

      const commands = hooks.getLegalCommands(node.state, playerId)
      const reservation = deriveResourceReservation(node.view, commands)
      telemetry.nodesExpanded += 1

      if (commands.length === 0) {
        next.push({ ...node, isTerminal: true })
        continue
      }

      for (const command of commands) {
        if (timedOut()) {
          telemetry.stopReason = 'time-budget'
          telemetry.fallbackUsed = true
          telemetry.elapsedMs = now() - startedAt
          return {
            firstCommand: null,
            firstStep: null,
            relativeScore: 0,
            plan: initialPlan(),
            telemetry,
            rootCommandScoreDiagnostics: rootCommandScoreDiagnostics(null, null),
          }
        }
        if (telemetry.nodesGenerated >= config.maxNodes) {
          nodeLimitReached = true
          break
        }

        try {
          const afterState = hooks.applyCommand(node.state, command)
          const preview = hooks.previewMandatoryExtraView?.(node.state, afterState, playerId, command)
          const afterView = preview ?? hooks.createPlayerView(afterState, playerId)
          // A preview is only a view of a paid EXTRA; afterState still has the
          // unresolved payment. Never enumerate commands from that mismatched
          // state as if they belonged to the previewed board.
          const hiddenInformationSafe = canSafelyExpand(node.view, afterView)
          const afterIsSafeToExpand = !preview && hiddenInformationSafe
          // 抽到原先未知的己方手牌後，不在搜尋中列舉下一步；這同時避免把
          // 尚未得知的卡誤標成已可兌現的 payoff。
          const afterCommands = afterIsSafeToExpand
            ? hooks.getLegalCommands(afterState, playerId)
            : []
          const afterActionablePayoffs = hooks.strictComboActionability
            ? [...actionablePayoffSources(afterView, afterCommands),
              ...(afterIsSafeToExpand ? hooks.getAdditionalActionablePayoffs?.(afterState, playerId) ?? [] : [])]
            : undefined
          const preferredComboPlanId = node.plan.activeComboPlanIds[0] ??
            (node.depth === 0 ? hooks.preferredComboPlanId : undefined)
          const tacticalPlanOptions = hooks.strictComboActionability
            ? {
                actionablePayoffSources: afterActionablePayoffs,
                preferredComboPlanId,
              sourceTiming: preview ? 'other' : capabilityTimingFromCommand(command),
              sourceInstanceId: actionIdentityFromCommand(command, node.view).sourceInstanceId,
              }
            : undefined
          const identity = actionIdentityFromCommand(command, node.view)
          const tournamentExperience = hooks.tournamentExperienceBonus?.(
            node.view,
            identity,
          )
          const opponentResponse = hooks.opponentResponseMinimax?.(
            node.view,
            identity,
          )
          const opponentResponsePenalty = opponentResponse?.worstCasePenalty ?? 0
          const defensiveReserve = hooks.defensiveReserveAssessment?.(
            node.view,
            afterView,
            command,
            node.state,
          )
          const defensiveReserveAdjustment = defensiveReserve?.adjustment ?? 0
          const endgameSurvival = hooks.endgameSurvivalAssessment?.(
            node.view,
            afterView,
            identity.kind,
          )
          const endgameSurvivalAdjustment = endgameSurvival?.adjustment ?? 0
          const context = createLv3ContextForView(node.view, knowledgeState, hooks.opponentMillControl)
          const scored = scoreLv3ActionCandidate(context, node.view, {
            value: command,
            identity,
            afterView,
            postActionBoardScore: hooks.scorePublicView(afterView),
            legalAttackCountBefore: reservation.legalAttackCount,
            legalAttackCountAfter: afterCommands
              .filter((candidate) => candidate.kind === 'attack').length,
            publicAttackDamage: hooks.getPublicAttackDamage?.(node.state, command),
            conditionalAttackAftereffectValue:
              hooks.conditionalAttackAftereffectValue?.(node.state, afterState, command),
            tacticalPlanOptions,
          })
          const scoredBreakdown = applyAttackTempoPenalty(
            scored.breakdown,
            hooks.attackTempoPenalty,
          )
          const sourceId = sourceCardId(node.view, identity.sourceInstanceId)
          const tacticalPlan = deriveTacticalPlan(
            context,
            node.view,
            sourceId,
            afterView,
            identity.kind,
            tacticalPlanOptions,
          )
          if (node.depth === 0 && isPotentialSetupCandidateEligible(tacticalPlan)) {
            telemetry.potentialSetupEligibleRootCommands =
              (telemetry.potentialSetupEligibleRootCommands ?? 0) + 1
          }
          if (node.depth === 0 && isLowOutputCardActionEligible(
            identity.kind,
            afterState,
            node.view,
            afterView,
            commands,
            afterCommands,
            tacticalPlan,
            afterIsSafeToExpand,
          )) {
            telemetry.lowOutputCardActionEligibleRootCommands =
              (telemetry.lowOutputCardActionEligibleRootCommands ?? 0) + 1
            telemetry.lowOutputCardActionEligibleRootDecision = true
          }
          const deploymentTempoBonus = hooks.deploymentTempoBonus?.(
            node.state,
            afterState,
            playerId,
            command,
            tacticalPlan,
          ) ?? 0
          const intentContinuity = hooks.persistentIntentBonus?.(
            tacticalPlan,
            identity,
            node.depth,
          ) ?? 0
          const supportCostFollowup = hooks.supportCostFollowup?.(
            node.state, afterState, playerId, command,
          )
          const allocation = hooks.attackAllocation?.(node.state, playerId, command)
          const onPlayFollowup = hooks.onPlayFollowup?.(afterState, playerId, command, node.state)
          const extraContributions: ActionScoreBreakdown['contributions'][number][] = [
            ...(allocation ? [allocation] : []),
            ...(supportCostFollowup ? [supportCostFollowup] : []),
            ...(onPlayFollowup ? [onPlayFollowup] : []),
            ...(deploymentTempoBonus === 0
              ? []
              : [{
                  id: 'deployment-tempo' as const,
                  amount: deploymentTempoBonus,
                  detail: 'Lv.5 優先保留單張餅乾；僅在公開 Combo／斬殺／防守因素成立時放寬。',
                }]),
            ...(opponentResponsePenalty === 0
              ? []
              : [{
                  id: 'opponent-response-minimax' as const,
                  amount: opponentResponsePenalty,
                  detail: opponentResponse?.detail ?? '公開回應 Min 節點。',
                }]),
            ...(defensiveReserveAdjustment === 0
              ? []
              : [{
                  id: 'defensive-reserve' as const,
                  amount: defensiveReserveAdjustment,
                  detail: defensiveReserve?.detail ?? '保留活躍支援供公開防守／下一步使用。',
                }]),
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
            ...(intentContinuity === 0
              ? []
              : [{
                  id: 'intent-continuity' as const,
                  amount: intentContinuity,
                  detail: `延續上一個公開策略意圖：${tacticalPlan.kind}。`,
                }]),
          ]
          const extraTotal = extraContributions.reduce(
            (total, contribution) => total + contribution.amount,
            0,
          )
          const actionScore: ActionScoreBreakdown = extraTotal === 0
            ? scoredBreakdown
            : {
                ...scoredBreakdown,
                total: scoredBreakdown.total + extraTotal,
                contributions: [
                  ...scoredBreakdown.contributions,
                  ...extraContributions,
                ],
              }
          const reservationAssessment = assessResourceReservation(
            reservation,
            afterView,
            identity.kind,
            tacticalPlan.kind === 'setup' &&
              tacticalPlan.status === 'confirmed' &&
              tacticalPlan.validity === 'same-turn' &&
              tacticalPlan.comboPlanId &&
              tacticalPlan.requiredEnergyCost
              ? {
                  planId: tacticalPlan.comboPlanId,
                  energyCost: tacticalPlan.requiredEnergyCost,
                }
              : undefined,
          )
          const progressed = advanceLv4Plan(node.plan, tacticalPlan, identity.kind, {
            onlyTrackSameTurn: hooks.strictComboActionability,
            rewardConfirmedSetup: hooks.strictComboActionability,
          })
          const strategicScore = selectLv4StrategicContribution(actionScore)
          const publicViewScoreDelta = hooks.scorePublicView(afterView) - hooks.scorePublicView(node.view)
          const relativeScore =
            publicViewScoreDelta +
            hooks.legacyStepBonus(node.state, afterState, playerId, command) +
            strategicScore +
            reservationAssessment.amount +
            progressed.completionBonus
          if (node.depth === 0) {
            evaluatedRootCommandCount += 1
            rootCommandScoreCandidates.push({
              command,
              commandKey: scored.breakdown.tieBreakKey,
              actionKind: command.kind,
              relativeScore,
              publicViewScoreDelta,
              contributions: actionScore.contributions.map(({ id, amount }) => ({ id, amount })),
            })
            rootCommandScoreCandidates.sort(compareRootCommandScores)
            if (rootCommandScoreCandidates.length > 8) rootCommandScoreCandidates.pop()
          }
          const step: Lv4SearchStep = {
            command,
            tacticalPlan,
            actionScore,
            actionScoreTotal: actionScore.total,
            unsupportedEffectCount: actionScore.unsupportedEffectKinds.length,
            unknownInformationPenalty: actionScore.unknownInformationPenalty,
            strategicScore,
            reservation: reservationAssessment,
            relativeScore,
            publicViewScoreDelta,
            opponentResponse,
            defensiveReserve,
            endgameSurvival,
            tournamentExperience,
          }
          const canExpand = afterIsSafeToExpand
          if (!hiddenInformationSafe) telemetry.hiddenInformationStops += 1
          const pathTieBreakKey = node.pathTieBreakKey
            ? `${node.pathTieBreakKey}>${scored.breakdown.tieBreakKey}`
            : scored.breakdown.tieBreakKey
          const child: SearchNode = {
            state: afterState,
            view: afterView,
            score: node.score + relativeScore,
            depth: node.depth + 1,
            firstCommand: node.firstCommand ?? command,
            firstStep: node.firstStep ?? step,
            plan: progressed.plan,
            pathTieBreakKey,
            isTerminal: hooks.isTerminal(afterState, playerId),
            canExpand,
          }
          updateTelemetryForStep(telemetry, step, progressed.plan)
          telemetry.nodesGenerated += 1
          telemetry.maxDepthReached = Math.max(telemetry.maxDepthReached, child.depth)
          next.push(child)
          if (!best || compareNodes(child, best, hooks) < 0) best = child
        } catch {
          // 只接受規則層能套用的 command；失敗候選不進入搜尋。
        }
      }
      if (nodeLimitReached) break
    }

    if (depth === 0 && !nodeLimitReached) rootCommandEnumerationComplete = true

    if (next.length === 0) break
    next.sort((left, right) => compareNodes(left, right, hooks))
    telemetry.nodesPruned += Math.max(0, next.length - config.beamWidth)
    frontier = next.slice(0, config.beamWidth)
    if (nodeLimitReached || frontier.every((node) => node.isTerminal || !node.canExpand)) {
      break
    }
  }

  telemetry.stopReason = nodeLimitReached ? 'node-limit' : best ? 'completed' : 'no-candidate'
  telemetry.fallbackUsed = telemetry.stopReason === 'no-candidate'
  telemetry.elapsedMs = now() - startedAt
  telemetry.plan = best?.plan ?? telemetry.plan
  return {
    firstCommand: best?.firstCommand ?? null,
    firstStep: best?.firstStep ?? null,
    relativeScore: best?.score ?? 0,
    plan: best?.plan ?? initialPlan(),
    telemetry,
    rootCommandScoreDiagnostics: rootCommandScoreDiagnostics(
      best?.firstCommand ?? null,
      best?.firstStep ?? null,
    ),
  }
}
