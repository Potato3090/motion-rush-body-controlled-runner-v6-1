import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { loadTransitModels } from './game/transitModels'
import './styles.css'

registerSW({ immediate: true })

const root = createRoot(document.getElementById('root')!)

function start() {
  root.render(<div className="game-loading" role="status">Loading the station…</div>)
  void loadTransitModels().then((models) => {
    root.render(<StrictMode><App models={models} /></StrictMode>)
  }).catch((error: unknown) => {
    console.error('[Motion Rush] Unable to load the model library', error)
    root.render(<div className="game-loading" role="alert">
      <p>The station could not load.</p>
      <button type="button" onClick={start}>Try again</button>
    </div>)
  })
}

start()
