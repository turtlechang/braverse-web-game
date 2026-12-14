import { useId } from 'react'
import { ScrollText } from 'lucide-react'
import type { GameEndReason, PlayerId } from '../../game/core'
import './GameModals.css'

export interface ResultModalProps {
  winnerName: string
  loserId: PlayerId
  viewerPlayerId: PlayerId
  reason: GameEndReason
  onRestart: () => void
  onReviewLog?: (reasonText: string) => void
  restartLabel?: string
  deckSummary?: string
  turnNumber?: number
}

export function ResultModal({
  winnerName,
  loserId,
  viewerPlayerId,
  reason,
  onRestart,
  onReviewLog,
  restartLabel = '再來一局',
  deckSummary,
  turnNumber,
}: ResultModalProps) {
  const titleId = useId()
  const defeatedSide = loserId === viewerPlayerId ? '我方' : '對方'
  const reasonText =
    reason === 'special-victory'
      ? `${winnerName}達成了特殊勝利條件。`
      : reason === 'break-level-limit'
        ? `${defeatedSide}休息區的等級達到 10。`
        : reason === 'refresh-unavailable'
          ? `${defeatedSide}無法完成牌庫 Refresh。`
          : `${defeatedSide}沒有可登場的餅乾。`

  return (
    <div className="modal-backdrop result-backdrop" role="presentation">
      <section className="result-modal" role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
        <span>對局結束</span>
        <h2 id={titleId}>{winnerName}勝利</h2>
        <p>{reasonText}</p>
        {turnNumber !== undefined && <p>結束於第 {turnNumber} 回合</p>}
        {deckSummary && <p className="result-deck-summary">使用牌組：{deckSummary}</p>}
        <div className="result-modal-actions">
          {onReviewLog && (
            <button
              type="button"
              className="result-review-button"
              onClick={() => onReviewLog(reasonText)}
            >
              <ScrollText size={16} aria-hidden="true" />
              查看對戰紀錄
            </button>
          )}
          <button
            type="button"
            className="result-restart-button"
            onClick={onRestart}
          >
            {restartLabel}
          </button>
        </div>
      </section>
    </div>
  )
}
