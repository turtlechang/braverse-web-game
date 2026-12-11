import { useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronLeft,
  Maximize2,
  Minimize2,
  Sparkles,
} from 'lucide-react'
import type { CardEffect, CardSkill, GameCard } from '../../game/core'
import { hasFixedModifierTargets, isEffectUntargeted, requiresEffectCardSelection } from '../../game/core'
import { CardEffectText, CardFace, EnergyCostIcons } from '../cards/CardVisuals'
import { getSkillCostTotal } from '../cards/cardVisualUtils'
import { describeEffect, getSkillLabels } from './effectUiUtils'
import { energyColorLabel } from '../gameUiLabels'
import {
  GuidedPhaseSteps,
  type GuidedPhase,
  type GuidedPhaseId,
} from './GuidedPhaseSteps'
import type { PendingEffect } from './effectUiTypes'
import {
  OptionalCostAttackModal,
  type OptionalCostAttackModalProps,
} from '../modals/OptionalCostAttackModal'
import './EffectPanel.css'

export interface EffectPanelProps {
  pendingEffect: PendingEffect | null
  currentEffect: CardEffect | null
  effectHistory: string[]
  onConfirm: (deckToTrashAmount?: number) => void
  onSkip: () => void
  onCancel?: () => void
  candidateCards?: GameCard[]
  candidateLabels?: Record<string, string>
  onToggleCandidate?: (instanceId: string) => void
  restSupportCandidates?: GameCard[]
  damageTargetCandidates?: GameCard[]
  costSupportCandidates?: GameCard[]
  selectedCostSupportIds?: Set<string>
  onToggleCostSupport?: (instanceId: string) => void
  discardHandCandidates?: GameCard[]
  selectedDiscardHandIds?: Set<string>
  onToggleDiscardHand?: (instanceId: string) => void
  discardHandCost?: number
  hpToTrashCandidates?: GameCard[]
  selectedHpToTrashTargetIds?: Set<string>
  onToggleHpToTrash?: (instanceId: string) => void
  hpToTrashCost?: number
  hpToTrashSharedTotal?: number
  hpToTrashSelectionSatisfied?: boolean
  showCancelSkill?: boolean
  energyPaymentValid?: boolean
  paymentCandidates?: GameCard[]
  selectedPaymentIds?: Set<string>
  onTogglePayment?: (instanceId: string) => void
  trashBattleCookieCandidates?: GameCard[]
  selectedTrashBattleCookieIds?: Set<string>
  onToggleTrashBattleCookie?: (instanceId: string) => void
  trashBattleCookieCost?: number
  trashCookieToBreakAreaCandidates?: GameCard[]
  selectedTrashCookieToBreakAreaIds?: Set<string>
  onToggleTrashCookieToBreakArea?: (instanceId: string) => void
  trashCookieToBreakAreaCost?: number
  handToBreakAreaCandidates?: GameCard[]
  selectedHandToBreakAreaIds?: Set<string>
  onToggleHandToBreakArea?: (instanceId: string) => void
  handToBreakAreaCost?: number
  battleCookieToHandCandidates?: GameCard[]
  selectedBattleToHandIds?: Set<string>
  onToggleBattleToHand?: (instanceId: string) => void
  battleCookieToHandCost?: number
  positionCostCandidates?: GameCard[]
  selectedPositionCostTargetIds?: Set<string>
  onTogglePositionCost?: (instanceId: string) => void
  positionCost?: CardSkill['cost']['battleCookiePosition']
  trashToDeckBottomCandidates?: GameCard[]
  selectedTrashToDeckBottomIds?: Set<string>
  onToggleTrashToDeckBottom?: (instanceId: string) => void
  trashToDeckBottomCost?: number
  trashToDeckCandidates?: GameCard[]
  selectedTrashToDeckIds?: Set<string>
  onToggleTrashToDeck?: (instanceId: string) => void
  trashToDeckCost?: number
  showTargetSelection?: boolean
  effectConditionMet?: boolean
  effectSelectionError?: string | null
  optionalCostAttack?: Omit<OptionalCostAttackModalProps, 'embedded'> | null
  /** 目前效果是「選擇一項」時，由呼叫端接手展開選定的模式。 */
  onChooseMode?: (modeIndex: number) => void
  /** 規則層計算的各模式可執行性；未提供時維持向後相容，全部可選。 */
  chooseOneModePlayable?: readonly boolean[]
  /** 設定 hp-to-trash 目前選定目標的個別 HP 移除數量。 */
  onSetTargetAmount?: (instanceId: string, amount: number) => void
}

function CandidateButtons({
  cards,
  selectedIds,
  selectedOrderIds,
  labels,
  onToggle,
  className,
  readOnly = false,
}: {
  cards: GameCard[]
  selectedIds: Set<string>
  selectedOrderIds?: string[]
  labels?: Record<string, string>
  onToggle?: (instanceId: string) => void
  className: string
  readOnly?: boolean
}) {
  if (cards.length === 0) return null

  return (
    <div className={`effect-candidates ${className}`}>
      {cards.map((card, index) => {
        const selected = selectedIds.has(card.instanceId)
        const selectionOrder = selectedOrderIds?.indexOf(card.instanceId) ?? -1
        return (
          <div className="effect-candidate-entry" key={card.instanceId}>
          <button
            type="button"
            className={selected ? 'is-selected' : ''}
            aria-pressed={selected}
            disabled={readOnly}
            data-fixed-target={readOnly || undefined}
            onClick={() => onToggle?.(card.instanceId)}
          >
            <CardFace card={card} selected={selected} concealed={card.id === 'hidden'} />
            <span>{card.id === 'hidden' ? `對手手牌 ${index + 1}（未公開）` : card.name}</span>
            {labels?.[card.instanceId] && <small>{labels[card.instanceId]}</small>}
            {selectionOrder >= 0 && <small>第 {selectionOrder + 1} 順位</small>}
            {!readOnly && <small className="effect-candidate-status">{selected ? '✓ 已選取 · 點擊取消' : '點擊選取'}</small>}
          </button>
          {card.id !== 'hidden' && (card.skill?.text || card.effectText) && (
            <details className="effect-candidate-details">
              <summary>查看 {card.name} 卡文</summary>
              <CardEffectText text={card.skill?.text || card.effectText || ''} />
            </details>
          )}
          </div>
        )
      })}
    </div>
  )
}

function HpAmountCandidateButtons({
  cards,
  selectedIds,
  selectedOrderIds,
  selectedAmounts,
  amountMin,
  amountMax,
  onToggle,
  onSetAmount,
}: {
  cards: GameCard[]
  selectedIds: Set<string>
  selectedOrderIds?: string[]
  selectedAmounts: number[]
  amountMin: number
  amountMax: number
  onToggle?: (instanceId: string) => void
  onSetAmount?: (instanceId: string, amount: number) => void
}) {
  if (cards.length === 0) return null

  return (
    <div className="effect-hp-amount-candidates">
      {cards.map((card) => {
        const selected = selectedIds.has(card.instanceId)
        const selectionOrder = selectedOrderIds?.indexOf(card.instanceId) ?? -1
        const selectedAmount =
          selectionOrder >= 0
            ? (selectedAmounts[selectionOrder] ?? amountMax)
            : null
        return (
          <div
            className={`effect-hp-amount-candidate${selected ? ' is-selected' : ''}`}
            key={card.instanceId}
          >
            <button
              type="button"
              className="effect-hp-amount-card"
              onClick={() => onToggle?.(card.instanceId)}
              aria-pressed={selected}
            >
              <CardFace card={card} selected={selected} />
              <span>{card.name}</span>
              {selectionOrder >= 0 && (
                <small>第 {selectionOrder + 1} 隻</small>
              )}
            </button>
            {selected && (
              <div
                className="effect-hp-amount-options"
                role="group"
                aria-label={`${card.name}移除 HP 張數`}
              >
                {Array.from(
                  { length: amountMax - amountMin + 1 },
                  (_, index) => amountMin + index,
                ).map((amount) => (
                  <button
                    key={amount}
                    type="button"
                    className={selectedAmount === amount ? 'is-selected' : ''}
                    aria-pressed={selectedAmount === amount}
                    onClick={() => onSetAmount?.(card.instanceId, amount)}
                  >
                    {amount} 張 HP
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function splitAttackText(text: string): { primary: string; followUp: string | null } {
  const separatorIndex = text.search(/\bThen\b|然後/i)
  if (separatorIndex < 0) {
    return { primary: text.trim(), followUp: null }
  }

  return {
    primary: text.slice(0, separatorIndex).trim(),
    followUp: text.slice(separatorIndex).trim(),
  }
}

/**
 * battleCookieToHand 代價的限制描述，例如「藍色 LV.1 以下」。
 * 顏色／等級依 runtime 代價資料產生，不得寫死特定卡牌的顏色與等級。
 */
function describeBattleToHandConstraint(
  cost: CardSkill['cost']['battleCookieToHand'],
): string {
  if (!cost) return ''
  const color = cost.energyColor
    ? (energyColorLabel[cost.energyColor] ?? String(cost.energyColor))
    : ''
  const level =
    cost.level !== undefined
      ? `LV.${cost.level}`
      : cost.minLevel !== undefined && cost.maxLevel !== undefined
        ? `LV.${cost.minLevel}～${cost.maxLevel}`
        : cost.maxLevel !== undefined
          ? `LV.${cost.maxLevel} 以下`
          : cost.minLevel !== undefined
            ? `LV.${cost.minLevel} 以上`
            : ''
  return [color, level].filter(Boolean).join(' ')
}

function EffectPanelContent({
  pendingEffect,
  currentEffect,
  effectHistory,
  onConfirm,
  onSkip,
  onCancel,
  candidateCards = [],
  candidateLabels,
  onToggleCandidate,
  restSupportCandidates = [],
  damageTargetCandidates = [],
  costSupportCandidates = [],
  selectedCostSupportIds = new Set<string>(),
  onToggleCostSupport,
  discardHandCandidates = [],
  selectedDiscardHandIds = new Set<string>(),
  onToggleDiscardHand,
  discardHandCost = 0,
  hpToTrashCandidates = [],
  selectedHpToTrashTargetIds = new Set<string>(),
  onToggleHpToTrash,
  hpToTrashCost = 0,
  hpToTrashSharedTotal,
  hpToTrashSelectionSatisfied,
  showCancelSkill = false,
  energyPaymentValid,
  paymentCandidates = [],
  selectedPaymentIds = new Set<string>(),
  onTogglePayment,
  trashBattleCookieCandidates = [],
  selectedTrashBattleCookieIds = new Set<string>(),
  onToggleTrashBattleCookie,
  trashBattleCookieCost = 0,
  trashCookieToBreakAreaCandidates = [],
  selectedTrashCookieToBreakAreaIds = new Set<string>(),
  onToggleTrashCookieToBreakArea,
  trashCookieToBreakAreaCost = 0,
  handToBreakAreaCandidates = [],
  selectedHandToBreakAreaIds = new Set<string>(),
  onToggleHandToBreakArea,
  handToBreakAreaCost = 0,
  battleCookieToHandCandidates = [],
  selectedBattleToHandIds = new Set<string>(),
  onToggleBattleToHand,
  battleCookieToHandCost = 0,
  positionCostCandidates = [],
  selectedPositionCostTargetIds = new Set<string>(),
  onTogglePositionCost,
  positionCost,
  trashToDeckBottomCandidates = [],
  selectedTrashToDeckBottomIds = new Set<string>(),
  onToggleTrashToDeckBottom,
  trashToDeckBottomCost = 0,
  trashToDeckCandidates = [],
  selectedTrashToDeckIds = new Set<string>(),
  onToggleTrashToDeck,
  trashToDeckCost = 0,
  showTargetSelection = true,
  effectConditionMet = true,
  effectSelectionError = null,
  optionalCostAttack = null,
  onChooseMode,
  chooseOneModePlayable,
  onSetTargetAmount,
}: EffectPanelProps) {
  const skill: CardSkill | undefined = pendingEffect?.skill
  const fixedTargets = hasFixedModifierTargets(currentEffect)
  const isAttackFollowUp = pendingEffect?.sourceKind === 'attack' || pendingEffect?.triggerLabel === '攻擊後續效果'
  const attackTextSections =
    pendingEffect && isAttackFollowUp
      ? splitAttackText(pendingEffect.skill.text)
      : null
  const totalEnergyCost = skill ? getSkillCostTotal(skill) : 0
  const selectableDeckToTrash =
    pendingEffect?.skillActivated &&
    currentEffect?.kind === 'deck-to-trash' &&
    currentEffect.selectableAmount
      ? currentEffect
      : null
  const deckToTrashChoiceSignature = selectableDeckToTrash && pendingEffect
    ? `${pendingEffect.sourceCard.instanceId}:${pendingEffect.effectIndex}`
    : 'none'
  const [deckToTrashChoice, setDeckToTrashChoice] = useState<{
    signature: string
    amount: number
  } | null>(null)
  const selectedDeckToTrashAmount = selectableDeckToTrash
    ? deckToTrashChoice?.signature === deckToTrashChoiceSignature
      ? deckToTrashChoice.amount
      : selectableDeckToTrash.selectableAmount!.max
    : undefined
  const supportAreaCost =
    (skill?.cost.supportToTrash ?? 0) + (skill?.cost.supportToHand ?? 0)
  const supportCostTypeLabel =
    skill?.cost.supportToHandType === 'cookie' ? '餅乾' : '卡牌'
  const supportCostColorLabel = skill?.cost.supportToHandColor
    ? `${energyColorLabel[skill.cost.supportToHandColor]} `
    : ''
  const supportKeyword =
    skill?.cost.supportToTrashKeyword ?? skill?.cost.supportToHandKeyword
  const supportCostKeywordLabel = supportKeyword === 'arena' ? '【Arena】' :
    supportKeyword ? `【${supportKeyword}】` : ''
  const isRestSupportAndDamageEffect =
    currentEffect?.kind === 'rest-support-and-damage'
  const selectedRestSupportIds = new Set(
    pendingEffect?.selectedTargetIds.filter((instanceId) =>
      restSupportCandidates.some((card) => card.instanceId === instanceId),
    ) ?? [],
  )
  const selectedDamageTargetIds = new Set(
    pendingEffect?.selectedTargetIds.filter((instanceId) =>
      damageTargetCandidates.some((card) => card.instanceId === instanceId),
    ) ?? [],
  )
  const selectionLimits =
    fixedTargets
      ? { min: candidateCards.length, max: candidateCards.length }
      : selectableDeckToTrash
      ? selectableDeckToTrash.selectableAmount!
      : currentEffect?.kind === 'damage-all' && currentEffect.sequential
      ? { min: candidateCards.length, max: candidateCards.length }
      : currentEffect?.kind === 'break-to-trash' ||
      currentEffect?.kind === 'trash-to-hand' ||
      currentEffect?.kind === 'trash-to-deck'
      ? {
          min:
            currentEffect.kind === 'trash-to-deck'
              ? currentEffect.min ?? 0
              : 0,
          max: currentEffect.max,
        }
      : currentEffect?.kind === 'equipped-to-hp'
        ? { min: 0, max: currentEffect.max }
      : currentEffect?.kind === 'opponent-battle-to-trash'
        ? { min: currentEffect.min ?? 1, max: 1 }
      : currentEffect?.kind === 'opponent-break-to-trash-then-battle-to-break'
        ? { min: pendingEffect?.compoundEffectStep === 'follow-up' ? 0 : 1, max: 1 }
      : currentEffect?.kind === 'opponent-trash-to-break'
        ? { min: 0, max: currentEffect.max }
      : currentEffect?.kind === 'battle-to-break'
        ? { min: currentEffect.target.min, max: currentEffect.target.max }
      : currentEffect?.kind === 'break-to-battle' ||
          currentEffect?.kind === 'support-to-battle'
        ? { min: 0, max: currentEffect.amount }
        : currentEffect?.kind === 'hand-to-break-by-level-sum' ||
          currentEffect?.kind === 'break-to-hand-by-level-sum'
          ? {
              min:
                currentEffect.kind === 'break-to-hand-by-level-sum' &&
                currentEffect.cardCount !== undefined
                  ? currentEffect.cardCount
                  : 1,
              max:
                currentEffect.kind === 'break-to-hand-by-level-sum' &&
                currentEffect.cardCount !== undefined
                  ? currentEffect.cardCount
                  : candidateCards.length,
            }
        : (currentEffect?.kind === 'hand-to-break' && !currentEffect.revealedCardOnly) ||
            (currentEffect?.kind === 'reveal-hand' && currentEffect.selectCard) ||
            currentEffect?.kind === 'break-to-hand' ||
            currentEffect?.kind === 'rest-support'
          ? {
              min:
                currentEffect.kind === 'reveal-hand'
                  ? currentEffect.minAmount ?? currentEffect.amount
                  : currentEffect.optional
                    ? 0
                    : currentEffect.amount,
              max:
                currentEffect.kind === 'reveal-hand'
                  ? currentEffect.maxAmount ?? currentEffect.amount
                  : currentEffect.amount,
            }
          : currentEffect?.kind === 'hand-to-hp'
            ? { min: currentEffect.optional ? 0 : 1, max: 1 }
          : currentEffect?.kind === 'support-to-hp'
            ? currentEffect.selectTarget
              ? { min: currentEffect.optional ? 0 : 1, max: 2 }
              : { min: currentEffect.optional ? 0 : 1, max: 1 }
          : currentEffect?.kind === 'cycle-hp'
            ? { min: 0, max: 2 }
          : currentEffect?.kind === 'hand-to-battle'
            ? { min: currentEffect.optional ? 0 : currentEffect.amount, max: currentEffect.amount }
          : currentEffect?.kind === 'rest-support-and-damage'
            ? currentEffect.target
            : currentEffect?.kind === 'set-active' && currentEffect.selectable
              ? { min: 0, max: currentEffect.supportCount }
        : currentEffect?.kind === 'support-to-trash' ||
          currentEffect?.kind === 'support-to-hand' ||
          currentEffect?.kind === 'trash-to-battle' ||
          currentEffect?.kind === 'trash-to-support' ||
          currentEffect?.kind === 'trash-to-break'
        ? {
            min:
              currentEffect.kind === 'support-to-hand' &&
              currentEffect.keepCount !== undefined
                ? currentEffect.keepCount
                : (currentEffect.kind === 'support-to-trash' ||
                    currentEffect.kind === 'support-to-hand' ||
                    currentEffect.kind === 'trash-to-battle' ||
                    currentEffect.kind === 'trash-to-support') &&
                  currentEffect.optional
                  ? 0
                  : currentEffect.amount,
            max:
              currentEffect.kind === 'support-to-hand'
                ? currentEffect.keepCount ??
                  (currentEffect.anyNumber
                    ? candidateCards.length
                    : currentEffect.amount)
                : currentEffect.amount,
          }
        : currentEffect?.kind === 'hand-to-support'
          ? {
              min: currentEffect.optional ? 0 : currentEffect.amount,
              max: currentEffect.amount,
            }
        : currentEffect?.kind === 'field-to-trash' &&
            currentEffect.target.sourceOnly
          ? null
        : currentEffect?.kind === 'gain-hp' &&
            currentEffect.target &&
            !currentEffect.target.sourceOnly &&
            !currentEffect.target.previousEffectTargetOnly
          ? currentEffect.target
        : currentEffect && !isEffectUntargeted(currentEffect) &&
        currentEffect.kind !== 'inspect-deck' &&
            currentEffect.kind !== 'optional-cost-attack' &&
        currentEffect.kind !== 'disable-block' &&
        currentEffect.kind !== 'flip-to-support'
          ? 'target' in currentEffect
            ? currentEffect.target
            : null
          : null

  const hpAmountSelection =
    currentEffect?.kind === 'hp-to-trash'
      ? currentEffect.selectableAmount
      : undefined
  const selectedTargetAmounts = pendingEffect?.selectedTargetAmounts ?? []
  const hpAmountsReady =
    !hpAmountSelection ||
    Boolean(
      pendingEffect &&
        pendingEffect.selectedTargetIds.every((_, index) => {
          const amount = selectedTargetAmounts[index]
          return (
            Number.isInteger(amount) &&
            amount >= hpAmountSelection.min &&
            amount <= hpAmountSelection.max
          )
        }),
    )

  const energyPaid = totalEnergyCost > 0
    ? energyPaymentValid === true
    : true
  const supportPaid =
    supportAreaCost === 0 ||
    pendingEffect?.selectedCostSupportToTrashIds.length === supportAreaCost
  const discardAllHand = Boolean(skill?.cost.discardAllHand)
  const discardHandAtLeast = Boolean(skill?.cost.discardHandAtLeast)
  const discardPaid =
    discardHandCost === 0 ||
    (discardAllHand
      ? pendingEffect?.selectedDiscardHandIds.length === discardHandCost
      : discardHandAtLeast
        ? (pendingEffect?.selectedDiscardHandIds.length ?? 0) >= discardHandCost
        : pendingEffect?.selectedDiscardHandIds.length === discardHandCost)
  const hpToTrashPaid = hpToTrashSelectionSatisfied ?? (
    hpToTrashCost === 0 ||
    (pendingEffect?.selectedHpToTrashTargetIds.length ?? 0) === hpToTrashCost
  )
  const trashBattleCookiePaid =
    trashBattleCookieCost === 0 ||
    pendingEffect?.selectedTrashBattleCookieIds.length === trashBattleCookieCost
  const battleCookieToHandPaid =
    battleCookieToHandCost === 0 ||
    (pendingEffect?.selectedBattleToHandIds ?? []).length ===
      battleCookieToHandCost
  const trashToDeckBottomPaid =
    trashToDeckBottomCost === 0 ||
    (pendingEffect?.selectedTrashToDeckBottomIds ?? []).length ===
      trashToDeckBottomCost
  const trashToDeckPaid =
    trashToDeckCost === 0 ||
    (pendingEffect?.selectedTrashToDeckIds ?? []).length === trashToDeckCost
  const extraCostReady =
    supportPaid &&
    discardPaid &&
    hpToTrashPaid &&
    trashBattleCookiePaid &&
    (trashCookieToBreakAreaCost === 0 ||
      (pendingEffect?.selectedTrashCookieToBreakAreaIds ?? []).length === trashCookieToBreakAreaCost) &&
    (handToBreakAreaCost === 0 ||
      (pendingEffect?.selectedHandToBreakAreaIds ?? []).length === handToBreakAreaCost) &&
    (selectedPositionCostTargetIds.size === (positionCost?.count ?? 0)) &&
    battleCookieToHandPaid &&
    trashToDeckBottomPaid &&
    trashToDeckPaid

  const isLevelSumEffect =
    currentEffect?.kind === 'hand-to-break-by-level-sum' ||
    currentEffect?.kind === 'break-to-hand-by-level-sum' ||
    (currentEffect?.kind === 'reveal-hand' && currentEffect.levelSum !== undefined)

  const levelSumTarget =
    currentEffect?.kind === 'reveal-hand'
      ? currentEffect.levelSum
      : currentEffect?.kind === 'hand-to-break-by-level-sum' ||
          currentEffect?.kind === 'break-to-hand-by-level-sum'
        ? currentEffect.targetSum
        : undefined

  const selectedLevelSum = isLevelSumEffect
    ? candidateCards
        .filter((card) =>
          pendingEffect?.selectedTargetIds.includes(card.instanceId),
        )
        .reduce(
          (sum, card) => sum + (card.type === 'cookie' ? card.level : 0),
          0,
        )
    : 0

  const isAtMostLevelSum =
    currentEffect?.kind === 'break-to-hand-by-level-sum' &&
    currentEffect.targetSumMode === 'at-most'

  const targetReady = !effectSelectionError && hpAmountsReady && (
    !showTargetSelection ||
    (isRestSupportAndDamageEffect
      ? Boolean(
          currentEffect &&
            selectedDamageTargetIds.size >= currentEffect.target.min &&
            selectedDamageTargetIds.size <= currentEffect.target.max,
        )
      : isLevelSumEffect
      ? Boolean(
          pendingEffect &&
            selectionLimits &&
            pendingEffect.selectedTargetIds.length >= selectionLimits.min &&
            pendingEffect.selectedTargetIds.length <= selectionLimits.max &&
            (isAtMostLevelSum
              ? selectedLevelSum <= (levelSumTarget ?? 0)
              : selectedLevelSum === (levelSumTarget ?? 0)),
        )
      : !selectionLimits ||
        Boolean(
          pendingEffect &&
            ((selectionLimits.min > 0 &&
              candidateCards.length === 0 &&
              currentEffect !== null &&
              requiresEffectCardSelection(currentEffect)) ||
              (pendingEffect.selectedTargetIds.length >= selectionLimits.min &&
                pendingEffect.selectedTargetIds.length <= selectionLimits.max)),
        )))
  const restSupportReady =
    !isRestSupportAndDamageEffect ||
    Boolean(
      currentEffect &&
        selectedRestSupportIds.size <= currentEffect.supportAmount,
    )

  const isChooseOneEffect =
    currentEffect?.kind === 'choose-one' && Boolean(onChooseMode)
  const hasSelectedChooseOneMode =
    (pendingEffect?.chooseOneModes?.length ?? 0) > 0
  const chooseOneModes = isChooseOneEffect ? currentEffect.modes : null
  const chooseOneSignature = pendingEffect
    ? `${pendingEffect.sourceCard.instanceId}:${pendingEffect.effectIndex}`
    : 'none'
  const [chooseOneSelection, setChooseOneSelection] = useState<{
    signature: string
    modeIndex: number | null
  }>({ signature: '', modeIndex: null })
  const selectedChooseOneMode =
    chooseOneSelection.signature === chooseOneSignature
      ? chooseOneSelection.modeIndex
      : null

  const hasPaymentContent =
    !pendingEffect?.skillActivated &&
    totalEnergyCost > 0
  const automaticCostDescriptions = pendingEffect?.skillActivated
    ? []
    : [
        ...(skill?.restSource ? ['將效果來源卡橫置'] : []),
        ...(skill?.cost.stageSourceToTrash
          ? ['將效果來源場景卡置入棄牌區']
          : []),
        ...(skill?.cost.hpToTrash &&
        skill.cost.hpToTrash.untilRemainingHp === undefined
          ? [`棄置 ${skill.cost.hpToTrash.amount ?? 1} 張 HP 卡`]
          : []),
        ...(skill?.cost.hpToTrash?.untilRemainingHp !== undefined
          ? [`棄置 HP 卡直到剩餘 ${skill.cost.hpToTrash.untilRemainingHp} HP`]
          : []),
        ...(skill?.cost.selfToBreakArea ? ['將效果來源餅乾放到休息區'] : []),
      ]
  const hasExtraCostContent =
    !pendingEffect?.skillActivated &&
    (costSupportCandidates.length > 0 ||
      discardHandCandidates.length > 0 ||
      hpToTrashCandidates.length > 0 ||
      trashBattleCookieCandidates.length > 0 ||
      supportAreaCost > 0 ||
      discardHandCost > 0 ||
      trashBattleCookieCost > 0 ||
      trashCookieToBreakAreaCost > 0 ||
      handToBreakAreaCost > 0 ||
      battleCookieToHandCandidates.length > 0 ||
      battleCookieToHandCost > 0 ||
      Boolean(positionCost) ||
      trashToDeckBottomCandidates.length > 0 ||
      trashToDeckBottomCost > 0 ||
      trashToDeckCandidates.length > 0 ||
      trashToDeckCost > 0 ||
      automaticCostDescriptions.length > 0)
  const hasTargetContent =
    effectConditionMet && showTargetSelection && selectionLimits !== null
  const showZeroTargetCostWarning = Boolean(
    pendingEffect &&
      !pendingEffect.skillActivated &&
      (hasPaymentContent || hasExtraCostContent) &&
      hasTargetContent &&
      !fixedTargets &&
      selectionLimits?.min === 0 &&
      pendingEffect.selectedTargetIds.length === 0,
  )
  const hasRestSupportContent =
    effectConditionMet &&
    showTargetSelection &&
    isRestSupportAndDamageEffect
  const hasChooseOneContent =
    chooseOneModes !== null && !hasSelectedChooseOneMode
  const visiblePaymentPhase = hasPaymentContent && !hasSelectedChooseOneMode
  const visibleExtraCostPhase = hasExtraCostContent && !hasSelectedChooseOneMode

  const phaseIds: GuidedPhaseId[] = [
    ...(visiblePaymentPhase ? (['energy'] as const) : []),
    ...(visibleExtraCostPhase ? (['cost'] as const) : []),
    ...(hasChooseOneContent ? (['choice'] as const) : []),
    ...(hasRestSupportContent ? (['support'] as const) : []),
    ...(hasTargetContent ? (['target'] as const) : []),
  ]
  const progressPhaseIds: GuidedPhaseId[] = hasSelectedChooseOneMode
    ? [
        ...(hasPaymentContent ? (['energy'] as const) : []),
        ...(hasExtraCostContent ? (['cost'] as const) : []),
        ...(['choice'] as const),
        ...(hasRestSupportContent ? (['support'] as const) : []),
        ...(hasTargetContent ? (['target'] as const) : []),
      ]
    : phaseIds
  const phaseSignature = pendingEffect
    ? `${pendingEffect.sourceCard.instanceId}:${pendingEffect.effectIndex}:${pendingEffect.skillActivated}:${phaseIds.join('-')}`
    : 'none'
  const [phaseState, setPhaseState] = useState<{
    signature: string
    phase: GuidedPhaseId | null
  }>({ signature: '', phase: null })
  const activePhase =
    phaseState.signature === phaseSignature &&
    phaseState.phase !== null &&
    phaseIds.includes(phaseState.phase)
      ? phaseState.phase
      : (phaseIds[0] ?? null)
  const activePhaseIndex = activePhase ? phaseIds.indexOf(activePhase) : -1
  const progressActivePhaseIndex = activePhase
    ? progressPhaseIds.indexOf(activePhase)
    : -1
  const phases: GuidedPhase[] = progressPhaseIds.map((id, index) => ({
    id,
    label:
      id === 'energy'
        ? '能量'
        : id === 'cost'
          ? '代價'
          : id === 'choice'
            ? '效果'
            : id === 'support'
              ? '額外橫置'
              : '目標',
    complete: index < progressActivePhaseIndex,
  }))
  const activePhaseReady =
    activePhase === 'energy'
      ? energyPaid
      : activePhase === 'cost'
        ? extraCostReady
        : activePhase === 'choice'
          ? selectedChooseOneMode !== null
          : activePhase === 'support'
            ? restSupportReady
          : activePhase === 'target'
            ? targetReady
            : true
  const hasPreviousPhase = activePhaseIndex > 0
  const hasNextPhase =
    activePhaseIndex >= 0 && activePhaseIndex < phaseIds.length - 1
  const hasOptionalSkip =
    // Fixed recipients do not remove the choice to decline an On Play skill.
    (!fixedTargets || (pendingEffect?.optional === true && pendingEffect.trigger === 'on-play')) &&
    pendingEffect !== null &&
    ((pendingEffect.sourceKind === 'attack' &&
      currentEffect !== null &&
      (currentEffect.kind === 'optional-cost-attack' ||
        ('optional' in currentEffect && currentEffect.optional === true) ||
        (selectionLimits?.min === 0 &&
          (requiresEffectCardSelection(currentEffect) ||
            !isEffectUntargeted(currentEffect))))) ||
      (!pendingEffect.skillActivated &&
        (pendingEffect.optional === true ||
          (currentEffect !== null &&
            'optional' in currentEffect &&
            currentEffect.optional === true))))
  const hasSecondaryAction =
    Boolean(showCancelSkill) || hasOptionalSkip || hasPreviousPhase
  const isDeckToTrashEffect = currentEffect?.kind === 'deck-to-trash'
  const hasEffectSequence = (pendingEffect?.effects.length ?? 0) > 1
  const effectSequenceHint = isDeckToTrashEffect
    ? '第一段為強制效果；確認後才會進入 Then 的後續目標選擇。'
    : pendingEffect && pendingEffect.effectIndex > 0
      ? '前一段效果已完成，現在處理下一段效果。'
      : '效果會依卡面文字順序逐段結算。'
  const skipLabel =
    pendingEffect?.sourceKind === 'attack'
      ? '略過'
      : pendingEffect?.trigger === 'on-play'
        ? '略過整個登場效果'
        : pendingEffect?.endPhase
          ? '不發動回合結束效果'
        : '不發動'
  const goToPhase = (phase: GuidedPhaseId) => {
    setPhaseState({ signature: phaseSignature, phase })
  }
  const handlePrimaryAction = () => {
    if (activePhase === 'choice') {
      if (selectedChooseOneMode === null) return
      onChooseMode?.(selectedChooseOneMode)
      return
    }
    if (hasNextPhase) {
      goToPhase(phaseIds[activePhaseIndex + 1])
      return
    }
    onConfirm(selectedDeckToTrashAmount)
  }

  if (optionalCostAttack) {
    return (
      <>
        <div className="effect-panel-body">
          <div className="effect-panel-heading">
            <span>
              {optionalCostAttack.conditionalSourcePlay ? '技能登場代價（可選）' : optionalCostAttack.extraDeckEntry ? 'EXTRA 登場代價（必須支付）' : optionalCostAttack.resolution === 'ability'
                ? 'Then 可選效果'
                : '攻擊後續效果'}
            </span>
            <strong>{optionalCostAttack.sourceCardName}</strong>
          </div>
          {optionalCostAttack.sourceCard && (
            <div className="effect-source-card">
              <CardFace card={optionalCostAttack.sourceCard} />
              <div className="effect-source-copy">
                <span>{optionalCostAttack.sourceCard.id}</span>
                <strong>{optionalCostAttack.sourceCard.name}</strong>
                <p className="effect-source-description">
                  <CardEffectText text={optionalCostAttack.effectText} />
                </p>
              </div>
            </div>
          )}
          <div className="effect-panel-guided-content">
            <OptionalCostAttackModal
              {...optionalCostAttack}
              embedded
            />
          </div>
        </div>
      </>
    )
  }

  if (pendingEffect && currentEffect) {
    return (
      <>
        <div className="effect-panel-body">
          <div className="effect-panel-heading">
            <span>{pendingEffect.triggerLabel}</span>
            <strong>{pendingEffect.sourceCard.name}</strong>
          </div>
          <div className="effect-source-card">
            <CardFace card={pendingEffect.sourceCard} />
            <div className="effect-source-copy">
              <span>{pendingEffect.sourceCard.id}</span>
              <strong>{pendingEffect.sourceCard.name}</strong>
              <div className="skill-labels">
                {(isAttackFollowUp
                  ? ['攻擊後續效果']
                  : pendingEffect.sourceCard.type === 'trap'
                    ? ['陷阱效果']
                  : getSkillLabels(pendingEffect.skill, {
                      endPhase: pendingEffect.endPhase,
                    })).map((label) => (
                  <span key={label}>{label}</span>
                ))}
              </div>
              {attackTextSections ? (
                <>
                  <p className="effect-source-description effect-source-attack-text">
                    <CardEffectText text={attackTextSections.primary} />
                  </p>
                  {attackTextSections.followUp && (
                    <p className="effect-source-description effect-source-attack-follow-up">
                      <CardEffectText text={attackTextSections.followUp} />
                    </p>
                  )}
                </>
              ) : (
                <p className="effect-source-description">
                  <CardEffectText text={pendingEffect.skill.text || pendingEffect.sourceCard.effectText || ''} />
                </p>
              )}
            </div>
          </div>

          {!effectConditionMet && !pendingEffect.skillActivated &&
            pendingEffect.skill.effectConditionsAtResolution && (
            <p className="effect-instruction" role="status">
              目前效果條件不成立。仍可支付代價並消耗本次發動，但不會執行效果。
            </p>
          )}

          {pendingEffect.skill.cost.selfToTrash && !pendingEffect.skillActivated && (
            <p className="effect-instruction" role="status">
              技能代價：將來源餅乾及其 HP 卡、裝備與 Awaken 底卡置入棄牌區。確認發動後支付，來源餅乾不能選為效果目標。
            </p>
          )}

          {pendingEffect.revealedHpCard && (
            <div className="effect-cost-resolution" role="status">
              <div className="effect-cost-resolution-heading">
                <Check aria-hidden="true" />
                <strong>HP 費用已支付，丟棄的卡片</strong>
              </div>
              <div className="effect-cost-resolution-card">
                <CardFace card={pendingEffect.revealedHpCard} />
                <div>
                  <strong>{pendingEffect.revealedHpCard.name}</strong>
                  <small>
                    卡片種類：
                    {pendingEffect.revealedHpCard.type === 'cookie'
                      ? '餅乾'
                      : pendingEffect.revealedHpCard.type === 'item'
                        ? '物品'
                        : pendingEffect.revealedHpCard.type === 'trap'
                          ? '陷阱'
                          : '場景'}
                  </small>
                </div>
              </div>
            </div>
          )}

          <GuidedPhaseSteps phases={phases} activePhase={activePhase} />

          {currentEffect.kind === 'trash-to-deck-all' && currentEffect.condition?.kind === 'trash-blocker-cookie-count-at-least' && (
            <div className="effect-instruction effect-resolution-summary" role="status">
              <Sparkles aria-hidden="true" />
              <span>
                {describeEffect(currentEffect)}
                {!effectConditionMet && '目前未達門檻，使用後可能不執行效果。'}
              </span>
            </div>
          )}

          {hasEffectSequence && (
            <div className="effect-sequence-status" role="status">
              <span>效果進度</span>
              <strong>
                第 {pendingEffect.effectIndex + 1} / {pendingEffect.effects.length} 段
              </strong>
              <small>{effectSequenceHint}</small>
            </div>
          )}

          {phaseIds.length === 0 && (
            <div className="effect-instruction effect-resolution-summary">
              <Sparkles aria-hidden="true" />
              <span>
                {effectConditionMet
                  ? describeEffect(currentEffect)
                  : '目前條件不成立，確認後會略過此效果。'}
              </span>
            </div>
          )}

          <div className="effect-panel-guided-content">
            {activePhase === 'energy' && (
              <section className="effect-panel-col effect-panel-payment-col">
                <span className="effect-panel-col-label">能量支付</span>
                <div className="skill-cost">
                  <EnergyCostIcons
                    cost={pendingEffect.skill.cost.energy ?? pendingEffect.skill.cost}
                  />
                </div>
                <small>
                  已選 {pendingEffect.selectedPaymentIds.length}／
                  {totalEnergyCost} 張能量支援卡
                </small>
                {paymentCandidates.length > 0 ? (
                  <CandidateButtons
                    cards={paymentCandidates}
                    selectedIds={selectedPaymentIds}
                    onToggle={onTogglePayment}
                    className="effect-candidates-payment"
                  />
                ) : (
                  <small>沒有可支付的支援卡</small>
                )}
              </section>
            )}

            {activePhase === 'cost' && (
              <section className="effect-panel-col effect-panel-extra-cost-col">
                <span className="effect-panel-col-label">額外代價</span>
                {automaticCostDescriptions.map((description) => (
                  <div className="effect-auto-cost" key={description}>
                    <Check aria-hidden="true" />
                    <span>{description}</span>
                  </div>
                ))}
                {supportAreaCost > 0 && (
                  <small>
                    已選 {pendingEffect.selectedCostSupportToTrashIds.length}／
                    {supportAreaCost} 張支援區代價
                  </small>
                )}
                {discardHandCost > 0 && (
                  <small>
                    已選 {pendingEffect.selectedDiscardHandIds.length}／
                    {discardHandCost} 張手牌代價
                  </small>
                )}
                {hpToTrashCost > 0 && (
                  <small>
                    {hpToTrashSharedTotal
                      ? `已選 ${pendingEffect.selectedHpToTrashTargetIds.length} 張餅乾／合計 ${hpToTrashSharedTotal} 張 HP 費用`
                      : `已選 ${pendingEffect.selectedHpToTrashTargetIds.length} 張／${hpToTrashCost} 張 HP 費用`}
                  </small>
                )}
                {trashBattleCookieCost > 0 && (
                  <small>
                    已選 {pendingEffect.selectedTrashBattleCookieIds.length}／
                    {trashBattleCookieCost} 張戰鬥區餅乾代價
                  </small>
                )}
                {positionCost && (
                  <>
                    <p className="effect-selection-instruction" role="status">
                      技能代價：選擇 {positionCost.count} 張餅乾設為{positionCost.position === 'active' ? '活躍' : '橫置'}，已選 {selectedPositionCostTargetIds.size}／{positionCost.count} 張。
                    </p>
                    <CandidateButtons cards={positionCostCandidates} selectedIds={selectedPositionCostTargetIds}
                      onToggle={onTogglePositionCost} className="effect-candidates-position-cost" />
                  </>
                )}
                {battleCookieToHandCost > 0 && (
                  <small>
                    已選擇 {(pendingEffect.selectedBattleToHandIds ?? []).length} 張，
                    需要返回 {battleCookieToHandCost} 張戰鬥區餅乾（技能代價）
                  </small>
                )}
                {battleCookieToHandCandidates.length > 0 && (
                  <>
                    <small>
                      {(() => {
                        const constraint = describeBattleToHandConstraint(
                          pendingEffect?.skill?.cost?.battleCookieToHand,
                        )
                        return constraint
                          ? `請選擇要返回手牌的${constraint} 戰鬥區餅乾（技能代價）`
                          : '請選擇要返回手牌的戰鬥區餅乾（技能代價）'
                      })()}
                    </small>
                    <CandidateButtons
                      cards={battleCookieToHandCandidates}
                      selectedIds={selectedBattleToHandIds}
                      onToggle={onToggleBattleToHand}
                      className="effect-candidates-battle-to-hand"
                    />
                  </>
                )}
                {costSupportCandidates.length > 0 && (
                  <>
                    <small>
                      選擇要作為代價移動的支援區{supportCostColorLabel}{supportCostKeywordLabel}{supportCostTypeLabel}
                    </small>
                    <CandidateButtons
                      cards={costSupportCandidates}
                      selectedIds={selectedCostSupportIds}
                      onToggle={onToggleCostSupport}
                      className="effect-candidates-cost-support"
                    />
                  </>
                )}
                {discardHandCandidates.length > 0 && (
                  <>
                    <p className="effect-selection-instruction" role="status">
                      {selectedDiscardHandIds.size < discardHandCost
                        ? `選擇 ${discardHandCost} 張手牌棄置，還需選 ${discardHandCost - selectedDiscardHandIds.size} 張。`
                        : `已選擇 ${selectedDiscardHandIds.size} 張手牌，確認發動後才會棄置。`}
                    </p>
                    <CandidateButtons
                      cards={discardHandCandidates}
                      selectedIds={selectedDiscardHandIds}
                      onToggle={onToggleDiscardHand}
                      className="effect-candidates-discard-hand"
                    />
                  </>
                )}
                {hpToTrashCandidates.length > 0 && (
                  <>
                    <small>
                      {hpToTrashSharedTotal
                        ? `選擇要支付合計 ${hpToTrashSharedTotal} 張 HP 費用的餅乾`
                        : '選擇要支付 HP 費用的餅乾'}
                    </small>
                    <CandidateButtons
                      cards={hpToTrashCandidates}
                      selectedIds={selectedHpToTrashTargetIds}
                      onToggle={onToggleHpToTrash}
                      className="effect-candidates-hp-cost"
                    />
                  </>
                )}
                {trashBattleCookieCandidates.length > 0 && (
                  <>
                    <small>{pendingEffect.skill?.cost.trashBattleCookie?.faint
                      ? '選擇要作為代價昏厥的己方餅乾（餅乾進入休息區，HP 卡進入棄牌區）'
                      : pendingEffect.skill?.cost.trashBattleCookie?.toBreakArea
                        ? '選擇要作為代價放入休息區的戰鬥區餅乾'
                      : '選擇要作為代價送入棄牌區的戰鬥區餅乾'}</small>
                    <CandidateButtons
                      cards={trashBattleCookieCandidates}
                      selectedIds={selectedTrashBattleCookieIds}
                      onToggle={onToggleTrashBattleCookie}
                      className="effect-candidates-trash-battle"
                    />
                  </>
                )}
                {trashCookieToBreakAreaCost > 0 && (
                  <>
                    <small>
                      棄牌區 → 休息區（{pendingEffect.sourceKind === 'item' ? '道具' : '技能'}代價）：已選 {(pendingEffect.selectedTrashCookieToBreakAreaIds ?? []).length}／{trashCookieToBreakAreaCost} 張餅乾
                    </small>
                    <CandidateButtons
                      cards={trashCookieToBreakAreaCandidates}
                      selectedIds={selectedTrashCookieToBreakAreaIds}
                      onToggle={onToggleTrashCookieToBreakArea}
                      className="effect-candidates-cost-trash-to-break"
                    />
                  </>
                )}
                {handToBreakAreaCost > 0 && (
                  <>
                    <small>
                      手牌 → 休息區（{pendingEffect.sourceKind === 'item' ? '道具' : '技能'}代價）：已選 {(pendingEffect.selectedHandToBreakAreaIds ?? []).length}／{handToBreakAreaCost} 張卡牌
                    </small>
                    <CandidateButtons
                      cards={handToBreakAreaCandidates}
                      selectedIds={selectedHandToBreakAreaIds}
                      onToggle={onToggleHandToBreakArea}
                      className="effect-candidates-cost-hand-to-break"
                    />
                  </>
                )}
                {trashToDeckBottomCost > 0 && (
                  <small>
                    已選 {(pendingEffect.selectedTrashToDeckBottomIds ?? []).length}／
                    {trashToDeckBottomCost} 張棄牌區代價（依選取順序放到牌庫底）
                  </small>
                )}
                {trashToDeckBottomCandidates.length > 0 && (
                  <>
                    <small>{pendingEffect.skill.cost.trashToDeckBottom?.blockerOnly ? '選擇要作為代價放到牌庫底的具有 Blocker 的餅乾' : '選擇要作為代價放到牌庫底的棄牌區卡牌'}</small>
                    <CandidateButtons
                      cards={trashToDeckBottomCandidates}
                      selectedIds={selectedTrashToDeckBottomIds}
                      selectedOrderIds={pendingEffect.selectedTrashToDeckBottomIds}
                      onToggle={onToggleTrashToDeckBottom}
                      className="effect-candidates-trash-deck-bottom"
                    />
                  </>
                )}
                {trashToDeckCost > 0 && (
                  <small>
                    已選 {(pendingEffect.selectedTrashToDeckIds ?? []).length}／
                    {trashToDeckCost} 張符合條件的棄牌區卡牌（洗回牌庫）
                  </small>
                )}
                {trashToDeckCandidates.length > 0 && (
                  <>
                    <small>
                      選擇要作為代價洗回牌庫的紫色、非 FLIP 棄牌區卡牌
                    </small>
                    <CandidateButtons
                      cards={trashToDeckCandidates}
                      selectedIds={selectedTrashToDeckIds}
                      onToggle={onToggleTrashToDeck}
                      className="effect-candidates-trash-deck"
                    />
                  </>
                )}
              </section>
            )}

            {activePhase === 'choice' && chooseOneModes && (
              <section className="effect-panel-col effect-panel-choice-col">
                <span className="effect-panel-col-label">選擇一項效果</span>
                <div className="effect-instruction">
                  <Sparkles aria-hidden="true" />
                  <span>請選擇一項效果，再按下一步繼續。</span>
                </div>
                <div
                  className="effect-candidates-choice"
                  role="group"
                  aria-label="選擇一項效果"
                >
                  {chooseOneModes.map((mode, modeIndex) => {
                    const selected = selectedChooseOneMode === modeIndex
                    const playable = chooseOneModePlayable?.[modeIndex] ?? true
                    return (
                      <button
                        key={`${chooseOneSignature}-${modeIndex}`}
                        type="button"
                        className={selected ? 'is-selected' : ''}
                        aria-pressed={selected}
                        disabled={!playable}
                        onClick={() =>
                          setChooseOneSelection({
                            signature: chooseOneSignature,
                            modeIndex,
                          })
                        }
                      >
                        <span className="effect-choice-option-number">
                          {modeIndex + 1}
                        </span>
                        <span className="effect-choice-option-label">
                          {mode.label}
                          {!playable && <small>（目前無法支付）</small>}
                        </span>
                        {selected ? (
                          <Check aria-hidden="true" />
                        ) : (
                          <ArrowRight aria-hidden="true" />
                        )}
                      </button>
                    )
                  })}
                </div>
              </section>
            )}

            {activePhase === 'support' &&
              currentEffect.kind === 'rest-support-and-damage' && (
                <section className="effect-panel-col effect-panel-rest-support-col">
                  <span className="effect-panel-col-label">額外橫置支援</span>
                  <div className="effect-instruction">
                    <Sparkles aria-hidden="true" />
                    <span>
                      從支付後仍為活躍狀態的支援區卡牌中，選擇最多{' '}
                      {currentEffect.supportAmount} 張改為疲勞狀態。
                    </span>
                  </div>
                  <CandidateButtons
                    cards={restSupportCandidates}
                    selectedIds={selectedRestSupportIds}
                    onToggle={onToggleCandidate}
                    className="effect-candidates-rest-support"
                  />
                  <small>
                    已選 {selectedRestSupportIds.size}／
                    {currentEffect.supportAmount}
                  </small>
                </section>
              )}

            {activePhase === 'target' && (
              <section className="effect-panel-col effect-panel-target-col">
                <span className="effect-panel-col-label">目標</span>
                <div className="effect-instruction">
                  <Sparkles aria-hidden="true" />
                  <span>
                    {currentEffect.kind === 'rest-support-and-damage'
                      ? `選擇最多 ${currentEffect.target.max} 個對手餅乾；將造成 ${selectedRestSupportIds.size} 點效果傷害。`
                      : currentEffect.kind === 'hp-to-trash' && hpAmountSelection
                        ? `選擇最多 ${currentEffect.target.max} 隻對手餅乾，並為每隻選擇移除 ${hpAmountSelection.min}～${hpAmountSelection.max} 張 HP。`
                      : describeEffect(currentEffect)}
                  </span>
                </div>
                {selectableDeckToTrash ? (
                  <div className="effect-deck-to-trash-amount" role="group" aria-label="選擇置入棄牌區的牌庫頂張數">
                    <small>選擇置入棄牌區的張數（{selectableDeckToTrash.selectableAmount!.min}～{selectableDeckToTrash.selectableAmount!.max} 張）</small>
                    {Array.from(
                      { length: selectableDeckToTrash.selectableAmount!.max - selectableDeckToTrash.selectableAmount!.min + 1 },
                      (_, index) => selectableDeckToTrash.selectableAmount!.min + index,
                    ).map(amount => (
                      <button
                        key={amount}
                        type="button"
                        className={selectedDeckToTrashAmount === amount ? 'is-selected' : ''}
                        aria-pressed={selectedDeckToTrashAmount === amount}
                        onClick={() => setDeckToTrashChoice({ signature: deckToTrashChoiceSignature, amount })}
                      >
                        {amount} 張
                      </button>
                    ))}
                  </div>
                ) : hpAmountSelection ? (
                  <HpAmountCandidateButtons
                    cards={candidateCards}
                    selectedIds={new Set(pendingEffect.selectedTargetIds)}
                    selectedOrderIds={pendingEffect.selectedTargetIds}
                    selectedAmounts={selectedTargetAmounts}
                    amountMin={hpAmountSelection.min}
                    amountMax={hpAmountSelection.max}
                    onToggle={onToggleCandidate}
                    onSetAmount={onSetTargetAmount}
                  />
                ) : (
                  <CandidateButtons
                    cards={
                      currentEffect.kind === 'rest-support-and-damage'
                        ? damageTargetCandidates
                        : candidateCards
                    }
                    selectedIds={
                      currentEffect.kind === 'rest-support-and-damage'
                        ? selectedDamageTargetIds
                        : new Set(pendingEffect.selectedTargetIds)
                    }
                    selectedOrderIds={
                      currentEffect.kind === 'split-damage' ||
                      (currentEffect.kind === 'damage-all' && currentEffect.sequential) ||
                      (currentEffect.kind === 'hp-to-trash' && currentEffect.amountByTargetIndex)
                        ? pendingEffect.selectedTargetIds
                        : undefined
                    }
                    onToggle={onToggleCandidate}
                    className="effect-candidates-target"
                    readOnly={fixedTargets}
                    labels={candidateLabels}
                  />
                )}
                {currentEffect.kind === 'break-to-battle' && candidateCards.length === 0 && (
                  <small role="status">
                    目前沒有可登場的休息區餅乾；直接確認即可選擇 0 張並繼續。
                  </small>
                )}
                {effectSelectionError && <small role="status">{effectSelectionError}</small>}
                {((currentEffect.kind === 'field-to-deck-bottom' && !currentEffect.hpOnly) || currentEffect.kind === 'return-to-deck-bottom' || currentEffect.kind === 'battle-to-deck-top' || currentEffect.kind === 'trash-to-deck') &&
                  candidateCards.some(card => card.type === 'cookie' && card.extraDeckOrigin) && (
                    <small role="status">EXTRA 餅乾返回 EXTRA Deck；離開戰鬥區時，原 HP、裝備與 Awaken 底卡移入棄牌區。</small>
                  )}
                {fixedTargets ? (
                  <small>固定套用 {candidateCards.length} 張餅乾，不需選取。</small>
                ) : currentEffect.kind === 'hand-to-break-by-level-sum' ||
                currentEffect.kind === 'break-to-hand-by-level-sum' ||
                (currentEffect.kind === 'reveal-hand' && currentEffect.levelSum !== undefined) ? (
                  <small>
                    已選等級總和 {selectedLevelSum}／
                    {isAtMostLevelSum ? '最多 ' : ''}{levelSumTarget}
                  </small>
                ) : currentEffect.kind === 'hp-to-trash' && hpAmountSelection ? (
                  <small>
                    已選 {pendingEffect.selectedTargetIds.length}／
                    {selectionLimits?.max ?? currentEffect.target.max} 隻；每隻移除{' '}
                    {hpAmountSelection.min}～{hpAmountSelection.max} 張 HP
                  </small>
                ) : currentEffect.kind === 'rest-support-and-damage' ? (
                  <small>
                    已選 {selectedDamageTargetIds.size}／
                    {currentEffect.target.max}
                  </small>
                ) : (
                  selectionLimits && (
                    <small>
                      已選 {pendingEffect.selectedTargetIds.length}／
                      {selectionLimits.max}
                    </small>
                  )
                )}
                {showZeroTargetCostWarning && (
                  <p
                    className="effect-zero-target-warning"
                    data-testid="effect-zero-target-warning"
                    role="status"
                  >
                    注意：目前未選取任何目標（0 張）。若直接確認，仍會支付此卡牌代價，但不會套用目標效果。
                  </p>
                )}
              </section>
            )}
          </div>
        </div>

        <div
          className={`effect-panel-sticky-actions${
            hasSecondaryAction ? '' : ' is-confirm-only'
          }`}
        >
          {showCancelSkill && (
            <button
              className="skip-effect"
              type="button"
              onClick={onCancel}
            >
              取消技能
            </button>
          )}
          {hasOptionalSkip ? (
            <button
              className="skip-effect"
              type="button"
              onClick={onSkip}
            >
              <span className="effect-skip-label">{skipLabel}</span>
            </button>
          ) : null}
          {hasPreviousPhase && (
            <button
              className="effect-panel-back-action"
              type="button"
              onClick={() => goToPhase(phaseIds[activePhaseIndex - 1])}
            >
              <ChevronLeft aria-hidden="true" />
              上一步
            </button>
          )}
          <button
            className="effect-panel-primary-action"
            type="button"
            disabled={!activePhaseReady}
            onClick={handlePrimaryAction}
          >
            {hasNextPhase || activePhase === 'choice' ? (
              <>
                下一步
                <ArrowRight aria-hidden="true" />
              </>
            ) : (
              <>
                <Check aria-hidden="true" />
                {isDeckToTrashEffect ? '確認並執行強制效果' : '確認發動'}
              </>
            )}
          </button>
        </div>
      </>
    )
  }

  if (effectHistory.length > 0) {
    return (
      <>
        <span>效果紀錄</span>
        <strong>{effectHistory[0]}</strong>
      </>
    )
  }

  return null
}

export function EffectPanel(props: EffectPanelProps) {
  const [minimized, setMinimized] = useState(false)
  const hasPendingPrompt = Boolean(props.pendingEffect || props.optionalCostAttack)
  const minimizedSourceName =
    props.pendingEffect?.sourceCard.name ??
    props.optionalCostAttack?.sourceCardName
  const minimizedPromptLabel =
    (props.optionalCostAttack?.conditionalSourcePlay ? '技能登場代價' : undefined) ?? props.pendingEffect?.triggerLabel ??
    (props.optionalCostAttack?.extraDeckEntry ? 'EXTRA 登場代價' : props.optionalCostAttack?.resolution === 'ability'
      ? 'Then 可選效果'
      : '攻擊後續效果')

  if (
    !props.pendingEffect &&
    props.effectHistory.length === 0 &&
    !props.optionalCostAttack
  ) {
    return null
  }

  const showDock = Boolean(minimized && hasPendingPrompt && minimizedSourceName)

  return (
    <>
      {showDock && (
        <button
          type="button"
          className="effect-panel-dock"
          onClick={() => setMinimized(false)}
        >
          <span>
            <strong>{minimizedSourceName}</strong>
            <small>{minimizedPromptLabel}</small>
          </span>
          <Maximize2 aria-hidden="true" />
        </button>
      )}
      {/* Keep the draft mounted so restoring the panel retains its current step. */}
      <div
        className="modal-backdrop"
        role="presentation"
        style={showDock ? { display: 'none' } : hasPendingPrompt ? undefined : { pointerEvents: 'none' }}
        aria-hidden={showDock || undefined}
      >
        <section
          className={`battle-response-modal effect-panel${hasPendingPrompt ? '' : ' is-complete'}`}
          role={hasPendingPrompt ? 'alertdialog' : 'status'}
          aria-live="polite"
        >
          {(props.pendingEffect || props.optionalCostAttack) && (
            <button
              type="button"
              className="minimize-reveal"
              onClick={() => setMinimized(true)}
              title={
                props.pendingEffect ? '縮小技能效果' : '縮小攻擊後續效果'
              }
            >
              <Minimize2 aria-hidden="true" />
              縮小
            </button>
          )}
          <EffectPanelContent {...props} />
          {props.effectHistory.length > 0 && (
            <ol>
              {props.effectHistory.map((entry, index) => (
                <li key={`${entry}-${index}`}>{entry}</li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  )
}
