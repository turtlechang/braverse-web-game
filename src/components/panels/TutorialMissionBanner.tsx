import { useState } from 'react'
import type { GameState } from '../../game/core'
import {
  getNextTutorialStageId,
  type TutorialMissionDefinition,
  type TutorialStageId,
} from '../../game/tutorial-scenarios'
import './TutorialMissionBanner.css'

export interface TutorialMissionBannerProps {
  mission: TutorialMissionDefinition
  game: GameState
  onNextStage: (nextId: TutorialStageId) => void
  onReturnToMenu: () => void
}

export function TutorialMissionBanner({
  mission,
  game,
  onNextStage,
  onReturnToMenu,
}: TutorialMissionBannerProps) {
  const [collapsed, setCollapsed] = useState(false)
  const objectiveStates = mission.objectives.map((objective) => ({
    ...objective,
    done: objective.isCompleted(game),
  }))
  const completedCount = objectiveStates.filter((item) => item.done).length
  const allCompleted =
    objectiveStates.length > 0 && completedCount === objectiveStates.length
  const nextStageId = getNextTutorialStageId(mission.id)

  return (
    <aside
      className={`tutorial-mission-banner${allCompleted ? ' is-complete' : ''}`}
      aria-label="新手教學任務"
      data-testid="tutorial-mission-banner"
      data-stage={mission.stageNumber}
      data-complete={allCompleted ? 'true' : 'false'}
    >
      <div className="tutorial-mission-head">
        <div>
          <span className="tutorial-mission-eyebrow">
            {allCompleted
              ? `教學完成 (${completedCount}/${objectiveStates.length})`
              : `互動教學進度 (${completedCount}/${objectiveStates.length})`}
          </span>
          <h2 className="tutorial-mission-title">{mission.title}</h2>
        </div>
        <button
          type="button"
          className="tutorial-mission-toggle"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-expanded={!collapsed}
        >
          {collapsed ? '展開指引' : '收合'}
        </button>
      </div>

      {!collapsed && (
        <>
          <ul className="tutorial-mission-objectives">
            {objectiveStates.map((objective) => (
              <li
                key={objective.id}
                className={`tutorial-mission-objective${objective.done ? ' is-done' : ''}`}
                data-testid={`tutorial-objective-${objective.id}`}
                data-done={objective.done ? 'true' : 'false'}
              >
                <span className="tutorial-mission-check" aria-hidden="true">
                  {objective.done ? '✓' : ''}
                </span>
                <span>{objective.label}</span>
              </li>
            ))}
          </ul>

          <p className="tutorial-mission-tip">
            {allCompleted
              ? nextStageId
                ? '本關目標已全部完成！可以進入下一關，或繼續自由演練當前局面。'
                : '恭喜完成全部 3 關互動教學！現在可以返回主選單挑戰 AI 或好友對戰。'
              : mission.tip}
          </p>

          {allCompleted && (
            <div className="tutorial-mission-actions">
              {nextStageId && (
                <button
                  type="button"
                  className="tutorial-mission-btn primary"
                  onClick={() => onNextStage(nextStageId)}
                  data-testid="tutorial-next-stage"
                >
                  進入下一關
                </button>
              )}
              <button
                type="button"
                className="tutorial-mission-btn"
                onClick={onReturnToMenu}
                data-testid="tutorial-return-menu"
              >
                返回主選單
              </button>
            </div>
          )}
        </>
      )}
    </aside>
  )
}
