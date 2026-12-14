import type { CookieInBattle, GameCard } from '../../game/core'
import { getCookieEffectiveLevel } from '../../game/core'
import { CardFace } from '../cards/CardVisuals'
import './GameModals.css'

export interface SpecialPlayModalProps {
  sourceCard: GameCard
  candidates: CookieInBattle[]
  requiredCandidateCount?: number
  selectedCandidateIds: string[]
  onToggleCandidate: (instanceId: string) => void
  onCancel: () => void
  onConfirm: () => void
}

export function SpecialPlayModal({
  sourceCard,
  candidates,
  requiredCandidateCount = sourceCard.skill?.specialPlayCost?.trashBattleCookie?.count ?? 1,
  selectedCandidateIds,
  onToggleCandidate,
  onCancel,
  onConfirm,
}: SpecialPlayModalProps) {
  return (
    <div className="modal-backdrop" role="presentation">
      <section className="battle-response-modal special-play-modal" role="dialog" aria-modal="true">
        <span className="modal-eyebrow">Special Play 特殊登場</span>
        <h2>{sourceCard.name}</h2>
        <p>選擇 {requiredCandidateCount} 張符合條件的戰鬥區餅乾放置到棄牌區，完成特殊登場。</p>
        <div className="special-play-source">
          <CardFace card={sourceCard} className="special-play-source-card" />
          <div>
            <strong>{sourceCard.id}</strong>
            <p>{sourceCard.skill?.text ?? sourceCard.effectText}</p>
          </div>
        </div>
        <div className="special-play-candidates" role="list" aria-label="特殊登場代價餅乾">
          {candidates.map((candidate) => {
            const id = candidate.card.instanceId
            const selected = selectedCandidateIds.includes(id)
            return (
              <button
                key={id}
                type="button"
                className={`special-play-candidate${selected ? ' is-selected' : ''}`}
                aria-pressed={selected}
                onClick={() => onToggleCandidate(id)}
              >
                <CardFace card={candidate.card} className="special-play-candidate-card" />
                <span>
                  <strong>{candidate.card.name}</strong>
                  <small>LV.{getCookieEffectiveLevel(candidate)}／HP {candidate.card.hp}</small>
                </span>
              </button>
            )
          })}
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>取消</button>
          <button
            type="button"
            disabled={selectedCandidateIds.length !== requiredCandidateCount}
            onClick={onConfirm}
          >
            確認特殊登場
          </button>
        </div>
      </section>
    </div>
  )
}
