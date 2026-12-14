import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react'
import type { BuiltInDeckChoice, DeckChoice, GameCard } from '../../game/core'
import type { CustomDeck } from '../../game/custom-deck'
import { loadCustomDecks } from '../../game/custom-deck'
import { CardFace } from '../cards/CardVisuals'
import { deckChoiceLabel } from '../gameUiLabels'
import './GameModals.css'

const DeckEditorModal = lazy(async () => {
  const module = await import('./DeckEditorModal')
  return { default: module.DeckEditorModal }
})

export type OpeningSetupStep =
  | 'deck-selection'
  | 'rps'
  | 'choose-order'
  | 'mulligan'
  | 'starting-cookie'

export interface OpeningSetupModalProps {
  rpsResult?: { player: string; opponent: string; winner: 'player' | 'opponent' | 'draw'; round: number } | null
  step: OpeningSetupStep
  message: string
  hand: GameCard[]
  deckConfig: { player: DeckChoice; ai: BuiltInDeckChoice }
  onSelectDeck: (deck: DeckChoice, customDeck?: CustomDeck) => void
  onRps: (choice: 'rock' | 'paper' | 'scissors') => void
  onChooseFirstPlayer: (playerFirst: boolean) => void
  onMulligan: (replaceAll: boolean) => void
  onSelectStartingCookie: (instanceId: string) => void
}

export function OpeningSetupModal({
  rpsResult,
  step,
  message,
  hand,
  deckConfig,
  onSelectDeck,
  onRps,
  onChooseFirstPlayer,
  onMulligan,
  onSelectStartingCookie,
}: OpeningSetupModalProps) {
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [step])
  const stepIndex = ['rps', 'choose-order', 'mulligan', 'starting-cookie'].indexOf(step)
  const [showDeckEditor, setShowDeckEditor] = useState(false)
  const [savedCustomDeck, setSavedCustomDeck] = useState<CustomDeck | null>(
    null,
  )

  const title =
    step === 'deck-selection'
      ? '選擇牌組'
      : step === 'rps'
        ? '猜拳決定選擇權'
        : step === 'choose-order'
          ? '選擇先攻或後攻'
          : step === 'mulligan'
            ? '第一次調度'
            : '放置起始餅乾'

  const handleDeckEditorSave = useCallback(
    (deck: CustomDeck) => {
      setSavedCustomDeck(deck)
      setShowDeckEditor(false)
      onSelectDeck('custom', deck)
    },
    [onSelectDeck],
  )

  const savedDecks = loadCustomDecks()

  if (showDeckEditor) {
    return (
      <Suspense
        fallback={
          <div className="modal-backdrop" role="presentation">
            <div className="modal-loading-fallback" role="status">
              載入畫面中…
            </div>
          </div>
        }
      >
        <DeckEditorModal
          initialDeck={savedCustomDeck ?? undefined}
          onSave={handleDeckEditorSave}
          onClose={() => setShowDeckEditor(false)}
        />
      </Suspense>
    )
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className={`opening-setup-modal opening-step-${step}`} role="dialog" aria-modal="true" aria-labelledby={headingId}>
        <header className="setup-heading">
          <span className="setup-eyebrow">開局準備 {stepIndex >= 0 && <b>0{stepIndex + 1} / 04</b>}</span>
          <h2 id={headingId} ref={heading} tabIndex={-1}>{title}</h2>
        </header>
        {stepIndex >= 0 && <ol className="setup-progress" aria-label="開局步驟">
          {['猜拳', '先後攻', '調度', '起始餅乾'].map((label, index) => <li key={label} className={index < stepIndex ? 'is-complete' : ''} aria-current={index === stepIndex ? 'step' : undefined}><span>{index < stepIndex ? '✓' : index + 1}</span>{label}</li>)}
        </ol>}
        {rpsResult && (step === 'rps' || step === 'choose-order') && <div className="match-rps-reveal" key={rpsResult.round} role="status">
          <span className={rpsResult.winner === 'player' ? 'is-winner' : ''}>你：{{ rock: '✊ 石頭', paper: '✋ 布', scissors: '✌ 剪刀' }[rpsResult.player]}</span>
          <strong>{rpsResult.winner === 'draw' ? '平手' : rpsResult.winner === 'player' ? '你獲勝' : 'AI 獲勝'}</strong>
          <span className={rpsResult.winner === 'opponent' ? 'is-winner' : ''}>AI：{{ rock: '✊ 石頭', paper: '✋ 布', scissors: '✌ 剪刀' }[rpsResult.opponent]}</span>
        </div>}
        <p className="setup-instruction">{step === 'rps' ? (rpsResult?.winner === 'draw' ? '平手，再選一次。勝方可決定先後攻。' : '選擇你的手勢，勝方可決定先攻或後攻。') : message}</p>
        {step === 'deck-selection' && (
          <>
            <div className="setup-deck-grid">
              {(['bs12-blue-arena', 'bs12-green-arena', 'bs12-yellow-arena', 'bs12-red-arena', 'bs12-purple-arena', 'bs12-black-arena', 'red', 'yellow', 'green', 'blue', 'purple'] as const).map((deck) => (
                <button
                  type="button"
                  key={deck}
                  onClick={() => onSelectDeck(deck)}
                >
                  <strong>{deckChoiceLabel[deck]}起始牌組</strong>
                  <span>選擇此牌組</span>
                </button>
              ))}
              <button
                type="button"
                className="setup-deck-custom-btn"
                onClick={() => setShowDeckEditor(true)}
              >
                <strong>{deckChoiceLabel.custom}牌組</strong>
                <span>建立或編輯牌組</span>
              </button>
            </div>
            {savedDecks.length > 0 && (
              <div className="setup-saved-custom-decks">
                <span>已儲存的自訂牌組</span>
                <div className="setup-saved-deck-list">
                  {savedDecks.map((deck) => (
                    <button
                      type="button"
                      key={deck.id}
                      className="setup-saved-deck-btn"
                      onClick={() => onSelectDeck('custom', deck)}
                    >
                      <strong>{deck.name}</strong>
                      <span>
                        {deck.entries.reduce((s, e) => s + e.count, 0)} 張
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {step === 'rps' && (
          <>
            <div className="setup-choice-grid setup-gestures">
              {([['rock', '✊', '石頭'], ['paper', '✋', '布'], ['scissors', '✌', '剪刀']] as const).map(([choice, icon, label]) => <button type="button" key={choice} aria-label={label} onClick={() => onRps(choice)}><span className="setup-gesture-icon" aria-hidden="true">{icon}</span><strong>{label}</strong></button>)}
            </div>
            <details className="setup-deck-summary"><summary>對戰牌組 · {deckChoiceLabel[deckConfig.player]} vs {deckChoiceLabel[deckConfig.ai]}</summary><p>{message}</p></details>
          </>
        )}
        {step === 'choose-order' && (
          <div className="setup-choice-grid setup-order-options">
            <button type="button" aria-label="選擇先攻" onClick={() => onChooseFirstPlayer(true)}>
              <span className="setup-order-number" aria-hidden="true">01</span><strong>選擇先攻</strong><small>由你開始第一回合</small>
            </button>
            <button type="button" aria-label="選擇後攻" onClick={() => onChooseFirstPlayer(false)}>
              <span className="setup-order-number" aria-hidden="true">02</span><strong>選擇後攻</strong><small>由對手開始第一回合</small>
            </button>
          </div>
        )}
        {(step === 'mulligan' || step === 'starting-cookie') && (
          <>
          <div className="setup-hand-heading"><strong>你的起始手牌</strong><span>{hand.length} 張{step === 'mulligan' ? ' · 不需逐張選取' : ' · 選擇一張餅乾'}</span></div>
          <div className="modal-card-options setup-hand">
            {hand.map((card, index) => {
              const canSelect =
                step === 'starting-cookie' && card.type === 'cookie'
              if (step === 'mulligan') return <div className="setup-hand-card" key={card.instanceId}><CardFace card={card} /><span>{card.name}</span></div>
              return (
                <button
                  type="button"
                  key={card.instanceId}
                  className="setup-hand-card"
                  style={{ animationDelay: `${index * 60}ms` }}
                  disabled={step === 'starting-cookie' && !canSelect}
                  onClick={
                    canSelect
                      ? () => onSelectStartingCookie(card.instanceId)
                      : undefined
                  }
                >
                  <CardFace card={card} />
                  <span>{card.name}</span>
                </button>
              )
            })}
          </div>
          </>
        )}
        {step === 'mulligan' && (
          <div className="setup-mulligan-footer">
          <p>保留目前手牌，或全部換成新的手牌。</p>
          <div className="modal-actions">
            <button type="button" onClick={() => onMulligan(false)}>
              保留手牌
            </button>
            <button type="button" onClick={() => onMulligan(true)}>
              全部調度
            </button>
          </div>
          </div>
        )}
      </section>
    </div>
  )
}
