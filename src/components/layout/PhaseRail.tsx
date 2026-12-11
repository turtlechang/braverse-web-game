import { ChevronRight } from 'lucide-react'
import type { TurnPhase } from '../../game/core'
import { phaseLabels } from '../gameUiLabels'
import './PhaseRail.css'
import { PlayerGuideButton } from '../help/PlayerGuide'

const nextPhaseLabels: Record<TurnPhase, string> = {
  active: '自動活躍中',
  draw: '自動抽牌中',
  support: '略過支援階段',
  main: '結束主要階段',
  end: '結束回合',
}

export interface PhaseRailProps {
  phase: TurnPhase
  turnNumber: number
  isPlayerTurn: boolean
  disabled: boolean
  onAdvance: () => void
  autoPassDefense?: boolean
  onToggleAutoPassDefense?: () => void
}

export function PhaseRail({
  phase,
  turnNumber,
  isPlayerTurn,
  disabled,
  onAdvance,
  autoPassDefense = false,
  onToggleAutoPassDefense,
}: PhaseRailProps) {
  return (
    <aside className="phase-rail" aria-label="回合階段">
      <div className={`turn-indicator ${isPlayerTurn ? 'is-player' : 'is-opponent'}`}>
        <span>TURN {turnNumber}</span>
        <small className="phase-owner">{isPlayerTurn ? '你的回合' : '對手回合'}</small>
        <strong>{phaseLabels[phase]}</strong>
      </div>
      <button
        className="next-phase-button"
        type="button"
        onClick={onAdvance}
        disabled={disabled}
      >
        <span>{isPlayerTurn ? nextPhaseLabels[phase] : '等待對手行動'}</span>
        <ChevronRight aria-hidden="true" />
      </button>
      {onToggleAutoPassDefense && (
        <button
          className={`auto-pass-defense-toggle${autoPassDefense ? ' is-active' : ''}`}
          type="button"
          data-testid="auto-pass-defense-toggle"
          aria-pressed={autoPassDefense}
          title="開啟後本回合自動略過陷阱／Blocker 回應，換回合自動關閉"
          onClick={onToggleAutoPassDefense}
        >
          {autoPassDefense ? '✓ 自動略過防禦回應（本回合）' : '本回合自動略過防禦回應'}
        </button>
      )}
      <PlayerGuideButton phase={phase} />
    </aside>
  )
}
