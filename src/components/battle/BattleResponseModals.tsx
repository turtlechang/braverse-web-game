import {
  getEffectSelectionCandidates,
  getEffectSelectionLimits,
  getEffectTargetCandidates,
  requiresTargetSelection,
} from '../../game/core'
import type { CardEffect, GameCommand } from '../../game/core'
import {
  AttackResponseModal,
  AttackResponseSkillModal,
  TrapResponseModal,
  BlockerResponseModal,
  FlipResponseModal,
} from '../modals/GameModals'
import type { BattleUiMatchLike } from '../../hooks/battleUiContracts'
import { getUnmetTrapConditionWarning } from './trapWarnings'
import {
  buildTrapEffectTargetSubmission,
  shouldShowAttackResponseChooser,
} from './battleResponseSelectors'

export interface BattleResponseModalsProps {
  match: BattleUiMatchLike
}

export function BattleResponseModals({ match }: BattleResponseModalsProps) {
  const findBattleCard = (instanceId: string | null | undefined) => {
    if (!instanceId) return null

    return (
      Object.values(match.game.players)
        .flatMap((player) => player.battleArea)
        .find(({ card }) => card.instanceId === instanceId)?.card ?? null
    )
  }
  const pendingBattle = match.game.pendingBattle
  const attackAttackerCard = findBattleCard(pendingBattle?.attackerInstanceId)
  const attackTargetCard = findBattleCard(pendingBattle?.targetInstanceId)
  const trapLockSource = pendingBattle?.trapsDisabled
    ? Object.values(match.game.players)
        .flatMap((player) => player.battleArea)
        .find((entry) => entry.card.instanceId === pendingBattle.attackerInstanceId)
        ?.equippedCards?.find(
          (card) =>
            card.type === 'item' &&
            card.item?.equippedAttackEffects?.some(
              (effect) => effect.kind === 'disable-traps',
            ),
        ) ?? null
    : null
  const flipChooseOneEffect =
    pendingBattle?.revealedHpCard?.flip?.effects.find(
      (effect): effect is Extract<CardEffect, { kind: 'choose-one' }> =>
        effect.kind === 'choose-one',
    )
  const flipPlayerId = pendingBattle
    ? pendingBattle.damagePlayerId ?? pendingBattle.defenderPlayerId
    : null
  const flipAttachedHpAlternateTarget =
    pendingBattle?.revealedHpCard?.flip?.attachedHpAlternateTarget
  const flipAttachedHpSourceInstanceId = pendingBattle
    ? pendingBattle.damageTargetInstanceId ?? pendingBattle.targetInstanceId
    : null
  // An attached-HP redirect is a recipient choice rather than a standalone
  // gain-hp effect in the card's printed effect list.  Expose a synthetic
  // selector to the existing FLIP modal only while the source player is on
  // their own turn; resolveFlip remains the authority for validation and
  // settlement.
  const flipAttachedHpTargetEffect: CardEffect | null =
    flipAttachedHpAlternateTarget &&
    flipAttachedHpSourceInstanceId &&
    flipPlayerId &&
    match.game.activePlayerId === flipPlayerId
      ? {
          kind: 'gain-hp',
          amount: pendingBattle?.revealedHpCard?.flip?.attachedHpBonus ?? 1,
          target: flipAttachedHpAlternateTarget,
        }
      : null
  const flipTargetEffect = pendingBattle?.revealedHpCard?.flip?.effects.find(
    (effect) => requiresTargetSelection(effect),
  ) ?? flipAttachedHpTargetEffect
  const flipTargetSelector =
    flipTargetEffect && 'target' in flipTargetEffect
      ? flipTargetEffect.target
      : null
  const flipTargetContext =
    pendingBattle && flipPlayerId
      ? {
          sourcePlayerId: flipPlayerId,
          sourceInstanceId: pendingBattle.revealedHpCard?.instanceId ?? '',
          sourceCardName: pendingBattle.revealedHpCard?.name,
        }
      : null
  const flipTargetContextForSelection =
    flipAttachedHpTargetEffect && flipTargetContext && flipAttachedHpSourceInstanceId
      ? {
          ...flipTargetContext,
          // `excludeSource` must exclude the Cookie that held the revealed HP
          // card, not the FLIP card currently shown in the response modal.
          sourceInstanceId: flipAttachedHpSourceInstanceId,
        }
      : flipTargetContext
  const flipTargetCandidates =
    flipTargetSelector && flipTargetContextForSelection
      ? getEffectTargetCandidates(
          match.game,
          flipTargetContextForSelection,
          flipTargetSelector,
        ).map((candidate) => candidate.card)
      : []
  const flipTargetLimits = flipTargetEffect
    ? getEffectSelectionLimits(flipTargetEffect)
    : null
  // Some FLIP text selects cards from a non-battle zone rather than a
  // target-bearing effect (BS9-053 returns supports, then selects the same
  // number of green hand cards). Keep those ids separate from battle targets
  // so the Flip modal can submit both selections in one authoritative command.
  const flipCardSelectionEffect = pendingBattle?.revealedHpCard?.flip?.effects.find(
    (effect) => effect.kind === 'support-to-hand' || effect.kind === 'hand-to-support' || effect.kind === 'rest-support' || effect.kind === 'trash-to-hand',
  )
  const flipCardSelectionCandidates =
    flipCardSelectionEffect && flipTargetContext
      ? getEffectSelectionCandidates(
          match.game,
          flipTargetContext,
          flipCardSelectionEffect,
        )
      : []
  const flipCardSelectionLimits = flipCardSelectionEffect
    ? getEffectSelectionLimits(flipCardSelectionEffect)
    : null
  const flipCardThenEffect =
    flipCardSelectionEffect?.kind === 'support-to-hand'
      ? flipCardSelectionEffect.thenEffects?.find(
          (effect) => effect.kind === 'hand-to-support',
        )
      : undefined
  const flipCardThenCandidates =
    flipCardThenEffect && flipTargetContext
      ? getEffectSelectionCandidates(match.game, flipTargetContext, flipCardThenEffect)
      : []
  const flipReceiverTargetSelector =
    flipTargetEffect?.kind === 'transfer-hp' && flipTargetEffect.receiverTarget
      ? flipTargetEffect.receiverTarget
      : null
  const flipReceiverTargetCandidates =
    flipReceiverTargetSelector && flipTargetContext
      ? getEffectTargetCandidates(
          match.game,
          flipTargetContext,
          flipReceiverTargetSelector,
        ).map((candidate) => candidate.card)
      : []
  const flipTargetPair = Boolean(
    flipTargetEffect?.kind === 'transfer-hp' &&
      flipTargetEffect.receiverTarget &&
      flipReceiverTargetCandidates.length > 0,
  )

  // A paid response owns the target decision before any further trap/block response.
  if (pendingBattle?.stage === 'trap' && match.game.pendingAbilityEffect) return null

  return (
    <>
      {pendingBattle?.stage === 'trap' &&
        pendingBattle.defenderPlayerId === match.viewerPlayerId &&
        pendingBattle.trapsDisabled &&
        match.playerBlockerCandidates.length === 0 &&
        match.playerAttackResponseCandidates.length === 0 && (
          <div className="modal-backdrop" role="presentation">
            <section
              className="battle-response-modal trap-response-modal"
              role="alertdialog"
              aria-labelledby="trap-lock-title"
            >
              <span>攻擊宣告回應</span>
              <h2 id="trap-lock-title">本次戰鬥無法發動陷阱</h2>
              <p>
                「{attackAttackerCard?.name ?? '攻擊餅乾'}」正在攻擊「
                {attackTargetCard?.name ?? '目標餅乾'}」。
              </p>
              <p>
                {trapLockSource
                  ? `因「${trapLockSource.name}」裝載在「${attackAttackerCard?.name ?? '攻擊餅乾'}」上的效果，本次戰鬥中不能發動陷阱。`
                  : '因攻擊餅乾的效果，本次戰鬥中不能發動陷阱。'}
              </p>
              <div className="modal-actions">
                <button
                  type="button"
                  className="modal-button primary"
                  onClick={() =>
                    match.dispatch(
                      { kind: 'skip-trap', playerId: match.viewerPlayerId },
                      '本次戰鬥的陷阱已被卡牌效果禁止，進入傷害結算。',
                    )
                  }
                >
                  了解，繼續傷害結算
                </button>
              </div>
            </section>
          </div>
        )}

      {shouldShowAttackResponseChooser({
        pendingBattle: match.game.pendingBattle,
        viewerPlayerId: match.viewerPlayerId,
        pendingResponseMode: match.pendingResponseMode,
        trapCount: match.playerTrapCandidates.length,
        blockerCount: match.playerBlockerCandidates.length,
        attackResponseCount: match.playerAttackResponseCandidates.length,
      }) && (
          <AttackResponseModal
            trapCards={match.playerTrapCandidates}
            blockerCards={match.playerBlockerCandidates}
            attackResponseSkills={match.playerAttackResponseCandidates}
            attackerCard={attackAttackerCard}
            attackTargetCard={attackTargetCard}
            onSelectTrap={(id) => {
              match.setPendingResponseMode('trap')
              match.setSelectedTrapId(id)
              match.selectTrapCostOption(0)
              match.setSelectedTrapTrashCookieToBreakAreaIds([])
              match.setSelectedTrapDiscardIds([])
              match.setSelectedTrapHandToBreakIds([])
              match.setSelectedTrapPositionCostIds([])
              match.setSelectedTrapTrashBattleCookieIds([])
              match.setSelectedTrapTargetId(null)
              match.setSelectedTrapEffectTargets([])
              match.setTrapSelectNoTarget(false)
              match.setSelectedTrapSupportTrashIds([])
              match.setSelectedTrapTrashToDeckIds([])
              match.setSelectedAttackResponseId(null)
              match.setSelectedAttackResponseTrashToDeckIds([])
              match.setSelectedAttackResponseDiscardIds([])
            }}
            onSelectBlocker={(id) => {
              match.setPendingResponseMode('blocker')
              match.setSelectedBlockerId(id)
              match.setSelectedBlockerPaymentIds([])
              match.setSelectedBlockerDiscardIds([])
            }}
            onSelectAttackResponse={(id) => {
              match.setPendingResponseMode('attack-response')
              match.setSelectedAttackResponseId(id)
              match.setSelectedAttackResponseTrashToDeckIds([])
              match.setSelectedAttackResponseDiscardIds([])
            }}
            onSkip={() => {
              match.dispatch(
                { kind: 'skip-trap', playerId: match.viewerPlayerId },
                '未發動回應，進入傷害結算。',
              )
            }}
          />
        )}

      {match.game.pendingBattle?.stage === 'trap' &&
        match.game.pendingBattle.defenderPlayerId === match.viewerPlayerId &&
        match.playerTrapCandidates.length > 0 &&
        (match.pendingResponseMode === 'trap' ||
          (match.pendingResponseMode === null &&
            match.playerBlockerCandidates.length === 0 &&
            match.playerAttackResponseCandidates.length === 0)) && (
          <TrapResponseModal
            cards={match.playerTrapCandidates}
            selectedTrapId={match.selectedTrapId}
            trapCostOptionLabels={match.trapCostOptionLabels}
            selectedTrapCostOptionIndex={match.selectedTrapCostOptionIndex}
            onSelectTrapCostOption={match.selectTrapCostOption}
            alternativeCostCards={match.selectedTrapTrashCookieToBreakAreaCandidates}
            alternativeCostAmount={match.selectedTrapTrashCookieToBreakAreaAmount}
            selectedAlternativeCostIds={match.selectedTrapTrashCookieToBreakAreaIds}
            onToggleAlternativeCost={(id) =>
              match.setSelectedTrapTrashCookieToBreakAreaIds((current) =>
                current.includes(id)
                  ? current.filter((cardId) => cardId !== id)
                  : current.length < match.selectedTrapTrashCookieToBreakAreaAmount
                    ? [...current, id]
                    : current,
              )
            }
            paymentCards={match.trapPaymentCandidates.map(
              (support) => support.card,
            )}
            trapEnergyCostTotal={match.trapEnergyCostTotal}
            trapPaymentValid={match.trapPaymentValid}
            selectedPaymentIds={match.selectedTrapPaymentIds}
            onTogglePayment={match.toggleTrapPayment}
            targetCards={match.selectedTrapTargets.map(
              (target) => target.card,
            )}
            discardHandCards={match.selectedTrapDiscardCandidates}
            discardHandCost={match.selectedTrapDiscardCost}
            selectedDiscardHandIds={match.selectedTrapDiscardIds}
            handToBreakCards={match.selectedTrapHandToBreakCandidates}
            handToBreakCost={match.selectedTrapHandToBreakCost}
            selectedHandToBreakIds={match.selectedTrapHandToBreakIds}
            onToggleHandToBreak={(id) =>
              match.setSelectedTrapHandToBreakIds((current) =>
                current.includes(id)
                  ? current.filter((cardId) => cardId !== id)
                  : current.length < match.selectedTrapHandToBreakCost
                    ? [...current, id]
                    : current,
              )
            }
            battleCookieCostCards={match.selectedTrapTrashBattleCookieCandidates.map(
              (cookie) => cookie.card,
            )}
            battleCookieCost={match.selectedTrapTrashBattleCookieCost}
            positionCost={match.selectedTrapPositionCost}
            positionCostCards={match.selectedTrapPositionCostCandidates.map(cookie => cookie.card)}
            selectedPositionCostIds={match.selectedTrapPositionCostIds}
            onTogglePositionCost={id => match.setSelectedTrapPositionCostIds(current => current.includes(id)
              ? current.filter(value => value !== id)
              : current.length < (match.selectedTrapPositionCost?.count ?? 0) && match.selectedTrapPositionCostCandidates.some(cookie => cookie.card.instanceId === id)
                ? [...current, id] : current)}
            selectedBattleCookieIds={match.selectedTrapTrashBattleCookieIds}
            trashToDeckCards={match.trapTrashToDeckCandidates}
            trashToDeckAmount={match.trapTrashToDeckAmount}
            selectedTrashToDeckIds={match.selectedTrapTrashToDeckIds}
            onToggleTrashToDeck={match.toggleTrapTrashToDeck}
            unmetConditionWarning={getUnmetTrapConditionWarning(match)}
            attackerCard={
              attackAttackerCard
            }
            attackTargetCard={attackTargetCard}
            trapTargetCandidates={match.trapTargetCandidates}
            trapEffectTargetSteps={match.trapEffectTargetSteps}
            selectedTrapTargetId={match.selectedTrapTargetId}
            trapSelfTargetCandidates={match.trapSelfTargetCandidates}
            trapSelfTargetRequired={match.trapSelfTargetRequired}
            selectedTrapSelfTargetId={match.selectedTrapSelfTargetId}
            onSelectTrap={(id) => {
              match.setSelectedTrapId(id)
              match.selectTrapCostOption(0)
              match.setSelectedTrapTrashCookieToBreakAreaIds([])
              match.setSelectedTrapPaymentIds([])
              match.setSelectedTrapDiscardIds([])
              match.setSelectedTrapHandToBreakIds([])
              match.setSelectedTrapPositionCostIds([])
              match.setSelectedTrapTrashBattleCookieIds([])
              match.setSelectedTrapTargetId(null)
              match.setSelectedTrapEffectTargets([])
              match.setSelectedTrapSelfTargetId(null)
              match.setTrapSelectNoTarget(false)
              match.setSelectedTrapSupportTrashIds([])
              match.setSelectedTrapSupportToHandIds([])
              match.setSelectedTrapHandToSupportIds([])
              match.setSelectedTrapTrashToDeckIds([])
            }}
            onSelectTrapTarget={(id) => {
              match.setSelectedTrapTargetId(id)
              match.setTrapSelectNoTarget(false)
            }}
            onSelectTrapEffectTarget={match.selectTrapEffectTarget}
            onSkipTrapEffectTarget={match.skipTrapEffectTarget}
            onSelectTrapSelfTarget={(id) => {
              match.setSelectedTrapSelfTargetId(id)
            }}
            onToggleDiscardHand={(id) =>
              match.setSelectedTrapDiscardIds((current) =>
                current.includes(id)
                  ? current.filter((cardId) => cardId !== id)
                  : current.length < match.selectedTrapDiscardCost
                    ? [...current, id]
                    : current,
              )
            }
            onToggleBattleCookie={(id) =>
              match.setSelectedTrapTrashBattleCookieIds((current) =>
                current.includes(id)
                  ? current.filter((cardId) => cardId !== id)
                  : current.length < match.selectedTrapTrashBattleCookieCost
                    ? [...current, id]
                    : current,
              )
            }
            onBack={
              match.pendingResponseMode === 'trap' &&
              (match.playerBlockerCandidates.length > 0 ||
                match.playerAttackResponseCandidates.length > 0)
                ? () => {
                    match.setSelectedTrapId(null)
                    match.setSelectedTrapDiscardIds([])
              match.setSelectedTrapHandToBreakIds([])
                    match.setSelectedTrapPositionCostIds([])
              match.setSelectedTrapTrashBattleCookieIds([])
                    match.setSelectedTrapTargetId(null)
                    match.setSelectedTrapEffectTargets([])
                    match.setTrapSelectNoTarget(false)
                    match.setSelectedTrapSupportTrashIds([])
                    match.setPendingResponseMode(null)
                    match.setSelectedTrapTrashToDeckIds([])
                    match.setSelectedAttackResponseId(null)
                    match.setSelectedAttackResponseTrashToDeckIds([])
                    match.setSelectedAttackResponseDiscardIds([])
                  }
                : undefined
            }
            onSkip={() => {
              match.setSelectedTrapId(null)
              match.setSelectedTrapPaymentIds([])
              match.setSelectedTrapDiscardIds([])
              match.setSelectedTrapHandToBreakIds([])
              match.setSelectedTrapPositionCostIds([])
              match.setSelectedTrapTrashBattleCookieIds([])
              match.setSelectedTrapTargetId(null)
              match.setSelectedTrapEffectTargets([])
              match.setPendingResponseMode(null)
              match.setSelectedTrapSupportTrashIds([])
              match.setSelectedTrapSupportToHandIds([])
              match.setSelectedTrapHandToSupportIds([])
              match.setSelectedTrapTrashToDeckIds([])
              match.setSelectedAttackResponseId(null)
              match.setSelectedAttackResponseTrashToDeckIds([])
              match.setSelectedAttackResponseDiscardIds([])
              match.dispatch(
                { kind: 'skip-trap', playerId: match.viewerPlayerId },
                '未發動陷阱，進入傷害結算。',
              )
            }}
            onConfirm={() => {
              if (!match.selectedTrap) return
              const trap = match.selectedTrap
              const hasPerEffectTargetSelection =
                match.trapEffectTargetSteps.length > 0
              const trapEffectTargets = hasPerEffectTargetSelection
                ? buildTrapEffectTargetSubmission(
                    match.trapEffectTargetSteps,
                    match.selectedTrapEffectTargets,
                  )
                : undefined
              match.setSelectedTrapId(null)
              match.setSelectedTrapPaymentIds([])
              match.setSelectedTrapDiscardIds([])
              match.setSelectedTrapHandToBreakIds([])
              match.setSelectedTrapPositionCostIds([])
              match.setSelectedTrapTrashBattleCookieIds([])
              match.setSelectedTrapTargetId(null)
              match.setSelectedTrapEffectTargets([])
              match.setTrapSelectNoTarget(false)
              match.setPendingResponseMode(null)
              match.setSelectedTrapSupportTrashIds([])
              match.setSelectedTrapSupportToHandIds([])
              match.setSelectedTrapHandToSupportIds([])
              match.setSelectedTrapTrashToDeckIds([])
              const playTrapCommand: GameCommand = {
                kind: 'play-trap',
                playerId: match.viewerPlayerId,
                trapInstanceId: trap.instanceId,
                costOptionIndex: match.selectedTrapCostOptionIndex,
                paymentIds: match.selectedTrapPaymentIds,
                targetIds: hasPerEffectTargetSelection
                  ? []
                  : match.selectedTrapTargets.map(
                      (target) => target.card.instanceId,
                    ),
                effectTargets: trapEffectTargets,
                selfTargetIds: match.selectedTrapSelfTargets.map(
                  (target) => target.card.instanceId,
                ),
                supportTrashIds: match.selectedTrapSupportTrashIds,
                supportToHandIds: match.selectedTrapSupportToHandIds,
                handToSupportIds: match.selectedTrapHandToSupportIds,
                discardHandIds: match.selectedTrapDiscardIds,
                handToBreakIds: match.selectedTrapHandToBreakIds,
                positionCostTargetIds: match.selectedTrapPositionCostIds,
                trashBattleCookieIds: match.selectedTrapTrashBattleCookieIds,
                trashCookieToBreakAreaIds:
                  match.selectedTrapTrashCookieToBreakAreaIds,
                trashToDeckIds: match.selectedTrapTrashToDeckIds,
              }
              match.dispatch(
                playTrapCommand,
                `已發動${trap.name}。`,
              )
            }}
            allowEmptyTarget={
              match.trapEffectTargetSteps.length === 0
                ? match.trapAllowEmptyTarget
                : false
            }
            emptyTargetActive={match.trapSelectNoTarget}
            onToggleEmptyTarget={() =>
              match.setTrapSelectNoTarget((v) => !v)
            }
            supportToHandCards={match.trapSupportToHandCandidates}
            supportToHandAmount={match.trapSupportToHandAmount}
            selectedSupportToHandIds={match.selectedTrapSupportToHandIds}
            onToggleSupportToHand={match.toggleTrapSupportToHand}
            supportTrashCards={match.trapSupportTrashCandidates}
            supportTrashAmount={match.trapSupportTrashAmount}
            selectedSupportTrashIds={match.selectedTrapSupportTrashIds}
            onToggleSupportTrash={match.toggleTrapSupportTrash}
            handToSupportCards={match.trapHandToSupportCandidates}
            handToSupportAmount={match.trapHandToSupportAmount}
            selectedHandToSupportIds={match.selectedTrapHandToSupportIds}
            onToggleHandToSupport={match.toggleTrapHandToSupport}
          />
        )}

      {match.game.pendingBattle?.stage === 'trap' &&
        match.game.pendingBattle.defenderPlayerId === match.viewerPlayerId &&
        match.playerBlockerCandidates.length > 0 &&
        match.pendingResponseMode === 'blocker' && (
          <BlockerResponseModal
            blockerCards={match.playerBlockerCandidates}
            selectedBlockerId={match.selectedBlockerId}
            attackerCard={attackAttackerCard}
            attackTargetCard={attackTargetCard}
            paymentCost={match.blockerEnergyCost}
            paymentCostTotal={match.blockerEnergyCostTotal}
            paymentCandidates={match.blockerPaymentCandidates}
            selectedPaymentIds={match.selectedBlockerPaymentIds}
            paymentValid={match.blockerPaymentValid}
            paymentValidationReason={match.blockerPaymentValidationReason}
            onTogglePayment={match.toggleBlockerPayment}
            hand={match.game.players[match.viewerPlayerId].hand}
            selectedDiscardIds={match.selectedBlockerDiscardIds}
            onToggleDiscard={id => match.setSelectedBlockerDiscardIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id])}
            onSelectBlocker={(id) => {
              match.setSelectedBlockerId(id)
              match.setSelectedBlockerPaymentIds([])
              match.setSelectedBlockerDiscardIds([])
            }}
            onConfirm={() => {
              if (!match.selectedBlockerId) return
              match.dispatch(
                {
                  kind: 'play-blocker',
                  playerId: match.viewerPlayerId,
                  sourceInstanceId: match.selectedBlockerId!,
                  paymentIds: match.selectedBlockerPaymentIds,
                  ...(match.selectedBlockerDiscardIds.length > 0 ? { discardHandIds: match.selectedBlockerDiscardIds } : {}),
                },
                '已使用 Blocker 阻擋攻擊。',
              )
              match.setSelectedBlockerId(null)
              match.setSelectedBlockerPaymentIds([])
              match.setSelectedBlockerDiscardIds([])
              match.setPendingResponseMode(null)
            }}
            onSkip={() => {
              match.setSelectedBlockerId(null)
              match.setSelectedBlockerPaymentIds([])
              match.setSelectedBlockerDiscardIds([])
              match.setPendingResponseMode(null)
              match.dispatch(
                { kind: 'skip-trap', playerId: match.viewerPlayerId },
                '未使用 Blocker，進入傷害結算。',
              )
            }}
            onBack={() => {
              match.setSelectedBlockerId(null)
              match.setSelectedBlockerPaymentIds([])
              match.setSelectedBlockerDiscardIds([])
              match.setPendingResponseMode(null)
            }}
          />
        )}

      {match.game.pendingBattle?.stage === 'trap' &&
        match.game.pendingBattle.defenderPlayerId === match.viewerPlayerId &&
        match.playerAttackResponseCandidates.length > 0 &&
        match.pendingResponseMode === 'attack-response' && (
          <AttackResponseSkillModal
            skills={match.playerAttackResponseCandidates}
            selectedSkillId={match.selectedAttackResponseId}
            supportToTrashCards={match.attackResponseSupportToTrashCandidates}
            supportToTrashAmount={match.attackResponseSupportToTrashAmount}
            selectedSupportToTrashIds={match.selectedAttackResponseSupportToTrashIds}
            onToggleSupportToTrash={match.toggleAttackResponseSupportToTrash}
            trashToDeckCards={match.attackResponseTrashToDeckCandidates}
            trashToDeckAmount={match.attackResponseTrashToDeckAmount}
            selectedTrashToDeckIds={match.selectedAttackResponseTrashToDeckIds}
            onSelectSkill={(id) => {
              match.setSelectedAttackResponseId(id)
              match.setSelectedAttackResponseSupportToTrashIds([])
              match.setSelectedAttackResponseTrashToDeckIds([])
              match.setSelectedAttackResponseDiscardIds([])
            }}
            onToggleTrashToDeck={match.toggleAttackResponseTrashToDeck}
            discardHandCards={match.attackResponseDiscardCandidates}
            discardHandAmount={match.attackResponseDiscardAmount}
            selectedDiscardHandIds={match.selectedAttackResponseDiscardIds}
            onToggleDiscardHand={match.toggleAttackResponseDiscard}
            attackerCard={attackAttackerCard}
            attackTargetCard={attackTargetCard}
            onBack={() => {
              match.setPendingResponseMode(null)
              match.setSelectedAttackResponseId(null)
              match.setSelectedAttackResponseSupportToTrashIds([])
              match.setSelectedAttackResponseTrashToDeckIds([])
              match.setSelectedAttackResponseDiscardIds([])
            }}
            onSkip={() => {
              match.setPendingResponseMode(null)
              match.setSelectedAttackResponseId(null)
              match.setSelectedAttackResponseSupportToTrashIds([])
              match.setSelectedAttackResponseTrashToDeckIds([])
              match.setSelectedAttackResponseDiscardIds([])
              match.dispatch(
                { kind: 'skip-trap', playerId: match.viewerPlayerId },
                '未發動攻擊回應，進入傷害結算。',
              )
            }}
            onConfirm={() => {
              if (!match.selectedAttackResponseId) return
              const command: GameCommand = {
                kind: 'play-attack-response',
                playerId: match.viewerPlayerId,
                sourceInstanceId: match.selectedAttackResponseId,
                supportToTrashIds: match.selectedAttackResponseSupportToTrashIds,
                discardHandIds: match.selectedAttackResponseDiscardIds,
                trashToDeckIds: match.selectedAttackResponseTrashToDeckIds,
              }
              const skill = match.playerAttackResponseCandidates.find(
                (cookie) => cookie.card.instanceId === match.selectedAttackResponseId,
              )
              match.setPendingResponseMode(null)
              match.setSelectedAttackResponseId(null)
              match.setSelectedAttackResponseSupportToTrashIds([])
              match.setSelectedAttackResponseTrashToDeckIds([])
              match.setSelectedAttackResponseDiscardIds([])
              match.dispatch(command, `已發動${skill?.card.name ?? '攻擊回應技能'}。`)
            }}
          />
        )}

      {match.game.pendingBattle?.stage === 'flip' &&
        (match.game.pendingBattle.damagePlayerId ??
          match.game.pendingBattle.defenderPlayerId) ===
          match.viewerPlayerId &&
        match.game.pendingBattle.revealedHpCard && (
          <FlipResponseModal
            key={match.game.pendingBattle.revealedHpCard.instanceId}
            card={match.game.pendingBattle.revealedHpCard}
            hand={match.game.players[match.viewerPlayerId].hand}
            discardCount={
              match.game.pendingBattle.revealedHpCard.flip?.cost
                .discardHand ?? 0
            }
            selectedDiscardIds={match.selectedFlipDiscardIds}
            chooseOneModes={flipChooseOneEffect?.modes}
            targetCandidates={flipTargetCandidates}
            receiverTargetCandidates={flipReceiverTargetCandidates}
            targetPair={flipTargetPair}
            targetMin={flipTargetLimits?.min ?? 0}
            targetMax={flipTargetPair ? 2 : (flipTargetLimits?.max ?? 1)}
            cardSelectionCandidates={flipCardSelectionCandidates}
            cardSelectionMin={flipCardSelectionLimits?.min ?? 0}
            cardSelectionMax={flipCardSelectionLimits?.max ?? 0}
            cardSelectionKind={flipCardSelectionEffect?.kind}
            thenSelectionCandidates={flipCardThenCandidates}
            thenSelectionKind={flipCardThenEffect?.kind}
            onToggleDiscard={(instanceId) =>
              match.setSelectedFlipDiscardIds((current) =>
                current.includes(instanceId)
                  ? current.filter((id) => id !== instanceId)
                  : [...current, instanceId],
              )
            }
            onSkip={() => {
              match.setSelectedFlipDiscardIds([])
              match.dispatch(
                {
                  kind: 'resolve-flip',
                  playerId: match.viewerPlayerId,
                  activate: false,
                },
                '未發動 FLIP，繼續傷害結算。',
              )
            }}
            onActivate={(chooseOneModeIndex, targetIds, effectTargetIds, thenTargetIds) => {
              match.setSelectedFlipDiscardIds([])
              match.dispatch(
                {
                  kind: 'resolve-flip',
                  playerId: match.viewerPlayerId,
                  activate: true,
                  discardHandIds: match.selectedFlipDiscardIds,
                  chooseOneModeIndex,
                  targetIds,
                  effectTargetIds,
                  thenTargetIds,
                },
                `已發動${match.game.pendingBattle?.revealedHpCard?.name ?? 'FLIP'}。`,
              )
            }}
          />
        )}
    </>
  )
}
