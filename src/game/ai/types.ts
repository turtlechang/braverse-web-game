import type { CardEffect, GameCard, GameState, PlayerId } from '../types'
import type { ActionScoreBreakdown, ActionScoreContribution } from './strategy/action-score'
import type { KnowledgeState } from './strategy/knowledge-state'
import type { AiStrategyMemory } from './strategy/session'
import type { OpponentResponseEstimate } from './strategy/opponent-response'
import type { OpponentEndgameForecast } from './strategy/endgame-forecast'
import type { EndgameSurvivalAssessment } from './strategy/endgame-survival'
import type { NextTurnBreakThreatMode } from './strategy/next-turn-break-threat'
import type { OptionalCostDefenseAssessment } from './strategy/defensive-reserve'
import type { PublicStateEvaluationBreakdown } from './strategy/state-evaluation'
import type { TacticalPlan } from './strategy/tactical-plans'
import type {
  PendingStrategyTelemetry,
  PendingStrategyTelemetryAggregate,
} from './strategy/pending-selection'
import type {
  Lv4SearchTelemetry,
  Lv4SearchTelemetryAggregate,
} from './strategy/search-telemetry'
import type {
  AiDecisionProfile,
  AiOrdinaryRootScoreExposure,
  AiRootCandidateScoreExposure,
  AiTournamentExperienceProfile,
} from './strategy/tournament-experience'
import type { MaskedPpoModel, MaskedPpoTransition } from './strategy/ppo'
import type { BraverseSearchAlgorithm, BraverseSearchTrace } from './strategy/braverse-search'
import type { MccfrRegretStore } from './strategy/mccfr'

export interface AiAdvancedSearchOptions {
  algorithm: BraverseSearchAlgorithm
  iterations?: number
  maxPlies?: number
  timeBudgetMs?: number
  maxNodesPerTraversal?: number
  /** Experimental: retain bounded MCCFR regret state for this player through one match. */
  mccfrMemory?: 'decision' | 'match'
  /** Experimental: search alternatives only within Lv.5's chosen root command kind. */
  restrictRootCommandKind?: boolean
  /** Experimental: compare the proposed root move with the baseline on shared samples. */
  pairedRootConfirmation?: boolean
  /** Experimental: discount early board value when printed attacks need more support. */
  openingAttackReadiness?: boolean
  /** Experimental: complete an unmatched opponent deck from publicly observed cards. */
  usePublicOpponentPrior?: boolean
  /** Benchmark-only eligibility filter for ordinary Lv.5 root actions. */
  rootActions?: readonly AiActionType[]
}

export type AiLevel = 1 | 2 | 3 | 4 | 5

/** Opt-in public-only context for a skipped legal attack; excludes command/card identities. */
export interface PublicLegalAttackSkipDiagnostic {
  playerId: PlayerId
  turnNumber: number
  phase: GameState['phase']
  decisionLevel: AiLevel
  legalAttackCount: number
  publicLethalCount: number
  maxPublicDamage: number
  selectionPath: 'advanced-search' | 'standard-search' | 'standard-fallback' | 'baseline'
  reasonContributions: readonly Pick<ActionScoreContribution, 'id' | 'amount'>[]
  advancedSearch?: Pick<BraverseSearchTrace,
    'algorithm' | 'selected' | 'reason' | 'completedIterations' | 'stoppedByTimeBudget'>
  standardSearch?: Pick<Lv4SearchTelemetry,
    'stopReason' | 'fallbackUsed' | 'nodesGenerated' | 'elapsedMs'>
}

export interface AiStepOptions {
  /** Inject a search clock for reproducible bounded-node benchmarks. */
  searchNow?: () => number
  /** Per-match MCCFR memory injected by the detailed simulation harness. */
  mccfrRegretStore?: MccfrRegretStore<PlayerId>
  /** AI 等級；預設 2（現行啟發式）。1 為隨機合法操作，3 為評估式打分。 */
  level?: AiLevel
  /** Lv.1 隨機性的種子；相同種子與局面必產生相同決策。 */
  seed?: number
  /**
   * 只可由 G2 的合法 observation events 建立；未提供時 Lv.3 只使用
   * 當前 PlayerView 的公開資訊，不會從完整 GameState 補看牌庫。
   */
  knowledgeState?: KnowledgeState
  /** 同一場對局由上一個 AiDecisionReason 回傳的公開資訊策略記憶。 */
  memory?: AiStrategyMemory
  /**
   * 只在 Lv.5 套用的指定系列賽事經驗；null 明確停用，供 baseline／holdout
   * 對照使用。經驗本身只包含公開己方卡片／動作的有界權重。
   */
  experienceProfile?: AiTournamentExperienceProfile | null
  /** Optional PPO challenger; refines legal same-kind root choices in support/main phases. */
  ppoModel?: MaskedPpoModel
  /** Optional Value Net for leaf evaluation only (does not invoke the PPO policy head). Pass null to disable the default Value Net. */
  valueModel?: MaskedPpoModel | null
  /** Optional per-color Value Net routing table (public PlayerView color selection). */
  valueModels?: Partial<Record<import('../types').CardColor, MaskedPpoModel | null>>
  /** Benchmark option to keep Lv.5's first support decision for both seats. */
  ppoPreserveOpeningSupport?: boolean
  /** Capture numeric, PlayerView-derived PPO samples for offline training. */
  recordPpoTrace?: boolean
  /** Uses the Lv.5 search defaults when omitted. Pass null for the ordinary-only benchmark. */
  advancedSearch?: AiAdvancedSearchOptions | null
  /** Benchmark-only Lv.5 ordinary-search override for the existing -70 signal. */
  attackTempoPenalty?: number
  /** Benchmark-only Lv.5 forecast of nominal public attacks next turn. */
  nextTurnBreakThreat?: NextTurnBreakThreatMode
}

export interface AiDecisionReason {
  level: AiLevel
  consideredCommands?: number
  chosenCommandKind?: string
  actionScore?: ActionScoreBreakdown
  lv4Search?: Lv4SearchTelemetry
  pendingStrategy?: PendingStrategyTelemetry
  /** 下一步應傳回 takeAiStep；不含對手隱藏卡面或未翻 HP。 */
  strategyMemory?: AiStrategyMemory
  /** Lv.5 僅以公開資訊估計的對手攻擊回應風險。 */
  opponentResponse?: OpponentResponseEstimate
  /** Lv.5 以公開牌庫／手牌／棄牌與最後一隻餅乾估算的終局壓力。 */
  opponentEndgame?: OpponentEndgameForecast
  /** 實際被選中的通用 Combo plan；供同局記憶延續，不影響合法性。 */
  tacticalPlan?: TacticalPlan
  /** Root-only, public counts for the potential setup haircut experiment. */
  potentialSetupExposure?: {
    eligible: number
    selected: boolean
  }
  /** Root-level count of low-public-value stage/item actions with no visible follow-up. */
  lowOutputCardActionExposure?: {
    eligibleCommands: number
    eligibleRootDecision: boolean
    selected: boolean
  }
  /** Root-level public exposure for the late-Break phase-handoff diagnostic. */
  breakHandoffExposure?: {
    eligibleCommands: number
    eligibleRootDecision: boolean
    selected: boolean
  }
  /** Root-only public exposure for low-hand consumption telemetry. */
  handPressureExposure?: {
    eligibleRootCandidateCount: number
    selected: boolean
  }
  /** Root-only selected/runner-up score summary; excludes candidate identities. */
  rootCandidateScoreExposure?: AiRootCandidateScoreExposure
  /** Root-only top ordinary-command scores from the depth-0 search expansion. */
  ordinaryRootScoreExposure?: AiOrdinaryRootScoreExposure
  /** Lv.5 最後採用的公開狀態評估分項；不含隱藏資訊。 */
  publicEvaluation?: PublicStateEvaluationBreakdown
  /** Lv.5 Break 6–9 的公開終局生存資源評估。 */
  endgameSurvival?: EndgameSurvivalAssessment
  /** Lv.5 可選攻擊後效果是否保留唯一公開防守陷阱。 */
  optionalCostDefense?: OptionalCostDefenseAssessment
  /** Present only when an opt-in PPO checkpoint selected a support-phase command. */
  ppoTrace?: MaskedPpoTransition
  /** Search decision or fail-closed fallback telemetry for an opt-in challenger. */
  advancedSearchTrace?: BraverseSearchTrace
}

/** 允許同一場對局由不同玩家分別套用 baseline／訓練後 profile。 */
export type AiExperienceProfileByPlayer = Partial<
  Record<PlayerId, AiTournamentExperienceProfile | null>
>

export interface SimulateAiMatchOptions {
  searchNow?: () => number
  levels?: Partial<Record<PlayerId, AiLevel>>
  seed?: number
  experienceProfile?: AiTournamentExperienceProfile | null
  /** 若指定玩家欄位，會覆蓋 shared experienceProfile；null 代表明確停用。 */
  experienceProfileByPlayer?: AiExperienceProfileByPlayer
  ppoModelByPlayer?: Partial<Record<PlayerId, MaskedPpoModel>>
  valueModelByPlayer?: Partial<Record<PlayerId, MaskedPpoModel | null>>
  valueModelsByPlayer?: Partial<Record<PlayerId, Partial<Record<import('../types').CardColor, MaskedPpoModel | null>>>>
  ppoPreserveOpeningSupport?: boolean
  recordPpoTrace?: boolean
  /** Collect sanitized public reasons for missed attacks; benchmark-only opt-in. */
  recordPublicDecisionDiagnostics?: boolean
  advancedSearchByPlayer?: Partial<Record<PlayerId, AiAdvancedSearchOptions | null>>
  /** Benchmark-only per-player Lv.5 ordinary-search override. */
  attackTempoPenaltyByPlayer?: Partial<Record<PlayerId, number>>
  nextTurnBreakThreatByPlayer?: Partial<Record<PlayerId, NextTurnBreakThreatMode>>
}

export type AiActionType =
  | 'idle'
  | 'refresh'
  | 'replace-cookie'
  | 'skip-replacement'
  | 'advance-phase'
  | 'place-support'
  | 'deploy-cookie'
  | 'activate-skill'
  | 'play-item'
  | 'play-stage'
  | 'activate-stage'
  | 'attack'
  | 'play-trap'
  | 'play-blocker'
  | 'play-attack-response'
  | 'resolve-damage'
  | 'resolve-attack-effect'
  | 'resolve-flip'
  | 'resolve-faint'
  | 'resolve-after-damage'
  | 'resolve-effect-order'
  | 'resolve-inspect-deck'
  | 'resolve-reveal-top-deck'
  | 'resolve-extra-deck-attack'
  | 'resolve-optional-cost-attack'
  | 'resolve-stage-trigger'
  | 'error'

/** Privacy-safe context for the first terminal simulation failure. */
export interface AiFailureContext {
  playerId: PlayerId
  turnNumber: number
  phase: GameState['phase']
  action: AiActionType | 'unknown'
}

export interface AiEffectSelection {
  sourceInstanceId: string
  paymentIds: string[]
  targetIds: string[]
  effect: CardEffect
}

export interface AiDecision {
  state: GameState
  action: AiActionType
  description: string
  revealedCard?: GameCard
  revealedCards?: GameCard[]
  effectSelections?: AiEffectSelection[]
  error?: string
  reason?: AiDecisionReason
  r7TrapSkip?: boolean
}

export interface AiMatchMetrics {
  skillActivations: number
  refreshes: number
  replacements: number
}

export interface AiMatchResult {
  state: GameState
  actions: number
  logs: string[]
  metrics: AiMatchMetrics
  stuck: boolean
  error: string | null
}

// ============================================================================
// 詳細事件追蹤（Phase 3a-1.5）
// ============================================================================

export interface ReplacementEvent {
  turn: number
  player: PlayerId
  cardId: string
  cardName: string
  level: number
  hp: number
  score: number
  candidateCount: number
  rank: number
}

export interface AttackEvent {
  turn: number
  attackerPlayerId: PlayerId
  defenderPlayerId: PlayerId
  attackerId: string
  attackerName: string
  declaredTargetId: string
  finalTargetId: string
  targetName: string
  targetLevel: number
  damage: number
  targetHpBefore: number
  targetHpAfter: number | null
  isKill: boolean
  isOverkill: boolean
  overkillAmount: number
  wasRedirected: boolean
  breakAreaBefore: number
  breakAreaAfter: number
  breakAreaDelta: number
}

export interface TurnProgression {
  totalTurns: number
  noDamageTurns: number
  noBoardChangeTurns: number
  consecutiveNoProgressMax: number
  turnCapReached: boolean
}

export interface EndInfo {
  winner: PlayerId | null
  loser: PlayerId | null
  reason: string | null
  playerOneBreakLevel: number
  playerTwoBreakLevel: number
  turnCapReached: boolean
}

/** 只歸屬到該控制玩家的決策 telemetry；不含雙方共同的對局進度指標。 */
export interface PlayerBehaviorMetrics {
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
  lowQualityReplacementCount: number
  lv4Search: Lv4SearchTelemetryAggregate
  pendingStrategy: PendingStrategyTelemetryAggregate
}

export interface BehaviorMetrics {
  lowQualityReplacementCount: number
  playerOneLowQualityReplacements: number
  playerTwoLowQualityReplacements: number
  replacementAvgScore: number
  replacementAvgRank: number
  playerOneReplacementAvgScore: number
  playerTwoReplacementAvgScore: number
  playerOneTotalReplacements: number
  playerTwoTotalReplacements: number
  attackKillRate: number
  overkillRatio: number
  avgOverkillAmount: number
  skillUsageCount: number
  invalidActionCount: number
  deadlockCount: number
  noDamageTurns: number
  noBoardChangeTurns: number
  consecutiveNoProgressMax: number
  r7TrapSkippedCount: number
  lethalOpportunityCount: number
  lethalConversionCount: number
  directWinCount: number
  r10PenaltyAppliedCount: number
  r10BreakRaceRiskCount: number
  r10ExposureRiskCount: number
  r6cReplacementCount: number
  r6cLowQualityCount: number
  r6cForcedCount: number
  r6cBreakWorsenedCount: number
  legalAttackSkippedCount: number
  comboIntentsStarted: number
  comboIntentsCompleted: number
  comboIntentsAbandoned: number
  endgameForecastCount: number
  refreshForecastCount: number
  emptyBattleForecastCount: number
  lv4Search: Lv4SearchTelemetryAggregate
  pendingStrategy: PendingStrategyTelemetryAggregate
  /** 將決策 telemetry 依實際控制玩家分開，供對戰 benchmark 正確歸因。 */
  byPlayer: Record<PlayerId, PlayerBehaviorMetrics>
}

export interface AiDetailedResult {
  state: GameState
  actions: number
  logs: string[]
  metrics: AiMatchMetrics
  stuck: boolean
  error: string | null
  replacementEvents: ReplacementEvent[]
  attackEvents: AttackEvent[]
  turnProgression: TurnProgression
  endInfo: EndInfo
  behavior: BehaviorMetrics
  /** 原始決策 telemetry，供 benchmark 正確計算跨對局 p95。 */
  lv4SearchTelemetry: readonly Lv4SearchTelemetry[]
  /** 與 `lv4SearchTelemetry` 相同資料，依實際控制玩家分開。 */
  lv4SearchTelemetryByPlayer: Record<PlayerId, readonly Lv4SearchTelemetry[]>
  /** G5 pending／防守選擇樣本，供 benchmark 稽核使用範圍與 fallback。 */
  pendingStrategyTelemetry: readonly PendingStrategyTelemetry[]
  /** 與 `pendingStrategyTelemetry` 相同資料，依實際控制玩家分開。 */
  pendingStrategyTelemetryByPlayer: Record<PlayerId, readonly PendingStrategyTelemetry[]>
  /** 依實際控制玩家彙總的公開卡片／動作決策樣本，供賽事訓練使用。 */
  decisionProfileByPlayer: Record<PlayerId, AiDecisionProfile>
  /** Numeric PlayerView-derived training samples; empty unless explicitly recorded. */
  ppoTransitionsByPlayer: Record<PlayerId, readonly MaskedPpoTransition[]>
  advancedSearchTracesByPlayer: Record<PlayerId, readonly BraverseSearchTrace[]>
  /** Present only when requested; contains public aggregate context, never card identities. */
  legalAttackSkipDiagnosticsByPlayer?: Record<PlayerId, readonly PublicLegalAttackSkipDiagnostic[]>
  /** Present only when the simulation stops on invalid action, deadlock, or turn cap. */
  failureContext?: AiFailureContext
}
