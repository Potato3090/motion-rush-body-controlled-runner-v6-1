import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { loadTransitModels } from './game/transitModels'
import './styles.css'

registerSW({ immediate: true })

const root = createRoot(document.getElementById('root')!)

class GameErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    console.error('[Motion Rush] Unable to start the game', error)
  }

  render() {
    if (!this.state.failed) return this.props.children

    return (
      <div className="game-loading" role="alert">
        <p>Motion Rush could not start.</p>
        <button type="button" onClick={() => window.location.reload()}>Reload game</button>
      </div>
    )
  }
}

function start() {
  root.render(<div className="game-loading" role="status">Loading the station…</div>)
  void loadTransitModels().then((models) => {
    root.render(
      <StrictMode>
        <GameErrorBoundary><App models={models} /></GameErrorBoundary>
      </StrictMode>,
    )
  }).catch((error: unknown) => {
    console.error('[Motion Rush] Unable to load the model library', error)
    root.render(<div className="game-loading" role="alert">
      <p>The station could not load.</p>
      <button type="button" onClick={start}>Try again</button>
    </div>)
  })
}

start()
