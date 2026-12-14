import { X } from 'lucide-react'
import type { GameCard } from '../../game/core'
import { CardFace } from '../cards/CardVisuals'
import './GameModals.css'

export interface CardPileModalProps {
  title: string
  cards: GameCard[]
  onInspect: (card: GameCard) => void
  onClose: () => void
}

export function CardPileModal({
  title,
  cards,
  onInspect,
  onClose,
}: CardPileModalProps) {
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="card-pile-modal"
        role="dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          className="close-modal"
          type="button"
          title="關閉"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
        <span>公開區域</span>
        <h2>{title}</h2>
        <p>共 {cards.length} 張，最右側為目前最上方的卡牌。</p>
        <div className="card-pile-grid">
          {cards.map((card) => (
            <button
              type="button"
              key={card.instanceId}
              onClick={() => onInspect(card)}
            >
              <CardFace card={card} />
              <span>{card.name}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
