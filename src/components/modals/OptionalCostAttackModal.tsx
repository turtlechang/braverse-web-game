import { useState, useCallback } from 'react'
import { AlertTriangle, Maximize2, Minimize2 } from 'lucide-react'
import type {
  AbilityCost,
  EnergyCost,
  ExtraDeckCard,
  GameCard,
} from '../../game/core'
import { CardFace } from '../cards/CardVisuals'
import {
  GuidedPhaseSteps,
  type GuidedPhase,
  type GuidedPhaseId,
} from '../effects/GuidedPhaseSteps'
import { energyColorLabel } from '../gameUiLabels'
import './PendingDecisionModals.css'

export interface OptionalCostAttackModalProps {
  cookieBreakCost?: number
  cookieBreakCandidates?: { card: GameCard; instanceId: string; zone: 'hand' | 'battle' }[]
  positionCost?: AbilityCost['battleCookiePosition']
  positionCostCandidates?: { card: GameCard; instanceId: string }[]
  sourceCardName: string
  sourceCard?: GameCard | ExtraDeckCard
  /** 來源餅乾可以直接提供的能量；在能量步驟以固定來源說明呈現。 */
  sourceEnergy?: EnergyCost
  effectText: string
  /** `ability` 用於技能 Then 的可選效果；預設為攻擊後續效果。 */
  resolution?: 'attack' | 'ability'
  discardHandCost: number
  handCostDestination?: AbilityCost['handCostDestination']
  /** 可作為棄手牌代價的合法候選；省略時相容既有呼叫端，退回整副手牌。 */
  discardHandCandidates?: { card: GameCard; instanceId: string }[]
  supportToHandCost?: number
  supportToTrashCost?: number
  supportToTrashCandidates?: { card: GameCard; instanceId: string }[]
  hpToTrashCost?: number
  hpToTrashCandidates?: { card: GameCard; instanceId: string }[]
  hpToHandCost?: number
  hpToHandCandidates?: { card: GameCard; instanceId: string }[]
  trashToDeckCost?: number
  trashToDeckDestination?: 'bottom'
  trashToDeckCandidates?: { card: GameCard; instanceId: string }[]
  energyCostTotal: number
  /** 代價的完整說明；省略時退回依張數自行組字（來源餅乾自付的能量會顯示不出來）。 */
  costText?: string
  playerHand: GameCard[]
  supportCandidates: { card: GameCard; instanceId: string }[]
  supportToHandCandidates?: { card: GameCard; instanceId: string }[]
  targetCandidates: { card: GameCard; instanceId: string; requiresDiscardId?: string }[]
  needsTarget: boolean
  targetMin: number
  targetMax: number
  targetLabel: string
  /** 需要完整描述來源區域／顏色時使用，例如 BS6-051 的綠色手牌目標。 */
  targetInstruction?: string
  /** 僅明確強制的代價隱藏 skip；一般 Then 提供支付與略過。 */
  mandatory?: boolean
  extraDeckEntry?: boolean
  conditionalSourcePlay?: boolean
  onSkip: () => void
  onPay: (
    discardIds: string[],
    targetIds: string[],
    paymentIds: string[],
    supportToHandIds: string[],
    hpToTrashIds: string[],
    trashToDeckIds: string[],
    hpToHandIds: string[],
    supportToTrashIds?: string[],
    positionCostTargetIds?: string[],
    cookieToBreakAreaIds?: string[],
  ) => void
  embedded?: boolean
  /**
   * 這個「Then, 付代價」攻擊附加效果裡，有子效果的 condition 目前不成立時
   * 的提示文字。不會擋掉付款——玩家仍可能為了消耗手牌而選擇付，只是先讓
   * 玩家知道確認後這個子效果會被略過，跟陷阱／技能效果的提示一致。
   */
  unmetConditionWarning?: string | null
  /** 支援區沒有足夠的合法能量支付攻擊後效果時的提示。 */
  paymentUnavailableWarning?: string | null
  deckToTrashAvailable?: boolean
}

type AttackPayStep = 'decision' | 'pay'

export function OptionalCostAttackModal({
  cookieBreakCost = 0,
  cookieBreakCandidates = [],
  positionCost,
  positionCostCandidates = [],
  sourceCardName,
  sourceCard,
  sourceEnergy,
  effectText,
  resolution = 'attack',
  discardHandCost,
  handCostDestination,
  playerHand,
  discardHandCandidates = playerHand.map((card) => ({ card, instanceId: card.instanceId })),
  supportToHandCost = 0,
  supportToTrashCost = 0,
  supportToTrashCandidates = [],
  hpToTrashCost = 0,
  hpToTrashCandidates = [],
  hpToHandCost = 0,
  hpToHandCandidates = [],
  trashToDeckCost = 0,
  trashToDeckDestination,
  trashToDeckCandidates = [],
  energyCostTotal,
  costText,
  supportCandidates,
  supportToHandCandidates = [],
  targetCandidates,
  needsTarget,
  targetMin,
  targetMax,
  targetLabel,
  targetInstruction,
  mandatory = false,
  extraDeckEntry = false,
  conditionalSourcePlay = false,
  onSkip,
  onPay,
  embedded = false,
  unmetConditionWarning = null,
  paymentUnavailableWarning = null,
  deckToTrashAvailable = true,
}: OptionalCostAttackModalProps) {
  const isAbilityResolution = resolution === 'ability'
  const sourceEnergyTotal = Object.values(sourceEnergy ?? {}).reduce(
    (total, amount) => total + (amount ?? 0),
    0,
  )
  const sourceEnergyLabel = Object.entries(sourceEnergy ?? {})
    .filter(([, amount]) => (amount ?? 0) > 0)
    .map(
      ([color, amount]) =>
        `${amount} 點${energyColorLabel[color] ?? color}能量`,
    )
    .join('、')
  const [minimized, setMinimized] = useState(false)
  const [step, setStep] = useState<AttackPayStep>('decision')
  const [phaseIndex, setPhaseIndex] = useState(0)
  const [selectedDiscardIds, setSelectedDiscardIds] = useState<string[]>([])
  const [selectedPaymentIds, setSelectedPaymentIds] = useState<string[]>([])
  const [selectedSupportToHandIds, setSelectedSupportToHandIds] = useState<string[]>([])
  const [selectedSupportToTrashIds, setSelectedSupportToTrashIds] = useState<string[]>([])
  const [selectedPositionCostIds, setSelectedPositionCostIds] = useState<string[]>([])
  const [selectedCookieBreakIds, setSelectedCookieBreakIds] = useState<string[]>([])
  const visibleTargetCandidates = targetCandidates.filter(entry => !selectedCookieBreakIds.includes(entry.instanceId) && (!entry.requiresDiscardId || selectedDiscardIds.includes(entry.requiresDiscardId)))
  const [selectedHpToTrashIds, setSelectedHpToTrashIds] = useState<string[]>([])
  const [selectedHpToHandIds, setSelectedHpToHandIds] = useState<string[]>([])
  const [selectedTrashToDeckIds, setSelectedTrashToDeckIds] = useState<string[]>([])
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([])

  const canPay =
    cookieBreakCandidates.length >= cookieBreakCost &&
    positionCostCandidates.length >= (positionCost?.count ?? 0) &&
    (sourceEnergyTotal === 0 || Boolean(sourceCard)) &&
    discardHandCandidates.length >= discardHandCost &&
    supportCandidates.length >= energyCostTotal &&
    supportToHandCandidates.filter(
      (entry) =>
        !selectedPaymentIds.includes(entry.instanceId) &&
        !selectedSupportToTrashIds.includes(entry.instanceId),
    ).length >= supportToHandCost &&
    supportToTrashCandidates.filter(
      (entry) =>
        !selectedPaymentIds.includes(entry.instanceId) &&
        !selectedSupportToHandIds.includes(entry.instanceId),
    ).length >= supportToTrashCost &&
    hpToTrashCandidates.length >= hpToTrashCost &&
    hpToHandCandidates.length >= hpToHandCost &&
    trashToDeckCandidates.length >= trashToDeckCost &&
    deckToTrashAvailable &&
    (!needsTarget || targetCandidates.length >= targetMin)

  const toggleDiscard = useCallback((instanceId: string) => {
    setSelectedTargetIds([])
    setSelectedDiscardIds((current) =>
      current.includes(instanceId)
        ? current.filter((id) => id !== instanceId)
        : current.length < discardHandCost
          ? [...current, instanceId]
          : current,
    )
  }, [discardHandCost])

  const togglePayment = useCallback((instanceId: string) => {
    setSelectedPaymentIds((current) =>
      current.includes(instanceId)
        ? current.filter((id) => id !== instanceId)
        : current.length < energyCostTotal
          ? [...current, instanceId]
          : current,
    )
  }, [energyCostTotal])

  const toggleSupportToHand = useCallback(
    (instanceId: string) => {
      if (
        selectedPaymentIds.includes(instanceId) ||
        selectedSupportToTrashIds.includes(instanceId)
      ) return
      setSelectedSupportToHandIds((current) =>
        current.includes(instanceId)
          ? current.filter((id) => id !== instanceId)
          : current.length < supportToHandCost
            ? [...current, instanceId]
            : current,
      )
    },
    [selectedPaymentIds, selectedSupportToTrashIds, supportToHandCost],
  )

  const toggleSupportToTrash = useCallback(
    (instanceId: string) => {
      if (
        selectedPaymentIds.includes(instanceId) ||
        selectedSupportToHandIds.includes(instanceId)
      ) return
      setSelectedSupportToTrashIds((current) =>
        current.includes(instanceId)
          ? current.filter((id) => id !== instanceId)
          : current.length < supportToTrashCost
            ? [...current, instanceId]
            : current,
      )
    },
    [selectedPaymentIds, selectedSupportToHandIds, supportToTrashCost],
  )

  const toggleHpToTrash = useCallback((instanceId: string) => {
    setSelectedHpToTrashIds((current) =>
      current.includes(instanceId)
        ? current.filter((id) => id !== instanceId)
        : current.length < hpToTrashCost
          ? [...current, instanceId]
          : current,
    )
  }, [hpToTrashCost])

  const toggleHpToHand = useCallback((instanceId: string) => {
    setSelectedHpToHandIds((current) =>
      current.includes(instanceId)
        ? current.filter((id) => id !== instanceId)
        : current.length < hpToHandCost
          ? [...current, instanceId]
          : current,
    )
  }, [hpToHandCost])

  const toggleTrashToDeck = useCallback((instanceId: string) => {
    setSelectedTrashToDeckIds((current) =>
      current.includes(instanceId)
        ? current.filter((id) => id !== instanceId)
        : current.length < trashToDeckCost
          ? [...current, instanceId]
          : current,
    )
  }, [trashToDeckCost])

  const toggleTarget = useCallback((instanceId: string) => {
    setSelectedTargetIds((current) =>
      current.includes(instanceId)
        ? current.filter((id) => id !== instanceId)
        : current.length < targetMax
          ? [...current, instanceId]
          : current,
    )
  }, [targetMax])

  const readyToConfirm =
    !selectedTargetIds.some(id => !visibleTargetCandidates.some(entry => entry.instanceId === id)) &&
    selectedCookieBreakIds.length === cookieBreakCost &&
    !selectedTargetIds.some(id => selectedCookieBreakIds.includes(id)) &&
    selectedPositionCostIds.length === (positionCost?.count ?? 0) &&
    selectedDiscardIds.length === discardHandCost &&
    selectedPaymentIds.length === energyCostTotal &&
    selectedSupportToTrashIds.length === supportToTrashCost &&
    selectedSupportToHandIds.length === supportToHandCost &&
    selectedHpToTrashIds.length === hpToTrashCost &&
    selectedHpToHandIds.length === hpToHandCost &&
    selectedTrashToDeckIds.length === trashToDeckCost &&
    (!needsTarget ||
      (selectedTargetIds.length >= targetMin &&
        selectedTargetIds.length <= targetMax))

  const handlePay = useCallback(() => {
    if (!readyToConfirm) return
    const args = [
      selectedDiscardIds,
      selectedTargetIds,
      selectedPaymentIds,
      selectedSupportToHandIds,
      selectedHpToTrashIds,
      selectedTrashToDeckIds,
      selectedHpToHandIds,
    ] as const
    if (cookieBreakCost) {
      onPay(...args, selectedSupportToTrashIds, selectedPositionCostIds, selectedCookieBreakIds)
    } else if (positionCost) {
      onPay(...args, selectedSupportToTrashIds, selectedPositionCostIds)
    } else if (supportToTrashCost > 0) {
      onPay(...args, selectedSupportToTrashIds)
    } else {
      onPay(...args)
    }
  }, [
    readyToConfirm,
    selectedDiscardIds,
    selectedTargetIds,
    selectedPaymentIds,
    selectedSupportToTrashIds,
    selectedSupportToHandIds,
    selectedHpToTrashIds,
    selectedTrashToDeckIds,
    selectedHpToHandIds,
    supportToTrashCost,
    positionCost,
    cookieBreakCost,
    selectedCookieBreakIds,
    selectedPositionCostIds,
    onPay,
  ])

  // 比照其他效果提示框的能量／代價／目標分步流程(見 EffectPanel.tsx 的
  // GuidedPhaseSteps),一次只處理一件事,而非把代價與目標塞進同一畫面。
  const phaseIds: GuidedPhaseId[] = [
    ...(sourceEnergyTotal > 0 || energyCostTotal > 0 ? (['energy'] as const) : []),
    ...(discardHandCost > 0 ? (['cost'] as const) : []),
    ...(positionCost ? (['position-cost'] as const) : []),
    ...(cookieBreakCost ? (['cookie-break-cost'] as const) : []),
    ...(supportToTrashCost > 0 ? (['support-trash-cost'] as const) : []),
    ...(supportToHandCost > 0 ? (['support-cost'] as const) : []),
    ...(hpToTrashCost > 0 ? (['hp-cost'] as const) : []),
    ...(hpToHandCost > 0 ? (['hp-hand-cost'] as const) : []),
    ...(trashToDeckCost > 0 ? (['trash-cost'] as const) : []),
    ...(needsTarget ? (['target'] as const) : []),
  ]
  const activePhase = phaseIds[phaseIndex] ?? null
  const phases: GuidedPhase[] = phaseIds.map((id, index) => ({
    id,
    label:
      id === 'energy'
        ? '能量'
        : id === 'cookie-break-cost'
          ? '休息區代價'
        : id === 'position-cost'
          ? '餅乾代價'
        : id === 'cost'
          ? '代價'
          : id === 'support-cost'
            ? '支援代價'
            : id === 'support-trash-cost'
              ? '支援棄牌'
            : id === 'hp-cost'
              ? 'HP 代價'
              : id === 'hp-hand-cost'
                ? 'HP 回手'
                : id === 'trash-cost'
                  ? '棄牌區代價'
            : extraDeckEntry ? '戰鬥區代價' : '目標',
    complete: index < phaseIndex,
  }))
  const activePhaseReady =
    activePhase === 'cookie-break-cost'
      ? selectedCookieBreakIds.length === cookieBreakCost
      :
    activePhase === 'energy'
      ? (sourceEnergyTotal === 0 || Boolean(sourceCard)) &&
        selectedPaymentIds.length === energyCostTotal
      : activePhase === 'position-cost'
        ? selectedPositionCostIds.length === (positionCost?.count ?? 0)
      : activePhase === 'cost'
        ? selectedDiscardIds.length === discardHandCost
        : activePhase === 'support-trash-cost'
          ? selectedSupportToTrashIds.length === supportToTrashCost
          : activePhase === 'support-cost'
            ? selectedSupportToHandIds.length === supportToHandCost
          : activePhase === 'hp-cost'
            ? selectedHpToTrashIds.length === hpToTrashCost
            : activePhase === 'hp-hand-cost'
              ? selectedHpToHandIds.length === hpToHandCost
            : activePhase === 'trash-cost'
              ? selectedTrashToDeckIds.length === trashToDeckCost
          : activePhase === 'target'
            ? selectedTargetIds.length >= targetMin &&
              selectedTargetIds.length <= targetMax
            : true
  const hasPreviousPhase = phaseIndex > 0
  const hasNextPhase = phaseIndex < phaseIds.length - 1

  const startPay = () => {
    setPhaseIndex(0)
    setStep('pay')
  }

  const goBack = () => {
    if (hasPreviousPhase) {
      setPhaseIndex((index) => index - 1)
      return
    }
    setSelectedDiscardIds([])
    setSelectedPaymentIds([])
    setSelectedSupportToHandIds([])
    setSelectedSupportToTrashIds([])
    setSelectedPositionCostIds([])
    setSelectedCookieBreakIds([])
    setSelectedHpToTrashIds([])
    setSelectedHpToHandIds([])
    setSelectedTrashToDeckIds([])
    setSelectedTargetIds([])
    setPhaseIndex(0)
    setStep('decision')
  }

  const handlePrimaryAction = () => {
    if (hasNextPhase) {
      setPhaseIndex((index) => index + 1)
      return
    }
    handlePay()
  }

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>
            {extraDeckEntry ? 'EXTRA 登場代價' : isAbilityResolution
              ? mandatory
                ? '技能 Then 代價'
                : 'Then 可選效果'
              : mandatory
                ? '攻擊後續代價'
                : '攻擊可選效果'}
          </strong>
          <small>{sourceCardName}</small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  // costText 未提供時退回依張數組字；兩者都沒有內容就顯示「無」，
  // 避免畫面出現一個空白的「代價：」看起來像壞掉。
  const fallbackCostText = [
    energyCostTotal > 0 ? `支付 ${energyCostTotal} 張能量支援卡` : null,
    discardHandCost > 0 ? handCostDestination === 'deck-bottom'
      ? `公開 ${discardHandCost} 張手牌並放入牌庫底` : `棄置 ${discardHandCost} 張手牌` : null,
    supportToHandCost > 0
      ? `將 ${supportToHandCost} 張支援區卡返回手牌`
      : null,
    supportToTrashCost > 0
      ? `將 ${supportToTrashCost} 張支援區卡送入棄牌區`
      : null,
    hpToTrashCost > 0 ? `選擇 ${hpToTrashCost} 張餅乾支付 HP 代價` : null,
    hpToHandCost > 0 ? `將 ${hpToHandCost} 張餅乾的 HP 卡返回手牌` : null,
    trashToDeckCost > 0
      ? `將 ${trashToDeckCost} 張棄牌區卡${trashToDeckDestination === 'bottom' ? '依選取順序放到牌庫底' : '洗回牌庫'}`
      : null,
  ]
    .filter(Boolean)
    .join('、')
  const resolvedCostText = costText ?? (fallbackCostText || '無')

  const optionalCostAttackContent = (
    <>
      {!embedded && (
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title={extraDeckEntry ? '縮小 EXTRA 登場代價' : isAbilityResolution ? '縮小 Then 可選效果' : '縮小攻擊可選效果'}
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
      )}
        <span>
          {conditionalSourcePlay ? '技能登場代價（可選）' : extraDeckEntry ? 'EXTRA 登場代價（必須支付）' : isAbilityResolution
            ? mandatory
              ? '技能 Then 代價（必須支付）'
              : 'Then 可選效果'
            : mandatory
              ? '攻擊後續代價（必須支付）'
              : '攻擊可選效果'}
        </span>
        {!embedded && <h2>{sourceCardName}</h2>}
        {!embedded && (
          <p className="optional-cost-attack-text">{effectText}</p>
        )}
        <p className="optional-cost-attack-cost">代價：{resolvedCostText}</p>
        {unmetConditionWarning && (
          <div className="optional-cost-attack-condition-warning" role="alert">
            <AlertTriangle aria-hidden="true" />
            <span>{unmetConditionWarning}</span>
          </div>
        )}
        {paymentUnavailableWarning && (
          <div className="optional-cost-attack-condition-warning" role="alert">
            <AlertTriangle aria-hidden="true" />
            <span>{paymentUnavailableWarning}</span>
          </div>
        )}

        {step === 'decision' && (
          <div className="modal-actions modal-actions-decision">
            {!mandatory && (
              <button type="button" onClick={onSkip}>
                略過
              </button>
            )}
            <button
              type="button"
              disabled={!canPay}
              onClick={startPay}
            >
              {mandatory ? '支付代價' : '支付'}
            </button>
          </div>
        )}

        {step === 'pay' && (
          <>
            <GuidedPhaseSteps phases={phases} activePhase={activePhase} />

            {activePhase === 'energy' && (
              <div className="optional-cost-col">
                <span className="optional-cost-col-label">能量</span>
                {sourceEnergyTotal > 0 && (
                  <>
                    <strong>
                      來源餅乾固定提供 {sourceEnergyLabel}
                    </strong>
                    {sourceCard ? (
                      <div className="modal-card-options optional-source-energy-options">
                        <div className="optional-source-energy-option" role="status">
                          <CardFace card={sourceCard} />
                          <span>{sourceCard.name}</span>
                          <small>來源餅乾能量（固定，不需選支援卡）</small>
                        </div>
                      </div>
                    ) : (
                      <small>來源餅乾已不在戰鬥區，無法提供這筆能量。</small>
                    )}
                  </>
                )}
                {energyCostTotal > 0 && (
                  <>
                    <strong>
                      選擇 {energyCostTotal} 張支援區能量卡作為代價
                    </strong>
                    <div className="modal-card-options">
                      {supportCandidates.map((entry) => (
                        <button
                          type="button"
                          key={entry.instanceId}
                          className={
                            selectedPaymentIds.includes(entry.instanceId)
                              ? 'is-selected'
                              : ''
                          }
                          onClick={() => togglePayment(entry.instanceId)}
                        >
                          <CardFace card={entry.card} selected={selectedPaymentIds.includes(entry.instanceId)} />
                          <span>{entry.card.name}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {activePhase === 'cookie-break-cost' && (
              <div className="optional-cost-col optional-cookie-break-cost">
                <span className="optional-cost-col-label">休息區代價</span>
                <strong>從{[...new Set(cookieBreakCandidates.map(entry => entry.zone === 'hand' ? '手牌' : '己方戰鬥區'))].join('或') || '指定區域'}選擇 {cookieBreakCost} 張 Arena 餅乾放入休息區（已選 {selectedCookieBreakIds.length}）</strong>
                <div className="modal-card-options">
                  {cookieBreakCandidates.map(entry => (
                    <button type="button" key={entry.instanceId} aria-pressed={selectedCookieBreakIds.includes(entry.instanceId)}
                      onClick={() => {
                        setSelectedCookieBreakIds(current => current.includes(entry.instanceId) ? current.filter(id => id !== entry.instanceId)
                          : current.length < cookieBreakCost ? [...current, entry.instanceId] : current)
                        setSelectedTargetIds([])
                      }}>
                      <CardFace card={entry.card} selected={selectedCookieBreakIds.includes(entry.instanceId)} />
                      <span>{entry.zone === 'hand' ? '手牌' : '戰鬥區'}・{entry.card.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {activePhase === 'position-cost' && positionCost && (
              <div className="optional-cost-col optional-position-cost">
                <span className="optional-cost-col-label">餅乾代價</span>
                <strong>選擇 {positionCost.count} 張{positionCost.keyword === 'arena' ? ' Arena' : ''}餅乾設為{positionCost.position === 'rested' ? '橫置' : '活躍'}（已選 {selectedPositionCostIds.length}）</strong>
                <div className="modal-card-options">
                  {positionCostCandidates.map(entry => (
                    <button type="button" key={entry.instanceId}
                      aria-pressed={selectedPositionCostIds.includes(entry.instanceId)}
                      className={selectedPositionCostIds.includes(entry.instanceId) ? 'is-selected' : ''}
                      onClick={() => setSelectedPositionCostIds(current => current.includes(entry.instanceId)
                        ? current.filter(id => id !== entry.instanceId)
                        : current.length < positionCost.count ? [...current, entry.instanceId] : current)}>
                      <CardFace card={entry.card} selected={selectedPositionCostIds.includes(entry.instanceId)} />
                      <span>{entry.card.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activePhase === 'cost' && (
              <div className="optional-cost-col">
                <span className="optional-cost-col-label">代價</span>
                <strong>
                  {handCostDestination === 'deck-bottom'
                    ? `選擇 ${discardHandCost} 張合法餅乾手牌，公開並放入牌庫底`
                    : `選擇 ${discardHandCost} 張手牌棄置`}
                </strong>
                <div className="modal-card-options">
                  {discardHandCandidates.map((entry) => (
                    <button
                      type="button"
                      key={entry.instanceId}
                      className={
                        selectedDiscardIds.includes(entry.instanceId)
                          ? 'is-selected'
                          : ''
                      }
                      onClick={() => toggleDiscard(entry.instanceId)}
                    >
                      <CardFace card={entry.card} selected={selectedDiscardIds.includes(entry.instanceId)} />
                      <span>{entry.card.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activePhase === 'support-cost' && (
              <div className="optional-cost-col">
                <span className="optional-cost-col-label">支援代價</span>
                <strong>
                  將 {supportToHandCost} 張支援區卡返回手牌（已選{' '}
                  {selectedSupportToHandIds.length}）
                </strong>
                <div className="modal-card-options">
                  {supportToHandCandidates.map((entry) => (
                    <button
                      type="button"
                      key={entry.instanceId}
                      className={
                        selectedSupportToHandIds.includes(entry.instanceId)
                          ? 'is-selected'
                          : ''
                      }
                      onClick={() => toggleSupportToHand(entry.instanceId)}
                    >
                      <CardFace
                        card={entry.card}
                        selected={selectedSupportToHandIds.includes(entry.instanceId)}
                      />
                      <span>{entry.card.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activePhase === 'support-trash-cost' && (
              <div className="optional-cost-col">
                <span className="optional-cost-col-label">支援棄牌</span>
                <strong>
                  將 {supportToTrashCost} 張支援區卡送入棄牌區（已選{' '}
                  {selectedSupportToTrashIds.length}）
                </strong>
                <div className="modal-card-options">
                  {supportToTrashCandidates
                    .filter((entry) => !selectedPaymentIds.includes(entry.instanceId))
                    .map((entry) => (
                      <button
                        type="button"
                        key={entry.instanceId}
                        className={
                          selectedSupportToTrashIds.includes(entry.instanceId)
                            ? 'is-selected'
                            : ''
                        }
                        onClick={() => toggleSupportToTrash(entry.instanceId)}
                      >
                        <CardFace
                          card={entry.card}
                          selected={selectedSupportToTrashIds.includes(entry.instanceId)}
                        />
                        <span>{entry.card.name}</span>
                      </button>
                    ))}
                </div>
              </div>
            )}

            {activePhase === 'hp-cost' && (
              <div className="optional-cost-col">
                <span className="optional-cost-col-label">HP 代價</span>
                <strong>
                  選擇 {hpToTrashCost} 張餅乾支付 HP 代價（已選{' '}
                  {selectedHpToTrashIds.length}）
                </strong>
                <div className="modal-card-options">
                  {hpToTrashCandidates.map((entry) => (
                    <button
                      type="button"
                      key={entry.instanceId}
                      className={
                        selectedHpToTrashIds.includes(entry.instanceId)
                          ? 'is-selected'
                          : ''
                      }
                      onClick={() => toggleHpToTrash(entry.instanceId)}
                    >
                      <CardFace
                        card={entry.card}
                        selected={selectedHpToTrashIds.includes(entry.instanceId)}
                      />
                      <span>{entry.card.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activePhase === 'hp-hand-cost' && (
              <div className="optional-cost-col">
                <span className="optional-cost-col-label">HP 回手代價</span>
                <strong>
                  將 {hpToHandCost} 張餅乾的 HP 卡返回手牌（已選{' '}
                  {selectedHpToHandIds.length}）
                </strong>
                <div className="modal-card-options">
                  {hpToHandCandidates.map((entry) => (
                    <button
                      type="button"
                      key={entry.instanceId}
                      className={
                        selectedHpToHandIds.includes(entry.instanceId)
                          ? 'is-selected'
                          : ''
                      }
                      onClick={() => toggleHpToHand(entry.instanceId)}
                    >
                      <CardFace
                        card={entry.card}
                        selected={selectedHpToHandIds.includes(entry.instanceId)}
                      />
                      <span>{entry.card.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activePhase === 'trash-cost' && (
              <div className="optional-cost-col">
                <span className="optional-cost-col-label">棄牌區代價</span>
                <strong>
                  選擇 {trashToDeckCost} 張棄牌區卡牌{trashToDeckDestination === 'bottom' ? '依選取順序放到牌庫底' : '洗回牌庫'}（已選{' '}
                  {selectedTrashToDeckIds.length}）
                </strong>
                <div className="modal-card-options">
                  {trashToDeckCandidates.map((entry) => (
                    <button
                      type="button"
                      key={entry.instanceId}
                      className={
                        selectedTrashToDeckIds.includes(entry.instanceId)
                          ? 'is-selected'
                          : ''
                      }
                      onClick={() => toggleTrashToDeck(entry.instanceId)}
                    >
                      <CardFace
                        card={entry.card}
                        selected={selectedTrashToDeckIds.includes(entry.instanceId)}
                      />
                      <span>{entry.card.name}</span>
                      {trashToDeckDestination === 'bottom' && selectedTrashToDeckIds.includes(entry.instanceId) && (
                        <span>牌庫底順序 {selectedTrashToDeckIds.indexOf(entry.instanceId) + 1}</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activePhase === 'target' && (
              <div className="optional-cost-col">
                <span className="optional-cost-col-label">{extraDeckEntry ? '戰鬥區代價' : '目標'}</span>
                <strong>
                  {targetInstruction
                    ? `${targetInstruction}（已選 ${selectedTargetIds.length}）`
                    : targetMin === 0
                    ? `最多選擇 ${targetMax} 個${targetLabel}作為目標（已選 ${selectedTargetIds.length}）`
                    : `選擇 ${targetMax} 個${targetLabel}作為目標（已選 ${selectedTargetIds.length}）`}
                </strong>
                <div className="modal-card-options">
                  {visibleTargetCandidates.map((entry) => (
                    <button
                      type="button"
                      key={entry.instanceId}
                      className={
                        selectedTargetIds.includes(entry.instanceId)
                          ? 'is-selected'
                          : ''
                      }
                      onClick={() => toggleTarget(entry.instanceId)}
                    >
                      <CardFace card={entry.card} selected={selectedTargetIds.includes(entry.instanceId)} />
                      <span>{entry.card.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="modal-actions modal-actions-sticky modal-actions-decision">
              <button type="button" onClick={goBack}>
                {hasPreviousPhase ? '上一步' : '返回'}
              </button>
              <button
                type="button"
                disabled={!activePhaseReady}
                onClick={handlePrimaryAction}
              >
                {hasNextPhase ? '下一步' : '確認'}
              </button>
            </div>
          </>
        )}
    </>
  )

  if (embedded) {
    return (
      <div className="optional-cost-attack-inline">
        {optionalCostAttackContent}
      </div>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal optional-cost-attack-modal"
        role="alertdialog"
      >
        {optionalCostAttackContent}
      </section>
    </div>
  )
}

