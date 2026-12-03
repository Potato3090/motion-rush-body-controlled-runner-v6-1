import { BOARD_DURATION, formatBoardCooldown } from './game/boardModel'
import { version } from '../package.json'
import type { CameraCommand } from './game/gestureModel'
import { ENTRY_SPEED, MAX_SPEED } from './game/runnerPace'
import type { TransitModels } from './game/transitModels'
import { POWER_UPS } from './game/powerUpModel'
import { TransitAudio, type Cue } from './game/transitAudio'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  Coins,
  Expand,
  Gauge,
  HeartPulse,
  Layers,
  Info,
  Magnet,
  Maximize2,
  Pause,
  Play,
  Rocket,
  RotateCcw,
  ScanLine,
  Settings2,
  ShieldCheck,
  Smartphone,
  TrainFront,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react'
import GameStage, { type GameStageHandle } from './components/GameStage'
import { HORIZONTAL_SENSITIVITY } from './game/poseControlModel'
import {
  DEFAULT_CAMERA_VIEW_MODE,
  DEFAULT_SHOW_BODY_TRACKING,
  isCameraDockVisible,
  type CameraViewMode,
} from './game/presentationSettings'
import { loadHorizontalSensitivity, saveHorizontalSensitivity } from './game/settings'
import type { ControlMode, GameSnapshot, GameStatus, RunnerAction, RunnerLane } from './game/types'
import { usePoseControls } from './hooks/usePoseControls'

const EMPTY_SNAPSHOT: GameSnapshot = {
  score: 0, coins: 0, distance: 0, speed: ENTRY_SPEED, multiplier: 1,
  powerUps: [], oncomingLane: null, boardRemaining: 0, boardReadyAt: 0,
}
const POWER_ICONS = { magnet: Magnet, jetpack: Rocket, pogo: ArrowUp, double: Zap }
const TRACK_LANES = ['Left', 'Center', 'Right'] as const

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function formatNumber(value: number) {
  return new Intl.NumberFormat('en-US').format(value)
}

function App({ models }: { models: TransitModels }) {
  const stageRef = useRef<GameStageHandle>(null)
  const [audio] = useState(() => new TransitAudio())
  const [status, setStatus] = useState<GameStatus>('menu')
  const [controlMode, setControlMode] = useState<ControlMode>('touch')
  const [snapshot, setSnapshot] = useState<GameSnapshot>(EMPTY_SNAPSHOT)
  const [finalSnapshot, setFinalSnapshot] = useState<GameSnapshot>(EMPTY_SNAPSHOT)
  const [countdown, setCountdown] = useState(3)
  const [muted, setMuted] = useState(false)
  useEffect(() => () => audio.dispose(), [audio])
  const [cameraExpanded, setCameraExpanded] = useState(true)
  const [showHowTo, setShowHowTo] = useState(false)
  const helpDialog = useRef<HTMLDialogElement>(null)
  const helpButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const dialog = helpDialog.current
    if (showHowTo && dialog && !dialog.open) dialog.showModal()
    if (!showHowTo && dialog?.open) dialog.close()
  }, [showHowTo])
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [offlineReady, setOfflineReady] = useState(false)
  const [highScore, setHighScore] = useState(() => Number(localStorage.getItem('motion-rush-high-score') || 0))
  const [horizontalSensitivity, setHorizontalSensitivity] = useState(loadHorizontalSensitivity)
  const [cameraViewMode, setCameraViewMode] = useState<CameraViewMode>(DEFAULT_CAMERA_VIEW_MODE)
  const [showBodyTracking, setShowBodyTracking] = useState(DEFAULT_SHOW_BODY_TRACKING)

  const playCue = useCallback((cue: Cue) => {
    audio.play(cue)
  }, [audio])

  const performAction = useCallback((action: RunnerAction) => {
    stageRef.current?.action(action)
  }, [])

  const setCameraLane = useCallback((lane: RunnerLane) => {
    stageRef.current?.setCameraLane(lane)
  }, [])

  const setCameraCrouching = useCallback((crouching: boolean) => {
    stageRef.current?.setCameraCrouching(crouching)
  }, [])

  const performCameraJump = useCallback(() => {
    stageRef.current?.action('jump')
  }, [])

  const updateHorizontalSensitivity = useCallback((value: number) => {
    setHorizontalSensitivity(saveHorizontalSensitivity(value))
  }, [])

  const onCoin = useCallback(() => {
    playCue('coin')
  }, [playCue])

  const onPowerUp = useCallback(() => playCue('power'), [playCue])
  const onBoardBreak = useCallback(() => playCue('board-break'), [playCue])

  const onCrash = useCallback((result: GameSnapshot) => {
    setFinalSnapshot(result)
    setSnapshot(result)
    setStatus('gameover')
    playCue('impact')
    if (navigator.vibrate) navigator.vibrate([75, 45, 100])
    setHighScore((current) => {
      const next = Math.max(current, result.score)
      localStorage.setItem('motion-rush-high-score', String(next))
      return next
    })
  }, [playCue])

  const beginRun = useCallback(() => {
    setSnapshot(EMPTY_SNAPSHOT)
    stageRef.current?.reset()
    setCountdown(3)
    setStatus('countdown')
    audio.resetCoinStreak()
    audio.warmUp()
    playCue('three')
  }, [audio, playCue])

  const handleCameraCommand = useCallback((command: CameraCommand) => {
    if ((command === 'start' && status === 'menu') || (command === 'restart' && status === 'gameover')) beginRun()
    else if (command === 'board' && status === 'playing') performAction('board')
    else if (command === 'pause' && status === 'playing') setStatus('paused')
    else if (command === 'resume' && status === 'paused') setStatus('playing')
  }, [beginRun, performAction, status])

  const pose = usePoseControls({
    onLaneTarget: setCameraLane,
    onCrouchChange: setCameraCrouching,
    onJump: performCameraJump,
    onCommand: handleCameraCommand,
    commandStatus: controlMode === 'camera' && !showHowTo ? status : null,
    horizontalSensitivity,
  })

  const [boardClock, setBoardClock] = useState(Date.now)
  useEffect(() => {
    setBoardClock(Date.now())
    if (snapshot.boardReadyAt <= Date.now()) return
    const clock = window.setInterval(() => {
      const now = Date.now()
      setBoardClock(now)
      if (now >= snapshot.boardReadyAt) window.clearInterval(clock)
    }, 250)
    return () => window.clearInterval(clock)
  }, [snapshot.boardReadyAt])
  const boardCooldown = formatBoardCooldown(snapshot.boardReadyAt, boardClock)

  useEffect(() => {
    if (status !== 'countdown') return
    const timers = [
      window.setTimeout(() => { setCountdown(2); playCue('two') }, 680),
      window.setTimeout(() => { setCountdown(1); playCue('one') }, 1360),
      window.setTimeout(() => { setCountdown(0); playCue('go') }, 2040),
      window.setTimeout(() => setStatus('playing'), 2320),
    ]
    return () => timers.forEach(window.clearTimeout)
  }, [status, playCue])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return
      if (event.target instanceof HTMLInputElement) return
      const actions: Record<string, RunnerAction | undefined> = {
        ArrowLeft: 'left', a: 'left', A: 'left',
        ArrowRight: 'right', d: 'right', D: 'right',
        ArrowUp: 'jump', w: 'jump', W: 'jump', ' ': 'jump',
        b: 'board', B: 'board',
      }
      if (event.key === 'ArrowDown' || event.key.toLowerCase() === 's') {
        event.preventDefault()
        stageRef.current?.setManualCrouching(true)
        return
      }
      const action = actions[event.key]
      if (action) {
        event.preventDefault()
        performAction(action)
      }
      if (event.key === 'Escape' || event.key.toLowerCase() === 'p') {
        setStatus((current) => current === 'playing' ? 'paused' : current === 'paused' ? 'playing' : current)
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown' || event.key.toLowerCase() === 's') {
        stageRef.current?.setManualCrouching(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [performAction])

  useEffect(() => {
    const handlePrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', handlePrompt)
    return () => window.removeEventListener('beforeinstallprompt', handlePrompt)
  }, [])

  useEffect(() => {
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.ready.then(() => setOfflineReady(true))
    }
  }, [])

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) setStatus((current) => current === 'playing' ? 'paused' : current)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  const cameraIsOn = pose.status !== 'off'
  const cameraIsActive = pose.status === 'active'
  const cameraDockMounted = controlMode === 'camera' || cameraIsOn
  const cameraDockVisible = isCameraDockVisible(status, controlMode, cameraIsOn, showBodyTracking) &&
    (status !== 'menu' || pose.status !== 'off')
  const speedPercent = Math.min(100, Math.max(0, (snapshot.speed - ENTRY_SPEED) / (MAX_SPEED - ENTRY_SPEED) * 100))
  const cameraButton = useMemo(() => {
    if (pose.status === 'off' || pose.status === 'error') return { label: 'Enable body camera', action: pose.enableCamera, icon: Camera }
    if (pose.status === 'requesting') return { label: 'Loading pose tracking…', action: undefined, icon: ScanLine }
    if (pose.status === 'ready') return { label: 'Calibrate neutral pose', action: pose.calibrate, icon: ScanLine }
    if (pose.status === 'calibrating') return { label: 'Hold still…', action: undefined, icon: HeartPulse }
    return { label: 'Recalibrate', action: pose.calibrate, icon: Check }
  }, [pose.status, pose.enableCamera, pose.calibrate])

  const mainAction = async () => {
    if (controlMode === 'camera' && (pose.status === 'off' || pose.status === 'error')) {
      await pose.enableCamera()
      return
    }
    if (controlMode === 'camera' && pose.status === 'ready') {
      pose.calibrate()
      return
    }
    if (controlMode === 'camera' && pose.status === 'calibrating') return
    beginRun()
  }

  const installApp = async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    await installPrompt.userChoice
    setInstallPrompt(null)
  }

  const sensitivityControl = (
    <label className="sensitivity-control" htmlFor="horizontal-sensitivity">
      <span className="sensitivity-head">
        <span>Horizontal Sensitivity</span>
        <output htmlFor="horizontal-sensitivity">{horizontalSensitivity.toFixed(2)}x</output>
      </span>
      <input
        id="horizontal-sensitivity"
        type="range"
        min={HORIZONTAL_SENSITIVITY.min}
        max={HORIZONTAL_SENSITIVITY.max}
        step={HORIZONTAL_SENSITIVITY.step}
        value={horizontalSensitivity}
        onInput={(event) => updateHorizontalSensitivity(Number(event.currentTarget.value))}
        aria-valuetext={`${horizontalSensitivity.toFixed(2)} times`}

      />
      <span className="sensitivity-scale" aria-hidden="true">
        <span>0.50x</span><span>1.00x</span><span>2.00x</span>
      </span>
    </label>
  )

  return (
    <main className={`app-shell status-${status} ${cameraDockVisible && cameraExpanded ? 'camera-open' : ''}`}>
      <GameStage
        models={models}
        ref={stageRef}
        status={status}
        cameraViewMode={cameraViewMode}
        onSnapshot={setSnapshot}
        onCrash={onCrash}
        onCoin={onCoin}
        onPowerUp={onPowerUp}
        onBoardBreak={onBoardBreak}
      />
      <div className="sun-glow" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />

      <header className="topbar">
        <div className="mini-brand" aria-label="Motion Rush">
          <span className="brand-bolt"><Zap size={15} fill="currentColor" /></span>
          <span>Motion <b>Rush</b></span>
        </div>
        <div className="topbar-actions">
          {(status === 'playing' || status === 'paused') && (
            <button
              className="icon-button glass"
              onClick={() => setStatus(status === 'paused' ? 'playing' : 'paused')}
              aria-label={status === 'paused' ? 'Resume game' : 'Pause game'}
            >
              {status === 'paused' ? <Play size={18} fill="currentColor" /> : <Pause size={18} fill="currentColor" />}
            </button>
          )}
          <button className="icon-button glass" onClick={() => {
              audio.muted = !muted
              setMuted(!muted)
            }} aria-label={muted ? 'Turn sound effects on' : 'Mute sound effects'}>
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </div>
      </header>

      {(status === 'playing' || status === 'paused' || status === 'countdown') && (
        <section className="hud" aria-label="Game score">
          <div className="score-stack">
            <span className="hud-label">SCORE</span>
            <strong>{formatNumber(snapshot.score)}</strong>
            <span className="multiplier">×{snapshot.multiplier}</span>
          </div>
          <div className="hud-pill coin-pill" aria-label="Coins"><Coins size={15} aria-hidden="true" /><b>{snapshot.coins}</b></div>
          <div className="speed-meter" aria-label={`Speed ${Math.round(snapshot.speed)} kilometers per hour`}>
            <div className="speed-head"><Gauge size={14} /><span>{Math.round(snapshot.speed)} KM/H</span></div>
            <div className="speed-track"><i style={{ width: `${speedPercent}%` }} /></div>
          </div>
          <div className="run-modifiers">
            {snapshot.powerUps.map(({ kind, remaining, duration }) => {
              const Icon = POWER_ICONS[kind]
              return (
                <div className={`power-timer ${kind}`} key={kind}>
                  <Icon size={15} aria-hidden="true" />
                  <b>{POWER_UPS[kind].label}</b>
                  <span>{Math.ceil(remaining)}s</span>
                  <i aria-hidden="true" style={{ width: `${remaining / duration * 100}%` }} />
                </div>
              )
            })}
            {snapshot.oncomingLane !== null && status === 'playing' && (
              <div className="train-approach" role="status">
                <TrainFront size={15} aria-hidden="true" />
                <b>Train · {TRACK_LANES[snapshot.oncomingLane]}</b>
                <span aria-label="Oncoming train" className="train-track-indicator">
                  {TRACK_LANES.map((lane, index) => (
                    <i className={index === snapshot.oncomingLane ? 'occupied' : undefined} key={lane} />
                  ))}
                </span>
              </div>
            )}
          </div>
        </section>
      )}

      {cameraDockMounted && (
        <aside
          className={`camera-dock glass ${cameraExpanded ? 'expanded' : 'collapsed'} ${cameraIsActive ? 'tracking' : ''} ${cameraDockVisible ? '' : 'visualization-hidden'}`}
          aria-hidden={!cameraDockVisible}
        >
          <div className="camera-head">
            <div className="camera-title">
              <span className={`live-dot ${cameraIsActive ? 'is-live' : ''}`} />
              <span>Body camera</span>
            </div>
            <div className="camera-head-actions">
              {cameraIsOn && <button onClick={pose.stopCamera} aria-label="Turn camera off"><CameraOff size={15} /></button>}
              <button onClick={() => setCameraExpanded((value) => !value)} aria-label={cameraExpanded ? 'Minimize camera' : 'Expand camera'}>
                {cameraExpanded ? <ChevronDown size={16} /> : <Expand size={15} />}
              </button>
            </div>
          </div>
          <div className="camera-content" inert={!cameraExpanded}>
              <div className="camera-frame">
                <video ref={pose.videoRef} autoPlay muted playsInline />
                <canvas ref={pose.canvasRef} />
                {!cameraIsOn && <div className="camera-placeholder"><Camera size={26} /><span>Camera preview</span></div>}
                {pose.status === 'requesting' && <div className="camera-loading"><span className="loader" /> Loading pose tracking</div>}
                {pose.status === 'calibrating' && (
                  <div className="calibration-ring" style={{ '--progress': `${pose.calibrationProgress * 360}deg` } as CSSProperties}>
                    <span>{Math.max(1, Math.ceil((1 - pose.calibrationProgress) * 2))}</span>
                  </div>
                )}
                {cameraIsActive && (
                  <div
                    className="lean-indicator"
                    style={{ '--lean': `${Math.max(-1, Math.min(1, pose.signal.x / 0.1)) * 42}px` } as CSSProperties}
                    aria-hidden="true"
                  ><i /></div>
                )}
              </div>
              <div className="camera-status-line">
                <span>{pose.message}</span>
                {cameraIsActive && status !== 'menu' && (
                  <b>{TRACK_LANES[pose.signal.lane]}</b>
                )}
              </div>
              {cameraIsActive && (
                <div className="pose-action-strip" aria-label="Detected body controls">
                  <span className={pose.signal.lane === 0 ? 'active' : ''}><ArrowLeft size={11} /> LEFT</span>
                  <span className={pose.signal.lane === 2 ? 'active' : ''}><ArrowRight size={11} /> RIGHT</span>
                  <span className={pose.signal.jumpTriggered ? 'active' : ''}><ArrowUp size={11} /> JUMP</span>
                  <span className={pose.signal.crouching ? 'active' : ''}><ArrowDown size={11} /> CROUCH</span>
                </div>
              )}
              {status !== 'menu' && sensitivityControl}
              {pose.error && <p className="camera-error">{pose.error}</p>}
              {(status === 'menu' || status === 'paused') && cameraButton.action && (
                <button className="dock-action" onClick={() => cameraButton.action?.()}>
                  <cameraButton.icon size={16} /> {cameraButton.label}
                </button>
              )}
          </div>
        </aside>
      )}

      {status === 'menu' && (
        <section className="menu-panel">
          <div className="menu-title">
            <h1>Motion <em>Rush</em></h1>
          </div>

          <div className="menu-actions">
            <div className="control-picker" role="radiogroup" aria-label="Choose controls">
              <button
                className={controlMode === 'touch' ? 'selected' : ''}
                onClick={() => {
                  if (cameraIsOn) pose.stopCamera()
                  setControlMode('touch')
                }}
                role="radio"
                aria-checked={controlMode === 'touch'}
              >
                <span className="ui-symbol ui-symbol-swipe" aria-hidden="true" />
                <span><b>Swipe</b><small>Touch or keys</small></span>
                {controlMode === 'touch' && <Check className="picker-check" size={15} />}
              </button>
              <button
                className={controlMode === 'camera' ? 'selected camera-choice' : 'camera-choice'}
                onClick={() => { setControlMode('camera'); setCameraExpanded(true) }}
                role="radio"
                aria-checked={controlMode === 'camera'}
              >
                <span className="ui-symbol ui-symbol-camera" aria-hidden="true" />
                <span><b>Body Cam</b><small>Motion controls</small></span>
                {controlMode === 'camera' && <Check className="picker-check" size={15} />}
              </button>
            </div>

            <div className="view-picker" role="radiogroup" aria-label="Game view">
              <span aria-hidden="true">View</span>
              <div className="segmented-control">
                <label>
                  <input
                    type="radio"
                    name="game-view"
                    checked={cameraViewMode === 'third-person'}
                    onChange={() => setCameraViewMode('third-person')}
                  />
                  <span>Third Person</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="game-view"
                    checked={cameraViewMode === 'runner-pov'}
                    onChange={() => setCameraViewMode('runner-pov')}
                  />
                  <span>Runner POV</span>
                </label>
              </div>
            </div>

            <button
              className="primary-button"
              onClick={mainAction}
              disabled={pose.status === 'requesting' || pose.status === 'calibrating'}
            >
              <span
                className={`ui-symbol ${controlMode === 'camera' && !cameraIsActive ? 'ui-symbol-camera' : 'ui-symbol-play'}`}
                aria-hidden="true"
              />
              <span>
                <b>
                  {controlMode === 'touch' ? 'Start run' :
                    pose.status === 'off' || pose.status === 'error' ? 'Enable camera' :
                    pose.status === 'requesting' ? 'Opening camera…' :
                    pose.status === 'ready' ? 'Calibrate' :
                    pose.status === 'calibrating' ? 'Calibrating…' : 'Start body run'}
                </b>
                {controlMode === 'camera' && (cameraIsActive || pose.status === 'ready') && (
                  <small>{cameraIsActive ? 'Or raise both arms' : 'Or hold a T-pose'}</small>
                )}
              </span>
              <ArrowRight className="button-arrow" size={22} />
            </button>

            {controlMode === 'camera' && (
              <details className="run-settings" aria-label="Body run settings">
                <summary><Settings2 size={16} /> Camera settings <ChevronDown size={16} /></summary>
                <div className="run-settings-content">
                  <div className="tracking-setting">
                    <span id="show-body-tracking-label">Show Body Tracking</span>
                    <button
                      type="button"
                      className="tracking-switch"
                      role="switch"
                      aria-labelledby="show-body-tracking-label"
                      aria-checked={showBodyTracking}
                      onClick={() => setShowBodyTracking((value) => !value)}
                    >
                      <span className={!showBodyTracking ? 'selected' : ''}>Off</span>
                      <span className={showBodyTracking ? 'selected' : ''}>On</span>
                    </button>
                  </div>
                  {sensitivityControl}
                </div>
              </details>
            )}

            <div className="menu-links">
              <button ref={helpButton} type="button" onClick={() => setShowHowTo(true)}><Info size={16} /> How to play</button>
              {installPrompt && <button type="button" onClick={installApp}><Smartphone size={16} /> Install app</button>}
              {import.meta.env.PROD && 'serviceWorker' in navigator && (
                <span className="offline-status" role="status">{offlineReady ? 'Offline ready' : 'Preparing offline play…'}</span>
              )}
              <span className="release-version">v{version}</span>
            </div>
            {controlMode === 'camera' && (
              <p className="privacy-note"><ShieldCheck size={14} /> Camera video stays on this device.</p>
            )}
          </div>
        </section>
      )}

      {status === 'countdown' && (
        <div className="countdown" aria-live="assertive">
          <span>{countdown === 0 ? 'GO!' : countdown}</span>
          <small>{controlMode === 'camera' && cameraIsActive ? 'Body Cam' : 'Swipe to move'}</small>
        </div>
      )}

      {status === 'paused' && (
        <section className="modal-card pause-card glass">
          <span className="modal-icon"><Pause size={25} fill="currentColor" /></span>
          <h2>Run paused</h2>
          <div className="pause-stats"><span><b>{snapshot.distance}</b> M</span><span><b>{snapshot.coins}</b> COINS</span></div>
          <button className="primary-button compact" onClick={() => setStatus('playing')}>
            <span className="play-disc"><Play size={19} fill="currentColor" /></span><b>Resume</b>
          </button>
          {controlMode === 'camera' && cameraIsActive && (
            <p className="gesture-hint">Hold your right arm out to resume.</p>
          )}
          <button className="text-button" onClick={() => setStatus('menu')}>End run</button>
        </section>
      )}

      {status === 'gameover' && (
        <section className="modal-card result-card">
          <span className="modal-icon"><Trophy size={22} /></span>
          <h2>{finalSnapshot.score >= highScore && finalSnapshot.score > 0 ? 'New personal best' : 'Run complete'}</h2>
          <div className="final-score"><span>SCORE</span><strong>{formatNumber(finalSnapshot.score)}</strong></div>
          <div className="result-grid">
            <div><Coins size={20} /><span>COINS<b>{finalSnapshot.coins}</b></span></div>
            <div><Maximize2 size={20} /><span>DISTANCE<b>{finalSnapshot.distance} M</b></span></div>
            <div><Zap size={20} /><span>BEST<b>{formatNumber(highScore)}</b></span></div>
          </div>
          <button className="primary-button compact" onClick={beginRun}>
            <span className="play-disc"><RotateCcw size={19} /></span><b>Run again</b><ArrowRight className="button-arrow" size={20} />
          </button>
          {controlMode === 'camera' && cameraIsActive && (
            <p className="gesture-hint">Hold both arms straight up, hands apart, to run again.</p>
          )}
          <button className="text-button" onClick={() => setStatus('menu')}>Back to home</button>
        </section>
      )}

      {(status === 'playing' || status === 'paused') && (
        <button
          className={`board-control ${snapshot.boardRemaining > 0 ? 'riding' : ''}`}
          onClick={() => performAction('board')}
          disabled={status !== 'playing' || boardCooldown !== null || snapshot.boardRemaining > 0}
          aria-label={boardCooldown ? `Skateboard available in ${boardCooldown}` : 'Activate skateboard'}
          title={controlMode === 'camera' ? 'Clap above your head to activate' : 'Press B to activate'}
        >
          <span className="ui-symbol ui-symbol-board" aria-hidden="true" />
          <span>BOARD</span>
          <b>{boardCooldown ?? 'READY'}</b>
          {snapshot.boardRemaining > 0 && (
            <i aria-hidden="true" style={{ width: `${snapshot.boardRemaining / BOARD_DURATION * 100}%` }} />
          )}
        </button>
      )}

      {status === 'playing' && (
        <div className={`touch-controls ${controlMode === 'camera' && cameraIsActive ? 'backup-controls' : ''}`} aria-label="Runner controls">
          <button onPointerDown={() => performAction('left')} onClick={(event) => { if (!event.detail) performAction('left') }} aria-label="Move left"><ArrowLeft /></button>
          <div>
            <button onPointerDown={() => performAction('jump')} onClick={(event) => { if (!event.detail) performAction('jump') }} aria-label="Jump"><ArrowUp /></button>
            <button
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId)
                stageRef.current?.setManualCrouching(true)
              }}
              onPointerUp={() => stageRef.current?.setManualCrouching(false)}
              onPointerCancel={() => stageRef.current?.setManualCrouching(false)}
              onClick={(event) => { if (!event.detail) performAction('slide') }}
              aria-label="Hold to crouch"
            ><ArrowDown /></button>
          </div>
          <button onPointerDown={() => performAction('right')} onClick={(event) => { if (!event.detail) performAction('right') }} aria-label="Move right"><ArrowRight /></button>
        </div>
      )}

      <dialog
        ref={helpDialog}
        className="how-card"
        aria-labelledby="how-title"
        onClose={() => {
          setShowHowTo(false)
          helpButton.current?.focus({ preventScroll: true })
        }}
        onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect()
          if (event.clientX < bounds.left || event.clientX > bounds.right ||
              event.clientY < bounds.top || event.clientY > bounds.bottom) setShowHowTo(false)
        }}
      >
        <button className="dialog-close" onClick={() => setShowHowTo(false)} aria-label="Close instructions"><X size={20} /></button>
        <h2 id="how-title">How to play</h2>
        <div className="move-grid">
          <div><ArrowLeft /><span><b>Switch lanes</b>Swipe sideways or step left and right.</span></div>
          <div><ArrowUp /><span><b>Jump</b>Swipe up or pop upward.</span></div>
          <div><ArrowDown /><span><b>Duck</b>Swipe down or crouch.</span></div>
          <div><Layers /><span><b>Skateboard</b>Tap Board, press B, or clap overhead.</span></div>
        </div>
        <div className="setup-tips">
          <h3><Camera size={16} /> Body Cam gestures</h3>
          <p>Hold a T-pose to calibrate. Raise both arms, hands apart, to start or restart.</p>
          <p>Hold your left arm out to pause, or your right arm out to resume.</p>
        </div>
        <button className="primary-button compact" onClick={() => setShowHowTo(false)}><Check size={18} /><b>Got it</b></button>
      </dialog>

      <div className="rotate-hint"><Smartphone size={28} /><b>Turn your phone upright</b><span>Motion Rush plays best in portrait.</span></div>
    </main>
  )
}

export default App
