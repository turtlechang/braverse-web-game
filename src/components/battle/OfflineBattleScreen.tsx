import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  canActivateStage,
  canPlayItem,
  canPlayStage,
  canSpecialPlayCookie,
  getEnergyCostTotal,
  hasPendingCardResolution,
  getTrashBattleCookieCostCandidates,
  selectEnergyPayment,
  validateEnergyPayment,
  type AiLevel,
  type BuiltInDeckChoice,
  type DeckChoice,
  type GameCard,
  type GameState,
} from '../../game/core'
import type { CustomDeck } from '../../game/custom-deck'
import type { TestStateConfig } from '../../game/test-state-registry'
import type { TutorialStageId } from '../../game/tutorial-meta'
import type { TutorialMissionDefinition } from '../../game/tutorial-scenarios'
import { BattleTable } from './BattleTable'
import type { BattleRowProps } from './BattleRow'
import { MatchToolbar } from '../layout/MatchToolbar'
import { PhaseRail } from '../layout/PhaseRail'
import { SimulationReport } from '../panels/GameStatusPanels'
import { deckChoiceLabel } from '../gameUiLabels'
import { getOptionalCostAttackPrompt } from '../modals/optionalCostAttackPrompt'
import { StatusToast } from '../panels/InteractionOverlays'
import { ResolutionBreadcrumb } from '../panels/ResolutionBreadcrumb'
import {
  BattleLogReviewModal,
  BattleLogSidebar,
} from '../panels/BattleLogSidebar'
import { deriveActionStatus } from '../panels/actionStatus'
import { findCardInGame } from './publicCardLookup'
import type { OpeningSetupStep } from '../modals/OpeningSetupModal'
import { useMatchDialogs } from '../../hooks/useMatchDialogs'
import { usePendingEffect } from '../../hooks/usePendingEffect'
import { useAiTurn } from '../../hooks/useAiTurn'
import { useMatchController } from '../../hooks/useMatchController'
import { useHandSelectionDismissal } from '../../hooks/useHandSelectionDismissal'
import { deriveInteractionLocked } from '../../hooks/deriveInteractionLocked'
import { useFlipCardPreview } from '../../hooks/useFlipCardPreview'
import { useAttentionIndicator } from '../../hooks/useAttentionIndicator'
import { useAutoPassDefense } from '../../hooks/useAutoPassDefense'
import { deriveAttentionState } from '../panels/attentionState'
import { downloadBattleReplay } from '../downloadBattleReplay'
// Import the browser-safe trace module directly.  The contracts barrel also
// exports the Node-only shadow ledger (node:crypto), which must not enter the
// client bundle just because the optional Browser attestation hook is enabled.
import { buildCardContractActionTrace } from '../../cards/contracts/action-trace'

const EffectPanel = lazy(async () => {
  const module = await import('../effects/EffectPanel')
  return { default: module.EffectPanel }
})

const InformationModals = lazy(async () => {
  const module = await import('./InformationModals')
  return { default: module.InformationModals }
})

const BattleResponseModals = lazy(async () => {
  const module = await import('./BattleResponseModals')
  return { default: module.BattleResponseModals }
})

const DamageEffectModals = lazy(async () => {
  const module = await import('./DamageEffectModals')
  return { default: module.DamageEffectModals }
})

const PendingDecisionModalHost = lazy(async () => {
  const module = await import('./PendingDecisionModalHost')
  return { default: module.PendingDecisionModalHost }
})

const HandInspectionModal = lazy(async () => {
  const module = await import('./HandInspectionModal')
  return { default: module.HandInspectionModal }
})

const ResultModal = lazy(async () => {
  const module = await import('../modals/ResultModal')
  return { default: module.ResultModal }
})

const SpecialPlayModal = lazy(async () => {
  const module = await import('../modals/SpecialPlayModal')
  return { default: module.SpecialPlayModal }
})

const StagePlacementModal = lazy(async () => {
  const module = await import('../modals/StagePlacementModal')
  return { default: module.StagePlacementModal }
})

const OpeningSetupModal = lazy(async () => {
  const module = await import('../modals/OpeningSetupModal')
  return { default: module.OpeningSetupModal }
})

const TutorialMissionBanner = lazy(async () => {
  const module = await import('../panels/TutorialMissionBanner')
  return { default: module.TutorialMissionBanner }
})

function ModalLoadingFallback() {
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal-loading-fallback" role="status" aria-live="polite">
        載入畫面中…
      </div>
    </div>
  )
}

const aiSimulationSeeds = Array.from({ length: 20 }, (_, index) => index + 1)

export interface InitialTestState {
  config: NonNullable<TestStateConfig>
  initialGame: GameState
}

export type OfflineBattleLaunchConfig =
  | { kind: 'test-state'; initialTestState: InitialTestState }
  | {
      kind: 'deck'
      playerDeck: DeckChoice
      customDeck?: CustomDeck
      aiDeck?: BuiltInDeckChoice
    }
  | { kind: 'scenario'; scenarioState: GameState; message: string }
  | { kind: 'tutorial'; tutorialId: TutorialStageId }

export interface OfflineBattleScreenProps {
  launch: OfflineBattleLaunchConfig
  aiLevel: AiLevel
  onReturnToMenu: () => void
  onStartTutorial?: (tutorialId: TutorialStageId) => void
}

const contractTraceCardIds = new URLSearchParams(window.location.search)
  .get('contract-card')
  ?.split(',')
  .map((cardId) => cardId.trim())
  .filter(Boolean)

export function OfflineBattleScreen({
  launch,
  aiLevel,
  onReturnToMenu,
  onStartTutorial,
}: OfflineBattleScreenProps) {
  const testStateConfig =
    launch.kind === 'test-state' ? launch.initialTestState.config : null
  const initialTestGame =
    launch.kind === 'test-state' ? launch.initialTestState.initialGame : null

  const [hoveredCard, setHoveredCard] = useState<GameCard | null>(null)
  const [hoveredOpponentCard, setHoveredOpponentCard] = useState<GameCard | null>(null)
  const [specialPlaySourceId, setSpecialPlaySourceId] = useState<string | null>(null)
  const [specialPlayCandidateIds, setSpecialPlayCandidateIds] = useState<string[]>([])
  const [stagePlacement, setStagePlacement] = useState<{
    instanceId: string
    paymentIds: string[]
  } | null>(null)
  const [battleLogReviewReason, setBattleLogReviewReason] = useState<string | null>(
    null,
  )
  const [activeTutorialMission, setActiveTutorialMission] =
    useState<TutorialMissionDefinition | null>(null)
  const dialogs = useMatchDialogs()
  const { closeResourcePopover } = dialogs
  const match = useMatchController({
    testStateConfig,
    initialTestGame,
  })
  const initializedLaunchRef = useRef<OfflineBattleLaunchConfig | null>(null)
  useLayoutEffect(() => {
    if (initializedLaunchRef.current === launch) return
    initializedLaunchRef.current = launch
    if (launch.kind === 'deck') {
      match.handleDeckSelection(launch.playerDeck, launch.customDeck, launch.aiDeck)
    } else if (launch.kind === 'scenario') {
      match.loadScenarioState(launch.scenarioState, launch.message)
    }
  }, [launch, match])

  const initializedTutorialLaunchRef = useRef<OfflineBattleLaunchConfig | null>(null)
  useEffect(() => {
    if (launch.kind !== 'tutorial') return
    if (initializedTutorialLaunchRef.current === launch) return
    let cancelled = false
    void import('../../game/tutorial-scenarios').then(({ getTutorialMissionById }) => {
      if (cancelled || initializedTutorialLaunchRef.current === launch) return
      initializedTutorialLaunchRef.current = launch
      const mission = getTutorialMissionById(launch.tutorialId)
      setActiveTutorialMission(mission)
      match.loadScenarioState(
        mission.createState(),
        `${mission.title}：${mission.subtitle}`,
      )
    })
    return () => {
      cancelled = true
    }
  }, [launch, match])

  const currentTutorialMission =
    launch.kind === 'tutorial' && activeTutorialMission?.id === launch.tutorialId
      ? activeTutorialMission
      : null

  useEffect(() => {
    if (!contractTraceCardIds?.length) return
    const trace = buildCardContractActionTrace(
      match.game.commandLog ?? [],
      contractTraceCardIds.length === 1 ? contractTraceCardIds[0]! : contractTraceCardIds,
    )
    // Browser attestation exposes only the public command summary/steps.  It
    // deliberately omits command payloads, hand contents, deck order and HP
    // card identities; production routes never opt into this test hook.
    ;(window as Window & {
      __braverseContractTrace?: ReturnType<typeof buildCardContractActionTrace>
    }).__braverseContractTrace = trace
  }, [match.game.commandLog])

  const pending = usePendingEffect({
    game: match.game,
    setGame: match.setGame,
    dispatch: match.dispatch,
    viewerPlayerId: match.viewerPlayerId,
    setMessage: match.setMessage,
    clearAttacker: match.clearAttacker,
    setInspectedHpPile: dialogs.openHpPile,
    hasFaint: match.hasFaint,
    faintTargetIds: match.faintTargetIds,
    selectedFaintTargetIds: match.selectedFaintTargetIds,
    faintMinMax: { min: match.faintMin, max: match.faintMax },
    setSelectedFaintTargetIds: match.setSelectedFaintTargetIds,
    hasAfterDamage: match.hasAfterDamage,
    afterDamageTargetIds: match.afterDamageTargetIds,
    selectedAfterDamageTargetIds: match.selectedAfterDamageTargetIds,
    afterDamageMinMax: { min: match.afterDamageMin, max: match.afterDamageMax },
    setSelectedAfterDamageTargetIds: match.setSelectedAfterDamageTargetIds,
  })
  const ai = useAiTurn({
    game: match.game,
    setGame: match.setGame,
    setMessage: match.setMessage,
    showPause: dialogs.showPause || match.animations.isPlaying,
    aiControlsCurrentState: match.aiControlsCurrentState,
    pendingEffect: pending.pendingEffect,
    faintActive: pending.faintActive,
    afterDamageActive: pending.afterDamageActive,
    deckConfig: match.deckConfig,
    playerCustomDeck: match.selectedCustomDeck,
    aiLevel,
    strategyCommit: import.meta.env.VITE_GIT_COMMIT ?? null,
  })

  const actionStatus = deriveActionStatus({
    game: match.game,
    viewerPlayerId: match.viewerPlayerId,
    local: {
      aiThinking: ai.aiThinking,
      pendingEffect: pending.pendingEffect,
      selectedAttackerId: match.selectedAttackerId,
      attackPaymentValid: match.attackPaymentValidation.valid,
    },
  })

  const faintActive = pending.faintActive

  const resetGame = (
    nextConfig: { player: DeckChoice; ai: BuiltInDeckChoice },
    nextMessage: string,
  ) => {
    setBattleLogReviewReason(null)
    setSelectedHandCardId(null)
    setSpecialPlaySourceId(null)
    setSpecialPlayCandidateIds([])
    setStagePlacement(null)
    dialogs.closeResourcePopover()
    match.resetMatchState(nextConfig)
    pending.resetEffectContext()
    ai.resetAiCounts()
    match.setMessage(nextMessage)
    if (!testStateConfig) {
      onReturnToMenu()
    }
  }

  const exportBattleReplay = (): boolean => {
    const downloaded = downloadBattleReplay(match.buildBattleReplay(ai.replayMetadata))
    match.setMessage(
      downloaded ? 'AI 覆盤 JSON 已下載。' : '無法下載 AI 覆盤 JSON。',
    )
    return downloaded
  }

  const interactionLocked = match.animations.isPlaying || deriveInteractionLocked(
    match.game,
    match.viewerPlayerId,
    Boolean(pending.pendingEffect),
    faintActive,
    {
      pendingAiDecision: Boolean(ai.pendingAiDecision),
      aiThinking: ai.aiThinking,
      aiControlsCurrentState: match.aiControlsCurrentState,
    },
  )

  const selectedAttackPaymentIdSet = new Set(match.selectedAttackPaymentIds)
  const trapPaymentIdSet = new Set(match.selectedTrapPaymentIds)

  const phaseDisabled =
    match.animations.isPlaying ||
    match.game.status === 'finished' ||
    Boolean(match.game.pendingReplacement) ||
    hasPendingCardResolution(match.game) ||
    Boolean(pending.pendingEffect)

  const currentJsxEffect = pending.currentEffect
  const playerHand = match.game.players[match.viewerPlayerId].hand
  const handInspectionResult = match.game.handInspectionResults?.[match.viewerPlayerId]
  const stagePlacementCard = stagePlacement
    ? playerHand.find((card) => card.instanceId === stagePlacement.instanceId) ?? null
    : null
  const stagePlacementValidation = stagePlacementCard?.stageAbility
    ? validateEnergyPayment(
        stagePlacementCard.stageAbility.placementCost,
        match.game.players[match.viewerPlayerId].supportArea,
        stagePlacement?.paymentIds ?? [],
      )
    : { valid: false, reason: '場景卡已不存在。' }
  const stagePlacementCandidates = match.game.players[match.viewerPlayerId].supportArea
    .filter((support) => !support.rested)
    .map((support) => support.card)
  const openStagePlacement = (instanceId: string) => {
    const card = playerHand.find((candidate) => candidate.instanceId === instanceId)
    if (!card?.stageAbility || !canPlayStage(match.game, match.viewerPlayerId, instanceId)) {
      match.setMessage('目前無法放置場景卡。')
      return
    }
    setStagePlacement({ instanceId, paymentIds: [] })
  }
  const toggleStagePlacementPayment = (instanceId: string) => {
    setStagePlacement((current) => {
      if (!current || !stagePlacementCard?.stageAbility) return current
      const total = getEnergyCostTotal(stagePlacementCard.stageAbility.placementCost)
      const paymentIds = current.paymentIds.includes(instanceId)
        ? current.paymentIds.filter((id) => id !== instanceId)
        : current.paymentIds.length < total
          ? [...current.paymentIds, instanceId]
          : current.paymentIds
      return { ...current, paymentIds }
    })
  }
  const confirmStagePlacement = () => {
    if (!stagePlacementCard?.stageAbility || !stagePlacement || !stagePlacementValidation.valid) {
      return
    }
    const { instanceId, paymentIds } = stagePlacement
    match.dispatch(
      {
        kind: 'play-stage',
        playerId: match.viewerPlayerId,
        instanceId,
        paymentIds,
      },
      `${stagePlacementCard.name}已放置到場景區。`,
      () => setStagePlacement(null),
    )
  }
  const specialPlaySourceCard = playerHand.find(
    (card) => card.instanceId === specialPlaySourceId,
  ) ?? null
  const specialPlayCandidates =
    specialPlaySourceCard?.type === 'cookie' &&
    specialPlaySourceCard.skill?.specialPlayCost
      ? getTrashBattleCookieCostCandidates(
          specialPlaySourceCard.skill.specialPlayCost,
          match.game.players[match.viewerPlayerId].battleArea,
        )
      : []
  const specialPlayCandidateCount =
    specialPlaySourceCard?.skill?.specialPlayCost?.trashBattleCookie?.count ?? 1
  const toggleSpecialPlayCandidate = (instanceId: string) => {
    setSpecialPlayCandidateIds((current) => {
      if (current.includes(instanceId)) {
        return current.filter((id) => id !== instanceId)
      }
      return current.length < specialPlayCandidateCount
        ? [...current, instanceId]
        : current
    })
  }
  const handleSpecialPlayConfirm = () => {
    if (
      !specialPlaySourceCard ||
      specialPlayCandidateIds.length !== specialPlayCandidateCount ||
      specialPlayCandidateIds.some(
        (candidateId) =>
          !specialPlayCandidates.some(
            (candidate) => candidate.card.instanceId === candidateId,
          ),
      ) ||
      !canSpecialPlayCookie(
        match.game,
        match.viewerPlayerId,
        specialPlaySourceCard.instanceId,
      )
    ) {
      return
    }

    const sourceInstanceId = specialPlaySourceCard.instanceId
    match.dispatch(
      {
        kind: 'deploy-cookie',
        playerId: match.viewerPlayerId,
        instanceId: sourceInstanceId,
        specialPlayCookieInstanceIds: specialPlayCandidateIds,
      },
      '特殊登場已支付，接續登場結算。',
      (nextGame) => {
        setSpecialPlaySourceId(null)
        setSpecialPlayCandidateIds([])
        if (nextGame.pendingRefresh) return
        pending.beginCookieSkill(
          nextGame,
          nextGame.players[match.viewerPlayerId].battleArea.find(
            (cookie) => cookie.card.instanceId === sourceInstanceId,
          )?.card,
          match.viewerPlayerId,
          'on-play',
          'On Play 特殊登場',
          true,
        )
      },
    )
  }
  const optionalCostAttackPrompt =
    match.game.pendingEffectOrder &&
    !match.game.pendingEffectOrder.resolvedOrder
      ? null
      : getOptionalCostAttackPrompt(match.game, match.viewerPlayerId)

  const pe = pending.pendingEffect
  const showCancelSkill =
    pe !== null &&
    !pe.skillActivated &&
    pe.trigger === 'activate' &&
    (pe.sourceKind === 'cookie' ||
      pe.sourceKind === 'item' ||
      pe.sourceKind === 'stage')

  const { activeSelectedHandCardId, setSelectedHandCardId } =
    useHandSelectionDismissal(playerHand, closeResourcePopover)
  const opponentSourcePreviewCard =
    actionStatus.mode === 'opponent-thinking'
      ? findCardInGame(match.game, actionStatus.sourceCard?.instanceId) ?? null
      : null
  const opponentPreviewCard = hoveredOpponentCard ?? opponentSourcePreviewCard
  const flipPreview = useFlipCardPreview(
    match.game.pendingBattle,
    match.viewerPlayerId,
  )
  const centerPreviewCard =
    actionStatus.mode === 'opponent-thinking' ||
    actionStatus.mode === 'resolving' ||
    actionStatus.mode === 'awaiting-opponent-decision'
      ? findCardInGame(match.game, actionStatus.sourceCard?.instanceId) ?? null
      : null

  const isPlayerTurn = match.game.activePlayerId === match.viewerPlayerId
  const attentionState = deriveAttentionState({
    mode: actionStatus.mode,
    isPlayerTurn,
  })
  useAttentionIndicator(isPlayerTurn, true)
  const autoPassDefense = useAutoPassDefense({
    game: match.game,
    viewerPlayerId: match.viewerPlayerId,
    disabled:
      match.animations.isPlaying ||
      Boolean(
        match.selectedTrapId ||
          match.selectedBlockerId ||
          match.selectedAttackResponseId ||
          match.pendingResponseMode,
      ),
    dispatch: match.dispatch,
  })

  const gameResult = match.game.result
  const resultWinnerName = gameResult
    ? match.game.players[gameResult.winnerId].name
    : undefined

  const shouldRenderEffectPanel = Boolean(
    (!match.animations.isPlaying && pending.pendingEffect) ||
      pending.effectHistory.length > 0 ||
      optionalCostAttackPrompt,
  )
  const shouldMountBattleResponseModals =
    !match.animations.isPlaying && Boolean(match.game.pendingBattle)
  const shouldMountDamageEffectModals =
    !match.animations.isPlaying &&
    Boolean(
      pending.faintActive ||
        pending.afterDamageActive ||
        match.game.pendingFaintEffects?.length ||
        match.game.pendingAfterDamageEffects?.length,
    )
  const shouldMountPendingDecisionModalHost =
    !match.animations.isPlaying &&
    Boolean(
      match.game.pendingInspectDeck ||
        match.game.pendingRevealTopDeck ||
        (match.game.pendingEffectOrder &&
          !match.game.pendingEffectOrder.resolvedOrder) ||
        match.game.pendingDrawUpTo ||
        match.game.pendingExtraDeckAttack ||
        match.game.pendingOpponentHandDiscard ||
        match.game.pendingOpponentRestSupport ||
        match.game.pendingReplacement ||
        match.game.pendingRefresh ||
        match.game.pendingStageTrigger ||
        match.game.pendingAbilityEffect?.pendingPlace ||
        match.game.pendingAbilityEffect?.pendingReorderHp,
    )
  const shouldMountInformationModals = Boolean(
    ai.pendingAiDecision?.revealedCard ||
      ai.pendingAiDecision?.revealedCards?.length ||
      dialogs.inspectedCard ||
      dialogs.inspectedDiscardPlayerId ||
      dialogs.inspectedHpPile ||
      dialogs.showPause ||
      dialogs.showDeckList,
  )

  const topBattleRowProps: BattleRowProps = {
    openingHandPending: match.openingHandPending,
    game: match.game,
    playerId: match.opponentId,
    position: 'top',
    selectedAttackerId: match.selectedAttackerId,
    attackTargetingActive: Boolean(match.selectedAttackerId),
    effectTargetIds: pending.effectTargetIds,
    breakEffectTargetIds: pending.breakEffectTargetIds,
    selectedEffectTargetIds: pending.selectedEffectTargetIds,
    selectedSkillPaymentIds: pending.selectedSkillPaymentIds,
    selectedAttackPaymentIds: selectedAttackPaymentIdSet,
    attackPaymentValid: match.attackPaymentValidation.valid,
    interactionLocked,
    openResourceKind:
      dialogs.resourcePopover?.playerId === match.opponentId
        ? dialogs.resourcePopover.kind
        : null,
    attackShakeId: match.attackShakeId,
    damageFlashId: match.damageFlashId,
    faintAnimIds: match.faintAnimIds,
    drawAnimIds: match.drawAnimIds,
    onAttackTarget: match.handleAttackTarget,
    onAttackTargetUnavailable: match.setMessage,
    onEffectTarget: pending.toggleEffectTarget,
    onInspectCard: dialogs.openCardDetail,
    onInspectDiscard: dialogs.openDiscardPile,
    onHoverCard: setHoveredOpponentCard,
    onFocusCard: setHoveredOpponentCard,
    onToggleResource: (kind) =>
      dialogs.toggleResourcePopover(match.opponentId, kind),
  }

  const bottomBattleRowProps: BattleRowProps = {
    openingHandPending: match.openingHandPending,
    game: match.game,
    playerId: match.viewerPlayerId,
    position: 'bottom',
    selectedAttackerId: match.selectedAttackerId,
    effectTargetIds: pending.effectTargetIds,
    breakEffectTargetIds: pending.breakEffectTargetIds,
    selectedEffectTargetIds: pending.selectedEffectTargetIds,
    selectedSkillPaymentIds: pending.selectedSkillPaymentIds,
    skillPaymentLabel: pending.skillPaymentLabel,
    skillPaymentTargetIds: pending.skillPaymentTargetIds,
    skillCostSupportTargetIds: pending.skillCostSupportTargetIds,
    selectedSkillCostSupportIds: pending.selectedSkillCostSupportToTrashIds,
    selectedSkillTrashBattleCookieIds: pending.selectedSkillTrashBattleCookieIds,
    skillTrashBattleCookieTargetIds: pending.skillTrashBattleCookieTargetIds,
    selectedAttackPaymentIds: selectedAttackPaymentIdSet,
    attackPaymentTargetIds: match.attackPaymentTargetIds,
    selectedTrapPaymentIds: trapPaymentIdSet,
    trapPaymentTargetIds: match.trapPaymentTargetIds,
    onTrapPayment: match.toggleTrapPayment,
    attackPaymentValid: match.attackPaymentValidation.valid,
    interactionLocked,
    selectedHandCardId: activeSelectedHandCardId,
    openResourceKind:
      dialogs.resourcePopover?.playerId === match.viewerPlayerId
        ? dialogs.resourcePopover.kind
        : null,
    attackShakeId: match.attackShakeId,
    damageFlashId: match.damageFlashId,
    faintAnimIds: match.faintAnimIds,
    drawAnimIds: match.drawAnimIds,
    onSelectAttacker: (instanceId) => {
      match.setSelectedAttackerId(instanceId)
      match.setSelectedAttackPaymentIds([])
      match.setMessage('選擇支援卡支付攻擊費用。')
    },
    onEffectTarget: pending.toggleEffectTarget,
    onPlaceSupport: (instanceId) =>
      match.dispatch(
        [
          {
            kind: 'place-support',
            playerId: match.activePlayer.id,
            instanceId,
          },
          { kind: 'advance-phase', playerId: match.activePlayer.id },
        ],
        '已將卡牌配置到支援區，進入主要階段。',
      ),
    onSkillPayment: pending.toggleSkillPayment,
    onSkillCostSupport: pending.toggleSkillCostSupport,
    onSkillTrashBattleCookie: pending.toggleSkillTrashBattleCookie,
    onAttackPayment: match.toggleAttackPayment,
    onActivateSkill: (instanceId) => {
      // 一般技能來源在戰鬥區；BS3-025 這類 fromBreakArea 技能來源在休息區。
      const card =
        match.activePlayer.battleArea.find(
          (cookie) => cookie.card.instanceId === instanceId,
        )?.card ??
        match.activePlayer.breakArea.find(
          (breakCard) => breakCard.instanceId === instanceId,
        )
      pending.beginCookieSkill(
        match.game,
        card,
        match.activePlayer.id,
        'activate',
        'Activate 主動發動',
      )
    },
    onDeployCookie: (instanceId) =>
      match.dispatch(
        {
          kind: 'deploy-cookie',
          playerId: match.activePlayer.id,
          instanceId,
        },
        '新餅乾已登場並配置 HP。',
        (nextGame) => {
          if (nextGame.pendingRefresh) return
          pending.beginCookieSkill(
            nextGame,
            nextGame.players[match.activePlayer.id].battleArea.find(
              (cookie) => cookie.card.instanceId === instanceId,
            )?.card,
            match.activePlayer.id,
            'on-play',
            'OnPlay 登場觸發',
            true,
          )
        },
      ),
    onPlayExtraDeckCookie: (instanceId) =>
      match.dispatch(
        {
          kind: 'play-extra-deck-cookie',
          playerId: match.activePlayer.id,
          instanceId,
        },
        '已宣告 EXTRA 登場，請依畫面完成後續操作。',
        (nextGame) => {
          if (nextGame.pendingRefresh) return
          pending.beginCookieSkill(
            nextGame,
            nextGame.players[match.activePlayer.id].battleArea.find(
              (cookie) => cookie.card.instanceId === instanceId,
            )?.card,
            match.activePlayer.id,
            'on-play',
            'OnPlay 登場觸發',
            true,
          )
        },
      ),
    onSpecialPlayCookie: (instanceId) => {
      setSpecialPlaySourceId(instanceId)
      setSpecialPlayCandidateIds([])
    },
    onPlayItem: (instanceId) => {
      if (!canPlayItem(match.game, match.activePlayer.id, instanceId)) {
        match.setMessage('目前無法使用物品卡。')
        return
      }
      const card = match.activePlayer.hand.find(
        (candidate) => candidate.instanceId === instanceId,
      )
      if (card?.item) {
        pending.beginCardAbility(card, card.item, 'item', '使用物品')
      }
    },
    onPlayStage: openStagePlacement,
    onActivateStage: () => {
      const stage = match.activePlayer.stage
      const ability = stage?.card.stageAbility
      if (!stage || !ability || !canActivateStage(match.game, match.activePlayer.id)) return

      // Special-victory stages such as BS3-121 have no ordinary effects to
      // show in EffectPanel. Resolve their Activate through the normal game
      // command so the condition and five-colour payment stay authoritative
      // in the rules engine instead of being rejected as an empty effect list.
      if (ability.specialVictory && ability.effects.length === 0) {
        const paymentIds = selectEnergyPayment(
          ability.cost.energy ?? ability.cost,
          match.activePlayer.supportArea,
        )
        if (!paymentIds) return
        match.dispatch(
          {
            kind: 'activate-stage',
            playerId: match.activePlayer.id,
            paymentIds,
          },
          `${stage.card.name}已發動特殊勝利。`,
        )
        return
      }

      pending.beginCardAbility(stage.card, ability, 'stage', '啟動場景')
    },
    onSelectHandCard: setSelectedHandCardId,
    onToggleResource: (kind) =>
      dialogs.toggleResourcePopover(match.viewerPlayerId, kind),
    onInspectCard: dialogs.openCardDetail,
    onInspectDiscard: dialogs.openDiscardPile,
    onHoverCard: setHoveredCard,
    onFocusCard: setHoveredCard,
  }

  return (
    <main
      className="game-shell"
      data-motion={match.animations.reducedMotion ? 'reduced' : match.animations.speed}
      data-attention-state={attentionState}
      data-bs4-condition-card={
        testStateConfig?.kind === 'bs4-condition'
          ? testStateConfig.cardNumber
          : undefined
      }
      data-bs4-condition-result={
        testStateConfig?.kind === 'bs4-condition'
          ? testStateConfig.conditionMet
            ? 'met'
            : 'unmet'
          : undefined
      }
    >
      <div className="board-texture" />

      <MatchToolbar
        onReset={() => {
          if (!window.confirm('重新開始會結束目前對局，尚未匯出的紀錄將會清除。確定重新開始？')) return
          resetGame(
            match.deckConfig,
            `我方 ${deckChoiceLabel[match.deckConfig.player]} vs AI ${deckChoiceLabel[match.deckConfig.ai]} 新對局。`,
          )
        }}
        onPause={dialogs.openPause}
      />

      <StatusToast message={match.message} />
      {currentTutorialMission && (
        <Suspense fallback={null}>
          <TutorialMissionBanner
            mission={currentTutorialMission}
            game={match.game}
            onNextStage={(nextId) => {
              if (onStartTutorial) {
                onStartTutorial(nextId)
              }
            }}
            onReturnToMenu={onReturnToMenu}
          />
        </Suspense>
      )}
      {!match.animations.isPlaying && (
        <ResolutionBreadcrumb
          game={match.game}
          viewerPlayerId={match.viewerPlayerId}
        />
      )}

      <BattleLogSidebar
        entries={match.game.commandLog ?? []}
        playerNames={{
          'player-one': match.game.players['player-one'].name,
          'player-two': match.game.players['player-two'].name,
        }}
        onExportReplay={exportBattleReplay}
      />

      <BattleTable
        animation={match.animations}
        ariaLabel="Braverse 對戰桌"
        topBattleRow={topBattleRowProps}
        bottomBattleRow={bottomBattleRowProps}
        attackPreviewArrow={{
          sourceInstanceId:
            match.selectedAttackerId ??
            match.game.pendingBattle?.attackerInstanceId ??
            (actionStatus.mode === 'opponent-thinking'
              ? actionStatus.sourceCard?.instanceId ?? null
              : null),
          targetInstanceIds: actionStatus.attackTargetInstanceIds ?? [],
          label:
            match.selectedAttackerId ||
            match.game.pendingBattle ||
            actionStatus.headline.includes('攻擊')
              ? '攻擊宣告'
              : '目標選擇',
        }}
        previewCard={flipPreview.card ?? hoveredCard ?? opponentPreviewCard}
        previewContextLabel={
          flipPreview.card
            ? 'FLIP 效果觸發 · 點擊預覽外側關閉'
            : hoveredCard || hoveredOpponentCard || !opponentSourcePreviewCard
              ? undefined
              : '對手目前操作'
        }
        onDismissPreview={flipPreview.card ? flipPreview.dismiss : undefined}
        attackPaymentPanel={
          match.selectedAttacker && !pending.pendingEffect
            ? {
                attackerName: match.selectedAttacker.card.name,
                attackCost: match.selectedAttackCost,
                selectedPaymentCount: match.selectedAttackPaymentIds.length,
                isValid: match.attackPaymentValidation.valid,
                validationReason: match.attackPaymentValidation.reason,
                onCancel: () => {
                  match.setSelectedAttackerId(null)
                  match.setSelectedAttackPaymentIds([])
                  match.setMessage('已取消攻擊。')
                },
              }
            : null
        }
        centerPreview={
          centerPreviewCard
            ? { card: centerPreviewCard, label: actionStatus.headline }
            : null
        }
      />

      <PhaseRail
        phase={match.game.phase}
        turnNumber={match.game.turnNumber}
        isPlayerTurn={isPlayerTurn}
        disabled={
          phaseDisabled ||
          match.game.activePlayerId !== match.viewerPlayerId ||
          match.game.phase === 'active' ||
          match.game.phase === 'draw'
        }
        onAdvance={() => {
          if (pending.pendingEffect || faintActive) return
          match.handleAdvancePhase()
        }}
        autoPassDefense={autoPassDefense.enabled}
        onToggleAutoPassDefense={autoPassDefense.toggle}
      />

      {ai.simulationResults && (
        <SimulationReport
          simulationResults={ai.simulationResults}
          seeds={aiSimulationSeeds}
          onClose={ai.dismissSimulation}
        />
      )}

      {shouldRenderEffectPanel && (
        <Suspense fallback={null}>
          <EffectPanel
            pendingEffect={match.animations.isPlaying ? null : pending.pendingEffect}
            currentEffect={currentJsxEffect}
            effectHistory={pending.effectHistory}
            onConfirm={pending.confirmEffect}
            onChooseMode={pending.chooseEffectMode}
            chooseOneModePlayable={pending.chooseOneModePlayable}
            effectConditionMet={pending.currentEffectConditionMet}
            effectSelectionError={pending.effectSelectionError}
            candidateLabels={Object.fromEntries(Object.values(match.game.players).flatMap((player) =>
              player.battleArea.map((cookie, index) => [cookie.card.instanceId, `${player.name}・戰鬥區第 ${index + 1} 張`])))}
            showTargetSelection={!pending.breakAreaCostSelectionPending}
            trashCookieToBreakAreaCandidates={pending.skillTrashCookieToBreakAreaCandidates}
            selectedTrashCookieToBreakAreaIds={pending.selectedSkillTrashCookieToBreakAreaIds}
            onToggleTrashCookieToBreakArea={pending.toggleSkillTrashCookieToBreakArea}
            trashCookieToBreakAreaCost={pending.trashCookieToBreakAreaCost}
            handToBreakAreaCandidates={pending.skillHandToBreakAreaCandidates}
            selectedHandToBreakAreaIds={pending.selectedSkillHandToBreakAreaIds}
            onToggleHandToBreakArea={pending.toggleSkillHandToBreakArea}
            handToBreakAreaCost={pending.handToBreakAreaCost}
            trashToDeckBottomCandidates={pending.skillTrashToDeckBottomCandidates}
            selectedTrashToDeckBottomIds={pending.selectedSkillTrashToDeckBottomIds}
            onToggleTrashToDeckBottom={pending.toggleSkillTrashToDeckBottom}
            trashToDeckBottomCost={pending.trashToDeckBottomCost}
            trashToDeckCandidates={pending.skillTrashToDeckCandidates}
            selectedTrashToDeckIds={pending.selectedSkillTrashToDeckIds}
            onToggleTrashToDeck={pending.toggleSkillTrashToDeck}
            trashToDeckCost={pending.trashToDeckCost}
            onSkip={() => {
              if (pending.pendingEffect?.sourceKind === 'attack') {
                pending.skipAttackEffect()
              } else {
                pending.skipOptionalSkill()
              }
            }}
            onCancel={pending.cancelPendingSkill}
            candidateCards={[
              ...pending.effectTargetCandidates.map((c) => c.card),
              ...pending.nonBattleEffectCandidateCards,
              ...pending.breakToTrashCandidates,
              ...pending.breakToBattleCandidates,
              ...pending.supportToBattleCandidates,
              ...pending.breakToHandBySumCandidates,
              ...pending.handToBreakBySumCandidates,
              ...pending.trashToHandCandidates,
              ...pending.trashToDeckCandidates,
            ]}
            onToggleCandidate={pending.toggleEffectTarget}
            onSetTargetAmount={pending.setEffectTargetAmount}
            restSupportCandidates={
              pending.restSupportAndDamageSupportCandidates
            }
            damageTargetCandidates={
              pending.restSupportAndDamageTargetCandidates
            }
            costSupportCandidates={
              pending.pendingEffect && !pending.pendingEffect.skillActivated
                ? pending.skillCostSupportCandidates.map((s) => s.card)
                : []
            }
            selectedCostSupportIds={pending.selectedSkillCostSupportToTrashIds}
            onToggleCostSupport={pending.toggleSkillCostSupport}
            discardHandCandidates={
              pending.pendingEffect && !pending.pendingEffect.skillActivated
                ? pending.skillCostDiscardHandCandidates
                : []
            }
            selectedDiscardHandIds={pending.selectedSkillDiscardHandIds}
            onToggleDiscardHand={pending.toggleSkillDiscardHand}
            discardHandCost={pending.discardHandCost}
            hpToTrashCandidates={
              pending.pendingEffect && !pending.pendingEffect.skillActivated
                ? pending.skillHpToTrashCandidates
                : []
            }
            selectedHpToTrashTargetIds={pending.selectedSkillHpToTrashTargetIds}
            onToggleHpToTrash={pending.toggleSkillHpToTrash}
            hpToTrashCost={pending.hpToTrashCost}
            hpToTrashSharedTotal={pending.hpToTrashSharedTotal}
            hpToTrashSelectionSatisfied={pending.hpToTrashSelectionSatisfied}
            showCancelSkill={showCancelSkill}
            energyPaymentValid={pending.skillEnergyPaymentValid}
            paymentCandidates={
              pending.pendingEffect && !pending.pendingEffect.skillActivated
                ? match.game.players[pending.pendingEffect.context.sourcePlayerId].supportArea
                    .filter((support) =>
                      pending.skillPaymentTargetIds.has(support.card.instanceId),
                    )
                    .map((support) => support.card)
                : []
            }
            selectedPaymentIds={pending.selectedSkillPaymentIds}
            onTogglePayment={pending.toggleSkillPayment}
            trashBattleCookieCandidates={pending.skillTrashBattleCookieCandidates}
            selectedTrashBattleCookieIds={pending.selectedSkillTrashBattleCookieIds}
            onToggleTrashBattleCookie={pending.toggleSkillTrashBattleCookie}
            trashBattleCookieCost={
              pending.pendingEffect?.skill.cost.trashBattleCookie?.count ?? 0
            }
            battleCookieToHandCandidates={
              pending.pendingEffect && !pending.pendingEffect.skillActivated
                ? pending.skillBattleToHandCandidates
                : []
            }
            selectedBattleToHandIds={pending.selectedSkillBattleToHandIds}
            onToggleBattleToHand={pending.toggleSkillBattleToHand}
            battleCookieToHandCost={pending.battleToHandCost}
            positionCostCandidates={pending.positionCostCandidates}
            selectedPositionCostTargetIds={pending.selectedPositionCostTargetIds}
            onTogglePositionCost={pending.togglePositionCost}
            positionCost={pending.positionCost}
            optionalCostAttack={
              optionalCostAttackPrompt
                ? {
                    ...optionalCostAttackPrompt,
                    onSkip: () => {
                      match.dispatch(
                        {
                          kind: 'resolve-optional-cost-attack',
                          playerId: match.viewerPlayerId,
                          action: 'skip',
                        },
                        optionalCostAttackPrompt.conditionalSourcePlay
                          ? '未支付技能登場代價，來源與底牌維持原位。'
                          : optionalCostAttackPrompt.resolution === 'ability'
                          ? '已略過Then 可選效果。'
                          : '已略過攻擊後續效果。',
                      )
                    },
                    onPay: (
                      discardIds,
                      targetIds,
                      paymentIds,
                      supportToHandIds,
                      hpToTrashIds,
                      trashToDeckIds,
                      hpToHandIds,
                      supportToTrashIds = [],
                      positionCostTargetIds = [],
                      cookieToBreakAreaIds = [],
                    ) => {
                      match.dispatch(
                        {
                          kind: 'resolve-optional-cost-attack',
                          playerId: match.viewerPlayerId,
                          action: 'pay',
                          discardCardIds: discardIds,
                          targetIds,
                          paymentIds,
                          supportToHandIds,
                          hpToTrashIds,
                          trashToDeckIds,
                          hpToHandIds,
                          supportToTrashIds,
                          positionCostTargetIds,
                          cookieToBreakAreaIds,
                        },
                        optionalCostAttackPrompt.extraDeckEntry
                          ? '已支付 EXTRA 登場代價，餅乾已登場並配置 HP。'
                          : optionalCostAttackPrompt.conditionalSourcePlay
                            ? '已支付技能登場代價，接續同一張底牌登場。'
                          : optionalCostAttackPrompt.resolution === 'ability'
                            ? '已支付技能 Then 費用。'
                          : '已支付攻擊後續效果費用。',
                      )
                    },
                  }
                : null
            }
          />
        </Suspense>
      )}

      {match.setupStep && (match.openingHandPending || !match.animations.isPlaying) && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <OpeningSetupModal
            rpsResult={match.rpsResult}
            step={match.setupStep as OpeningSetupStep}
            message={match.setupMessage}
            hand={match.game.players[match.viewerPlayerId].hand}
            deckConfig={match.deckConfig}
            onSelectDeck={match.handleDeckSelection}
            onRps={match.handleRps}
            onChooseFirstPlayer={(playerFirst) =>
              match.beginOrderedSetup(
                playerFirst ? 'player-one' : 'player-two',
              )
            }
            onMulligan={match.handlePlayerMulligan}
            onSelectStartingCookie={match.handleStartingCookie}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
        {shouldMountBattleResponseModals && <BattleResponseModals match={match} />}

        {shouldMountDamageEffectModals && <DamageEffectModals match={match} pending={pending} />}

        {shouldMountPendingDecisionModalHost && <PendingDecisionModalHost match={match} pending={pending} />}

        {handInspectionResult && (
          <HandInspectionModal result={handInspectionResult} />
        )}

        {shouldMountInformationModals && (
          <InformationModals match={match} ai={ai} dialogs={dialogs} />
        )}

        {stagePlacementCard?.stageAbility && stagePlacement && (
          <StagePlacementModal
            card={stagePlacementCard}
            placementCost={stagePlacementCard.stageAbility.placementCost}
            paymentCandidates={stagePlacementCandidates}
            selectedPaymentIds={stagePlacement.paymentIds}
            paymentValid={stagePlacementValidation.valid}
            paymentValidationReason={stagePlacementValidation.reason}
            onTogglePayment={toggleStagePlacementPayment}
            onCancel={() => setStagePlacement(null)}
            onConfirm={confirmStagePlacement}
          />
        )}

        {specialPlaySourceCard && specialPlayCandidates.length > 0 && (
          <SpecialPlayModal
            sourceCard={specialPlaySourceCard}
            candidates={specialPlayCandidates}
            requiredCandidateCount={specialPlayCandidateCount}
            selectedCandidateIds={specialPlayCandidateIds}
            onToggleCandidate={toggleSpecialPlayCandidate}
            onCancel={() => {
              setSpecialPlaySourceId(null)
              setSpecialPlayCandidateIds([])
            }}
            onConfirm={handleSpecialPlayConfirm}
          />
        )}
      </Suspense>

      {gameResult && !match.animations.isPlaying && battleLogReviewReason === null && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <ResultModal
            winnerName={resultWinnerName ?? ''}
            loserId={gameResult.loserId}
            viewerPlayerId={match.viewerPlayerId}
            reason={gameResult.reason}
            turnNumber={match.game.turnNumber}
            deckSummary={match.deckConfig.player === 'custom' ? match.selectedCustomDeck?.name : deckChoiceLabel[match.deckConfig.player]}
            onReviewLog={(reasonText) => setBattleLogReviewReason(reasonText)}
            onRestart={() => {
              resetGame(
                match.deckConfig,
                `我方 ${deckChoiceLabel[match.deckConfig.player]} vs AI ${deckChoiceLabel[match.deckConfig.ai]} 新對局。`,
              )
            }}
          />
        </Suspense>
      )}

      {gameResult && battleLogReviewReason !== null && (
        <BattleLogReviewModal
          entries={match.game.commandLog ?? []}
          playerNames={{
            'player-one': match.game.players['player-one'].name,
            'player-two': match.game.players['player-two'].name,
          }}
          winnerName={resultWinnerName}
          resultSummary={battleLogReviewReason}
          turnNumber={match.game.turnNumber}
          onExportReplay={exportBattleReplay}
          onClose={() => setBattleLogReviewReason(null)}
        />
      )}
    </main>
  )
}
