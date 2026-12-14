import { useState } from 'react'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
} from 'lucide-react'
import type {
  CardEffect,
  EnergyCost,
  GameCard,
  CookieInBattle,
} from '../../game/core'
import type { BattleUiTrapEffectTargetStep } from '../../hooks/battleUiContracts'
import {
  CardFace,
  CardEffectText,
  EnergyCostIcons,
} from '../cards/CardVisuals'
import { getDiscardHandCostCandidates } from '../../game/core'
import {
  GuidedPhaseSteps,
  type GuidedPhase,
  type GuidedPhaseId,
} from '../effects/GuidedPhaseSteps'
import './GameModals.css'
import { describeEffect } from '../effects/effectUiUtils'

export { EffectOrderModal, ExtraDeckAttackModal, OptionalCostAttackModal, InspectDeckModal, RevealTopDeckModal, DrawUpToResponseModal, HandDiscardResponseModal, OpponentRestSupportResponseModal, PlaceHandHpModal, ReorderHpModal } from './PendingDecisionModals'
export { StagePlacementModal, type StagePlacementModalProps } from './StagePlacementModal'
export { OpeningSetupModal, type OpeningSetupModalProps, type OpeningSetupStep } from './OpeningSetupModal'
export { CardPileModal, type CardPileModalProps } from './CardPileModal'
export { CardDetailModal, type CardDetailModalProps } from './CardDetailModal'
export { PauseModal, type PauseModalProps } from './PauseModal'
export { DeckListModal, type DeckListModalProps } from './DeckListModal'
export { SpecialPlayModal, type SpecialPlayModalProps } from './SpecialPlayModal'
export { ResultModal, type ResultModalProps } from './ResultModal'

export interface DecisionModalProps {
  isRefresh: boolean
  playerName: string
  replacementCount?: number
  options: GameCard[]
  isOptionDisabled: (card: GameCard) => boolean
  onSelect: (instanceId: string) => void
  onSkipReplacement?: () => void
}

export function DecisionModal({
  isRefresh,
  playerName,
  replacementCount,
  options,
  isOptionDisabled,
  onSelect,
  onSkipReplacement,
}: DecisionModalProps) {
  const [minimized, setMinimized] = useState(false)

  if (!isRefresh && minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>放置餅乾</strong>
          <small>
            {playerName}尚可補 {replacementCount ?? 1} 張
          </small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className={`decision-modal ${!isRefresh ? 'minimizable-decision-modal' : ''}`}
        role="alertdialog"
      >
        {!isRefresh && (
          <button
            type="button"
            className="minimize-reveal"
            onClick={() => setMinimized(true)}
            title="縮小放置餅乾提示"
          >
            <Minimize2 aria-hidden="true" />
            縮小
          </button>
        )}
        <div className="modal-title">
          {isRefresh ? '牌庫 Refresh' : '放置餅乾'}
        </div>
        <div className="modal-body">
          <strong>
            {isRefresh
              ? `${playerName}必須選擇一張餅乾放入休息區`
              : `${playerName}是否要在戰鬥區放置新餅乾？（尚可補 ${
                  replacementCount ?? 1
                } 張）`}
          </strong>
          <div className="modal-card-options decision-card-options">
            {options.map((card) => (
              <button
                type="button"
                key={card.instanceId}
                disabled={isOptionDisabled(card)}
                onClick={() => onSelect(card.instanceId)}
              >
                <CardFace card={card} />
                <span>{card.name}</span>
              </button>
            ))}
          </div>
          {!isRefresh && onSkipReplacement && (
            <div className="modal-actions decision-modal-actions">
              <button type="button" onClick={onSkipReplacement}>
                不補餅乾
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

export interface CardRevealModalProps {
  card: GameCard
  title: string
  description?: string
  confirmLabel?: string
  onConfirm: () => void
}

export function CardRevealModal({
  card,
  title,
  description,
  confirmLabel = '確認並繼續',
  onConfirm,
}: CardRevealModalProps) {
  const [minimized, setMinimized] = useState(false)

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <CardFace card={card} />
        <span>
          <strong>{card.name}</strong>
          <small>效果待確認</small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop card-reveal-backdrop" role="presentation">
      <section className="card-reveal-modal" role="alertdialog">
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小卡牌展示"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        <span>公開卡牌效果</span>
        <h2>{title}</h2>
        <CardFace card={card} className="reveal-card" />
        <strong>{card.name}</strong>
        <p>{description ?? card.effectText}</p>
        <button type="button" className="reveal-confirm" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </section>
    </div>
  )
}

export interface DiscardRevealModalProps {
  cards: GameCard[]
  onConfirm: () => void
}

export function DiscardRevealModal({
  cards,
  onConfirm,
}: DiscardRevealModalProps) {
  const [minimized, setMinimized] = useState(false)

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        {cards[0] && <CardFace card={cards[0]} />}
        <span>
          <strong>對手棄置 {cards.length} 張卡牌</strong>
          <small>公開資訊待確認</small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop card-reveal-backdrop" role="presentation">
      <section
        className="card-reveal-modal discard-reveal-modal"
        role="alertdialog"
        aria-labelledby="discard-reveal-title"
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小棄牌展示"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        <span>公開資訊</span>
        <h2 id="discard-reveal-title">對手棄置的卡牌</h2>
        <div className="discard-reveal-cards">
          {cards.map((card) => (
            <article key={card.instanceId}>
              <CardFace card={card} />
              <strong>{card.name}</strong>
            </article>
          ))}
        </div>
        <p>對手因卡牌效果棄置以上 {cards.length} 張卡牌。</p>
        <button type="button" className="reveal-confirm" onClick={onConfirm}>
          確認並繼續
        </button>
      </section>
    </div>
  )
}

export interface TrapResponseModalProps {
  cards: GameCard[]
  selectedTrapId: string | null
  trapCostOptionLabels?: string[]
  selectedTrapCostOptionIndex?: number
  onSelectTrapCostOption?: (index: number) => void
  alternativeCostCards?: GameCard[]
  alternativeCostAmount?: number
  selectedAlternativeCostIds?: string[]
  onToggleAlternativeCost?: (instanceId: string) => void
  paymentCards: GameCard[]
  trapEnergyCostTotal?: number
  trapPaymentValid?: boolean
  selectedPaymentIds?: string[]
  onTogglePayment?: (instanceId: string) => void
  targetCards: GameCard[]
  discardHandCards: GameCard[]
  discardHandCost: number
  selectedDiscardHandIds: string[]
  handToBreakCards?: GameCard[]
  handToBreakCost?: number
  selectedHandToBreakIds?: string[]
  onToggleHandToBreak?: (instanceId: string) => void
  battleCookieCostCards?: GameCard[]
  battleCookieCost?: number
  selectedBattleCookieIds?: string[]
  positionCost?: import('../../game').AbilityCost['battleCookiePosition']
  positionCostCards?: GameCard[]
  selectedPositionCostIds?: string[]
  onTogglePositionCost?: (instanceId: string) => void
  attackerCard?: GameCard | null
  attackTargetCard?: GameCard | null
  trapTargetCandidates?: CookieInBattle[]
  trapEffectTargetSteps?: BattleUiTrapEffectTargetStep[]
  selectedTrapTargetId?: string | null
  onSelectTrap: (instanceId: string) => void
  onSelectTrapTarget?: (instanceId: string) => void
  onSelectTrapEffectTarget?: (effectIndex: number, instanceId: string) => void
  onSkipTrapEffectTarget?: (effectIndex: number) => void
  trapSelfTargetCandidates?: CookieInBattle[]
  trapSelfTargetRequired?: boolean
  selectedTrapSelfTargetId?: string | null
  onSelectTrapSelfTarget?: (instanceId: string) => void
  onToggleDiscardHand: (instanceId: string) => void
  onToggleBattleCookie?: (instanceId: string) => void
  onConfirm: () => void
  onSkip: () => void
  onInspectCard?: (card: GameCard) => void
  onBack?: () => void
  allowEmptyTarget?: boolean
  emptyTargetActive?: boolean
  onToggleEmptyTarget?: () => void
  supportTrashCards?: GameCard[]
  supportTrashAmount?: number
  selectedSupportTrashIds?: string[]
  onToggleSupportTrash?: (instanceId: string) => void
  supportToHandCards?: GameCard[]
  supportToHandAmount?: number
  selectedSupportToHandIds?: string[]
  onToggleSupportToHand?: (instanceId: string) => void
  handToSupportCards?: GameCard[]
  handToSupportAmount?: number
  selectedHandToSupportIds?: string[]
  onToggleHandToSupport?: (instanceId: string) => void
  trashToDeckCards?: GameCard[]
  trashToDeckAmount?: number
  selectedTrashToDeckIds?: string[]
  onToggleTrashToDeck?: (instanceId: string) => void
  /**
   * 目前選中的陷阱裡，有子效果的 condition 目前不成立時的提示文字。不會
   * 擋掉發動——玩家仍可能為了消耗手牌或觸發聯動而選擇發動，只是先讓玩家
   * 知道確認後這個子效果會被略過（跟 EffectPanel 對技能／物品／場景卡
   * 效果的「目前條件不成立，確認後會略過此效果」提示一致）。
   * damage-by-break-count／modify-attack-by-break-count 這兩種依休息區
   * 張數縮放的效果另外用更精確的文字說明「不會造成傷害／不會改變攻擊力」
   * （BS3-045 等卡的規則裁定），優先顯示。
   */
  unmetConditionWarning?: string | null
}

type TrapStep = 'select' | GuidedPhaseId

function AttackDeclarationSummary({
  attackerCard = null,
  attackTargetCard = null,
}: {
  attackerCard?: GameCard | null
  attackTargetCard?: GameCard | null
}) {
  if (!attackerCard && !attackTargetCard) return null

  return (
    <div className="attack-declaration-summary" aria-label="本次攻擊資訊">
      {attackerCard && (
        <div className="attack-declaration-card attack-declaration-attacker">
          <span>攻擊者</span>
          <CardFace card={attackerCard} />
          <strong>{attackerCard.name}</strong>
        </div>
      )}
      {attackerCard && attackTargetCard && (
        <ChevronRight className="attack-declaration-arrow" aria-hidden="true" />
      )}
      {attackTargetCard && (
        <div className="attack-declaration-card attack-declaration-target">
          <span>攻擊目標</span>
          <CardFace card={attackTargetCard} />
          <strong>{attackTargetCard.name}</strong>
        </div>
      )}
    </div>
  )
}

export function TrapResponseModal({
  cards,
  selectedTrapId,
  trapCostOptionLabels = [],
  selectedTrapCostOptionIndex = 0,
  onSelectTrapCostOption,
  alternativeCostCards = [],
  alternativeCostAmount = 0,
  selectedAlternativeCostIds = [],
  onToggleAlternativeCost,
  paymentCards,
  trapEnergyCostTotal = 0,
  trapPaymentValid = true,
  selectedPaymentIds = [],
  onTogglePayment,
  targetCards,
  discardHandCards,
  discardHandCost,
  selectedDiscardHandIds,
  handToBreakCards = [],
  handToBreakCost = 0,
  selectedHandToBreakIds = [],
  onToggleHandToBreak,
  battleCookieCostCards = [],
  battleCookieCost = 0,
  selectedBattleCookieIds = [],
  positionCost,
  positionCostCards = [],
  selectedPositionCostIds = [],
  onTogglePositionCost,
  attackerCard = null,
  attackTargetCard = null,
  trapTargetCandidates = [],
  trapEffectTargetSteps = [],
  selectedTrapTargetId = null,
  onSelectTrap,
  onSelectTrapTarget,
  onSelectTrapEffectTarget,
  onSkipTrapEffectTarget,
  trapSelfTargetCandidates = [],
  trapSelfTargetRequired = true,
  selectedTrapSelfTargetId = null,
  onSelectTrapSelfTarget,
  onToggleDiscardHand,
  onToggleBattleCookie,
  onConfirm,
  onSkip,
  onBack,
  allowEmptyTarget,
  emptyTargetActive,
  onToggleEmptyTarget,
  supportTrashCards = [],
  supportTrashAmount = 0,
  selectedSupportTrashIds = [],
  onToggleSupportTrash,
  supportToHandCards = [],
  supportToHandAmount = 0,
  selectedSupportToHandIds = [],
  onToggleSupportToHand,
  handToSupportCards = [],
  handToSupportAmount = 0,
  selectedHandToSupportIds = [],
  onToggleHandToSupport,
  trashToDeckCards = [],
  trashToDeckAmount = 0,
  selectedTrashToDeckIds = [],
  onToggleTrashToDeck,
  unmetConditionWarning = null,
}: TrapResponseModalProps) {
  const [minimized, setMinimized] = useState(false)
  const [step, setStep] = useState<TrapStep>(() =>
    selectedTrapId
      ? trapCostOptionLabels.length > 1
        ? 'choice'
        : 'energy'
      : 'select',
  )
  const selectedTrap = cards.find((card) => card.instanceId === selectedTrapId)
  const selectedTrapText = selectedTrap?.trap?.text ?? selectedTrap?.effectText

  const hasEnergyPhase = trapEnergyCostTotal > 0
  const hasCostChoicePhase = trapCostOptionLabels.length > 1
  const hasCostPhase =
    discardHandCost > 0 || battleCookieCost > 0 || handToBreakCost > 0 || Boolean(positionCost)
  const hasTargetPhase =
    (trapEffectTargetSteps.length > 0 && Boolean(onSelectTrapEffectTarget)) ||
    (trapTargetCandidates.length > 0 && Boolean(onSelectTrapTarget)) ||
    supportTrashAmount > 0 ||
    supportToHandAmount > 0 ||
    handToSupportAmount > 0 ||
    trashToDeckAmount > 0 ||
    Boolean(allowEmptyTarget)
  const hasSelfTargetPhase =
    trapSelfTargetCandidates.length > 0 && Boolean(onSelectTrapSelfTarget)

  const phaseIds: GuidedPhaseId[] = [
    ...(hasCostChoicePhase ? (['choice'] as const) : []),
    ...(hasEnergyPhase ? (['energy'] as const) : []),
    ...(hasCostPhase ? (['cost'] as const) : []),
    ...(hasTargetPhase ? (['target'] as const) : []),
    ...(hasSelfTargetPhase ? (['selfTarget'] as const) : []),
  ]
  const activePhase =
    step !== 'select' && phaseIds.includes(step)
      ? step
      : (phaseIds[0] ?? null)
  const activePhaseIndex = activePhase ? phaseIds.indexOf(activePhase) : -1

  const energyReady =
    trapEnergyCostTotal === 0 ||
    (selectedPaymentIds.length === trapEnergyCostTotal && trapPaymentValid)
  const costReady =
    selectedDiscardHandIds.length === discardHandCost &&
    selectedHandToBreakIds.length === handToBreakCost &&
    selectedBattleCookieIds.length === battleCookieCost && selectedPositionCostIds.length === (positionCost?.count ?? 0)
  const costChoiceReady =
    !hasCostChoicePhase ||
    (selectedTrapCostOptionIndex >= 0 &&
      (alternativeCostAmount === 0 ||
        selectedAlternativeCostIds.length === alternativeCostAmount))
  const targetReady =
    (supportTrashAmount === 0 ||
      supportTrashCards.length === 0 ||
      selectedSupportTrashIds.length === supportTrashAmount) &&
    (supportToHandAmount === 0 ||
      supportToHandCards.length === 0 ||
      selectedSupportToHandIds.length === supportToHandAmount) &&
    (handToSupportAmount === 0 ||
      handToSupportCards.length === 0 ||
      selectedHandToSupportIds.length === handToSupportAmount) &&
    trapEffectTargetSteps.every(
      (targetStep) =>
        targetStep.selectedTargetIds.length >= targetStep.min ||
        targetStep.allowEmpty,
    )
  const selfTargetReady =
    !trapSelfTargetRequired ||
    trapSelfTargetCandidates.length === 0 ||
    Boolean(selectedTrapSelfTargetId)
  const activePhaseReady =
    activePhase === 'choice'
      ? costChoiceReady
      : activePhase === 'energy'
        ? energyReady
      : activePhase === 'cost'
        ? costReady
        : activePhase === 'target'
          ? targetReady
          : activePhase === 'selfTarget'
            ? selfTargetReady
            : true
  const phases: GuidedPhase[] = phaseIds.map((id, index) => ({
    id,
    label: id === 'energy' ? '能量' : id === 'cost' ? '代價' : id === 'selfTarget' ? '自身目標' : '目標',
    complete: index < activePhaseIndex,
  }))
  const hasPreviousPhase = activePhaseIndex > 0
  const hasNextPhase =
    activePhaseIndex >= 0 && activePhaseIndex < phaseIds.length - 1

  const handleSelectTrap = (instanceId: string) => {
    onSelectTrap(instanceId)
    // 若沒有替代支付，activePhase 會自動回到第一個實際階段（通常是 energy）。
    if (instanceId) setStep('choice')
  }

  const handleBackToSelect = () => {
    setStep('select')
  }

  const handlePrevious = () => {
    if (hasPreviousPhase) {
      setStep(phaseIds[activePhaseIndex - 1])
      return
    }
    handleBackToSelect()
  }

  const handlePrimary = () => {
    if (hasNextPhase) {
      setStep(phaseIds[activePhaseIndex + 1])
      return
    }
    onConfirm()
  }

  const confirmDisabled =
    !selectedTrapId ||
    !energyReady ||
    !costReady ||
    !targetReady ||
    !selfTargetReady ||
    !costChoiceReady

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>攻擊宣告回應</strong>
          <small>
            {selectedTrapId
              ? `已選擇 ${cards.find((c) => c.instanceId === selectedTrapId)?.name ?? ''}`
              : `可發動 ${cards.length} 張陷阱`}
          </small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal trap-response-modal minimizable-decision-modal"
        role="alertdialog"
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小攻擊宣告回應"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>

        {step === 'select' ? (
          <>
            {onBack && (
              <button
                type="button"
                className="return-response"
                onClick={onBack}
                title="返回選擇回應方式"
              >
                <ChevronLeft aria-hidden="true" />
                返回
              </button>
            )}
            <span>攻擊宣告回應</span>
            <h2>是否發動陷阱？</h2>
            <AttackDeclarationSummary
              attackerCard={attackerCard}
              attackTargetCard={attackTargetCard}
            />
            <p>每次攻擊最多發動一張陷阱。選擇卡牌後會顯示付款與目標。</p>
            <div className="modal-card-options">
              {cards.map((card) => (
                <button
                  type="button"
                  className={selectedTrapId === card.instanceId ? 'is-selected' : ''}
                  key={card.instanceId}
                  onClick={() => handleSelectTrap(card.instanceId)}
                >
                  <CardFace card={card} selected={selectedTrapId === card.instanceId} />
                  <span>{card.name}</span>
                </button>
              ))}
            </div>
            <div className="modal-actions">
              <button type="button" onClick={onSkip}>不發動</button>
            </div>
          </>
        ) : (
          <>
            <span>攻擊宣告回應</span>
            <h2>發動 {selectedTrap?.name ?? '陷阱'}</h2>
            {selectedTrap && (
              <div className="trap-selected-card-detail">
                <CardFace card={selectedTrap} />
                <div>
                  <span>{selectedTrap.id}</span>
                  <strong>{selectedTrap.name}</strong>
                  {selectedTrapText && (
                    <p>
                      <CardEffectText text={selectedTrapText} />
                    </p>
                  )}
                </div>
              </div>
            )}
            {selectedTrap && unmetConditionWarning && (
              <div className="trap-zero-effect-warning" role="alert">
                <AlertTriangle aria-hidden="true" />
                <span>{unmetConditionWarning}</span>
              </div>
            )}
            <GuidedPhaseSteps phases={phases} activePhase={activePhase} />
            <div className="trap-response-body">
            <AttackDeclarationSummary
              attackerCard={attackerCard}
              attackTargetCard={attackTargetCard}
            />

            {activePhase === 'choice' && (
              <div className="trap-guided-section">
                <span className="trap-response-col-label">支付方式</span>
                <div className="modal-card-options compact trap-discard-options">
                  {trapCostOptionLabels.map((label, index) => (
                    <button
                      type="button"
                      className={selectedTrapCostOptionIndex === index ? 'is-selected' : ''}
                      key={label}
                      onClick={() => onSelectTrapCostOption?.(index)}
                    >
                      <strong>{label}</strong>
                    </button>
                  ))}
                </div>
                {alternativeCostAmount > 0 && (
                  <>
                    <strong>選擇 {alternativeCostAmount} 張符合條件的棄牌區餅乾放入休息區</strong>
                    <div className="modal-card-options compact trap-discard-options">
                      {alternativeCostCards.map((card) => (
                        <button
                          type="button"
                          className={selectedAlternativeCostIds.includes(card.instanceId) ? 'is-selected' : ''}
                          key={card.instanceId}
                          onClick={() => onToggleAlternativeCost?.(card.instanceId)}
                        >
                          <CardFace
                            card={card}
                            selected={selectedAlternativeCostIds.includes(card.instanceId)}
                          />
                          <span>{card.name}</span>
                        </button>
                      ))}
                    </div>
                    <span>已選 {selectedAlternativeCostIds.length} / {alternativeCostAmount}</span>
                  </>
                )}
              </div>
            )}

            {activePhase === 'energy' && (
              <div className="trap-guided-section">
                <span className="trap-response-col-label">能量支付</span>
                {selectedTrap?.trap && (
                  <EnergyCostIcons
                    cost={selectedTrap.trap.cost.energy ?? selectedTrap.trap.cost}
                  />
                )}
                <strong>選擇 {trapEnergyCostTotal} 張支援卡支付能量</strong>
                <div className="modal-card-options compact trap-discard-options">
                  {paymentCards.map((card) => (
                    <button
                      type="button"
                      className={selectedPaymentIds.includes(card.instanceId) ? 'is-selected' : ''}
                      key={card.instanceId}
                      onClick={() => onTogglePayment?.(card.instanceId)}
                    >
                      <CardFace card={card} selected={selectedPaymentIds.includes(card.instanceId)} />
                      <span>{card.name}</span>
                    </button>
                  ))}
                </div>
                <span>已選 {selectedPaymentIds.length}／{trapEnergyCostTotal}</span>
              </div>
            )}

            {activePhase === 'cost' && (
              <div className="trap-guided-section">
                <span className="trap-response-col-label">額外代價</span>
                {discardHandCost > 0 && (
                  <>
                    <strong>選擇 {discardHandCost} 張手牌棄置</strong>
                    <div className="modal-card-options compact trap-discard-options">
                      {discardHandCards.map((card) => (
                        <button
                          type="button"
                          className={selectedDiscardHandIds.includes(card.instanceId) ? 'is-selected' : ''}
                          key={card.instanceId}
                          onClick={() => onToggleDiscardHand(card.instanceId)}
                        >
                          <CardFace card={card} selected={selectedDiscardHandIds.includes(card.instanceId)} />
                          <span>{card.name}</span>
                        </button>
                      ))}
                    </div>
                    <span>已選 {selectedDiscardHandIds.length}／{discardHandCost}</span>
                  </>
                )}
                {handToBreakCost > 0 && (
                  <>
                    <strong>選擇 {handToBreakCost} 張手牌餅乾放入休息區</strong>
                    <div className="modal-card-options compact trap-discard-options">
                      {handToBreakCards.map((card) => (
                        <button
                          type="button"
                          className={selectedHandToBreakIds.includes(card.instanceId) ? 'is-selected' : ''}
                          key={card.instanceId}
                          onClick={() => onToggleHandToBreak?.(card.instanceId)}
                        >
                          <CardFace card={card} selected={selectedHandToBreakIds.includes(card.instanceId)} />
                          <span>{card.name}</span>
                        </button>
                      ))}
                    </div>
                    <span>已選 {selectedHandToBreakIds.length}／{handToBreakCost}</span>
                  </>
                )}
                {battleCookieCost > 0 && (
                  <>
                    <strong>選擇 {battleCookieCost} 張戰鬥區餅乾送入棄牌區</strong>
                    <div className="modal-card-options compact">
                      {battleCookieCostCards.map((card) => (
                        <button
                          type="button"
                          className={selectedBattleCookieIds.includes(card.instanceId) ? 'is-selected' : ''}
                          key={card.instanceId}
                          onClick={() => onToggleBattleCookie?.(card.instanceId)}
                        >
                          <CardFace card={card} selected={selectedBattleCookieIds.includes(card.instanceId)} />
                          <span>{card.name}</span>
                        </button>
                      ))}
                    </div>
                    <span>已選 {selectedBattleCookieIds.length}／{battleCookieCost}</span>
                  </>
                )}
                {positionCost && (
                  <div className="trap-position-cost">
                    <strong>陷阱代價：選擇 {positionCost.count} 張{positionCost.keyword === 'arena' ? ' Arena' : ''} 餅乾設為{positionCost.position === 'rested' ? '橫置' : '活躍'}</strong>
                    <div className="modal-card-options compact">
                      {positionCostCards.map(card => (
                        <button type="button" key={card.instanceId} className={selectedPositionCostIds.includes(card.instanceId) ? 'is-selected' : ''}
                          aria-pressed={selectedPositionCostIds.includes(card.instanceId)} onClick={() => onTogglePositionCost?.(card.instanceId)}>
                          <CardFace card={card} selected={selectedPositionCostIds.includes(card.instanceId)} /><span>{card.name}</span>
                        </button>
                      ))}
                    </div>
                    <span>已選 {selectedPositionCostIds.length}／{positionCost.count}</span>
                  </div>
                )}
              </div>
            )}

            {activePhase === 'target' && (
              <div className="trap-guided-section">
                <span className="trap-response-col-label">目標</span>
                {supportTrashAmount > 0 && supportTrashCards.length > 0 && (
                  <>
                    <strong>選擇 {supportTrashAmount} 張支援區卡牌置入棄牌區</strong>
                    <div className="modal-card-options compact trap-discard-options">
                      {supportTrashCards.map((card) => (
                        <button
                          type="button"
                          className={selectedSupportTrashIds.includes(card.instanceId) ? 'is-selected' : ''}
                          key={card.instanceId}
                          onClick={() => onToggleSupportTrash?.(card.instanceId)}
                        >
                          <CardFace card={card} selected={selectedSupportTrashIds.includes(card.instanceId)} />
                          <span>{card.name}</span>
                        </button>
                      ))}
                    </div>
                    <span>已選 {selectedSupportTrashIds.length}／{supportTrashAmount}</span>
                  </>
                )}
                {supportToHandAmount > 0 && supportToHandCards.length > 0 && (
                  <>
                    <strong>選擇 {supportToHandAmount} 張支援卡返回手牌</strong>
                    <div className="modal-card-options compact trap-discard-options">
                      {supportToHandCards.map((card) => (
                        <button
                          type="button"
                          className={selectedSupportToHandIds.includes(card.instanceId) ? 'is-selected' : ''}
                          key={card.instanceId}
                          onClick={() => onToggleSupportToHand?.(card.instanceId)}
                        >
                          <CardFace card={card} selected={selectedSupportToHandIds.includes(card.instanceId)} />
                          <span>{card.name}</span>
                        </button>
                      ))}
                    </div>
                    <span>已選 {selectedSupportToHandIds.length}／{supportToHandAmount}</span>
                  </>
                )}
                {handToSupportAmount > 0 && handToSupportCards.length > 0 && (
                  <>
                    <strong>選擇 {handToSupportAmount} 張手牌以橫置置入支援區</strong>
                    <div className="modal-card-options compact trap-discard-options">
                      {handToSupportCards.map((card) => (
                        <button
                          type="button"
                          className={selectedHandToSupportIds.includes(card.instanceId) ? 'is-selected' : ''}
                          key={card.instanceId}
                          onClick={() => onToggleHandToSupport?.(card.instanceId)}
                        >
                          <CardFace card={card} selected={selectedHandToSupportIds.includes(card.instanceId)} />
                          <span>{card.name}</span>
                        </button>
                      ))}
                    </div>
                    <span>已選 {selectedHandToSupportIds.length}／{handToSupportAmount}</span>
                  </>
                )}
                {trashToDeckAmount > 0 && trashToDeckCards.length > 0 && (
                  <>
                    <strong>選擇最多 {trashToDeckAmount} 張棄牌區卡牌洗回牌庫</strong>
                    <div className="modal-card-options compact trap-discard-options">
                      {trashToDeckCards.map((card) => (
                        <button
                          type="button"
                          className={selectedTrashToDeckIds.includes(card.instanceId) ? 'is-selected' : ''}
                          key={card.instanceId}
                          onClick={() => onToggleTrashToDeck?.(card.instanceId)}
                        >
                          <CardFace card={card} selected={selectedTrashToDeckIds.includes(card.instanceId)} />
                          <span>{card.name}</span>
                        </button>
                      ))}
                    </div>
                    <span>已選 {selectedTrashToDeckIds.length}／最多 {trashToDeckAmount}</span>
                  </>
                )}
                {trapEffectTargetSteps.length === 0 && selectedTrap?.trap?.effects.map((effect, index) =>
                  effect.kind === 'modify-attack' && (effect.duration === 'own-next-turn' || effect.condition?.kind === 'battle-area-has-color')
                    ? <p key={`modifier-${index}`}>{describeEffect(effect)}</p> : null,
                )}
                {trapEffectTargetSteps.length > 0 && onSelectTrapEffectTarget ? (
                  <>
                    <strong>依效果順序選擇目標餅乾</strong>
                    {trapEffectTargetSteps.map((targetStep, stepIndex) => {
                      const effect = selectedTrap?.trap?.effects[targetStep.effectIndex]
                      return (
                      <div className="trap-effect-target-step" key={targetStep.effectIndex}>
                        <span>
                          {targetStep.fixed
                            ? `第 ${stepIndex + 1} 段固定對象（全部 ${targetStep.max} 張）`
                            : targetStep.ordered
                            ? `第 ${stepIndex + 1} 段傷害順序（依序選擇全部 ${targetStep.max} 張）`
                            : `第 ${stepIndex + 1} 段目標（最多 ${targetStep.max} 張）`}
                        </span>
                        {effect?.kind === 'modify-attack' && (effect.duration === 'own-next-turn' || effect.condition?.kind === 'battle-area-has-color' || effect.thenEffects?.some(branch => branch.kind === 'modify-attack' && branch.target.previousEffectTargetOnly)) && (
                          <p>{describeEffect(effect)}</p>
                        )}
                        <div className="modal-card-options compact trap-target-options">
                          {targetStep.candidates.map((candidate) => {
                            const isAttacker =
                              attackerCard?.instanceId === candidate.card.instanceId
                            const selected = targetStep.selectedTargetIds.includes(
                              candidate.card.instanceId,
                            )
                            return (
                              <button
                                type="button"
                                className={[
                                  selected ? 'is-selected' : '',
                                  isAttacker ? 'is-attacker' : '',
                                ]
                                  .filter(Boolean)
                                  .join(' ')}
                                key={candidate.card.instanceId}
                                disabled={targetStep.fixed}
                                onClick={() =>
                                  onSelectTrapEffectTarget(
                                    targetStep.effectIndex,
                                    candidate.card.instanceId,
                                  )
                                }
                              >
                                <CardFace card={candidate.card} selected={selected} />
                                <span>{candidate.card.name}</span>
                                {targetStep.ordered && selected && (
                                  <small>第 {targetStep.selectedTargetIds.indexOf(candidate.card.instanceId) + 1} 張結算</small>
                                )}
                                {isAttacker && (
                                  <small className="attacker-badge">⚔ 攻擊中</small>
                                )}
                              </button>
                            )
                          })}
                        </div>
                        <span>
                          已選 {targetStep.selectedTargetIds.length}／{targetStep.ordered || targetStep.fixed ? '全部' : '最多'} {targetStep.max}
                        </span>
                        {targetStep.allowEmpty && (
                          <button
                            type="button"
                            className={
                              targetStep.selectedTargetIds.length === 0
                                ? 'is-selected trap-target-skip'
                                : 'trap-target-skip'
                            }
                            onClick={() =>
                              onSkipTrapEffectTarget?.(targetStep.effectIndex)
                            }
                          >
                            略過第 {stepIndex + 1} 段效果
                          </button>
                        )}
                      </div>
                      )
                    })}
                  </>
                ) : trapTargetCandidates.length > 0 && onSelectTrapTarget ? (
                  <>
                    <strong>選擇目標餅乾</strong>
                    <div className="modal-card-options compact trap-target-options">
                      {trapTargetCandidates.map((candidate) => {
                        const isAttacker =
                          attackerCard?.instanceId === candidate.card.instanceId
                        return (
                          <button
                            type="button"
                            className={[
                              selectedTrapTargetId === candidate.card.instanceId
                                ? 'is-selected'
                                : '',
                              isAttacker ? 'is-attacker' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            key={candidate.card.instanceId}
                            onClick={() =>
                              onSelectTrapTarget(candidate.card.instanceId)
                            }
                          >
                            <CardFace
                              card={candidate.card}
                              selected={
                                selectedTrapTargetId === candidate.card.instanceId
                              }
                            />
                            <span>{candidate.card.name}</span>
                            {isAttacker && (
                              <small className="attacker-badge">
                                ⚔ 攻擊中
                              </small>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </>
                ) : targetCards.length > 0 ? (
                  <span>效果目標：{targetCards.map((card) => card.name).join('、')}</span>
                ) : null}
                {allowEmptyTarget && (
                  <label className="trap-target-toggle">
                    <input
                      type="checkbox"
                      checked={emptyTargetActive ?? false}
                      onChange={() => onToggleEmptyTarget?.()}
                    />
                    {selectedTrap?.trap?.effects.some(effect => effect.kind === 'modify-attack' && effect.duration === 'own-next-turn')
                      ? '不選擇目標（略過攻擊傷害加成）' : '不選擇目標（略過傷害效果）'}
                  </label>
                )}
              </div>
            )}

            {activePhase === 'selfTarget' && trapSelfTargetCandidates.length > 0 && (
              <div>
                <strong>選擇自身目標餅乾</strong>
                <div className="modal-card-options compact trap-target-options">
                  {trapSelfTargetCandidates.map((candidate) => (
                    <button
                      type="button"
                      className={
                        selectedTrapSelfTargetId === candidate.card.instanceId
                          ? 'is-selected'
                          : ''
                      }
                      key={candidate.card.instanceId}
                      onClick={() =>
                        onSelectTrapSelfTarget?.(candidate.card.instanceId)
                      }
                    >
                      <CardFace
                        card={candidate.card}
                        selected={
                          selectedTrapSelfTargetId === candidate.card.instanceId
                        }
                      />
                      <span>{candidate.card.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {phaseIds.length === 0 && (
              <p className="trap-no-guided-step">此陷阱不需額外選擇，可直接確認發動。</p>
            )}
            </div>
            <div className="modal-actions modal-actions-sticky">
              <button type="button" onClick={onSkip}>不發動</button>
              <button type="button" onClick={handlePrevious}>
                <ChevronLeft aria-hidden="true" />
                上一步
              </button>
              <button
                type="button"
                disabled={activePhase ? !activePhaseReady : confirmDisabled}
                onClick={handlePrimary}
              >
                {hasNextPhase ? (
                  <>
                    下一步
                    <ChevronRight aria-hidden="true" />
                  </>
                ) : '確認發動'}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}

export interface AttackResponseModalProps {
  trapCards: GameCard[]
  blockerCards: CookieInBattle[]
  attackResponseSkills?: CookieInBattle[]
  attackerCard?: GameCard | null
  attackTargetCard?: GameCard | null
  onSelectTrap?: (instanceId: string) => void
  onSelectBlocker?: (instanceId: string) => void
  onSelectAttackResponse?: (instanceId: string) => void
  onSkip: () => void
  onInspectCard?: (card: GameCard) => void
}

export function AttackResponseModal({
  trapCards,
  blockerCards,
  attackResponseSkills = [],
  attackerCard,
  attackTargetCard,
  onSelectTrap,
  onSelectBlocker,
  onSelectAttackResponse,
  onSkip,
}: AttackResponseModalProps) {
  const [minimized, setMinimized] = useState(false)

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>攻擊宣告回應</strong>
          <small>
            陷阱 {trapCards.length} 張 · Blocker {blockerCards.length} 張 ·
            攻擊回應技能 {attackResponseSkills.length} 張
          </small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal attack-response-modal"
        role="alertdialog"
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小攻擊宣告回應"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        <span>攻擊宣告回應</span>
        <h2>選擇回應方式</h2>
        <p>每次攻擊只能發動一種回應，請選擇陷阱、Blocker 或攻擊回應技能。</p>
        <AttackDeclarationSummary
          attackerCard={attackerCard}
          attackTargetCard={attackTargetCard}
        />
        {trapCards.length > 0 && (
          <>
            <strong>陷阱卡</strong>
            <div className="modal-card-options">
              {trapCards.map((card) => (
                <button
                  type="button"
                  key={card.instanceId}
                  onClick={() => onSelectTrap?.(card.instanceId)}
                >
                  <CardFace card={card} />
                  <span>{card.name}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {blockerCards.length > 0 && (
          <>
            <strong>Blocker</strong>
            <div className="modal-card-options">
              {blockerCards.map((cookie) => (
                <button
                  type="button"
                  key={cookie.card.instanceId}
                  onClick={() => onSelectBlocker?.(cookie.card.instanceId)}
                >
              <CardFace card={cookie.card} />
                  <span>{cookie.card.name}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {attackResponseSkills.length > 0 && (
          <>
            <strong>攻擊回應技能</strong>
            <div className="modal-card-options">
              {attackResponseSkills.map((cookie) => (
                <button
                  type="button"
                  className="attack-response-skill-option"
                  data-card-id={cookie.card.id}
                  key={cookie.card.instanceId}
                  onClick={() => onSelectAttackResponse?.(cookie.card.instanceId)}
                >
                  <CardFace card={cookie.card} />
                  <span>{cookie.card.name}</span>
                </button>
              ))}
            </div>
          </>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onSkip}>不發動</button>
        </div>
      </section>
    </div>
  )
}

export interface FaintEffectResponseModalProps {
  card: GameCard
  costBeforeMode?: boolean
  chooseOneModes?: Extract<CardEffect, { kind: 'choose-one' }>['modes']
  chooseOneModePlayable?: readonly boolean[]
  onChooseMode?: (modeIndex: number) => void
  unavailableReason?: string | null
  minTargets: number
  maxTargets: number
  selectedTargetCount: number
  selectedTargetName?: string
  selectedTargetIds?: string[]
  candidateCards?: GameCard[]
  candidateLabel?: string
  /**
   * 戰鬥區目標的卡面清單。原本戰鬥區只能靠 modal 穿透後點卡，
   * 在平板／小視窗容易被提示框遮住，因此同時提供可直接點選的目標入口。
   */
  targetCandidateCards?: GameCard[]
  onSelectTarget?: (instanceId: string) => void
  energyCost?: EnergyCost
  paymentCandidates?: GameCard[]
  selectedPaymentIds?: string[]
  paymentCostTotal?: number
  paymentValid?: boolean
  onSelectPayment?: (instanceId: string) => void
  /** 整組昏厥技能可選擇是否發動（例如 BS3-061）。 */
  optional?: boolean
  costHandAmount?: number
  costDeckToTrashAmount?: number
  costHandCandidates?: GameCard[]
  selectedCostHandIds?: string[]
  onSelectCostHand?: (instanceId: string) => void
  costSupportAmount?: number
  costSupportCandidates?: GameCard[]
  selectedCostSupportIds?: string[]
  onSelectCostSupport?: (instanceId: string) => void
  costSupportToHandAmount?: number
  costSupportToHandCandidates?: GameCard[]
  selectedCostSupportToHandIds?: string[]
  onSelectCostSupportToHand?: (instanceId: string) => void
  allowSkip?: boolean
  onSkip?: () => void
  onConfirm: () => void
}

export function FaintEffectResponseModal({
  card,
  costBeforeMode = false,
  chooseOneModes,
  chooseOneModePlayable,
  onChooseMode,
  unavailableReason = null,
  minTargets,
  maxTargets,
  selectedTargetCount,
  selectedTargetName,
  selectedTargetIds = [],
  candidateCards = [],
  candidateLabel = '卡牌',
  targetCandidateCards = [],
  onSelectTarget,
  energyCost,
  paymentCandidates = [],
  selectedPaymentIds = [],
  paymentCostTotal = 0,
  paymentValid = false,
  onSelectPayment,
  optional = false,
  costDeckToTrashAmount = 0,
  costHandAmount = 0,
  costHandCandidates = [],
  selectedCostHandIds = [],
  onSelectCostHand,
  costSupportAmount = 0,
  costSupportCandidates = [],
  selectedCostSupportIds = [],
  onSelectCostSupport,
  costSupportToHandAmount = 0,
  costSupportToHandCandidates = [],
  selectedCostSupportToHandIds = [],
  onSelectCostSupportToHand,
  allowSkip = false,
  onSkip,
  onConfirm,
}: FaintEffectResponseModalProps) {
  const [minimized, setMinimized] = useState(false)
  const hasTargetChoice = !chooseOneModes && maxTargets > 0
  const selectedTargetIdSet = new Set(selectedTargetIds)
  const selectedPaymentIdSet = new Set(selectedPaymentIds)
  const selectedCostHandIdSet = new Set(selectedCostHandIds)
  const selectedCostSupportIdSet = new Set(selectedCostSupportIds)
  const selectedCostSupportToHandIdSet = new Set(
    selectedCostSupportToHandIds,
  )
  const paymentReady = costDeckToTrashAmount > 0 || paymentCostTotal === 0 || paymentValid
  const faintCostReady =
    costDeckToTrashAmount > 0 || (
    selectedCostHandIds.length === costHandAmount &&
    selectedCostSupportIds.length === costSupportAmount &&
    selectedCostSupportToHandIds.length === costSupportToHandAmount)
  const canConfirm =
    !unavailableReason && selectedTargetCount >= minTargets && paymentReady && faintCostReady
  const targetHint = costBeforeMode && costDeckToTrashAmount === 0
    ? '先支付顯示的代價，再選擇效果項目。也可以不發動，略過整個觸發。'
    : costDeckToTrashAmount > 0
    ? `將自己牌庫頂 ${costDeckToTrashAmount} 張放入棄牌區作為代價，支付後再選擇回收目標。也可不發動，略過整組效果。`
    : !hasTargetChoice
    ? '此步驟不需選擇目標。確認後會結算此步驟；若後續需要選擇，會接著顯示提示。'
    : minTargets === 0
        ? `可選擇最多 ${maxTargets} 張${candidateLabel}，也可以不選擇。`
        : `必須選擇 ${minTargets} 張${candidateLabel}。`
  const confirmLabel = costBeforeMode || costDeckToTrashAmount > 0 ? '支付代價' : !hasTargetChoice
    ? '確認結算'
    : selectedTargetCount === 0
      ? '不選擇目標'
      : `確認 (${selectedTargetCount})`

  const displayTargetHint =
    minTargets > 0 &&
    candidateCards.length === 0 &&
    targetCandidateCards.length === 0
      ? `必須選擇 ${minTargets} 張${candidateLabel}，目前沒有合法候選。`
      : targetHint

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>{card.name}</strong>
          <small>
            {hasTargetChoice
              ? `已選擇 ${selectedTargetCount}/${maxTargets} 個目標`
              : '昏厥效果待結算'}
          </small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      style={hasTargetChoice ? { pointerEvents: 'none' } : undefined}
    >
      <section
        className="battle-response-modal faint-response-modal"
        role="alertdialog"
        style={hasTargetChoice ? { pointerEvents: 'auto' } : undefined}
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小昏厥效果提示"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        <span>{costDeckToTrashAmount > 0 ? '昏厥效果代價（可選）' : '昏厥效果'}</span>
        <h2>{card.name} {chooseOneModes ? '選擇一項昏厥效果' : unavailableReason ? '無法發動昏厥效果' : optional ? '是否發動昏厥效果？' : '發動昏厥效果'}</h2>
        <div className="faint-effect-card-detail">
          <CardFace card={card} />
          <div>
            <span>{card.id}</span>
            <strong>{card.name}</strong>
            <p>
              <CardEffectText
                text={card.effectText ?? card.skill?.text ?? '昏厥效果'}
              />
            </p>
          </div>
        </div>
        {chooseOneModes ? (
          <div className="modal-card-options" role="group" aria-label="選擇一項昏厥效果">
            {chooseOneModes.map((mode, index) => (
              <button
                type="button"
                key={`${card.instanceId}-${index}`}
                disabled={!onChooseMode || chooseOneModePlayable?.[index] === false}
                onClick={() => onChooseMode?.(index)}
              >
                {mode.label}
              </button>
            ))}
          </div>
        ) : <>
        {costDeckToTrashAmount === 0 && paymentCostTotal > 0 && energyCost && (
          <div className="faint-payment-section">
            <strong>支付昏厥效果費用</strong>
            <div className="faint-payment-cost">
              <EnergyCostIcons cost={energyCost} />
              <span>
                已選 {selectedPaymentIds.length}/{paymentCostTotal} 張支援卡
              </span>
            </div>
            {paymentCandidates.length > 0 ? (
              <div className="modal-card-options compact faint-payment-candidates">
                {paymentCandidates.map((candidate) => {
                  const selected = selectedPaymentIdSet.has(candidate.instanceId)
                  return (
                    <button
                      type="button"
                      key={candidate.instanceId}
                      className={selected ? 'is-selected' : ''}
                      onClick={() => onSelectPayment?.(candidate.instanceId)}
                    >
                      <CardFace card={candidate} selected={selected} />
                      <span>{candidate.name}</span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <small>沒有可支付的支援區能量卡</small>
            )}
          </div>
        )}
        {costDeckToTrashAmount === 0 && (costHandAmount > 0 || costSupportAmount > 0 || costSupportToHandAmount > 0) && (
          <div className="faint-cost-section">
            <strong>先支付昏厥技能代價</strong>
            {costHandAmount > 0 && (
              <div className="faint-cost-group">
                <span>
                  從手牌棄置 {costHandAmount} 張（已選{' '}
                  {selectedCostHandIds.length}/{costHandAmount}）
                </span>
                {costHandCandidates.length > 0 ? (
                  <div className="modal-card-options compact faint-cost-hand-candidates">
                    {costHandCandidates.map((candidate) => {
                      const selected = selectedCostHandIdSet.has(candidate.instanceId)
                      return (
                        <button
                          type="button"
                          key={candidate.instanceId}
                          className={selected ? 'is-selected' : ''}
                          aria-pressed={selected}
                          onClick={() => onSelectCostHand?.(candidate.instanceId)}
                        >
                          <CardFace card={candidate} selected={selected} />
                          <span>{candidate.name}</span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <small>沒有符合條件的手牌，無法支付此效果。</small>
                )}
              </div>
            )}
            {costSupportAmount > 0 && (
              <div className="faint-cost-group">
                <span>
                  從支援區放置 {costSupportAmount} 張到棄牌區（已選{' '}
                  {selectedCostSupportIds.length}/{costSupportAmount}）
                </span>
                {costSupportCandidates.length > 0 ? (
                  <div className="modal-card-options compact faint-cost-support-candidates">
                    {costSupportCandidates.map((candidate) => {
                      const selected = selectedCostSupportIdSet.has(candidate.instanceId)
                      return (
                        <button
                          type="button"
                          key={candidate.instanceId}
                          className={selected ? 'is-selected' : ''}
                          aria-pressed={selected}
                          onClick={() => onSelectCostSupport?.(candidate.instanceId)}
                        >
                          <CardFace card={candidate} selected={selected} />
                          <span>{candidate.name}</span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <small>沒有可支付的支援區卡牌，無法支付此效果。</small>
                )}
              </div>
            )}
            {costSupportToHandAmount > 0 && (
              <div className="faint-cost-group">
                <span>
                  從支援區返回 {costSupportToHandAmount} 張卡至手牌（已選{' '}
                  {selectedCostSupportToHandIds.length}/
                  {costSupportToHandAmount}）
                </span>
                {costSupportToHandCandidates.length > 0 ? (
                  <div className="modal-card-options compact faint-cost-support-candidates">
                    {costSupportToHandCandidates.map((candidate) => {
                      const selected = selectedCostSupportToHandIdSet.has(
                        candidate.instanceId,
                      )
                      return (
                        <button
                          type="button"
                          key={candidate.instanceId}
                          className={selected ? 'is-selected' : ''}
                          aria-pressed={selected}
                          onClick={() =>
                            onSelectCostSupportToHand?.(candidate.instanceId)
                          }
                        >
                          <CardFace card={candidate} selected={selected} />
                          <span>{candidate.name}</span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <small>沒有可返回手牌的支援區卡牌，無法支付此效果。</small>
                )}
              </div>
            )}
          </div>
        )}
        {targetCandidateCards.length > 0 && (
          <div className="modal-card-options faint-target-candidates">
            {targetCandidateCards.map((candidate) => {
              const selected = selectedTargetIdSet.has(candidate.instanceId)
              return (
                <button
                  type="button"
                  key={candidate.instanceId}
                  className={selected ? 'is-selected' : ''}
                  aria-pressed={selected}
                  onClick={() => onSelectTarget?.(candidate.instanceId)}
                >
                  <CardFace card={candidate} selected={selected} />
                  <span>{candidate.name}</span>
                </button>
              )
            })}
          </div>
        )}
        <p className="faint-target-hint">
          {unavailableReason ?? (optional
            ? '可以選擇發動或不發動；若發動，請先完成顯示的代價。'
            : displayTargetHint)}
        </p>
        {selectedTargetName && (
          <div className="battle-response-summary">
            <strong>效果目標</strong>
            <span>{selectedTargetName}</span>
          </div>
        )}
        {candidateCards.length > 0 && (
          <div className="modal-card-options faint-card-candidates">
            {candidateCards.map((candidate) => {
              const selected = selectedTargetIdSet.has(candidate.instanceId)
              return (
                <button
                  type="button"
                  key={candidate.instanceId}
                  className={selected ? 'is-selected' : ''}
                  aria-pressed={selected}
                  onClick={() => onSelectTarget?.(candidate.instanceId)}
                >
                  <CardFace card={candidate} selected={selected} />
                  <span>{candidate.name}</span>
                </button>
              )
            })}
          </div>
        )}
        <div className="modal-actions">
          {allowSkip && (
            <button type="button" onClick={onSkip}>
              {unavailableReason ? '繼續' : '不發動'}
            </button>
          )}
          <button type="button" disabled={!canConfirm} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
        </>}
      </section>
    </div>
  )
}

export interface BlockerResponseModalProps {
  blockerCards: CookieInBattle[]
  selectedBlockerId: string | null
  paymentCost: EnergyCost
  paymentCostTotal: number
  paymentCandidates: GameCard[]
  selectedPaymentIds: string[]
  paymentValid: boolean
  paymentValidationReason?: string
  onTogglePayment: (instanceId: string) => void
  hand?: GameCard[]
  selectedDiscardIds?: string[]
  onToggleDiscard?: (instanceId: string) => void
  attackerCard?: GameCard | null
  attackTargetCard?: GameCard | null
  onSelectBlocker: (instanceId: string) => void
  onConfirm: () => void
  onSkip: () => void
  onInspectCard?: (card: GameCard) => void
  onBack?: () => void
}

export function BlockerResponseModal({
  blockerCards,
  selectedBlockerId,
  paymentCost,
  paymentCostTotal,
  paymentCandidates,
  selectedPaymentIds,
  paymentValid,
  paymentValidationReason,
  onTogglePayment,
  hand = [],
  selectedDiscardIds = [],
  onToggleDiscard,
  attackerCard,
  attackTargetCard,
  onSelectBlocker,
  onConfirm,
  onSkip,
  onBack,
}: BlockerResponseModalProps) {
  const [minimized, setMinimized] = useState(false)
  const selectedPaymentIdSet = new Set(selectedPaymentIds)
  const paymentReady = paymentCostTotal === 0 || paymentValid
  const selectedBlocker = blockerCards.find(cookie => cookie.card.instanceId === selectedBlockerId)
  const handCost = selectedBlocker?.card.skill?.cost ?? {}
  const discardCount = handCost.discardHand ?? 0
  const handCandidates = getDiscardHandCostCandidates(handCost, hand, selectedBlockerId ?? undefined)
  const handReady = new Set(selectedDiscardIds).size === discardCount && selectedDiscardIds.length === discardCount &&
    selectedDiscardIds.every(id => handCandidates.some(card => card.instanceId === id))

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>Blocker 回應</strong>
          <small>
            {selectedBlockerId
              ? `已選擇 ${
                  blockerCards.find(
                    (cookie) => cookie.card.instanceId === selectedBlockerId,
                  )?.card.name ?? ''
                }`
              : `可使用 ${blockerCards.length} 張`}
          </small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal blocker-response-modal"
        role="alertdialog"
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小 Blocker 回應"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        {onBack && (
          <button
            type="button"
            className="return-response"
            onClick={onBack}
            title="返回選擇回應方式"
          >
            <ChevronLeft aria-hidden="true" />
            返回
          </button>
        )}
        <span>攻擊宣告回應</span>
        <h2>是否使用 Blocker 阻擋？</h2>
        <p>選擇要阻擋攻擊的餅乾，攻擊將轉移至該餅乾。</p>
        {selectedBlocker?.card.skill?.restSource && (
          <p className="blocker-source-cost">代價：橫置「{selectedBlocker.card.name}」。</p>
        )}
        {selectedBlocker?.card.skill && <p><CardEffectText text={selectedBlocker.card.skill.text} /></p>}
        <AttackDeclarationSummary
          attackerCard={attackerCard}
          attackTargetCard={attackTargetCard}
        />
        <div className="modal-card-options blocker-candidates">
          {blockerCards.map((cookie) => (
            <button
              type="button"
              className={
                selectedBlockerId === cookie.card.instanceId ? 'is-selected' : ''
              }
              key={cookie.card.instanceId}
              onClick={() => onSelectBlocker(cookie.card.instanceId)}
            >
              <CardFace card={cookie.card} />
              <span>{cookie.card.name}</span>
            </button>
          ))}
        </div>
        {selectedBlockerId && paymentCostTotal > 0 && (
          <div className="faint-payment-section blocker-payment-section">
            <strong>支付 Blocker 費用</strong>
            <div className="faint-payment-cost">
              <EnergyCostIcons cost={paymentCost} />
              <span>
                已選 {selectedPaymentIds.length}/{paymentCostTotal} 張支援卡
              </span>
            </div>
            {paymentCandidates.length > 0 ? (
              <div className="modal-card-options compact blocker-payment-candidates">
                {paymentCandidates.map((candidate) => {
                  const selected = selectedPaymentIdSet.has(candidate.instanceId)
                  return (
                    <button
                      type="button"
                      key={candidate.instanceId}
                      className={selected ? 'is-selected' : ''}
                      aria-pressed={selected}
                      onClick={() => onTogglePayment(candidate.instanceId)}
                    >
                      <CardFace card={candidate} selected={selected} />
                      <span>{candidate.name}</span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <small>沒有可支付的活躍支援卡，無法使用此 Blocker。</small>
            )}
            {!paymentValid && selectedPaymentIds.length > 0 && (
              <small className="blocker-payment-error">
                {paymentValidationReason ?? '所選支援卡無法支付此費用。'}
              </small>
            )}
          </div>
        )}
        {selectedBlockerId && discardCount > 0 && (
          <div className="blocker-hand-payment">
            <strong>Blocker 代價：棄置 {discardCount} 張手牌</strong>
            <p>已選 {selectedDiscardIds.length}／{discardCount} 張，確認使用後才支付。</p>
            <div className="modal-card-options compact blocker-hand-candidates" role="group" aria-label="Blocker 手牌代價">
              {handCandidates.map(card => {
                const selected = selectedDiscardIds.includes(card.instanceId)
                return <button key={card.instanceId} type="button" aria-pressed={selected}
                  disabled={!selected && selectedDiscardIds.length >= discardCount}
                  className={selected ? 'is-selected' : ''} onClick={() => onToggleDiscard?.(card.instanceId)}>
                  <CardFace card={card} selected={selected} /><span>{card.name}</span>
                </button>
              })}
            </div>
            {handCandidates.length < discardCount && <p>符合代價的手牌不足，無法使用 Blocker。</p>}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onSkip}>
            不使用
          </button>
          <button
            type="button"
            disabled={!selectedBlockerId || !paymentReady || !handReady}
            onClick={onConfirm}
          >
            使用 Blocker
          </button>
        </div>
      </section>
    </div>
  )
}

export interface FlipResponseModalProps {
  card: GameCard
  hand: GameCard[]
  discardCount: number
  selectedDiscardIds: string[]
  onToggleDiscard: (instanceId: string) => void
  onActivate: (
    chooseOneModeIndex?: number,
    targetIds?: string[],
    effectTargetIds?: string[],
    thenTargetIds?: string[],
  ) => void
  onSkip: () => void
  chooseOneModes?: Extract<CardEffect, { kind: 'choose-one' }>['modes']
  targetCandidates?: GameCard[]
  /** Explicit two-Cookie transfer: targetCandidates is the donor list and
   * receiverTargetCandidates is the receiver list.  The submitted ids keep
   * this same donor-first, receiver-second order. */
  receiverTargetCandidates?: GameCard[]
  targetPair?: boolean
  targetMin?: number
  targetMax?: number
  /** Non-battle card selections such as support-to-hand. */
  cardSelectionCandidates?: GameCard[]
  cardSelectionKind?: CardEffect['kind']
  cardSelectionMin?: number
  cardSelectionMax?: number
  /** Optional nested Then selection for a composite FLIP. */
  thenSelectionCandidates?: GameCard[]
  thenSelectionKind?: CardEffect['kind']
}

const FLIP_HAND_PAGE_SIZE = 3

export function FlipResponseModal({
  card,
  hand,
  discardCount,
  selectedDiscardIds,
  onToggleDiscard,
  onActivate,
  onSkip,
  chooseOneModes,
  targetCandidates = [],
  receiverTargetCandidates = [],
  targetPair = false,
  targetMin = 0,
  targetMax = 1,
  cardSelectionCandidates = [],
  cardSelectionKind,
  cardSelectionMin = 0,
  cardSelectionMax = 0,
  thenSelectionCandidates = [],
  thenSelectionKind,
}: FlipResponseModalProps) {
  const costHand = getDiscardHandCostCandidates({ ...card.flip?.cost, handCostDestination: card.flip?.handCostDestination ?? card.flip?.cost.handCostDestination }, hand, card.instanceId)
  const [pageIndex, setPageIndex] = useState(0)
  const [minimized, setMinimized] = useState(false)
  const [selectedChooseOneMode, setSelectedChooseOneMode] = useState<number | null>(null)
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([])
  const [selectedCardSelectionIds, setSelectedCardSelectionIds] = useState<string[]>([])
  const [selectedThenSelectionIds, setSelectedThenSelectionIds] = useState<string[]>([])
  const pageCount = Math.max(1, Math.ceil(costHand.length / FLIP_HAND_PAGE_SIZE))
  const visibleHand = costHand.slice(
    pageIndex * FLIP_HAND_PAGE_SIZE,
    (pageIndex + 1) * FLIP_HAND_PAGE_SIZE,
  )
  const targetSelectionReady = targetPair
    ? selectedTargetIds.length === 0 || selectedTargetIds.length === 2
    : selectedTargetIds.length >= targetMin && selectedTargetIds.length <= targetMax
  const cardSelectionReady =
    selectedCardSelectionIds.length >= cardSelectionMin &&
    selectedCardSelectionIds.length <= cardSelectionMax
  const thenSelectionRequired = selectedCardSelectionIds.length > 0 && thenSelectionCandidates.length > 0
  const thenSelectionReady = !thenSelectionRequired ||
    selectedThenSelectionIds.length === selectedCardSelectionIds.length

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <CardFace card={card} />
        <span>
          <strong>{card.name}</strong>
          <small>FLIP 效果待確認</small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal flip-response-modal"
        role="alertdialog"
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小卡牌展示"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        <span>HP 卡翻開</span>
        <h2>{card.name} FLIP</h2>
        <CardFace card={card} className="flip-reveal-card" />
        <p><CardEffectText text={card.flip?.text ?? ''} /></p>
        {chooseOneModes && chooseOneModes.length > 0 && (
          <div className="flip-choice-section">
            <strong>選擇一項</strong>
            <div className="flip-choice-options" role="group" aria-label="FLIP 效果選項">
              {chooseOneModes.map((mode, index) => (
                <button
                  type="button"
                  className={selectedChooseOneMode === index ? 'is-selected' : ''}
                  aria-pressed={selectedChooseOneMode === index}
                  key={`${mode.label}-${index}`}
                  onClick={() => setSelectedChooseOneMode(index)}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {targetCandidates.length > 0 && (
          <div className="flip-choice-section">
            <strong>{targetPair ? '選擇供牌餅乾（可不選）' : `選擇目標（最多 ${targetMax} 張${targetMin === 0 ? '，可不選' : ''}）`}</strong>
            <div className="flip-choice-options" role="group" aria-label={targetPair ? 'FLIP 效果供牌目標' : 'FLIP 效果目標'}>
              {targetCandidates.map((target) => {
                const selected = targetPair ? selectedTargetIds[0] === target.instanceId : selectedTargetIds.includes(target.instanceId)
                return (
                  <button
                    type="button"
                    className={selected ? 'is-selected' : ''}
                    aria-pressed={selected}
                    disabled={targetPair && selectedTargetIds[1] === target.instanceId}
                    key={target.instanceId}
                    onClick={() => {
                      setSelectedTargetIds((current) => {
                        if (targetPair) {
                          return selected
                            ? []
                            : [target.instanceId, ...(current[1] ? [current[1]] : [])]
                        }
                        return selected
                          ? current.filter((id) => id !== target.instanceId)
                          : current.length < targetMax
                            ? [...current, target.instanceId]
                            : current
                      })
                    }}
                  >
                    <CardFace card={target} />
                    <span>{target.name}</span>
                  </button>
                )
              })}
            </div>
            {targetPair && receiverTargetCandidates.length > 0 && (
              <>
                <strong>選擇接收餅乾</strong>
                <div className="flip-choice-options" role="group" aria-label="FLIP 效果接收目標">
                  {receiverTargetCandidates.map((target) => {
                    const selected = selectedTargetIds[1] === target.instanceId
                    const donorSelected = selectedTargetIds[0] === target.instanceId
                    return (
                      <button
                        type="button"
                        className={selected ? 'is-selected' : ''}
                        aria-pressed={selected}
                        disabled={donorSelected}
                        key={target.instanceId}
                        onClick={() => {
                          setSelectedTargetIds((current) => {
                            if (selected) return current.slice(0, 1)
                            return current[0] ? [current[0], target.instanceId] : current
                          })
                        }}
                      >
                        <CardFace card={target} />
                        <span>{target.name}</span>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        )}
        {(cardSelectionCandidates.length > 0 || cardSelectionKind === 'trash-to-hand') && (
          <div className="flip-choice-section">
            <strong>
              {cardSelectionKind === 'trash-to-hand'
                ? `選擇從棄牌區返回手牌的卡牌（${cardSelectionMin === 0 ? '可不選' : `至少 ${cardSelectionMin} 張`}）`
                : cardSelectionKind === 'support-to-hand'
                ? `選擇返回手牌的支援卡（${cardSelectionMin === 0 ? '可不選' : `至少 ${cardSelectionMin} 張`}）`
                : cardSelectionKind === 'rest-support'
                  ? card.type === 'cookie' && card.flip?.effects.some(effect => effect.kind === 'rest-support' && effect.side === 'opponent')
                    ? `選擇對手的支援卡設為疲勞（${cardSelectionMin === 0 ? '可不選' : `至少 ${cardSelectionMin} 張`}）`
                    : `選擇自己的支援卡設為疲勞（${cardSelectionMin === 0 ? '可不選' : `至少 ${cardSelectionMin} 張`}）`
                : '選擇放入支援區的手牌'}
            </strong>
            {cardSelectionKind === 'trash-to-hand' && (
              <p>{cardSelectionCandidates.length === 0 ? '棄牌區沒有符合條件的卡牌，可不選擇並發動。' : `已選 ${selectedCardSelectionIds.length}／${cardSelectionMax} 張`}</p>
            )}
            <div className="flip-choice-options" role="group" aria-label="FLIP 效果卡片選擇">
              {cardSelectionCandidates.map((candidate) => {
                const selected = selectedCardSelectionIds.includes(candidate.instanceId)
                return (
                  <button
                    type="button"
                    className={selected ? 'is-selected' : ''}
                    aria-pressed={selected}
                    key={candidate.instanceId}
                    onClick={() => setSelectedCardSelectionIds((current) => {
                      if (selected) {
                        setSelectedThenSelectionIds([])
                        return current.filter((id) => id !== candidate.instanceId)
                      }
                      return current.length < cardSelectionMax
                        ? [...current, candidate.instanceId]
                        : current
                    })}
                  >
                    <CardFace card={candidate} />
                    <span>{candidate.name}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {thenSelectionRequired && (
          <div className="flip-choice-section">
            <strong>
              {thenSelectionKind === 'hand-to-support'
                ? `選擇同樣 ${selectedCardSelectionIds.length} 張綠色手牌放入支援區`
                : '選擇後續效果卡片'}
            </strong>
            <div className="flip-choice-options" role="group" aria-label="FLIP 效果後續卡片選擇">
              {thenSelectionCandidates.map((candidate) => {
                const selected = selectedThenSelectionIds.includes(candidate.instanceId)
                return (
                  <button
                    type="button"
                    className={selected ? 'is-selected' : ''}
                    aria-pressed={selected}
                    key={candidate.instanceId}
                    onClick={() => setSelectedThenSelectionIds((current) => {
                      if (selected) return current.filter((id) => id !== candidate.instanceId)
                      return current.length < selectedCardSelectionIds.length
                        ? [...current, candidate.instanceId]
                        : current
                    })}
                  >
                    <CardFace card={candidate} />
                    <span>{candidate.name}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {discardCount > 0 && (
          <>
            <strong>{card.flip?.handCostDestination === 'deck-bottom'
              ? `公開 ${discardCount} 張${card.flip.cost.discardHandKeyword === 'arena' ? '【Arena】' : ''}手牌並放到自己的牌庫底`
              : `選擇 ${discardCount} 張手牌棄置`}</strong>
            {costHand.length < discardCount && <p>符合代價的手牌不足，無法發動。</p>}
            <div
              className={`flip-hand-carousel ${
                pageCount === 1 ? 'single-page' : ''
              }`}
            >
              {pageCount > 1 && (
                <button
                  type="button"
                  className="flip-page-arrow"
                  aria-label="上一頁手牌"
                  disabled={pageIndex === 0}
                  onClick={() => setPageIndex((current) => current - 1)}
                >
                  <ChevronLeft aria-hidden="true" />
                </button>
              )}
              <div className="modal-card-options compact flip-card-page">
                {visibleHand.map((handCard) => (
                  <button
                    type="button"
                    className={
                      selectedDiscardIds.includes(handCard.instanceId)
                        ? 'is-selected'
                        : ''
                    }
                    key={handCard.instanceId}
                    onClick={() => onToggleDiscard(handCard.instanceId)}
                  >
                    <CardFace card={handCard} selected={selectedDiscardIds.includes(handCard.instanceId)} />
                    <span>{handCard.name}</span>
                  </button>
                ))}
              </div>
              {pageCount > 1 && (
                <button
                  type="button"
                  className="flip-page-arrow"
                  aria-label="下一頁手牌"
                  disabled={pageIndex === pageCount - 1}
                  onClick={() => setPageIndex((current) => current + 1)}
                >
                  <ChevronRight aria-hidden="true" />
                </button>
              )}
            </div>
            {pageCount > 1 && (
              <span className="flip-page-indicator">
                {pageIndex + 1} / {pageCount}
              </span>
            )}
          </>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onSkip}>不發動</button>
          <button
            type="button"
            disabled={
              selectedDiscardIds.length !== discardCount ||
              selectedDiscardIds.some(id => !costHand.some(candidate => candidate.instanceId === id)) ||
              (chooseOneModes && selectedChooseOneMode === null) ||
              !targetSelectionReady ||
              !cardSelectionReady ||
              !thenSelectionReady
            }
            onClick={() => {
              const chooseOneModeIndex = selectedChooseOneMode ?? undefined
              if (cardSelectionKind === 'trash-to-hand') {
                onActivate(chooseOneModeIndex, selectedCardSelectionIds)
                return
              }
              if (cardSelectionCandidates.length > 0 || thenSelectionCandidates.length > 0) {
                onActivate(
                  chooseOneModeIndex,
                  selectedTargetIds,
                  cardSelectionCandidates.length > 0 ? selectedCardSelectionIds : undefined,
                  thenSelectionCandidates.length > 0 ? selectedThenSelectionIds : undefined,
                )
                return
              }
              onActivate(chooseOneModeIndex, selectedTargetIds)
            }}
          >
            發動 FLIP
          </button>
        </div>
      </section>
    </div>
  )
}

export interface AttackResponseSkillModalProps {
  skills: CookieInBattle[]
  selectedSkillId: string | null
  trashToDeckCards?: GameCard[]
  trashToDeckAmount?: number
  selectedTrashToDeckIds?: string[]
  onSelectSkill: (instanceId: string) => void
  onToggleTrashToDeck?: (instanceId: string) => void
  discardHandCards?: GameCard[]
  discardHandAmount?: number
  selectedDiscardHandIds?: string[]
  onToggleDiscardHand?: (instanceId: string) => void
  supportToTrashCards?: GameCard[]
  supportToTrashAmount?: number
  selectedSupportToTrashIds?: string[]
  onToggleSupportToTrash?: (instanceId: string) => void
  attackerCard?: GameCard | null
  attackTargetCard?: GameCard | null
  onBack: () => void
  onSkip: () => void
  onConfirm: () => void
}

/**
 * 對手指攻回應技能的正式人類操作入口。代價候選由規則層 hook
 * 提供，Modal 只負責呈現與收集選取，確認後送出 play-attack-response；
 * 技能的後續目標則由共用 EffectPanel 結算。
 */
export function AttackResponseSkillModal({
  skills,
  selectedSkillId,
  trashToDeckCards = [],
  trashToDeckAmount = 0,
  selectedTrashToDeckIds = [],
  onSelectSkill,
  onToggleTrashToDeck,
  discardHandCards = [],
  discardHandAmount = 0,
  selectedDiscardHandIds = [],
  onToggleDiscardHand,
  supportToTrashCards = [],
  supportToTrashAmount = 0,
  selectedSupportToTrashIds = [],
  onToggleSupportToTrash,
  attackerCard,
  attackTargetCard,
  onBack,
  onSkip,
  onConfirm,
}: AttackResponseSkillModalProps) {
  const selectedSkill = skills.find(
    (cookie) => cookie.card.instanceId === selectedSkillId,
  )
  const canConfirm = Boolean(
    selectedSkill &&
      selectedTrashToDeckIds.length === trashToDeckAmount &&
      selectedSupportToTrashIds.length === supportToTrashAmount &&
      selectedDiscardHandIds.length === discardHandAmount,
  )

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal attack-response-skill-modal"
        role="alertdialog"
      >
        <button type="button" className="return-response" onClick={onBack}>
          <ChevronLeft aria-hidden="true" />
          返回回應選擇
        </button>
        <span>攻擊宣告回應</span>
        <h2>發動攻擊回應技能</h2>
        <AttackDeclarationSummary
          attackerCard={attackerCard}
          attackTargetCard={attackTargetCard}
        />
        <p>先完成技能代價；確認後會進入共用目標選擇流程。</p>
        <div className="modal-card-options">
          {skills.map((cookie) => (
            <button
              type="button"
              className={
                selectedSkillId === cookie.card.instanceId ? 'is-selected' : ''
              }
              key={cookie.card.instanceId}
              onClick={() => onSelectSkill(cookie.card.instanceId)}
            >
              <CardFace card={cookie.card} />
              <span>{cookie.card.name}</span>
            </button>
          ))}
        </div>
        {selectedSkill && (
          <>
            {supportToTrashAmount > 0 && (
              <div className="trap-guided-section">
                <strong>從支援區放入棄牌區 {supportToTrashAmount} 張（已選 {selectedSupportToTrashIds.length}/{supportToTrashAmount}）</strong>
                <div className="modal-card-options compact">
                  <div className="attack-response-support-trash-candidates">
                    {supportToTrashCards.map(card => (
                      <button type="button" key={card.instanceId} className={selectedSupportToTrashIds.includes(card.instanceId) ? 'is-selected' : ''} onClick={() => onToggleSupportToTrash?.(card.instanceId)}>
                        <CardFace card={card} />
                        <span>{card.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {discardHandAmount > 0 && (
              <div className="trap-guided-section">
                <strong>
                  從手牌棄置 {discardHandAmount} 張（已選{' '}
                  {selectedDiscardHandIds.length}/{discardHandAmount}）
                </strong>
                <div className="modal-card-options compact">
                  <div className="attack-response-discard-candidates">
                  {discardHandCards.map((card) => (
                    <button
                      type="button"
                      className={
                        selectedDiscardHandIds.includes(card.instanceId)
                          ? 'is-selected'
                          : ''
                      }
                      key={card.instanceId}
                      onClick={() => onToggleDiscardHand?.(card.instanceId)}
                    >
                      <CardFace card={card} />
                      <span>{card.name}</span>
                    </button>
                  ))}
                  </div>
                </div>
              </div>
            )}
            {trashToDeckAmount > 0 && (
              <div className="trap-guided-section">
                <strong>
                  從棄牌區洗回牌庫 {trashToDeckAmount} 張（已選{' '}
                  {selectedTrashToDeckIds.length}/{trashToDeckAmount}）
                </strong>
                <div className="modal-card-options compact">
                  <div className="attack-response-trash-to-deck-candidates">
                  {trashToDeckCards.map((card) => (
                    <button
                      type="button"
                      className={
                        selectedTrashToDeckIds.includes(card.instanceId)
                          ? 'is-selected'
                          : ''
                      }
                      key={card.instanceId}
                      onClick={() => onToggleTrashToDeck?.(card.instanceId)}
                    >
                      <CardFace card={card} />
                      <span>{card.name}</span>
                    </button>
                  ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onSkip}>略過此回應</button>
          <button type="button" disabled={!canConfirm} onClick={onConfirm}>
            支付代價並發動
          </button>
        </div>
      </section>
    </div>
  )
}
