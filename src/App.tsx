import { lazy, Suspense, useState } from 'react'
import './styles/base.css'
import './App.css'
import type { AiLevel, BuiltInDeckChoice, DeckChoice, GameState } from './game/core'
import type { CustomDeck } from './game/custom-deck'
import type { TutorialStageId } from './game/tutorial-meta'
import { MenuScreen } from './components/battle/MenuScreen'
import type {
  InitialTestState,
  OfflineBattleLaunchConfig,
} from './components/battle/OfflineBattleScreen'

export type { InitialTestState }

const OfflineBattleScreen = lazy(async () => {
  const module = await import('./components/battle/OfflineBattleScreen')
  return { default: module.OfflineBattleScreen }
})

function BattleLoadingFallback() {
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal-loading-fallback" role="status" aria-live="polite">
        載入對戰畫面中…
      </div>
    </div>
  )
}

interface AppProps {
  initialTestState?: InitialTestState | null
}

interface BattleSession {
  sessionKey: number
  launch: OfflineBattleLaunchConfig
}

function App({ initialTestState = null }: AppProps) {
  const [screen, setScreen] = useState<'menu' | 'battle'>(() =>
    initialTestState?.config ? 'battle' : 'menu',
  )
  const [aiLevel, setAiLevel] = useState<AiLevel>(5)
  const [battleSession, setBattleSession] = useState<BattleSession | null>(() =>
    initialTestState?.config
      ? {
          sessionKey: 1,
          launch: { kind: 'test-state', initialTestState },
        }
      : null,
  )

  const enterBattle = (launch: OfflineBattleLaunchConfig) => {
    setBattleSession((current) => ({
      sessionKey: (current?.sessionKey ?? 0) + 1,
      launch,
    }))
    setScreen('battle')
  }

  const startTutorial = (tutorialId: TutorialStageId) => {
    setAiLevel(1)
    enterBattle({ kind: 'tutorial', tutorialId })
  }

  if (screen === 'menu' || !battleSession) {
    return (
      <MenuScreen
        aiLevel={aiLevel}
        onSelectAiLevel={setAiLevel}
        onStartDeckBattle={(
          playerDeck: DeckChoice,
          customDeck?: CustomDeck,
          aiDeck?: BuiltInDeckChoice,
        ) => {
          enterBattle({ kind: 'deck', playerDeck, customDeck, aiDeck })
        }}
        onStartScenarioBattle={(scenarioState: GameState, message: string) => {
          enterBattle({ kind: 'scenario', scenarioState, message })
        }}
        onStartTutorialBattle={startTutorial}
      />
    )
  }

  return (
    <Suspense fallback={<BattleLoadingFallback />}>
      <OfflineBattleScreen
        key={battleSession.sessionKey}
        launch={battleSession.launch}
        aiLevel={aiLevel}
        onReturnToMenu={() => setScreen('menu')}
        onStartTutorial={startTutorial}
      />
    </Suspense>
  )
}

export default App
