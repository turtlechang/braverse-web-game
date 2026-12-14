import { useEffect, useMemo, useState } from 'react'
import type { GameState, PlayerId } from '../../game/core'
import {
  buildBattleReplayExport,
  canSpecialPlayCookie,
  canPlayStage,
  getEnergyCostTotal,
  hasPendingCardResolution,
  getTrashBattleCookieCostCandidates,
  validateEnergyPayment,
} from '../../game/core'
import { useOnlineMatchController } from '../../hooks/useOnlineMatchController'
import type {
  OnlineConnectionMode,
  OpponentReconnectingState,
} from '../../hooks/useOnlineMatch'
import { useOnlinePendingEffect } from '../../hooks/useOnlinePendingEffect'
import { useMatchDialogs } from '../../hooks/useMatchDialogs'
import { useHandSelectionDismissal } from '../../hooks/useHandSelectionDismissal'
import { deriveInteractionLocked } from '../../hooks/deriveInteractionLocked'
import { useFlipCardPreview } from '../../hooks/useFlipCardPreview'
import { useAttentionIndicator } from '../../hooks/useAttentionIndicator'
import { useAutoPassDefense } from '../../hooks/useAutoPassDefense'
import { downloadBattleReplay } from '../downloadBattleReplay'
import { deriveAttentionState } from '../panels/attentionState'
import { BattleTable } from './BattleTable'
import type { BattleRowProps } from './BattleRow'
import { PhaseRail } from '../layout/PhaseRail'
import { findCardInGame } from './publicCardLookup'
import { StatusToast } from '../panels/InteractionOverlays'
import { ResolutionBreadcrumb } from '../panels/ResolutionBreadcrumb'
import { RemoteActionBanner } from '../panels/RemoteActionBanner'
import { OnlineActivityFeed } from '../panels/OnlineActivityFeed'
import { BattleLogReviewModal } from '../panels/BattleLogSidebar'
import { deriveActionStatus } from '../panels/actionStatus'
import { buildActionProgress } from '../panels/actionProgress'
import { EffectPanel } from '../effects/EffectPanel'
import { getOptionalCostAttackPrompt } from '../modals/optionalCostAttackPrompt'
import { BattleResponseModals } from './BattleResponseModals'
import { DamageEffectModals } from './DamageEffectModals'
import { PendingDecisionModalHost } from './PendingDecisionModalHost'
import { HandInspectionModal } from './HandInspectionModal'
import { CardDetailModal } from '../modals/CardDetailModal'
import { CardPileModal } from '../modals/CardPileModal'
import { ResultModal } from '../modals/ResultModal'
import { SpecialPlayModal } from '../modals/SpecialPlayModal'
import { StagePlacementModal } from '../modals/StagePlacementModal'
import type { GameCard } from '../../game/core'
import type {
  AttackSelectionPreview,
  OnlineOpeningAction,
  OnlineOpeningSnapshot,
  PublicIntent,
  PublicIntentDraft,
  PublicTargetScope,
} from '../../net/onlineProtocol'
import { OnlineOpeningOverlay } from './OnlineOpeningOverlay'

const publicTargetScopeFor = (kind: string | undefined): PublicTargetScope => {
  if (kind === 'opponent-battle-to-trash' || kind === 'damage') {
    return 'opponent-battle-cookie'
  }
  if (
    kind === 'support-to-trash' ||
    kind === 'support-to-hand' ||
    kind === 'flip-to-support' ||
    kind === 'support-to-battle'
  ) {
    return 'support'
  }
  if (kind === 'break-to-trash' || kind === 'break-to-battle') return 'break'
  if (kind === 'field-to-trash') return 'public-card'
  return 'public-card'
}

export interface OnlineBattleViewProps {
  game: GameState
  viewerPlayerId: PlayerId
  seed?: number | null
  roomCode: string | null
  sendCommand: (command: import('../../game').GameCommand) => void
  sendAttackSelection: (selection: AttackSelectionPreview) => void
  opponentAttackSelection: AttackSelectionPreview
  publicIntent?: PublicIntent | null
  openingSnapshot: OnlineOpeningSnapshot | null
  commandRejectedReason: string | null
  sendOpeningAction: (action: OnlineOpeningAction) => void
  sendPublicIntent?: (intent: PublicIntentDraft) => void
  clearPublicIntent?: (intentId?: string) => void
  connectionNotice?: string | null
  connectionMode?: OnlineConnectionMode
  reconnecting?: boolean
  opponentReconnecting?: OpponentReconnectingState | null
  onLeave: () => void
}

/**
 * 線上對戰的正式戰場畫面,重用 BattleRow/EffectPanel/BattleResponseModals/
 * DamageEffectModals/PendingDecisionModals 等本地既有的展示型元件,只是背後
 * 的狀態來源換成 useOnlineMatchController/useOnlinePendingEffect(伺服器
 * 遮罩版 GameState + dispatch 送指令到伺服器)。
 *
 * 範圍上刻意先不做的部分(已知縮小範圍,非 bug):
 * - MatchToolbar(重新開始/查看官方牌組/暫停資訊)、InformationModals
 *   (卡牌詳情/棄牌堆/HP堆/牌組清單)這些輔助資訊面板——不影響核心對戰
 *   流程,先不搬過來。
 * - 技能/道具/場景卡代價自動付款(見 useOnlinePendingEffect 的說明),
 *   目標選擇只支援一般 target 選擇器的效果類型。
 */
export function OnlineBattleView({
  game,
  viewerPlayerId,
  seed = null,
  roomCode,
  sendCommand,
  sendAttackSelection,
  opponentAttackSelection,
  publicIntent = null,
  openingSnapshot,
  commandRejectedReason,
  sendOpeningAction,
  sendPublicIntent,
  clearPublicIntent,
  connectionNotice = null,
  connectionMode = null,
  reconnecting = false,
  opponentReconnecting = null,
  onLeave,
}: OnlineBattleViewProps) {
  const [hoveredCard, setHoveredCard] = useState<GameCard | null>(null)
  const [hoveredOpponentCard, setHoveredOpponentCard] = useState<GameCard | null>(null)
  const [specialPlaySourceId, setSpecialPlaySourceId] = useState<string | null>(null)
  const [specialPlayCandidateIds, setSpecialPlayCandidateIds] = useState<string[]>([])
  const [battleLogReviewReason, setBattleLogReviewReason] = useState<string | null>(null)
  const [stagePlacement, setStagePlacement] = useState<{
    instanceId: string
    paymentIds: string[]
  } | null>(null)
  const dialogs = useMatchDialogs()
  const { closeResourcePopover } = dialogs

  const isPlayerTurn = game.activePlayerId === viewerPlayerId

  const match = useOnlineMatchController({
    game,
    viewerPlayerId,
    sendCommand,
    synchronizing: connectionMode === "syncing" || reconnecting,
    seed,
  })
  const handleExportReplay = (): boolean => {
    const downloaded = downloadBattleReplay(
      buildBattleReplayExport({
        state: game,
        mode: 'online',
        viewerId: viewerPlayerId,
        source: 'production',
        decks: { playerOne: 'unknown', playerTwo: 'unknown' },
        seed,
      }),
    )
    match.setMessage(
      downloaded ? '公開 AI 覆盤 JSON 已下載。' : '無法下載 AI 覆盤 JSON。',
    )
    return downloaded
  }
  const inspectedEquippedCards = (() => {
    const card = dialogs.inspectedCard
    if (!card || card.type !== 'cookie') return undefined
    for (const player of Object.values(game.players)) {
      const cookie = player.battleArea.find(
        (c) => c.card.instanceId === card.instanceId,
      )
      if (cookie?.equippedCards?.length) return cookie.equippedCards
    }
    return undefined
  })()
  const pending = useOnlinePendingEffect({
    game,
    viewerPlayerId,
    dispatch: match.dispatch,
    hasFaint: match.hasFaint,
    hasAfterDamage: match.hasAfterDamage,
    setInspectedHpPile: dialogs.openHpPile,
  })

  const opponentId = match.opponentId
  const viewerPlayer = game.players[viewerPlayerId]
  const handInspectionResult = game.handInspectionResults?.[viewerPlayerId]
  const stagePlacementCard = stagePlacement
    ? viewerPlayer.hand.find((card) => card.instanceId === stagePlacement.instanceId) ?? null
    : null
  const stagePlacementValidation = stagePlacementCard?.stageAbility
    ? validateEnergyPayment(
        stagePlacementCard.stageAbility.placementCost,
        viewerPlayer.supportArea,
        stagePlacement?.paymentIds ?? [],
      )
    : { valid: false, reason: '場景卡已不存在。' }
  const stagePlacementCandidates = viewerPlayer.supportArea
    .filter((support) => !support.rested)
    .map((support) => support.card)
  const openStagePlacement = (instanceId: string) => {
    const card = viewerPlayer.hand.find((candidate) => candidate.instanceId === instanceId)
    if (!card?.stageAbility || !canPlayStage(game, viewerPlayerId, instanceId)) {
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
        playerId: viewerPlayerId,
        instanceId,
        paymentIds,
      },
      `${stagePlacementCard.name}已放置到場景區。`,
      () => setStagePlacement(null),
    )
  }
  const specialPlaySourceCard = viewerPlayer.hand.find(
    (card) => card.instanceId === specialPlaySourceId,
  ) ?? null
  const specialPlayCandidates =
    specialPlaySourceCard?.type === 'cookie' &&
    specialPlaySourceCard.skill?.specialPlayCost
      ? getTrashBattleCookieCostCandidates(
          specialPlaySourceCard.skill.specialPlayCost,
          viewerPlayer.battleArea,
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
      !canSpecialPlayCookie(game, viewerPlayerId, specialPlaySourceCard.instanceId)
    ) {
      return
    }

    match.dispatch(
      {
        kind: 'deploy-cookie',
        playerId: viewerPlayerId,
        instanceId: specialPlaySourceCard.instanceId,
        specialPlayCookieInstanceIds: specialPlayCandidateIds,
      },
      '特殊登場已支付，接續登場結算。',
    )
    setSpecialPlaySourceId(null)
    setSpecialPlayCandidateIds([])
  }
  const { activeSelectedHandCardId, setSelectedHandCardId } =
    useHandSelectionDismissal(viewerPlayer.hand, closeResourcePopover)
  const actionStatus = deriveActionStatus({
    game,
    viewerPlayerId,
    publicIntent,
    opponentAttackSelection,
    local: {
      pendingEffect: pending.pendingEffect,
      pendingSourceCard: pending.abilityCostDraft?.card,
      selectedAttackerId: match.selectedAttackerId,
      attackPaymentValid: match.attackPaymentValidation.valid,
      connectionMode: connectionMode ?? undefined,
      connectionNotice,
    },
  })

  const attentionState = deriveAttentionState({
    mode: actionStatus.mode,
    isPlayerTurn,
  })
  useAttentionIndicator(isPlayerTurn, true)
  const autoPassDefense = useAutoPassDefense({
    game,
    viewerPlayerId,
    disabled:
      match.animations.isPlaying ||
      connectionMode === 'syncing' ||
      reconnecting ||
      Boolean(
        match.selectedTrapId ||
          match.selectedBlockerId ||
          match.selectedAttackResponseId ||
          match.pendingResponseMode,
      ),
    dispatch: match.dispatch,
  })

  useEffect(() => {
    sendAttackSelection({
      attackerInstanceId: match.selectedAttackerId,
      supportPaymentIds: match.selectedAttackPaymentIds,
    })
  }, [
    match.selectedAttackerId,
    match.selectedAttackPaymentIds,
    sendAttackSelection,
  ])

  const pendingBattle = game.pendingBattle
  const flipPreview = useFlipCardPreview(pendingBattle, viewerPlayerId)
  const optionalCostAttackPrompt =
    game.pendingEffectOrder && !game.pendingEffectOrder.resolvedOrder
      ? null
      : getOptionalCostAttackPrompt(game, viewerPlayerId)

  const selectedAttackPaymentIdSet = new Set(match.selectedAttackPaymentIds)
  const opponentAttackPaymentIdSet = new Set(
    opponentAttackSelection.supportPaymentIds,
  )
  const trapPaymentIdSetOnline = new Set(match.selectedTrapPaymentIds)
  const effectTargetIds = new Set(
    pending.candidateCards.map((card) => card.instanceId),
  )
  const selectedEffectTargetIds = new Set(pending.selectedTargetIds)
  const opponentIntentTargetIds = new Set(
    publicIntent?.highlightedTargetInstanceIds ?? [],
  )
  const selectedDraftPaymentKey = [...pending.selectedDraftPaymentIds]
    .sort()
    .join(',')
  const selectedDraftTargetKey = pending.selectedTargetIds.join(',')
  const selectedAttackRequiredPayment = getEnergyCostTotal(match.selectedAttackCost)

  const localPublicIntentDraft = useMemo<PublicIntentDraft | null>(() => {
    const draft = pending.abilityCostDraft
    if (draft) {
      const cost = draft.ability.cost
      const requiredPayment = pending.draftEnergyTotal
      const selectedPaymentCount = pending.selectedDraftPaymentIds.size
      const requiredCost =
        (cost.discardHand ?? 0) +
        (cost.supportToTrash ?? 0) +
        (cost.supportToHand ?? 0) +
        (cost.trashBattleCookie?.count ?? 0) +
        (cost.trashCookieToBreakArea?.count ?? 0) +
        (cost.handToBreakArea?.count ?? 0)
      const selectedCostCount =
        pending.selectedDraftDiscardHandIds.size +
        pending.selectedDraftCostSupportIds.size +
        pending.selectedDraftTrashBattleCookieIds.size +
        pending.selectedDraftTrashCookieToBreakAreaIds.size +
        pending.selectedDraftHandToBreakAreaIds.size

      if (requiredPayment > 0 && !pending.draftPaymentValid) {
        return {
          type: 'selecting-payment',
          sourceInstanceId: draft.card.instanceId,
          requiredCount: requiredPayment,
          selectedCount: selectedPaymentCount,
          highlightedTargetInstanceIds: selectedDraftPaymentKey
            ? selectedDraftPaymentKey.split(',')
            : [],
          progress: buildActionProgress({
            active: 'payment',
            hasPayment: requiredPayment > 0,
            hasCost: requiredCost > 0,
            hasTarget: pending.candidateCards.length > 0,
          }),
        }
      }

      if (requiredCost > selectedCostCount) {
        return {
          type: 'selecting-hidden-cost',
          sourceInstanceId: draft.card.instanceId,
          requiredCount: requiredCost,
          selectedCount: selectedCostCount,
          publicDescription: '正在選擇發動代價',
          progress: buildActionProgress({
            active: 'cost',
            hasPayment: requiredPayment > 0,
            hasCost: requiredCost > 0,
            hasTarget: pending.candidateCards.length > 0,
          }),
        }
      }

      if (pending.candidateCards.length > 0) {
        const effect = pending.currentEffect as { kind?: string; target?: { max?: number } } | null
        return {
          type: 'selecting-target',
          sourceInstanceId: draft.card.instanceId,
          targetScope: publicTargetScopeFor(effect?.kind),
          requiredCount: effect?.target?.max ?? 1,
          selectedCount: selectedDraftTargetKey
            ? selectedDraftTargetKey.split(',').length
            : 0,
          highlightedTargetInstanceIds: selectedDraftTargetKey
            ? selectedDraftTargetKey.split(',')
            : [],
          progress: buildActionProgress({
            active: 'target',
            hasPayment: requiredPayment > 0,
            hasCost: requiredCost > 0,
            hasTarget: pending.candidateCards.length > 0,
          }),
        }
      }

      return {
        type: 'resolving',
        sourceInstanceId: draft.card.instanceId,
        resolutionLabel: '準備結算效果',
        progress: buildActionProgress({
          active: 'resolve',
          hasPayment: requiredPayment > 0,
          hasCost: requiredCost > 0,
          hasTarget: pending.candidateCards.length > 0,
        }),
      }
    }

    if (match.selectedAttackerId) {
      const requiredPayment = selectedAttackRequiredPayment
      if (!match.attackPaymentValidation.valid) {
        return {
          type: 'selecting-payment',
          sourceInstanceId: match.selectedAttackerId,
          requiredCount: requiredPayment,
          selectedCount: match.selectedAttackPaymentIds.length,
          highlightedTargetInstanceIds: [...match.selectedAttackPaymentIds],
          progress: buildActionProgress({
            active: 'payment',
            hasPayment: requiredPayment > 0,
            hasCost: false,
            hasTarget: true,
          }),
        }
      }
      return {
        type: 'selecting-target',
        sourceInstanceId: match.selectedAttackerId,
        targetScope: 'opponent-battle-cookie',
        requiredCount: 1,
        selectedCount: 0,
        progress: buildActionProgress({
          active: 'target',
          hasPayment: requiredPayment > 0,
          hasCost: false,
          hasTarget: true,
        }),
      }
    }

    if (
      pendingBattle &&
      (pendingBattle.stage === 'trap' || pendingBattle.stage === 'flip') &&
      (pendingBattle.defenderPlayerId === viewerPlayerId ||
        (pendingBattle.damagePlayerId ?? pendingBattle.defenderPlayerId) ===
          viewerPlayerId)
    ) {
      return {
        type: 'awaiting-response',
        responderId: viewerPlayerId,
        responseType: pendingBattle.stage,
        sourceInstanceId: pendingBattle.attackerInstanceId,
        progress: buildActionProgress({
          active: 'response',
          hasPayment: false,
          hasCost: false,
          hasTarget: true,
        }),
      }
    }

    return null
  }, [
    match.selectedAttackerId,
    selectedAttackRequiredPayment,
    match.selectedAttackPaymentIds,
    match.attackPaymentValidation.valid,
    pending.abilityCostDraft,
    pending.candidateCards.length,
    pending.currentEffect,
    pending.draftEnergyTotal,
    pending.draftPaymentValid,
    pending.selectedDraftCostSupportIds.size,
    pending.selectedDraftDiscardHandIds.size,
    pending.selectedDraftPaymentIds.size,
    pending.selectedDraftTrashBattleCookieIds.size,
    pending.selectedDraftTrashCookieToBreakAreaIds.size,
    pending.selectedDraftHandToBreakAreaIds.size,
    pendingBattle,
    viewerPlayerId,
    selectedDraftPaymentKey,
    selectedDraftTargetKey,
  ])

  useEffect(() => {
    if (!sendPublicIntent || !clearPublicIntent) return
    if (localPublicIntentDraft) {
      sendPublicIntent(localPublicIntentDraft)
    } else {
      clearPublicIntent()
    }
  }, [
    clearPublicIntent,
    localPublicIntentDraft,
    sendPublicIntent,
  ])
  const interactionLocked = match.animations.isPlaying || deriveInteractionLocked(
    game,
    viewerPlayerId,
    Boolean(pending.pendingEffect),
    pending.faintActive,
    { viewerControlsState: match.viewerControlsState },
  )

  const phaseDisabled =
    match.animations.isPlaying ||
    game.status !== 'playing' ||
    Boolean(game.pendingReplacement) ||
    hasPendingCardResolution(game) ||
    Boolean(pending.pendingEffect)

  const opponentSourcePreviewCard =
    actionStatus.mode === 'opponent-thinking' ||
    actionStatus.mode === 'awaiting-opponent-decision'
      ? findCardInGame(game, actionStatus.sourceCard?.instanceId) ?? null
      : null
  const opponentPreviewCard = hoveredOpponentCard ?? opponentSourcePreviewCard
  const centerPreviewCard =
    actionStatus.mode === 'opponent-thinking' ||
    actionStatus.mode === 'awaiting-opponent-decision' ||
    actionStatus.mode === 'resolving'
      ? findCardInGame(game, actionStatus.sourceCard?.instanceId) ?? null
      : null

  const topBattleRowProps: BattleRowProps = {
    game,
    playerId: opponentId,
    position: 'top',
    selectedAttackerId: opponentAttackSelection.attackerInstanceId,
    attackTargetingActive: Boolean(match.selectedAttackerId),
    effectTargetIds: new Set([...effectTargetIds, ...opponentIntentTargetIds]),
    breakEffectTargetIds: new Set(),
    selectedEffectTargetIds: new Set([
      ...selectedEffectTargetIds,
      ...opponentIntentTargetIds,
    ]),
    selectedSkillPaymentIds: new Set(),
    selectedAttackPaymentIds: opponentAttackPaymentIdSet,
    attackPaymentValid: match.attackPaymentValidation.valid,
    interactionLocked,
    attackShakeId: match.attackShakeId,
    damageFlashId: match.damageFlashId,
    faintAnimIds: match.faintAnimIds,
    drawAnimIds: match.drawAnimIds,
    onAttackTarget: match.handleAttackTarget,
    onAttackTargetUnavailable: match.setMessage,
    onEffectTarget: pending.toggleTarget,
    openResourceKind:
      dialogs.resourcePopover?.playerId === opponentId
        ? dialogs.resourcePopover.kind
        : null,
    onToggleResource: (kind) => dialogs.toggleResourcePopover(opponentId, kind),
    onInspectCard: dialogs.openCardDetail,
    onInspectDiscard: dialogs.openDiscardPile,
    onHoverCard: setHoveredOpponentCard,
    onFocusCard: setHoveredOpponentCard,
  }

  const bottomBattleRowProps: BattleRowProps = {
    game,
    playerId: viewerPlayerId,
    position: 'bottom',
    selectedAttackerId: match.selectedAttackerId,
    effectTargetIds,
    breakEffectTargetIds: new Set(),
    selectedEffectTargetIds,
    selectedSkillPaymentIds: new Set(),
    selectedAttackPaymentIds: selectedAttackPaymentIdSet,
    attackPaymentTargetIds: match.attackPaymentTargetIds,
    selectedTrapPaymentIds: trapPaymentIdSetOnline,
    trapPaymentTargetIds: match.trapPaymentTargetIds,
    onTrapPayment: match.toggleTrapPayment,
    attackPaymentValid: match.attackPaymentValidation.valid,
    interactionLocked,
    selectedHandCardId: activeSelectedHandCardId,
    onSelectHandCard: setSelectedHandCardId,
    attackShakeId: match.attackShakeId,
    damageFlashId: match.damageFlashId,
    faintAnimIds: match.faintAnimIds,
    drawAnimIds: match.drawAnimIds,
    openResourceKind:
      dialogs.resourcePopover?.playerId === viewerPlayerId
        ? dialogs.resourcePopover.kind
        : null,
    onSelectAttacker: (instanceId) => {
      match.setSelectedAttackerId(instanceId)
      match.setSelectedAttackPaymentIds([])
      match.setMessage('選擇支援卡支付攻擊費用。')
    },
    onEffectTarget: pending.toggleTarget,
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
    onAttackPayment: match.toggleAttackPayment,
    onActivateSkill: (instanceId) => {
      // 一般技能來源在戰鬥區；BS3-025 這類 fromBreakArea 技能來源在休息區。
      const card =
        viewerPlayer.battleArea.find(
          (cookie) => cookie.card.instanceId === instanceId,
        )?.card ??
        viewerPlayer.breakArea.find(
          (breakCard) => breakCard.instanceId === instanceId,
        )
      if (card) pending.beginCookieSkill(card, 'activate')
    },
    onDeployCookie: (instanceId) =>
      match.dispatch(
        {
          kind: 'deploy-cookie',
          playerId: match.activePlayer.id,
          instanceId,
        },
        '新餅乾已登場並配置 HP。',
      ),
    onPlayExtraDeckCookie: (instanceId) =>
      match.dispatch(
        {
          kind: 'play-extra-deck-cookie',
          playerId: match.activePlayer.id,
          instanceId,
        },
        '已宣告 EXTRA 登場，請依畫面完成後續操作。',
      ),
    onSpecialPlayCookie: (instanceId) => {
      setSpecialPlaySourceId(instanceId)
      setSpecialPlayCandidateIds([])
    },
    onPlayItem: (instanceId) => {
      const card = viewerPlayer.hand.find(
        (candidate) => candidate.instanceId === instanceId,
      )
      if (card) pending.beginPlayItem(card)
    },
    onPlayStage: openStagePlacement,
    onActivateStage: () => pending.beginActivateStage(),
    onToggleResource: (kind) =>
      dialogs.toggleResourcePopover(viewerPlayerId, kind),
    onInspectCard: dialogs.openCardDetail,
    onInspectDiscard: dialogs.openDiscardPile,
    onHoverCard: setHoveredCard,
    onFocusCard: setHoveredCard,
  }

  return (
    <main data-motion={match.animations.reducedMotion ? "reduced" : match.animations.speed} className="game-shell" data-attention-state={attentionState}>
      <div className="board-texture" />

      <StatusToast message={commandRejectedReason ?? match.message} />
      {!match.animations.isPlaying && (
        <ResolutionBreadcrumb game={game} viewerPlayerId={viewerPlayerId} />
      )}
      {(reconnecting || opponentReconnecting) && (
        <div
          className="online-reconnect-banner"
          role="status"
          aria-live="polite"
        >
          {reconnecting
            ? connectionNotice ?? '與伺服器連線中斷，正在嘗試自動重連…'
            : '對手暫時斷線，等待重連中（45 秒寬限期）…'}
        </div>
      )}
      <OnlineActivityFeed
        game={game}
        viewerPlayerId={viewerPlayerId}
        seed={seed}
        onExportReplay={handleExportReplay}
      />

      {!centerPreviewCard && actionStatus.mode !== 'awaiting-local-decision' && (
        <RemoteActionBanner
          status={actionStatus}
          connectionNotice={connectionNotice}
        />
      )}

      <BattleTable
        animation={match.animations}
        ariaLabel="Braverse 線上對戰桌"
        topBattleRow={topBattleRowProps}
        bottomBattleRow={bottomBattleRowProps}
        attackPreviewArrow={{
          sourceInstanceId:
            opponentAttackSelection.attackerInstanceId ??
            pendingBattle?.attackerInstanceId ??
            (actionStatus.mode === 'opponent-thinking'
              ? actionStatus.sourceCard?.instanceId ?? null
              : null),
          targetInstanceIds: actionStatus.attackTargetInstanceIds ?? [],
          label:
            opponentAttackSelection.attackerInstanceId ||
            match.selectedAttackerId ||
            pendingBattle ||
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
        phase={game.phase}
        turnNumber={game.turnNumber}
        isPlayerTurn={isPlayerTurn}
        disabled={
          phaseDisabled ||
          game.activePlayerId !== viewerPlayerId ||
          game.phase === 'active' ||
          game.phase === 'draw'
        }
        onAdvance={() => {
          if (pending.pendingEffect || pending.faintActive) return
          match.handleAdvancePhase()
        }}
        autoPassDefense={autoPassDefense.enabled}
        onToggleAutoPassDefense={autoPassDefense.toggle}
      />

      {openingSnapshot && !match.animations.isPlaying && (
        <OnlineOpeningOverlay
          opening={openingSnapshot}
          game={game}
          viewerPlayerId={viewerPlayerId}
          roomCode={roomCode}
          errorMessage={commandRejectedReason}
          onAction={sendOpeningAction}
          onLeave={onLeave}
        />
      )}

      <EffectPanel
        pendingEffect={match.animations.isPlaying ? null : pending.pendingEffect}
        currentEffect={pending.currentEffect}
        effectHistory={pending.effectHistory}
        onConfirm={pending.confirmEffect}
        onChooseMode={pending.chooseEffectMode}
        chooseOneModePlayable={pending.chooseOneModePlayable}
        effectConditionMet={pending.effectConditionMet}
        effectSelectionError={pending.effectSelectionError}
        candidateLabels={Object.fromEntries(Object.values(game.players).flatMap((player) =>
          player.battleArea.map((cookie, index) => [cookie.card.instanceId, `${player.name}・戰鬥區第 ${index + 1} 張`])))}
        onSkip={() => {
          if (pending.abilityCostDraft?.trigger === 'passive') {
            pending.cancelAbilityCostDraft()
            return
          }
          if (pending.abilityCostDraft?.trigger === 'on-play') {
            pending.skipOnPlay(pending.abilityCostDraft.card.instanceId)
            return
          }
          if (pending.pendingEffect?.sourceKind !== 'attack') return
          match.dispatch(
            {
              kind: 'resolve-attack-effect',
              playerId: viewerPlayerId,
              targetIds: [],
            },
            '已略過攻擊後續效果。',
          )
        }}
        candidateCards={pending.candidateCards}
        onToggleCandidate={pending.toggleTarget}
        onSetTargetAmount={pending.setTargetAmount}
        restSupportCandidates={
          pending.restSupportAndDamageSupportCandidates
        }
        damageTargetCandidates={
          pending.restSupportAndDamageTargetCandidates
        }
        discardHandCandidates={pending.draftDiscardHandCandidates}
        selectedDiscardHandIds={pending.selectedDraftDiscardHandIds}
        onToggleDiscardHand={pending.toggleDraftDiscardHand}
        discardHandCost={pending.draftDiscardHandCost}
        hpToTrashCandidates={pending.draftHpToTrashCandidates}
        selectedHpToTrashTargetIds={pending.selectedDraftHpToTrashTargetIds}
        onToggleHpToTrash={pending.toggleDraftHpToTrash}
        hpToTrashCost={pending.draftHpToTrashCost}
        paymentCandidates={pending.draftPaymentCandidates}
        selectedPaymentIds={pending.selectedDraftPaymentIds}
        energyPaymentValid={pending.draftPaymentValid}
        onTogglePayment={pending.toggleDraftPayment}
        costSupportCandidates={pending.draftCostSupportCandidates}
        selectedCostSupportIds={pending.selectedDraftCostSupportIds}
        onToggleCostSupport={pending.toggleDraftCostSupport}
        trashBattleCookieCandidates={pending.draftTrashBattleCookieCandidates}
        selectedTrashBattleCookieIds={pending.selectedDraftTrashBattleCookieIds}
        onToggleTrashBattleCookie={pending.toggleDraftTrashBattleCookie}
        trashBattleCookieCost={pending.draftTrashBattleCookieCost}
        battleCookieToHandCandidates={pending.draftBattleCookieToHandCandidates}
        selectedBattleToHandIds={pending.selectedDraftBattleToHandIds}
        onToggleBattleToHand={pending.toggleDraftBattleCookieToHand}
        battleCookieToHandCost={pending.draftBattleCookieToHandCost}
        positionCost={pending.positionCost}
        positionCostCandidates={pending.positionCostCandidates}
        selectedPositionCostTargetIds={pending.selectedPositionCostTargetIds}
        onTogglePositionCost={pending.togglePositionCost}
        trashCookieToBreakAreaCandidates={pending.draftTrashCookieToBreakAreaCandidates}
        selectedTrashCookieToBreakAreaIds={pending.selectedDraftTrashCookieToBreakAreaIds}
        onToggleTrashCookieToBreakArea={pending.toggleDraftTrashCookieToBreakArea}
        trashCookieToBreakAreaCost={pending.draftTrashCookieToBreakAreaCost}
        handToBreakAreaCandidates={pending.draftHandToBreakAreaCandidates}
        selectedHandToBreakAreaIds={pending.selectedDraftHandToBreakAreaIds}
        onToggleHandToBreakArea={pending.toggleDraftHandToBreakArea}
        handToBreakAreaCost={pending.draftHandToBreakAreaCost}
        trashToDeckBottomCandidates={pending.draftTrashToDeckBottomCandidates}
        selectedTrashToDeckBottomIds={pending.selectedDraftTrashToDeckBottomIds}
        onToggleTrashToDeckBottom={pending.toggleDraftTrashToDeckBottom}
        trashToDeckBottomCost={pending.draftTrashToDeckBottomCost}
        trashToDeckCandidates={pending.draftTrashToDeckCandidates}
        selectedTrashToDeckIds={pending.selectedDraftTrashToDeckIds}
        onToggleTrashToDeck={pending.toggleDraftTrashToDeck}
        trashToDeckCost={pending.draftTrashToDeckCost}
        showTargetSelection={!pending.draftRequiresPaymentBeforeTargets}
        showCancelSkill={pending.abilityCostDraft?.trigger === 'activate'}
        onCancel={pending.cancelAbilityCostDraft}
        optionalCostAttack={
          optionalCostAttackPrompt
            ? {
                ...optionalCostAttackPrompt,
                onSkip: () => {
                  match.dispatch(
                    {
                      kind: 'resolve-optional-cost-attack',
                      playerId: viewerPlayerId,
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
                      playerId: viewerPlayerId,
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

      {!match.animations.isPlaying && <BattleResponseModals match={match} />}
      {!match.animations.isPlaying && <DamageEffectModals match={match} pending={pending} />}
      {!match.animations.isPlaying && <PendingDecisionModalHost match={match} pending={pending} />}

      {handInspectionResult && (
        <HandInspectionModal result={handInspectionResult} />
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

      {game.result && !match.animations.isPlaying && battleLogReviewReason === null && (
        <ResultModal
          winnerName={game.players[game.result.winnerId].name}
          loserId={game.result.loserId}
          viewerPlayerId={viewerPlayerId}
          reason={game.result.reason}
          turnNumber={game.turnNumber}
          restartLabel="返回大廳"
          onReviewLog={(reasonText) => setBattleLogReviewReason(reasonText)}
          onRestart={onLeave}
        />
      )}

      {game.result && battleLogReviewReason !== null && (
        <BattleLogReviewModal
          entries={game.commandLog ?? []}
          playerNames={{
            'player-one': game.players['player-one'].name,
            'player-two': game.players['player-two'].name,
          }}
          winnerName={game.players[game.result.winnerId].name}
          resultSummary={battleLogReviewReason}
          turnNumber={game.turnNumber}
          onExportReplay={handleExportReplay}
          onClose={() => setBattleLogReviewReason(null)}
        />
      )}

      {dialogs.inspectedDiscardPlayerId && (
        <CardPileModal
          title={`${game.players[dialogs.inspectedDiscardPlayerId].name}棄牌區`}
          cards={game.players[dialogs.inspectedDiscardPlayerId].discardPile}
          onInspect={(card) => {
            dialogs.closeDiscardPile()
            dialogs.openCardDetail(card)
          }}
          onClose={dialogs.closeDiscardPile}
        />
      )}

      {dialogs.inspectedHpPile && (
        <CardPileModal
          title={dialogs.inspectedHpPile.title}
          cards={dialogs.inspectedHpPile.cards}
          onInspect={dialogs.openCardDetail}
          onClose={dialogs.closeHpPile}
        />
      )}

      {dialogs.inspectedCard && (
        <CardDetailModal
          card={dialogs.inspectedCard}
          equippedCards={inspectedEquippedCards}
          onInspectEquip={dialogs.openCardDetail}
          onClose={dialogs.closeCardDetail}
        />
      )}
    </main>
  )
}
