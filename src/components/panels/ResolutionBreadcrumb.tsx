import { ChevronRight } from 'lucide-react'
import type { GameState, PlayerId } from '../../game/core'
import { deriveResolutionBreadcrumb } from './deriveResolutionBreadcrumb'
import './ResolutionBreadcrumb.css'

export interface ResolutionBreadcrumbProps {
  game: GameState
  viewerPlayerId: PlayerId
}

export function ResolutionBreadcrumb({
  game,
  viewerPlayerId,
}: ResolutionBreadcrumbProps) {
  const steps = deriveResolutionBreadcrumb(game, viewerPlayerId)
  if (steps.length < 2) return null

  return (
    <nav
      className="resolution-breadcrumb"
      data-testid="resolution-breadcrumb"
      aria-label="結算進度"
    >
      <ol className="resolution-breadcrumb-list">
        {steps.map((step, index) => (
          <li
            key={step.id}
            className={`resolution-breadcrumb-step${step.isCurrent ? ' is-current' : ''}`}
            aria-current={step.isCurrent ? 'step' : undefined}
          >
            {index > 0 && (
              <ChevronRight
                className="resolution-breadcrumb-sep"
                aria-hidden="true"
              />
            )}
            <span className="resolution-breadcrumb-label">
              {step.ownerLabel ? `${step.ownerLabel}・` : ''}
              {step.label}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  )
}
