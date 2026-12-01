import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import App, { type InitialTestState } from './App'
import './styles/tablet-layout.css'
import './styles/battle-presentation.css'
import './styles/player-experience.css'
import { GameErrorBoundary } from './components/errors/GameErrorBoundary'
import { getStoredTheme } from './styles/themeStorage'
import { hasLocalTestStateParam } from './game/test-state-guard'

const searchParams = new URLSearchParams(window.location.search)
const mockupId = searchParams.get('mockup')
const browserSwiss = searchParams.get('browser-swiss') === '1'
const queryTheme = searchParams.get('theme')
const initialTheme =
  queryTheme === 'tactical' ||
  queryTheme === 'tactical-clean' ||
  queryTheme === 'tactical-mono' ||
  queryTheme === 'low-glare' ||
  queryTheme === 'broadcast'
    ? queryTheme
    : getStoredTheme()
document.documentElement.dataset.theme = initialTheme

// ?mockup=<id> 時才動態載入 UI reference mockup，正式遊戲路徑不包含 mockup 代碼
const MockupGallery = mockupId
  ? lazy(() => import('./ui-reference/MockupGallery'))
  : null
const BrowserSwissTournament = browserSwiss
  ? lazy(() =>
      import('./components/BrowserSwissTournament').then((module) => ({
        default: module.BrowserSwissTournament,
      })),
    )
  : null

const renderApp = (initialTestState: InitialTestState | null) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {mockupId && MockupGallery ? (
        <GameErrorBoundary>
          <Suspense
            fallback={
              <div
                className="tactical-surface"
                style={{
                  position: 'fixed',
                  inset: 0,
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <div style={{ textAlign: 'center', position: 'relative', zIndex: 1 }}>
                  <div
                    className="spinner"
                    style={{ width: 28, height: 28, margin: '0 auto 12px' }}
                  />
                  <span style={{ fontSize: '.9rem', opacity: 0.7 }}>載入中…</span>
                </div>
              </div>
            }
          >
            <MockupGallery mockupId={mockupId} />
          </Suspense>
        </GameErrorBoundary>
      ) : browserSwiss && BrowserSwissTournament ? (
        <GameErrorBoundary>
          <Suspense
            fallback={
              <div
                className="tactical-surface"
                style={{
                  position: 'fixed',
                  inset: 0,
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                載入 Browser Swiss harness…
              </div>
            }
          >
            <BrowserSwissTournament />
          </Suspense>
        </GameErrorBoundary>
      ) : (
        <GameErrorBoundary>
          <App initialTestState={initialTestState} />
        </GameErrorBoundary>
      )}
    </StrictMode>,
  )
}

// 僅在本機測試路由（?test-state=...）才動態載入測試情境工廠，避免正式玩家下載數 MB 的 demo chunk
const shouldLoadLocalTestState =
  !mockupId &&
  !browserSwiss &&
  hasLocalTestStateParam(window.location.search, window.location.hostname)

if (shouldLoadLocalTestState) {
  void import('./game/test-state-runtime')
    .then(({ resolveLocalTestState }) => {
      renderApp(
        resolveLocalTestState(window.location.search, window.location.hostname),
      )
    })
    .catch((error) => {
      console.error('載入本機測試狀態失敗：', error)
      renderApp(null)
    })
} else {
  renderApp(null)
}
