import { compilePendingDecisionDescriptor, getRefreshCandidates, getPlaceHandHpCandidates } from '../../game/core'
import {
  DecisionModal,
  InspectDeckModal,
  RevealTopDeckModal,
  DrawUpToResponseModal,
  HandDiscardResponseModal,
  OpponentRestSupportResponseModal,
  PlaceHandHpModal,
  ReorderHpModal,
  EffectOrderModal,
  ExtraDeckAttackModal,
} from '../modals/GameModals'
import type {
  BattleUiMatchLike,
  BattleUiPendingEffectLike,
} from '../../hooks/battleUiContracts'

const describeDrawUpToReason = (
  match: BattleUiMatchLike,
  pending: NonNullable<BattleUiMatchLike['game']['pendingDrawUpTo']>,
): string | undefined => {
  const condition = pending.condition
  if (!condition) return undefined

  const sourceId = pending.sourceCardId
  const sourceLabel = sourceId
    ? `${sourceId} ${pending.sourceCardName}`
    : pending.sourceCardName
  if (condition.kind === 'active-support-count-at-least') {
    const activeSupportCount = match.game.players[pending.sourcePlayerId].supportArea.filter(
      (support) => !support.rested,
    ).length
    return `由「${sourceLabel}」技能效果觸發：支援區有 ${activeSupportCount} 張啟動卡（需要至少 ${condition.count} 張）`
  }

  return `由「${sourceLabel}」效果條件觸發抽牌`
}

export interface PendingDecisionModalHostProps {
  match: BattleUiMatchLike
  pending: BattleUiPendingEffectLike
}

export function PendingDecisionModalHost({
  match,
  pending,
}: PendingDecisionModalHostProps) {
  const decisionDescriptor = compilePendingDecisionDescriptor(match.game, undefined, {
    viewerPlayerId: match.viewerPlayerId,
  })

  const pendingInspect =
    match.game.pendingInspectDeck &&
    match.game.pendingInspectDeck.playerId === match.viewerPlayerId &&
    !match.game.pendingRefresh &&
    !(
      match.game.pendingEffectOrder &&
      !match.game.pendingEffectOrder.resolvedOrder
    )
      ? match.game.pendingInspectDeck
      : null

  const pendingReveal =
    match.game.pendingRevealTopDeck &&
    !(
      match.game.pendingEffectOrder &&
      !match.game.pendingEffectOrder.resolvedOrder
    )
      ? match.game.pendingRevealTopDeck
      : null

  const pendingEffectOrder =
    match.game.pendingEffectOrder &&
    !match.game.pendingEffectOrder.resolvedOrder &&
    match.game.pendingEffectOrder.playerId === match.viewerPlayerId &&
    !match.game.pendingRefresh &&
    !match.game.pendingOnPlay
      ? match.game.pendingEffectOrder
      : null

  const effectOrderDescriptor =
    decisionDescriptor?.decisionKind === 'effect-order'
      ? decisionDescriptor
      : null

  const pendingDrawUpTo =
    match.game.pendingDrawUpTo &&
    match.game.pendingDrawUpTo.playerId === match.viewerPlayerId &&
    !pendingEffectOrder &&
    !pending.pendingEffect
      ? match.game.pendingDrawUpTo
      : null

  const pendingExtraDeckAttack =
    match.game.pendingExtraDeckAttack &&
    match.game.pendingExtraDeckAttack.playerId === match.viewerPlayerId &&
    !pending.pendingEffect &&
    !pendingEffectOrder
      ? match.game.pendingExtraDeckAttack
      : null
  const extraDeckAttackCandidateIds =
    pendingExtraDeckAttack &&
    decisionDescriptor?.decisionKind === 'extra-deck-attack'
      ? new Set(decisionDescriptor.steps[0]?.candidateIds ?? [])
      : new Set(pendingExtraDeckAttack?.candidateIds ?? [])
  const extraDeckAttackCandidates = pendingExtraDeckAttack
    ? (match.game.players[match.viewerPlayerId].extraDeck ?? []).filter((card) =>
        extraDeckAttackCandidateIds.has(card.instanceId),
      )
    : []

  const pendingStageTrigger = match.game.pendingStageTrigger
  const isCookieSkillTrigger = pendingStageTrigger?.sourceKind === 'cookie-skill'
  const isCookieEquipTrigger = pendingStageTrigger?.sourceKind === 'cookie-equip'
  const triggeredDraw = pendingStageTrigger?.effects?.find(effect => effect.kind === 'draw-up-to')
  const mustReplaceEmptyBattleArea =
    !match.game.pendingRefresh &&
    match.pendingPlayer?.battleArea.length === 0 &&
    match.pendingOptions.length > 0

  return (
    <>
      {pendingExtraDeckAttack && (
        <ExtraDeckAttackModal
          sourceCardName={pendingExtraDeckAttack.sourceCardName}
          cardName={pendingExtraDeckAttack.cardName}
          candidates={extraDeckAttackCandidates}
          optional={pendingExtraDeckAttack.optional}
          resolution={pendingExtraDeckAttack.resolution}
          onSelect={(extraDeckInstanceId) => {
            const selectedCard = extraDeckAttackCandidates.find(
              (card) => card.instanceId === extraDeckInstanceId,
            )
            match.dispatch(
              {
                kind: 'resolve-extra-deck-attack',
                playerId: match.viewerPlayerId,
                extraDeckInstanceId,
              },
              `已選擇「${selectedCard?.name ?? pendingExtraDeckAttack.cardName}」的${pendingExtraDeckAttack.resolution === 'play' ? '登場' : pendingExtraDeckAttack.resolution === 'skill' ? '技能' : '攻擊'}效果。`,
            )
          }}
          onSkip={() => {
            if (!pendingExtraDeckAttack.optional) return
            match.dispatch(
              {
                kind: 'resolve-extra-deck-attack',
                playerId: match.viewerPlayerId,
              },
              `已略過額外牌組${pendingExtraDeckAttack.resolution === 'play' ? '登場' : pendingExtraDeckAttack.resolution === 'skill' ? '技能' : '攻擊'}效果。`,
            )
          }}
        />
      )}

      {match.game.pendingAbilityEffect?.pendingReorderHp &&
        match.game.pendingAbilityEffect.playerId === match.viewerPlayerId &&
        !pending.pendingEffect && (() => {
          const pendingReorderHp = match.game.pendingAbilityEffect!.pendingReorderHp!
          const target = match.game.players[pendingReorderHp.targetPlayerId].battleArea.find(
            (cookie) => cookie.card.instanceId === pendingReorderHp.targetInstanceId,
          )
          const sourceCard = Object.values(match.game.players)
            .flatMap((player) => [
              ...player.battleArea.map((entry) => entry.card),
              ...player.hand,
              ...player.discardPile,
              ...player.supportArea.map((entry) => entry.card),
              ...(player.stage ? [player.stage.card] : []),
            ])
            .find(
              (card) =>
                card.instanceId ===
                match.game.pendingAbilityEffect?.sourceInstanceId,
            )
          return target ? (
            <ReorderHpModal
              sourceCardName={
                match.game.pendingAbilityEffect?.sourceCardName ??
                sourceCard?.name ??
                '技能'
              }
              sourceCard={sourceCard}
              effectText={sourceCard?.skill?.text}
              targetCardName={target.card.name}
              cards={target.hpCards}
              onConfirm={(orderedCardIds) => {
                match.dispatch(
                  {
                    kind: 'resolve-reorder-hp',
                    playerId: match.viewerPlayerId,
                    orderedCardIds,
                  },
                  `重新排列 ${target.card.name} 的 HP 卡`,
                )
              }}
            />
          ) : null
        })()}

      {match.game.pendingAbilityEffect?.pendingPlace &&
        match.game.pendingAbilityEffect.playerId === match.viewerPlayerId &&
        !pending.pendingEffect && (() => {
          const pendingPlace = match.game.pendingAbilityEffect!.pendingPlace!
          const ability = match.game.pendingAbilityEffect!
          const currentEffect = ability.effects[ability.effectIndex]
          const placement = currentEffect?.kind === 'hand-to-hp' ? currentEffect : undefined
          const target = match.game.players[match.viewerPlayerId].battleArea.find(
            (cookie) => cookie.card.instanceId === pendingPlace.targetInstanceId,
          )
          const sourceCard = Object.values(match.game.players)
            .flatMap((player) => [
              ...player.battleArea.map((entry) => entry.card),
              ...player.hand,
              ...player.discardPile,
              ...player.supportArea.map((entry) => entry.card),
              ...(player.stage ? [player.stage.card] : []),
            ])
            .find(
              (card) =>
                card.instanceId ===
                match.game.pendingAbilityEffect?.sourceInstanceId,
            )
          return (
            <PlaceHandHpModal
              sourceCardName={
                match.game.pendingAbilityEffect?.sourceCardName ??
                sourceCard?.name ??
                '技能'
              }
              sourceCard={sourceCard}
              effectText={ability.battleContinuation === 'attack-effect' && sourceCard?.type === 'cookie' ? sourceCard.attackText : sourceCard?.skill?.text}
              targetCardName={target?.card.name ?? '目標餅乾'}
              hand={getPlaceHandHpCandidates(match.game, match.viewerPlayerId)}
              required={placement?.handPlacementRequired}
              faceUp={placement?.faceUp}
              hpPlacement={placement?.hpPlacement}
              selectedId={match.selectedPlaceHandHpId}
              onToggleCard={(instanceId) =>
                match.setSelectedPlaceHandHpId((current) =>
                  current === instanceId ? undefined : instanceId,
                )
              }
              onSkip={() => {
                match.setSelectedPlaceHandHpId(undefined)
                match.dispatch(
                  {
                    kind: 'resolve-place-hand-hp',
                    playerId: match.viewerPlayerId,
                  },
                  '已略過放置 HP。',
                )
              }}
              onConfirm={() => {
                const selectedId = match.selectedPlaceHandHpId
                match.setSelectedPlaceHandHpId(undefined)
                match.dispatch(
                  {
                    kind: 'resolve-place-hand-hp',
                    playerId: match.viewerPlayerId,
                    handCardInstanceId: selectedId,
                  },
                  '已放置 1 張手牌到餅乾的 HP 最上方。',
                )
              }}
            />
          )
        })()}

      {match.game.pendingOpponentHandDiscard &&
        match.game.pendingOpponentHandDiscard.playerId ===
          match.viewerPlayerId &&
        !pending.pendingEffect && (() => {
          const handDiscard = match.game.pendingOpponentHandDiscard
          const sourceCard = Object.values(match.game.players)
            .flatMap((player) => [
              ...player.battleArea.map((entry) => entry.card),
              ...player.hand,
              ...player.discardPile,
              ...player.breakArea,
              ...player.supportArea.map((entry) => entry.card),
              ...(player.stage ? [player.stage.card] : []),
            ])
            .find((card) => card.instanceId === handDiscard.sourceInstanceId)
          const effectText =
            (handDiscard.effectText !== 'discard-hand' && handDiscard.effectText !== 'opponent-discard-hand'
              ? handDiscard.effectText : undefined) ??
            sourceCard?.effectText ??
            sourceCard?.skill?.text ??
            sourceCard?.trap?.text ??
            sourceCard?.item?.text
          const descriptorCandidates =
            decisionDescriptor?.decisionKind === 'opponent-hand-discard'
              ? new Set(decisionDescriptor.steps[0]?.candidateIds)
              : null
          const hand = descriptorCandidates
            ? match.game.players[match.viewerPlayerId].hand.filter((card) =>
                descriptorCandidates.has(card.instanceId) &&
                !(handDiscard.excludedCardIds ?? []).includes(card.instanceId),
              )
            : match.game.players[match.viewerPlayerId].hand.filter(
                (card) =>
                  !(handDiscard.excludedCardIds ?? []).includes(card.instanceId) &&
                  (handDiscard.energyColor === undefined ||
                    card.energyColor === handDiscard.energyColor) &&
                  (!handDiscard.cookieOnly || card.type === 'cookie') &&
                  (!handDiscard.hasFlip || Boolean(card.flip)),
              )

          return (
            <HandDiscardResponseModal
              sourceCardName={handDiscard.sourceCardName}
              sourceCard={sourceCard}
              effectText={handDiscard.itemActivation ? handDiscard.effectText : effectText}
              hand={hand}
              requiredCount={handDiscard.count}
              atLeast={handDiscard.atLeast}
              optional={handDiscard.optional}
              destination={handDiscard.destination}
              placementByCardId={match.selectedOpponentDiscardPlacementById ?? {}}
              onSetPlacement={(instanceId, placement) =>
                match.setSelectedOpponentDiscardPlacementById?.((current) => ({
                  ...current,
                  [instanceId]: placement,
                }))
              }
              continuesFromDraw={handDiscard.chainedFromDrawUpTo}
              selectedIds={match.selectedOpponentDiscardIds}
              onCancelItem={handDiscard.itemActivation ? () => {
                match.setSelectedOpponentDiscardIds([])
                match.setSelectedOpponentDiscardPlacementById?.({})
                match.dispatch({ kind: 'cancel-item-activation', playerId: match.viewerPlayerId }, '已取消使用道具，未支付費用。')
              } : undefined}
              onToggleCard={(instanceId) => {
                match.setSelectedOpponentDiscardIds((current) => {
                  if (current.includes(instanceId)) {
                    match.setSelectedOpponentDiscardPlacementById?.((placements) => {
                      const next = { ...placements }
                      delete next[instanceId]
                      return next
                    })
                    return current.filter((id) => id !== instanceId)
                  }
                  return handDiscard.atLeast || current.length < handDiscard.count
                    ? [...current, instanceId]
                    : current
                })
              }}
              onConfirm={() => {
                const ids = match.selectedOpponentDiscardIds
                match.setSelectedOpponentDiscardIds([])
                const placementByCardId = match.selectedOpponentDiscardPlacementById ?? {}
                match.setSelectedOpponentDiscardPlacementById?.({})
                match.dispatch(
                  {
                    kind: 'resolve-opponent-hand-discard',
                    playerId: match.viewerPlayerId,
                    cardIds: ids,
                    ...(handDiscard.destination === 'deck-top-or-bottom'
                      ? { placementByCardId }
                      : {}),
                  },
                  `已棄置 ${ids.length} 張手牌。`,
                )
              }}
            />
          )
        })()}

      {match.game.pendingOpponentRestSupport &&
        match.game.pendingOpponentRestSupport.playerId ===
          match.viewerPlayerId &&
        !pending.pendingEffect && (() => {
          const restSupport = match.game.pendingOpponentRestSupport
          const sourceCard = Object.values(match.game.players)
            .flatMap((player) => [
              ...player.battleArea.map((entry) => entry.card),
              ...player.hand,
              ...player.discardPile,
              ...player.supportArea.map((entry) => entry.card),
              ...(player.stage ? [player.stage.card] : []),
            ])
            .find((card) => card.instanceId === restSupport.sourceInstanceId)
          const effectText =
            sourceCard?.effectText ??
            sourceCard?.skill?.text ??
            sourceCard?.trap?.text ??
            sourceCard?.item?.text ??
            restSupport.effectText
          const descriptorCandidates =
            decisionDescriptor?.decisionKind === 'opponent-rest-support'
              ? new Set(decisionDescriptor.steps[0]?.candidateIds)
              : null
          const candidates = match.game.players[match.viewerPlayerId]
            .supportArea
            .map((entry) => entry.card)
            .filter(
              (card) =>
                (descriptorCandidates
                  ? descriptorCandidates.has(card.instanceId)
                  : !restSupport.activeOnly ||
                    !match.game.players[match.viewerPlayerId].supportArea.find(
                      (entry) => entry.card.instanceId === card.instanceId,
                    )?.rested),
            )

          return (
            <OpponentRestSupportResponseModal
              sourceCardName={restSupport.sourceCardName}
              sourceCard={sourceCard}
              effectText={effectText}
              support={candidates}
              requiredCount={restSupport.count}
              activeOnly={Boolean(restSupport.activeOnly)}
              selectedIds={match.selectedOpponentRestSupportIds}
              onToggleCard={(instanceId) =>
                match.setSelectedOpponentRestSupportIds((current) =>
                  current.includes(instanceId)
                    ? current.filter((id) => id !== instanceId)
                    : current.length < restSupport.count
                      ? [...current, instanceId]
                      : current,
                )
              }
              onConfirm={() => {
                const ids = match.selectedOpponentRestSupportIds
                match.setSelectedOpponentRestSupportIds([])
                match.dispatch(
                  {
                    kind: 'resolve-opponent-rest-support',
                    playerId: match.viewerPlayerId,
                    cardIds: ids,
                  },
                  `已橫置 ${ids.length} 張支援卡。`,
                )
              }}
            />
          )
        })()}

      {pendingDrawUpTo && (() => {
          const drawUpTo = pendingDrawUpTo
          const sourceCard = Object.values(match.game.players)
            .flatMap((p) => p.battleArea)
            .find((c) => c.card.instanceId === drawUpTo.sourceInstanceId)
          const sourceInHand = match.game.players[match.viewerPlayerId].hand
            .find((c) => c.instanceId === drawUpTo.sourceInstanceId)
          const sourceInDiscard = match.game.players[match.viewerPlayerId].discardPile
            .find((c) => c.instanceId === drawUpTo.sourceInstanceId)
          const sourceInSupport = match.game.players[match.viewerPlayerId].supportArea
            .find((c) => c.card.instanceId === drawUpTo.sourceInstanceId)
          const sourceInBreak = match.game.players[match.viewerPlayerId].breakArea
            .find((c) => c.instanceId === drawUpTo.sourceInstanceId)
          const sourceInStage = Object.values(match.game.players)
            .map(player => player.stage?.card)
            .find(card => card?.instanceId === drawUpTo.sourceInstanceId)
          const sourceInEquipment = Object.values(match.game.players)
            .flatMap(player => player.battleArea.flatMap(cookie => cookie.equippedCards ?? []))
            .find(card => card.instanceId === drawUpTo.sourceInstanceId)
          const sourceDisplayCard =
            sourceCard?.card ??
            sourceInHand ??
            sourceInDiscard ??
            sourceInSupport?.card ?? sourceInBreak ?? sourceInEquipment ?? sourceInStage
          const effectText = drawUpTo.effectText
            ?? sourceInStage?.stageAbility?.text
            ?? sourceInEquipment?.effectText
            ?? sourceCard?.card.effectText
            ?? sourceInHand?.effectText
            ?? sourceInDiscard?.effectText
            ?? sourceInSupport?.card.effectText
            ?? (sourceInHand && 'item' in sourceInHand && sourceInHand.item
              ? sourceInHand.item.text
              : undefined)
            ?? (sourceInDiscard && 'item' in sourceInDiscard && sourceInDiscard.item
              ? sourceInDiscard.item.text
              : undefined)
          return (
            <DrawUpToResponseModal
              sourceCardName={drawUpTo.sourceCardName}
              sourceCard={sourceDisplayCard}
              effectText={effectText}
              reasonText={describeDrawUpToReason(match, drawUpTo)}
              max={drawUpTo.max}
              deckSize={match.game.players[match.viewerPlayerId].deck.length}
              followedByDiscard={Boolean(
                drawUpTo.afterEffects?.some((effect) => effect.kind === 'discard-hand'),
              )}
              onConfirm={(drawCount) => {
                match.dispatch(
                  {
                    kind: 'resolve-draw-up-to',
                    playerId: match.viewerPlayerId,
                    drawCount,
                  },
                  drawCount === 0
                    ? '已選擇不抽牌。'
                    : `已從牌庫抽取 ${drawCount} 張牌。`,
                )
              }}
            />
          )
        })()}

      {match.game.pendingStageTrigger &&
        match.game.pendingStageTrigger.playerId ===
          match.viewerPlayerId &&
        !pendingEffectOrder &&
        !pending.pendingEffect && (
          <div
            className="modal-backdrop"
            role="presentation"
            style={{ pointerEvents: 'none' }}
          >
            <section
              className="faint-response-modal"
              role="dialog"
              style={{ pointerEvents: 'auto' }}
            >
              <h2>
                {pendingStageTrigger?.sourceCardName}{' '}
                {isCookieSkillTrigger ? '技能' : isCookieEquipTrigger ? '裝備效果' : '效果'}
              </h2>
              <p className="faint-effect-text">
                {pendingStageTrigger?.effectText}
              </p>
              <p className="faint-target-hint">
                {isCookieEquipTrigger
                  ? `宿主已宣告攻擊，是否抽最多 ${triggeredDraw?.kind === 'draw-up-to' ? triggeredDraw.max : 0} 張牌？`
                  : isCookieSkillTrigger
                  ? '是否發動此技能？'
                  : '是否發動效果抽 1 張牌？'}
              </p>
              <div className="faint-modal-actions">
                <button
                  type="button"
                  className="modal-button"
                  onClick={() => {
                    match.dispatch(
                      {
                        kind: 'resolve-stage-trigger',
                        playerId: match.viewerPlayerId,
                        action: 'skip',
                      },
                      isCookieEquipTrigger ? '已略過裝備的攻擊觸發效果。' : '已略過觸發效果。',
                    )
                  }}
                >
                  略過
                </button>
                <button
                  type="button"
                  className="modal-button primary"
                  disabled={
                    match.game.players[match.viewerPlayerId].deck.length === 0 &&
                    getRefreshCandidates(
                      match.game,
                      match.viewerPlayerId,
                    ).length === 0
                  }
                  onClick={() => {
                    match.dispatch(
                      {
                        kind: 'resolve-stage-trigger',
                        playerId: match.viewerPlayerId,
                        action: 'activate',
                      },
                      isCookieEquipTrigger ? '已發動裝備效果，請選擇抽牌張數。' : isCookieSkillTrigger ? '已發動技能。' : '已發動場景效果抽 1 張牌。',
                    )
                  }}
                >
                  發動
                </button>
              </div>
            </section>
          </div>
        )}

      {match.pendingPlayer &&
        match.pendingPlayer.id === match.viewerPlayerId && (
          <DecisionModal
            isRefresh={Boolean(match.game.pendingRefresh)}
            playerName={match.pendingPlayer.name}
            replacementCount={match.replacementTask?.remaining}
            options={match.pendingOptions}
            isOptionDisabled={() => false}
            onSkipReplacement={
              match.game.pendingRefresh || mustReplaceEmptyBattleArea
                ? undefined
                : () =>
                    match.dispatch(
                      {
                        kind: 'skip-replacement',
                        playerId: match.pendingPlayer!.id,
                      },
                      '已選擇不補餅乾。',
                    )
            }
            onSelect={(instanceId) => {
              if (match.game.pendingRefresh) {
                match.dispatch(
                  {
                    kind: 'refresh-deck',
                    playerId: match.pendingPlayer!.id,
                    cookieInstanceId: instanceId,
                  },
                  '牌庫 Refresh 已完成。',
                  (nextGame) => pending.handleOnPlayTrigger(nextGame),
                )
              } else {
                match.dispatch(
                  {
                    kind: 'replace-cookie',
                    playerId: match.pendingPlayer!.id,
                    instanceId,
                  },
                  '已補充新的戰鬥區餅乾。',
                  (nextGame) => {
                    if (nextGame.pendingRefresh) return
                    pending.handleOnPlayTrigger(nextGame)
                  },
                )
              }
            }}
          />
        )}

      {pendingEffectOrder && !pending.pendingEffect && (
        <EffectOrderModal
          items={pendingEffectOrder.items}
          stepLabel={effectOrderDescriptor?.steps[0]?.label}
          onConfirm={(orderedIds) => {
            match.dispatch(
              {
                kind: 'resolve-effect-order',
                playerId: match.viewerPlayerId,
                orderedIds,
              },
              '已決定同時觸發效果的處理順序。',
            )
          }}
        />
      )}

      {pendingInspect && (
        <InspectDeckModal
          key={pendingInspect.sourceInstanceId}
          sourceCardName={pendingInspect.sourceCardName}
          revealedCards={pendingInspect.revealedCards}
          pickCount={pendingInspect.pickCount}
          restDestination={pendingInspect.restDestination}
          pickDestination={pendingInspect.pickDestination}
          pickSupportRested={pendingInspect.pickSupportRested}
          filterColor={pendingInspect.filterColor}
          filterType={pendingInspect.filterType}
          filterKeyword={pendingInspect.filterKeyword}
          filterHasSpecialPlay={pendingInspect.filterHasSpecialPlay}
          optionalPick={pendingInspect.optionalPick}
          revealPicked={pendingInspect.revealPicked}
          onConfirm={(pickedCardIds, restOrder, selectedRestDestination) => {
            const effectiveRestDestination =
              selectedRestDestination ?? pendingInspect.restDestination
            const restLabel =
              effectiveRestDestination === 'trash'
                ? '棄牌區'
                : effectiveRestDestination === 'top'
                  ? '牌庫頂'
                  : effectiveRestDestination === 'support-rested'
                    ? '支援區（橫置）'
                    : effectiveRestDestination === 'top-or-bottom'
                      ? '牌庫頂或牌庫底'
                      : '牌庫底'
            match.dispatch(
              {
                kind: 'resolve-inspect-deck',
                playerId: match.viewerPlayerId,
                pickedCardIds,
                restOrder,
                ...(selectedRestDestination
                  ? { restDestination: selectedRestDestination }
                  : {}),
              },
                  pickedCardIds.length > 0
                    ? `已選擇卡牌${
                    pendingInspect.pickDestination === 'battle'
                      ? '登場'
                      : pendingInspect.pickDestination === 'support'
                        ? '放入支援區'
                        : '加入手牌'
                  }，其餘放入${restLabel}。`
                : `沒有選擇卡牌，全部放入${restLabel}。`,
            )
          }}
        />
      )}

      {pendingReveal && (
        <RevealTopDeckModal
          key={pendingReveal.sourceInstanceId}
          sourceCardName={pendingReveal.sourceCardName}
          revealedCard={pendingReveal.revealedCard}
            matched={pendingReveal.matched}
            deckPosition={pendingReveal.deckPosition}
            addMatchedToHand={pendingReveal.addMatchedToHand}
            playMatchedAfterSourceTrash={pendingReveal.playMatchedAfterSourceTrash}
            hasFollowupEffects={pendingReveal.nestedEffects.length > 0}
          canConfirm={pendingReveal.playerId === match.viewerPlayerId}
          onConfirm={() => {
            if (pendingReveal.playerId !== match.viewerPlayerId) return
            match.dispatch(
              {
                kind: 'resolve-reveal-top-deck',
                playerId: match.viewerPlayerId,
              },
              pendingReveal.matched
                ? `翻到 ${pendingReveal.revealedCard.name}，條件匹配！`
                : `翻到 ${pendingReveal.revealedCard.name}，條件未匹配。`,
            )
          }}
        />
      )}
    </>
  )
}
