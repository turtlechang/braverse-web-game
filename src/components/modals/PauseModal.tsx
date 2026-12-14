import { useId, useState } from 'react'
import { ChevronRight, Pause } from 'lucide-react'
import type { BuiltInDeckChoice, DeckChoice } from '../../game/core'
import { deckChoiceLabel } from '../gameUiLabels'
import { useModalFocus } from '../../hooks/useModalFocus'
import './GameModals.css'

export interface PauseModalProps {
  turnNumber: number
  phaseLabel: string
  deckConfig: { player: DeckChoice; ai: BuiltInDeckChoice }
  aiActionCount: number
  onResume: () => void
  /** 複製 ReplayIssueBundleV1 JSON 到剪貼簿；resolve 為是否成功。 */
  onCopyIssueBundle?: () => Promise<boolean>
}

export function PauseModal({
  turnNumber,
  phaseLabel,
  deckConfig,
  aiActionCount,
  onResume,
  onCopyIssueBundle,
}: PauseModalProps) {
  const modalRef = useModalFocus(onResume, '.match-toolbar-trigger')
  const [showDiagnostics, setShowDiagnostics] = useState(false)
  const diagnosticsId = useId()
  const [copyResult, setCopyResult] = useState<'idle' | 'copied' | 'failed'>(
    'idle',
  )
  return (
    <div className="modal-backdrop" role="presentation">
      <section className="pause-modal" role="dialog" ref={modalRef} aria-modal="true" aria-label="遊戲已暫停" tabIndex={-1}>
        <header className="pause-heading"><div className="pause-symbol"><Pause aria-hidden="true" /></div><div><span>對戰資訊</span><h2>遊戲已暫停</h2></div><span className="pause-status">已暫停</span></header>
        <div className="pause-turn"><span>目前進度</span><strong>第 {turnNumber} 回合</strong><b>{phaseLabel}</b></div>
        <div className="pause-match-details">
          <span>玩家 {deckChoiceLabel[deckConfig.player]}</span>
          <b>VS</b>
          <span>AI {deckChoiceLabel[deckConfig.ai]}</span>
        </div>
        <button className="pause-resume" type="button" onClick={onResume} data-modal-initial-focus>
          繼續對戰<ChevronRight aria-hidden="true" />
        </button>
        <p className="pause-shortcut">也可按 Esc 返回對戰</p>
        <div className="pause-diagnostics"><button className="pause-diagnostics-toggle" type="button" aria-expanded={showDiagnostics} aria-controls={diagnosticsId} onClick={() => setShowDiagnostics(value => !value)}>問題回報與執行資訊 <ChevronRight aria-hidden="true" /></button>
        <div id={diagnosticsId} hidden={!showDiagnostics}>
        <small>AI 已執行 {aiActionCount} 個動作</small>
        {onCopyIssueBundle && (
          <button
            className="pause-simulation-button"
            type="button"
            onClick={() => {
              void onCopyIssueBundle().then((ok) => {
                setCopyResult(ok ? 'copied' : 'failed')
              })
            }}
          >
            {copyResult === 'copied'
              ? '已複製問題包'
              : copyResult === 'failed'
                ? '複製失敗，請再試一次'
                : '複製問題包'}
          </button>
        )}
        </div></div>
      </section>
    </div>
  )
}
