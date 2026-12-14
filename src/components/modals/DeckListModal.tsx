import { X } from 'lucide-react'
import type { DeckChoice } from '../../game/core'
import { OFFICIAL_DECK_RECIPES } from '../../game/core'
import type { CustomDeck } from '../../game/custom-deck'
import { getCardPoolEntry } from '../../game/card-pool'
import { deckChoiceLabel } from '../gameUiLabels'
import './GameModals.css'

export interface DeckListModalProps {
  deckListOwner: 'player' | 'ai'
  viewedDeck: DeckChoice
  customDeck?: CustomDeck | null
  onSetDeckListOwner: (owner: 'player' | 'ai') => void
  onClose: () => void
}

export function DeckListModal({
  deckListOwner,
  viewedDeck,
  customDeck,
  onSetDeckListOwner,
  onClose,
}: DeckListModalProps) {
  const showCustomDeck = viewedDeck === 'custom' && customDeck
  const officialRecipe = viewedDeck === 'custom' ? null : OFFICIAL_DECK_RECIPES[viewedDeck]

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="deck-list-modal" role="dialog">
        <button
          className="close-modal"
          type="button"
          title="關閉"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
        <div className="deck-reference-image">
          {showCustomDeck ? (
            <div className="deck-reference-placeholder">
              自訂牌組使用卡池資料，請參考右側卡牌清單。
            </div>
          ) : viewedDeck === 'red' ? (
            <img
              src="/reference/starter-deck-red.webp"
              alt="官方紅色起始牌組套餐組合表"
            />
          ) : (
            <div className="deck-reference-placeholder">
              此牌組目前沒有本機官方組合圖，請參考下方卡牌清單。
            </div>
          )}
        </div>
        <div className="deck-list-content">
          <span>官方範例牌組</span>
          <div className="deck-inspect-toggle">
            <button
              type="button"
              className={deckListOwner === 'player' ? 'active' : ''}
              data-testid="view-player-deck"
              onClick={() => onSetDeckListOwner('player')}
            >
              查看玩家牌組
            </button>
            <button
              type="button"
              className={deckListOwner === 'ai' ? 'active' : ''}
              data-testid="view-ai-deck"
              onClick={() => onSetDeckListOwner('ai')}
            >
              查看 AI 牌組
            </button>
          </div>
          <h2>
            {showCustomDeck
              ? customDeck.name
              : `${deckChoiceLabel[viewedDeck]}起始牌組`}
          </h2>
          {showCustomDeck ? (
            <>
              <p>
                共 {customDeck.entries.length} 種卡、
                {customDeck.entries.reduce((sum, e) => sum + e.count, 0)} 張。
              </p>
              <div className="deck-list-table">
                {customDeck.entries.map((entry) => {
                  const poolEntry = getCardPoolEntry(entry.cardNumber)
                  return (
                    <div key={entry.cardNumber}>
                      <code>{entry.cardNumber}</code>
                      <span>{poolEntry?.name ?? entry.cardNumber}</span>
                      <strong>{entry.count}</strong>
                    </div>
                  )
                })}
              </div>
            </>
          ) : officialRecipe ? (
            <>
              <p>
                共 {officialRecipe.length} 種卡、
                {officialRecipe.reduce((sum, e) => sum + e.count, 0)} 張。
              </p>
              <div className="deck-list-table">
                {officialRecipe.map((entry) => (
                  <div key={entry.cardNumber}>
                    <code>{entry.cardNumber}</code>
                    <span>{entry.name}</span>
                    <strong>{entry.count}</strong>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p>目前沒有可顯示的牌組清單。</p>
          )}
        </div>
      </section>
    </div>
  )
}
