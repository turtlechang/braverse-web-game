import { useState } from 'react'
import { ChevronDown, ChevronUp, Maximize2, Minimize2 } from 'lucide-react'
import type {
  CardKeyword,
  EnergyColor,
  ExtraDeckCard,
  GameCard,
  InspectDeckRestDestination,
  PendingEffectOrderItem,
} from '../../game/core'
import { CardEffectText, CardFace } from '../cards/CardVisuals'
import { GuidedPhaseSteps } from '../effects/GuidedPhaseSteps'
import './PendingDecisionModals.css'

const effectOrderLabels: Record<PendingEffectOrderItem['kind'], string> = {
  'faint-effect': '昏厥效果',
  'after-damage-effect': '受傷後效果',
  'draw-up-to': '抽牌效果',
  'inspect-deck': '檢視牌庫',
  'reveal-top-deck': '展示牌庫頂',
  'stage-trigger': '場景效果',
}

export interface EffectOrderModalProps {
  items: PendingEffectOrderItem[]
  onConfirm: (orderedIds: string[]) => void
  /** 規則層 descriptor 的步驟標籤；未提供時沿用既有文案。 */
  stepLabel?: string
}

export function EffectOrderModal({
  items,
  onConfirm,
  stepLabel = '選擇效果處理順序',
}: EffectOrderModalProps) {
  const chooseFirst = (firstId: string) => {
    onConfirm([
      firstId,
      ...items
        .filter((item) => item.id !== firstId)
        .map((item) => item.id),
    ])
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal effect-order-modal"
        role="alertdialog"
      >
        <span>同時觸發</span>
        <h2>{stepLabel}</h2>
        <p className="faint-effect-text">
          這些效果屬於同一位玩家，請選擇要先處理的效果。
        </p>
        <div className="modal-card-options">
          {items.map((item) => (
            <button
              type="button"
              key={item.id}
              onClick={() => chooseFirst(item.id)}
            >
              <strong>{item.sourceCardName}</strong>
              <span>{effectOrderLabels[item.kind]}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

export interface ExtraDeckAttackModalProps {
  sourceCardName: string
  cardName: string
  candidates: ExtraDeckCard[]
  optional: boolean
  resolution?: 'attack' | 'skill' | 'play'
  onSelect: (instanceId: string) => void
  onSkip?: () => void
}

/**
 * BS9-079 的 Extra Deck 攻擊效果選擇。
 *
 * 候選卡由規則層保存的 instanceId snapshot 提供；這個元件只呈現候選並
 * 回傳玩家點選的精確實體，不會自行挑第一張或重算同名卡。這也讓線上投影
 * 可以只把擁有者的候選交給擁有者，對手則不會得到額外牌組內容。
 */
export function ExtraDeckAttackModal({
  sourceCardName,
  cardName,
  candidates,
  optional,
  resolution = 'attack',
  onSelect,
  onSkip,
}: ExtraDeckAttackModalProps) {
  const isSkillResolution = resolution === 'skill'
  const isPlayResolution = resolution === 'play'
  const resolutionLabel = isPlayResolution
    ? '登場'
    : isSkillResolution
      ? '技能'
      : '攻擊'
  const selectionText = isPlayResolution
    ? '直接將其放置到戰鬥區。'
    : isSkillResolution
      ? '發動其指定技能效果。'
      : '發動其攻擊效果。'
  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal extra-deck-attack-modal"
        role="alertdialog"
        aria-labelledby="extra-deck-attack-modal-title"
      >
        <span>額外牌組{resolutionLabel}效果</span>
        <h2 id="extra-deck-attack-modal-title">
          {sourceCardName}：選擇「{cardName}」
        </h2>
        <p className="faint-effect-text">
          從你的額外牌組選擇最多 1 張同名卡，{selectionText}
          {optional ? '你也可以略過。' : '這是必要選擇。'}
        </p>
        {candidates.length > 0 ? (
          <div
            className="modal-card-options extra-deck-attack-options"
            aria-label="可選額外牌組卡"
          >
            {candidates.map((card) => (
              <button
                type="button"
                key={card.instanceId}
                className="extra-deck-attack-option"
                data-testid={`extra-deck-attack-candidate-${card.instanceId}`}
                aria-label={`選擇 ${card.name}（${card.instanceId}）`}
                onClick={() => onSelect(card.instanceId)}
              >
                <CardFace card={card} />
                <strong>{card.name}</strong>
                <small>實體 ID：{card.instanceId}</small>
                {(isSkillResolution || isPlayResolution
                  ? card.effectText
                  : card.attackText) && (
                  <span className="extra-deck-attack-text">
                    <CardEffectText
                      text={
                        isSkillResolution || isPlayResolution
                          ? card.effectText!
                          : card.attackText!
                      }
                    />
                  </span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <p className="extra-deck-attack-empty">
            目前沒有可用的「{cardName}」額外牌組卡。
            {optional ? '可以略過並繼續。' : '請等待遊戲狀態更新。'}
          </p>
        )}
        <div className="modal-actions extra-deck-attack-actions">
          {optional && (
            <button
              type="button"
              data-testid="extra-deck-attack-skip"
              onClick={onSkip}
            >
              略過
            </button>
          )}
        </div>
      </section>
    </div>
  )
}

export interface DrawUpToSelectorProps {
  max: number
  deckSize: number
  onConfirm: (drawCount: number) => void
}

export function DrawUpToSelector({
  max,
  deckSize,
  onConfirm,
}: DrawUpToSelectorProps) {
  const [drawCount, setDrawCount] = useState(0)
  return <DrawUpToOptions max={max} deckSize={deckSize} onConfirm={onConfirm} drawCount={drawCount} onSelect={setDrawCount} />
}

function DrawUpToOptions({
  max,
  deckSize,
  onConfirm,
  drawCount,
  onSelect,
}: DrawUpToSelectorProps & { drawCount: number; onSelect: (count: number) => void }) {
  const effectiveMax = max

  return (
    <div className="draw-up-to-selector">
      <div className="draw-up-to-options">
        {Array.from({ length: effectiveMax + 1 }, (_, i) => (
          <button
            key={i}
            type="button"
            className={`draw-up-to-option ${drawCount === i ? 'is-selected' : ''}`}
            onClick={() => onSelect(i)}
          >
            <span className="draw-up-to-option-label">
              {i === 0 ? '不抽' : `抽 ${i} 張`}
            </span>
            {i > 0 && (
              <span className="draw-up-to-option-hint">
                {i > deckSize ? '牌庫不足時繼續 Refresh' : '從牌庫頂抽取'}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="modal-actions draw-up-to-actions">
        <button
          type="button"
          onClick={() => onConfirm(drawCount)}
        >
          {drawCount === 0 ? '略過抽牌' : `抽取 ${drawCount} 張牌`}
        </button>
      </div>
    </div>
  )
}

export interface DrawUpToResponseModalProps {
  sourceCardName: string
  sourceCard?: GameCard
  effectText?: string
  /** 例如 P-059：明確指出觸發抽牌的技能與條件。 */
  reasonText?: string
  max: number
  deckSize: number
  onConfirm: (drawCount: number) => void
  /**
   * 這次抽牌之後還會接一個棄牌步驟（BS3-070／BS3-088 的
   * draw-up-to-then-discard）。顯示「步驟 1/2」讓玩家知道等下彈出的棄牌
   * 提示是同一個效果的下一步，不是另一張卡的新效果。
   */
  followedByDiscard?: boolean
}

export function DrawUpToResponseModal({
  sourceCardName,
  sourceCard,
  effectText,
  reasonText,
  max,
  deckSize,
  onConfirm,
  followedByDiscard = false,
}: DrawUpToResponseModalProps) {
  const [minimized, setMinimized] = useState(false)
  const [drawCount, setDrawCount] = useState(0)
  const effectiveMax = max

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>{sourceCardName}</strong>
          <small>最多抽 {effectiveMax} 張牌</small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal draw-up-to-modal"
        role="alertdialog"
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小抽牌效果提示"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        {followedByDiscard && (
          <GuidedPhaseSteps
            phases={[
              { id: 'draw', label: '抽牌', complete: false },
              { id: 'discard', label: '棄牌', complete: false },
            ]}
            activePhase="draw"
          />
        )}
        <span>抽牌效果</span>
        <h2>{sourceCardName}</h2>
        <div className="draw-up-to-source-card">
          {sourceCard && <CardFace card={sourceCard} />}
          <div className="draw-up-to-source-info">
            <span className="draw-up-to-source-label">效果來源</span>
            {effectText && (
              <p className="faint-effect-text draw-up-to-effect">
                <CardEffectText text={effectText} />
              </p>
            )}
            {reasonText && (
              <p className="faint-effect-text draw-up-to-reason">
                {reasonText}
              </p>
            )}
          </div>
        </div>
        <p className="faint-target-hint">
          可以從牌庫抽取最多 {max} 張牌。選擇要抽取的牌數。
        </p>
        <DrawUpToOptions
          max={max}
          deckSize={deckSize}
          onConfirm={onConfirm}
          drawCount={drawCount}
          onSelect={setDrawCount}
        />
      </section>
    </div>
  )
}

export interface HandDiscardResponseModalProps {
  sourceCardName: string
  sourceCard?: GameCard
  effectText?: string
  hand: GameCard[]
  requiredCount: number
  atLeast?: boolean
  /** BS8-076：可不棄；若要棄則必須恰好支付指定張數。 */
  optional?: boolean
  selectedIds: string[]
  onToggleCard: (instanceId: string) => void
  /** BS9-085：將選定手牌分流到牌庫頂或牌庫底。 */
  destination?: 'trash' | 'deck-top' | 'deck-bottom' | 'deck-top-or-bottom'
  placementByCardId?: Record<string, 'top' | 'bottom'>
  onSetPlacement?: (instanceId: string, placement: 'top' | 'bottom') => void
  onConfirm: () => void
  onCancelItem?: () => void
  /**
   * 這個棄牌決策是同一張卡的抽牌步驟之後接著出現的（BS3-070／BS3-088 的
   * draw-up-to-then-discard）。顯示「步驟 2/2」讓玩家知道這不是另一張卡
   * 觸發的新效果，而是剛剛那個效果的下一步。
   */
  continuesFromDraw?: boolean
}

export function HandDiscardResponseModal({
  sourceCardName,
  sourceCard,
  effectText,
  hand,
  requiredCount,
  atLeast = false,
  optional = false,
  selectedIds,
  onToggleCard,
  destination,
  placementByCardId = {},
  onSetPlacement,
  onConfirm,
  onCancelItem,
  continuesFromDraw = false,
}: HandDiscardResponseModalProps) {
  const [minimized, setMinimized] = useState(false)
  const canConfirm = optional
    ? selectedIds.length === 0 || selectedIds.length === requiredCount
    : atLeast
    ? selectedIds.length >= requiredCount
    : selectedIds.length === requiredCount
  const placementRequired = destination === 'deck-top-or-bottom'
  const deckDestination = destination === 'deck-top'
    ? '牌庫頂'
    : destination === 'deck-bottom'
      ? '牌庫底'
      : null
  const actionVerb = destination && destination !== 'trash' ? '放置' : '棄置'
  const placementComplete = !placementRequired || selectedIds.every(
    (id) => placementByCardId[id] === 'top' || placementByCardId[id] === 'bottom',
  )
  const canSubmit = canConfirm && placementComplete

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>{sourceCardName}</strong>
          <small>
            已選擇 {selectedIds.length}{atLeast ? `（至少 ${requiredCount}）` : `/${requiredCount}`} 張手牌
          </small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal hand-discard-modal"
        role="alertdialog"
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title={`縮小${actionVerb}手牌提示`}
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        {continuesFromDraw && (
          <GuidedPhaseSteps
            phases={[
              { id: 'draw', label: '抽牌', complete: true },
            { id: 'discard', label: actionVerb === '棄置' ? '棄牌' : '放置', complete: false },
            ]}
            activePhase="discard"
          />
        )}
        <span>{actionVerb}手牌</span>
        <h2>{sourceCardName} 要求你{actionVerb}手牌{deckDestination ? `到${deckDestination}` : ''}</h2>
        <div className="draw-up-to-source-card hand-discard-source-card">
          {sourceCard && <CardFace card={sourceCard} />}
          <div className="draw-up-to-source-info">
            <span className="draw-up-to-source-label">效果來源</span>
            {effectText && (
              <p className="faint-effect-text draw-up-to-effect">
                <CardEffectText text={effectText} />
              </p>
            )}
          </div>
        </div>
        <p className="faint-target-hint">
          {optional
            ? `可以選擇不${actionVerb}；若要讓目標餅乾成為活躍，必須恰好${actionVerb} ${requiredCount} 張手牌。`
            : atLeast
            ? `至少選擇 ${requiredCount} 張手牌${actionVerb}${deckDestination ? `到${deckDestination}` : ''}。`
            : `必須選擇 ${requiredCount} 張手牌${actionVerb}${deckDestination ? `到${deckDestination}` : ''}。`}
          {placementRequired && ' 選定後請逐張指定放到牌庫頂或牌庫底。'}
        </p>
        <div className="modal-card-options hand-discard-options">
          {hand.map((card) => (
            <div
              className="hand-discard-card-option"
              key={card.instanceId}
            >
              <button
                type="button"
                className={
                  selectedIds.includes(card.instanceId) ? 'is-selected' : ''
                }
                onClick={() => onToggleCard(card.instanceId)}
              >
                <CardFace
                  card={card}
                  selected={selectedIds.includes(card.instanceId)}
                />
                <span>{card.name}</span>
              </button>
              {placementRequired && selectedIds.includes(card.instanceId) && (
                <div className="hand-discard-placement" aria-label={`${card.name} 放置位置`}>
                  {(['top', 'bottom'] as const).map((placement) => (
                    <button
                      type="button"
                      key={placement}
                      className={placementByCardId[card.instanceId] === placement ? 'is-selected' : ''}
                      onClick={() => onSetPlacement?.(card.instanceId, placement)}
                    >
                      {placement === 'top' ? '牌庫頂' : '牌庫底'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="modal-actions hand-discard-actions">
          {onCancelItem && <button type="button" onClick={onCancelItem}>取消使用道具</button>}
          <button type="button" disabled={!canSubmit} onClick={onConfirm}>
            確認{actionVerb} ({selectedIds.length})
          </button>
        </div>
      </section>
    </div>
  )
}

export interface OpponentRestSupportResponseModalProps {
  sourceCardName: string
  sourceCard?: GameCard
  effectText?: string
  support: GameCard[]
  requiredCount: number
  activeOnly: boolean
  selectedIds: string[]
  onToggleCard: (instanceId: string) => void
  onConfirm: () => void
}

/**
 * BS5-065 Petrification 的「Then, your opponent selects 1 active card from
 * their support area. Rest that card.」由對手（效果影響者）選擇要橫置的支援
 * 卡。與棄手牌提示共用互動模式，但選擇對象是支援區。
 */
export function OpponentRestSupportResponseModal({
  sourceCardName,
  sourceCard,
  effectText,
  support,
  requiredCount,
  activeOnly,
  selectedIds,
  onToggleCard,
  onConfirm,
}: OpponentRestSupportResponseModalProps) {
  const [minimized, setMinimized] = useState(false)
  const canConfirm = selectedIds.length === requiredCount

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>{sourceCardName}</strong>
          <small>
            已選擇 {selectedIds.length}/{requiredCount} 張支援卡
          </small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal hand-discard-modal"
        role="alertdialog"
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小選擇橫置支援卡提示"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        <span>橫置支援卡</span>
        <h2>{sourceCardName} 要求你橫置支援卡</h2>
        <div className="draw-up-to-source-card hand-discard-source-card">
          {sourceCard && <CardFace card={sourceCard} />}
          <div className="draw-up-to-source-info">
            <span className="draw-up-to-source-label">效果來源</span>
            {effectText && (
              <p className="faint-effect-text draw-up-to-effect">
                <CardEffectText text={effectText} />
              </p>
            )}
          </div>
        </div>
        <p className="faint-target-hint">
          必須選擇 {requiredCount} 張{activeOnly ? '啟動中' : ''}支援卡橫置。
        </p>
        <div className="modal-card-options hand-discard-options">
          {support.map((card) => (
            <button
              type="button"
              key={card.instanceId}
              className={
                selectedIds.includes(card.instanceId) ? 'is-selected' : ''
              }
              onClick={() => onToggleCard(card.instanceId)}
            >
              <CardFace
                card={card}
                selected={selectedIds.includes(card.instanceId)}
              />
              <span>{card.name}</span>
            </button>
          ))}
        </div>
        <div className="modal-actions hand-discard-actions">
          <button type="button" disabled={!canConfirm} onClick={onConfirm}>
            確認橫置 ({selectedIds.length})
          </button>
        </div>
      </section>
    </div>
  )
}

export interface PlaceHandHpModalProps {
  sourceCardName: string
  sourceCard?: GameCard
  effectText?: string
  targetCardName: string
  hand: GameCard[]
  selectedId?: string
  required?: boolean
  faceUp?: boolean
  hpPlacement?: 'top' | 'bottom'
  onToggleCard: (instanceId: string) => void
  onConfirm: () => void
  onSkip: () => void
}

/**
 * 兩階段選擇的第二階段（cycle-hp BS4-030 世外桃源 / hand-to-hp BS4-044
 * 千年寺）：第一階段選定餅乾，第二階段依效果選擇手牌、必選與公開方式。
 */
export function PlaceHandHpModal({
  sourceCardName,
  sourceCard,
  effectText,
  targetCardName,
  hand,
  selectedId,
  required = false,
  faceUp = false,
  hpPlacement = 'top',
  onToggleCard,
  onConfirm,
  onSkip,
}: PlaceHandHpModalProps) {
  const [minimized, setMinimized] = useState(false)

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>{sourceCardName}</strong>
          <small>等待放置 HP 手牌</small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal hand-discard-modal"
        role="alertdialog"
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小放置 HP 提示"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        <GuidedPhaseSteps
          phases={[
            { id: 'target', label: '選擇目標', complete: true },
            { id: 'place', label: '放回 HP', complete: false },
          ]}
          activePhase="place"
        />
        <span>放置 HP</span>
        <h2>{sourceCardName}：請選擇{required ? '恰好' : '最多'} 1 張手牌放置到「{targetCardName}」的 HP {hpPlacement === 'top' ? '最上方' : '最下方'}</h2>
        <div className="draw-up-to-source-card hand-discard-source-card">
          {sourceCard && <CardFace card={sourceCard} />}
          {effectText && (
            <div className="draw-up-to-source-info">
              <span className="draw-up-to-source-label">效果說明</span>
              <p className="faint-effect-text draw-up-to-effect">
                <CardEffectText text={effectText} />
              </p>
            </div>
          )}
        </div>
        <p className="faint-target-hint">{faceUp ? '放置的手牌面朝上，公開內容。' : '放置的手牌不會公開內容。'}</p>
        <div className="modal-card-options hand-discard-options">
          {hand.map((card) => (
            <button
              type="button"
              key={card.instanceId}
              className={selectedId === card.instanceId ? 'is-selected' : ''}
              onClick={() => onToggleCard(card.instanceId)}
            >
              <CardFace
                card={card}
                selected={selectedId === card.instanceId}
              />
              <span>{card.name}</span>
            </button>
          ))}
        </div>
        <div className="modal-actions hand-discard-actions">
          {!required && <button type="button" className="modal-button" onClick={onSkip}>
            略過放置
          </button>}
          <button
            type="button"
            className="modal-button primary"
            disabled={!selectedId || !hand.some(card => card.instanceId === selectedId)}
            onClick={onConfirm}
          >
            確認放置 ({selectedId ? 1 : 0})
          </button>
        </div>
      </section>
    </div>
  )
}

export interface ReorderHpModalProps {
  sourceCardName: string
  sourceCard?: GameCard
  effectText?: string
  targetCardName: string
  cards: GameCard[]
  onConfirm: (orderedCardIds: string[]) => void
}

/** BS6-034：玩家必須把完整 HP 堆疊以任意順序放回，不能只停在檢視畫面。 */
export function ReorderHpModal({
  sourceCardName,
  sourceCard,
  effectText,
  targetCardName,
  cards,
  onConfirm,
}: ReorderHpModalProps) {
  const [orderedCards, setOrderedCards] = useState(cards)

  const moveCard = (index: number, offset: -1 | 1) => {
    const destination = index + offset
    if (destination < 0 || destination >= orderedCards.length) return
    setOrderedCards((current) => {
      const next = [...current]
      ;[next[index], next[destination]] = [next[destination], next[index]]
      return next
    })
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="battle-response-modal hp-reorder-modal" role="alertdialog">
        <GuidedPhaseSteps
          phases={[
            { id: 'target', label: '選擇目標', complete: true },
            { id: 'reorder', label: '重排 HP', complete: false },
          ]}
          activePhase="reorder"
        />
        <span>重新排列 HP</span>
        <h2>{sourceCardName}</h2>
        <div className="draw-up-to-source-card hand-discard-source-card">
          {sourceCard && <CardFace card={sourceCard} />}
          <div className="draw-up-to-source-info">
            <strong>{targetCardName} 的 HP 卡</strong>
            {effectText && (
              <p className="faint-effect-text draw-up-to-effect">
                <CardEffectText text={effectText} />
              </p>
            )}
          </div>
        </div>
        <p className="faint-target-hint">
          依照想要的「最上方到最下方」順序調整後確認。所有 HP 卡都必須保留。
        </p>
        <ol className="hp-reorder-list" aria-label="HP 卡重排順序">
          {orderedCards.map((card, index) => (
            <li key={card.instanceId}>
              <span className="hp-reorder-position">{index + 1}</span>
              <CardFace card={card} />
              <span>{card.name}</span>
              <div className="hp-reorder-actions">
                <button
                  type="button"
                  aria-label={`將 ${card.name} 往上移`}
                  disabled={index === 0}
                  onClick={() => moveCard(index, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`將 ${card.name} 往下移`}
                  disabled={index === orderedCards.length - 1}
                  onClick={() => moveCard(index, 1)}
                >
                  ↓
                </button>
              </div>
            </li>
          ))}
        </ol>
        <div className="modal-actions">
          <button
            type="button"
            className="modal-button primary"
            onClick={() => onConfirm(orderedCards.map((card) => card.instanceId))}
          >
            確認 HP 順序
          </button>
        </div>
      </section>
    </div>
  )
}

export { OptionalCostAttackModal, type OptionalCostAttackModalProps } from './OptionalCostAttackModal'

export interface InspectDeckModalProps {
  sourceCardName: string
  revealedCards: GameCard[]
  pickCount: number
  restDestination?: InspectDeckRestDestination
  pickDestination?: 'hand' | 'battle' | 'support'
  pickSupportRested?: boolean
  filterColor?: EnergyColor
  filterType?: GameCard['type']
  filterKeyword?: CardKeyword
  filterHasSpecialPlay?: boolean
  optionalPick?: boolean
  revealPicked?: boolean
  onConfirm: (
    pickedCardIds: string[],
    restOrder: string[],
    selectedRestDestination?: 'top' | 'bottom',
  ) => void
}

const REST_DESTINATION_LABEL: Record<InspectDeckRestDestination, string> = {
  bottom: '牌庫底',
  top: '牌庫頂',
  trash: '棄牌區',
  'support-rested': '支援區（橫置）',
  'top-or-bottom': '牌庫頂或牌庫底',
}

export function InspectDeckModal({
  sourceCardName,
  revealedCards,
  pickCount,
  restDestination = 'bottom',
  pickDestination = 'hand',
  pickSupportRested = true,
  filterColor,
  filterType,
  filterKeyword,
  filterHasSpecialPlay,
  optionalPick,
  revealPicked,
  onConfirm,
}: InspectDeckModalProps) {
  const [minimized, setMinimized] = useState(false)
  const [pickedIds, setPickedIds] = useState<string[]>([])
  const [selectedRestDestination, setSelectedRestDestination] = useState<
    'top' | 'bottom' | null
  >(null)
  // restOrder 只保存「未被選走」的卡，順序就是玩家決定的放回順序。
  const [restOrder, setRestOrder] = useState<string[]>(
    () => revealedCards.map((card) => card.instanceId),
  )

  const canPick = pickCount > 0
  const isPickable = (card: GameCard) =>
    (filterColor == null || card.energyColor === filterColor) &&
    (filterType == null || card.type === filterType) &&
    (filterKeyword == null || card.keywords?.includes(filterKeyword)) &&
    (!filterHasSpecialPlay ||
      (card.type === 'cookie' && card.skill?.specialPlayCost !== undefined))
  const hasNoPickableCard = !revealedCards.some(isPickable)
  const restLabel = REST_DESTINATION_LABEL[restDestination]
  const showReorder =
    restDestination !== 'trash' &&
    restDestination !== 'support-rested' &&
    restOrder.length > 1

  const resetPick = () => {
    setPickedIds([])
    setRestOrder(revealedCards.map((card) => card.instanceId))
    setSelectedRestDestination(null)
  }

  const handlePick = (instanceId: string) => {
    setPickedIds((prev) => {
      if (prev.includes(instanceId)) {
        const next = prev.filter((id) => id !== instanceId)
        setRestOrder(
          revealedCards
            .map((card) => card.instanceId)
            .filter((id) => !next.includes(id)),
        )
        return next
      }
      if (prev.length >= pickCount) return prev
      const next = [...prev, instanceId]
      setRestOrder(
        revealedCards
          .map((card) => card.instanceId)
          .filter((id) => !next.includes(id)),
      )
      return next
    })
  }

  const swap = (index: number, otherIndex: number) => {
    if (otherIndex < 0 || otherIndex >= restOrder.length) return
    const next = [...restOrder]
    ;[next[index], next[otherIndex]] = [next[otherIndex], next[index]]
    setRestOrder(next)
  }

  const needsRestDestination = restDestination === 'top-or-bottom'
  const canConfirm =
    (!canPick || optionalPick || hasNoPickableCard || pickedIds.length > 0) &&
    (!needsRestDestination || selectedRestDestination !== null)

  const handleConfirm = () => {
    if (!canConfirm) return
    onConfirm(pickedIds, restOrder, selectedRestDestination ?? undefined)
  }

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock decision-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <span>
          <strong>{sourceCardName}</strong>
          <small>
            {pickedIds.length > 0
              ? `已選 ${pickedIds.length} 張，等待確認`
              : `查看 ${revealedCards.length} 張牌`}
          </small>
        </span>
        <Maximize2 aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="battle-response-modal inspect-deck-modal"
        role="alertdialog"
      >
        <button
          type="button"
          className="minimize-reveal"
          onClick={() => setMinimized(true)}
          title="縮小牌庫檢視提示"
        >
          <Minimize2 aria-hidden="true" />
          縮小
        </button>
        <span>牌庫檢視</span>
        <h2>{sourceCardName}</h2>
        <p>
          查看 {revealedCards.length} 張牌
          {canPick
            ? `，${optionalPick ? '最多選' : '選擇'} ${pickCount} 張${
                pickDestination === 'battle'
                  ? '登場'
                  : pickDestination === 'support'
                    ? `放入支援區（${pickSupportRested ? '橫置' : '活躍'}）`
                    : '加入手牌'
              }`
            : ''}
          ，其餘
          {restDestination === 'trash' || restDestination === 'support-rested'
            ? '放入'
            : '以指定順序放回'}
          {restLabel}。
        </p>
        {canPick && hasNoPickableCard && (
          <p className="inspect-deck-no-match">
            沒有符合條件的卡牌，將全部放入{restLabel}。
          </p>
        )}
        {canPick ? (
          <div className="inspect-deck-grid">
            {revealedCards.map((card) => (
              <button
                type="button"
                key={card.instanceId}
                className={pickedIds.includes(card.instanceId) ? 'is-selected' : ''}
                disabled={
                  !isPickable(card) ||
                  (!pickedIds.includes(card.instanceId) && pickedIds.length >= pickCount)
                }
                onClick={() => handlePick(card.instanceId)}
                aria-label={`選擇${card.name}`}
              >
                <CardFace card={card} />
                <span>{card.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="inspect-deck-grid" aria-label="已查看的牌庫卡牌">
            {revealedCards.map((card) => (
              <div className="inspect-deck-card" key={card.instanceId}>
                <CardFace card={card} />
                <span>{card.name}</span>
              </div>
            ))}
          </div>
        )}
        {revealPicked && pickDestination === 'hand' && (
          <p>所選卡將公開展示後加入手牌。</p>
        )}
        {needsRestDestination && (
          <div className="inspect-deck-placement" aria-label="牌庫放置位置">
            <strong>選擇檢視的牌要放回哪裡</strong>
            {(['top', 'bottom'] as const).map((placement) => (
              <button
                type="button"
                key={placement}
                className={selectedRestDestination === placement ? 'is-selected' : ''}
                aria-pressed={selectedRestDestination === placement}
                onClick={() => setSelectedRestDestination(placement)}
              >
                {placement === 'top' ? '放回牌庫頂' : '放回牌庫底'}
              </button>
            ))}
          </div>
        )}
        {showReorder && (
          <div className="inspect-deck-sort">
            <strong>排序剩餘牌（上到下 = {restLabel}方向由先到後）</strong>
            <div className="inspect-deck-sort-list">
              {restOrder.map((id, index) => {
                const card = revealedCards.find((c) => c.instanceId === id)
                return (
                  <div key={id} className="inspect-deck-sort-row">
                    <CardFace card={card ?? { id: '', instanceId: id, name: id, type: 'item' }} />
                    <div className="inspect-deck-sort-info">
                      <span>{card?.name ?? id}</span>
                      <div className="inspect-deck-sort-actions">
                        <button
                          type="button"
                          aria-label={`${card?.name ?? id} 上移`}
                          disabled={index === 0}
                          onClick={() => swap(index, index - 1)}
                        >
                          <ChevronUp aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${card?.name ?? id} 下移`}
                          disabled={index === restOrder.length - 1}
                          onClick={() => swap(index, index + 1)}
                        >
                          <ChevronDown aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
        <div className="modal-actions">
          {pickedIds.length > 0 && (
            <button
              type="button"
              onClick={resetPick}
            >
              返回
            </button>
          )}
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
          >
            {restDestination === 'trash' || restDestination === 'support-rested' ? '確認並結算' : '確認並放回'}
          </button>
        </div>
      </section>
    </div>
  )
}

export interface RevealTopDeckModalProps {
  sourceCardName: string
  revealedCard: GameCard
  matched: boolean
  deckPosition?: 'bottom'
  addMatchedToHand?: boolean
  playMatchedAfterSourceTrash?: boolean
  hasFollowupEffects?: boolean
  /**
   * 檢視者是不是這次翻牌的擁有者。翻牌是公開資訊，對手也看得到同一張卡，
   * 但只有擁有者能按確認——非擁有者若照樣顯示可按的按鈕，按下去只會靜靜地
   * 什麼都不發生。
   */
  canConfirm?: boolean
  onConfirm: () => void
}

export function RevealTopDeckModal({
  sourceCardName,
  revealedCard,
  matched,
  deckPosition,
  addMatchedToHand,
  playMatchedAfterSourceTrash,
  hasFollowupEffects = true,
  canConfirm = true,
  onConfirm,
}: RevealTopDeckModalProps) {
  const [minimized, setMinimized] = useState(false)

  if (minimized) {
    return (
      <button
        type="button"
        className="card-reveal-dock"
        onClick={() => setMinimized(false)}
      >
        <CardFace card={revealedCard} />
        <span>
          <strong>{revealedCard.name}</strong>
          <small>翻牌展示</small>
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
        <span>{sourceCardName} — {deckPosition === 'bottom' ? '展示牌庫底' : '翻開牌庫頂'}</span>
        <h2>{matched ? '條件匹配！' : '條件未匹配'}</h2>
        <CardFace card={revealedCard} className="reveal-card" />
        <strong>{revealedCard.name}</strong>
        <p>{deckPosition === 'bottom'
          ? matched ? `展示的卡牌符合條件，${playMatchedAfterSourceTrash
            ? '確認後可支付來源餅乾進棄牌區的代價，讓這張底牌登場；不支付則保留原狀。'
            : addMatchedToHand
            ? hasFollowupEffects ? '確認後加入手牌並執行後段效果。' : '確認後加入手牌。'
            : hasFollowupEffects ? '確認後執行後段效果。' : '確認後繼續。'}`
            : `展示的卡牌不符合條件，保持在牌庫底${hasFollowupEffects ? '，後段效果不執行。' : '。'}`
          : matched ? '翻到的卡牌符合條件，效果發動。' : '翻到的卡牌不符合條件，效果不發動。'}</p>
        <button
          type="button"
          className="reveal-confirm"
          onClick={canConfirm ? onConfirm : undefined}
          disabled={!canConfirm}
        >
          {canConfirm ? '確認並繼續' : '等待對手確認…'}
        </button>
      </section>
    </div>
  )
}
