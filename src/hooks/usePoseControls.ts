import { useCallback, useEffect, useRef, useState } from 'react'
import type { PoseLandmarker as PoseLandmarkerInstance } from '@mediapipe/tasks-vision'
import simdLoader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import simdBinary from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import scalarLoader from '@mediapipe/tasks-vision/vision_wasm_nosimd_internal.js?url'
import scalarBinary from '@mediapipe/tasks-vision/vision_wasm_nosimd_internal.wasm?url'
import poseModel from '../assets/mediapipe/pose_landmarker_lite.task?url'
import {
  adaptivePoseSmooth,
  applyHorizontalSensitivity,
  estimateDistanceScale,
  removePerspectiveScale,
  normalizeHorizontalSensitivity,
  resolveAbsoluteLane,
} from '../game/poseControlModel'
import { CameraGestures, isCalibrationPose, type CameraCommand, type PoseLandmark } from '../game/gestureModel'
import type { CalibrationBaseline, GameStatus, PoseSignal, RunnerLane } from '../game/types'
import {
  createVerticalIntentState,
  normalizeVerticalDisplacement,
  sanitizeTorsoSize,
  updateVerticalIntent,
} from '../game/verticalIntentModel'

export type CameraStatus = 'off' | 'requesting' | 'ready' | 'calibrating' | 'active' | 'error'

interface UsePoseControlsOptions {
  onLaneTarget: (lane: RunnerLane) => void
  onCrouchChange: (crouching: boolean) => void
  onJump: () => void
  onCommand: (command: CameraCommand) => void
  commandStatus: GameStatus | null
  horizontalSensitivity: number
}

const CALIBRATION_MS = 1200
const T_CALIBRATION_MS = 800
const T_POSE_CONFIRM_MS = 180
const TRACKING_LOSS_RELEASE_FRAMES = 4

const CONNECTIONS: Array<[number, number]> = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [23, 25], [25, 27],
  [24, 26], [26, 28],
]

const LANE_LABELS = ['LEFT LANE', 'CENTER LANE', 'RIGHT LANE'] as const

function average(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
}

export function usePoseControls({
  onLaneTarget,
  onCrouchChange,
  onJump,
  onCommand,
  commandStatus,
  horizontalSensitivity,
}: UsePoseControlsOptions) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const detectorRef = useRef<PoseLandmarkerInstance | null>(null)
  const frameRef = useRef(0)
  const cameraRequestRef = useRef(0)
  const statusRef = useRef<CameraStatus>('off')
  const baselineRef = useRef<CalibrationBaseline | null>(null)
  const filteredRef = useRef<{ x: number; y: number; at: number } | null>(null)
  const calibrationRef = useRef<{
    started: number; lastSampleAt: number; pose: 'neutral' | 't'
    x: number[]; y: number[]; torso: number[]; shoulders: number[]; hips: number[]
  } | null>(null)
  const tCalibrationLatchedRef = useRef(false)
  const tPoseSinceRef = useRef<number | null>(null)
  const settleShouldersSinceRef = useRef<number | null>(null)
  const distanceScaleRef = useRef(1)
  const gesturesRef = useRef(new CameraGestures())
  const gestureSuppressedUntilRef = useRef(0)
  const laneRef = useRef<RunnerLane>(1)
  const crouchingRef = useRef(false)
  const verticalIntentRef = useRef(createVerticalIntentState())
  const unreliableFramesRef = useRef(0)
  const lastUiUpdateRef = useRef(0)
  const onLaneTargetRef = useRef(onLaneTarget)
  const onCrouchChangeRef = useRef(onCrouchChange)
  const onJumpRef = useRef(onJump)
  const onCommandRef = useRef(onCommand)
  const commandStatusRef = useRef(commandStatus)
  const horizontalSensitivityRef = useRef(normalizeHorizontalSensitivity(horizontalSensitivity))

  // Update synchronously during render so a live slider change reaches the
  // very next camera frame without recalibration or an effect-cycle delay.
  horizontalSensitivityRef.current = normalizeHorizontalSensitivity(horizontalSensitivity)
  commandStatusRef.current = commandStatus

  const [status, setStatusState] = useState<CameraStatus>('off')
  const [message, setMessage] = useState('Camera is off')
  const [error, setError] = useState<string | null>(null)
  const [calibrationProgress, setCalibrationProgress] = useState(0)
  const [signal, setSignal] = useState<PoseSignal>({
    x: 0,
    y: 0,
    confidence: 0,
    lane: 1,
    crouching: false,
    jumpTriggered: false,
  })

  useEffect(() => {
    onLaneTargetRef.current = onLaneTarget
    onCrouchChangeRef.current = onCrouchChange
    onJumpRef.current = onJump
    onCommandRef.current = onCommand
  }, [onLaneTarget, onCrouchChange, onJump, onCommand])

  const setStatus = useCallback((next: CameraStatus) => {
    statusRef.current = next
    setStatusState(next)
  }, [])

  const drawPose = useCallback((landmarks: PoseLandmark[] | undefined) => {
    const canvas = canvasRef.current
    const video = videoRef.current
    if (!canvas || !video) return
    const width = video.videoWidth || 640
    const height = video.videoHeight || 480
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, width, height)
    if (!landmarks) return

    context.save()
    context.translate(width, 0)
    context.scale(-1, 1)
    context.lineCap = 'round'
    context.strokeStyle = 'rgba(69, 230, 222, .88)'
    context.lineWidth = Math.max(3, width / 180)
    for (const [from, to] of CONNECTIONS) {
      const start = landmarks[from]
      const end = landmarks[to]
      if (!start || !end || (start.visibility ?? 1) < 0.42 || (end.visibility ?? 1) < 0.42) continue
      context.beginPath()
      context.moveTo(start.x * width, start.y * height)
      context.lineTo(end.x * width, end.y * height)
      context.stroke()
    }
    context.fillStyle = '#ffd84b'
    for (const index of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
      const point = landmarks[index]
      if (!point || (point.visibility ?? 1) < 0.42) continue
      context.beginPath()
      context.arc(point.x * width, point.y * height, Math.max(4, width / 110), 0, Math.PI * 2)
      context.fill()
    }
    context.restore()
  }, [])

  const publishTrackingLoss = useCallback((confidence: number, now: number) => {
    unreliableFramesRef.current += 1
    if (unreliableFramesRef.current >= TRACKING_LOSS_RELEASE_FRAMES) {
      gesturesRef.current.reset()
      tPoseSinceRef.current = null
      filteredRef.current = null
    }
    if (
      unreliableFramesRef.current >= TRACKING_LOSS_RELEASE_FRAMES &&
      (crouchingRef.current || verticalIntentRef.current.phase !== 'neutral')
    ) {
      crouchingRef.current = false
      verticalIntentRef.current = createVerticalIntentState(now)
      onCrouchChangeRef.current(false)
    }

    if (now - lastUiUpdateRef.current > 140) {
      lastUiUpdateRef.current = now
      setMessage('Step back so I can see your shoulders and hips')
      setSignal((current) => ({
        ...current,
        confidence,
        crouching: crouchingRef.current,
        jumpTriggered: false,
      }))
    }
  }, [])

  const beginCalibration = useCallback((now: number, pose: 'neutral' | 't') => {
    if (statusRef.current !== 'ready' && statusRef.current !== 'active') return
    baselineRef.current = null
    filteredRef.current = null
    laneRef.current = 1
    crouchingRef.current = false
    verticalIntentRef.current = createVerticalIntentState(now)
    distanceScaleRef.current = 1
    gesturesRef.current.reset()
    gestureSuppressedUntilRef.current = 0
    tCalibrationLatchedRef.current = pose === 't'
    settleShouldersSinceRef.current = null
    calibrationRef.current = { pose, started: now, lastSampleAt: now, x: [], y: [], torso: [], shoulders: [], hips: [] }
    onCrouchChangeRef.current(false)
    setCalibrationProgress(0)
    setStatus('calibrating')
    setMessage(pose === 't' ? 'Hold both arms level…' : 'Hold your neutral running stance…')
  }, [setStatus])

  const calibrate = useCallback(() => beginCalibration(performance.now(), 'neutral'), [beginCalibration])

  const interpretPose = useCallback((landmarks: PoseLandmark[] | undefined, now: number) => {
    const indices = [11, 12, 23, 24]
    if (!landmarks || indices.some((index) => {
      const landmark = landmarks[index]
      return !landmark || !Number.isFinite(landmark.x) || !Number.isFinite(landmark.y) ||
        landmark.x < 0 || landmark.x > 1 || landmark.y < 0 || landmark.y > 1 ||
        (landmark.visibility ?? 1) < .33 || (landmark.presence ?? 1) < .33
    })) {
      publishTrackingLoss(0, now)
      return
    }

    const confidence = average(indices.map((index) => landmarks[index].visibility ?? 1))
    if (confidence < 0.5) {
      publishTrackingLoss(confidence, now)
      return
    }
    const rawCenterX = average(indices.map((index) => landmarks[index].x))
    const mirroredCenterX = 1 - rawCenterX
    const shoulderY = average([landmarks[11].y, landmarks[12].y])
    const hipY = average([landmarks[23].y, landmarks[24].y])
    const torsoSize = sanitizeTorsoSize(hipY - shoulderY)
    const video = videoRef.current
    const aspect = video?.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 4 / 3
    const span = (a: number, b: number) => Math.hypot(
      (landmarks[a].x - landmarks[b].x) * aspect, landmarks[a].y - landmarks[b].y,
    )
    const shoulderWidth = span(11, 12)
    const hipWidth = span(23, 24)
    if (shoulderWidth < .035 || hipWidth < .026) {
      publishTrackingLoss(confidence, now)
      return
    }

    const reacquired = unreliableFramesRef.current >= TRACKING_LOSS_RELEASE_FRAMES
    unreliableFramesRef.current = 0
    const perspective = baselineRef.current
    if (perspective) {
      distanceScaleRef.current = estimateDistanceScale(
        shoulderWidth, hipWidth, perspective, distanceScaleRef.current,
      )
    }
    const normalizedX = removePerspectiveScale(mirroredCenterX, distanceScaleRef.current)
    const normalizedY = removePerspectiveScale(shoulderY, distanceScaleRef.current)
    const previous = filteredRef.current
    const deltaSeconds = previous ? (now - previous.at) / 1000 : 1 / 30
    const filtered = previous
      ? {
          x: adaptivePoseSmooth(previous.x, normalizedX, deltaSeconds, {
            minAlpha: 0.46,
            maxAlpha: 0.9,
            fullSpeed: 0.72,
            deadband: 0.0014,
          }),
          y: adaptivePoseSmooth(previous.y, normalizedY, deltaSeconds, {
            minAlpha: 0.42,
            maxAlpha: 0.86,
            fullSpeed: 0.72,
            deadband: 0.0012,
          }),
          at: now,
        }
      : { x: normalizedX, y: normalizedY, at: now }
    filteredRef.current = filtered

    const mode = commandStatusRef.current
    const tPose = (mode === 'menu' || calibrationRef.current?.pose === 't') &&
      isCalibrationPose(landmarks, aspect, torsoSize)

    if (mode === 'menu' && statusRef.current !== 'calibrating') {
      if (!tPose) {
        tCalibrationLatchedRef.current = false
        tPoseSinceRef.current = null
      } else if (!tCalibrationLatchedRef.current &&
        (statusRef.current === 'ready' || statusRef.current === 'active')) {
        tPoseSinceRef.current ??= now
        if (now - tPoseSinceRef.current >= T_POSE_CONFIRM_MS) beginCalibration(now, 't')
      }
    }

    if (statusRef.current === 'calibrating') {
      const calibration = calibrationRef.current
      if (!calibration) return
      if (calibration.pose === 't' && (!tPose || now - calibration.lastSampleAt > 240)) {
        calibration.started = now
        calibration.lastSampleAt = now
        calibration.x.length = 0
        calibration.y.length = 0
        calibration.torso.length = 0
        calibration.shoulders.length = 0
        calibration.hips.length = 0
        if (!tPose) {
          setCalibrationProgress(0)
          setMessage('Stretch both arms sideways to calibrate')
          return
        }
      }
      calibration.lastSampleAt = now
      if (calibration.x.length === 0) calibration.started = now
      calibration.x.push(mirroredCenterX)
      calibration.y.push(shoulderY)
      calibration.torso.push(torsoSize)
      calibration.shoulders.push(shoulderWidth)
      calibration.hips.push(hipWidth)
      const duration = calibration.pose === 't' ? T_CALIBRATION_MS : CALIBRATION_MS
      const progress = Math.min(1, (now - calibration.started) / duration)
      if (now - lastUiUpdateRef.current > 66) {
        lastUiUpdateRef.current = now
        setCalibrationProgress(progress)
        setMessage(calibration.pose === 't' ? 'Hold both arms level…' : 'Hold your neutral running stance…')
      }
      if (progress >= 1 && calibration.x.length > 8) {
        settleShouldersSinceRef.current = calibration.pose === 't' ? 0 : null
        baselineRef.current = {
          centerX: average(calibration.x.slice(-30)),
          shoulderY: average(calibration.y.slice(-30)),
          torsoSize: sanitizeTorsoSize(average(calibration.torso.slice(-30))),
          shoulderWidth: average(calibration.shoulders.slice(-30)),
          hipWidth: average(calibration.hips.slice(-30)),
        }
        laneRef.current = 1
        crouchingRef.current = false
        verticalIntentRef.current = createVerticalIntentState(now)
        calibrationRef.current = null
        onLaneTargetRef.current(1)
        onCrouchChangeRef.current(false)
        setCalibrationProgress(1)
        setSignal({
          x: 0,
          y: 0,
          confidence,
          lane: 1,
          crouching: false,
          jumpTriggered: false,
        })
        setStatus('active')
        setMessage('Raise both arms to start')
      }
      return
    }

    const baseline = baselineRef.current
    if (statusRef.current !== 'active' || !baseline) return

    // Raised arms can lift the shoulders. Refine only their neutral height
    // while standing centered before play, leaving the T-pose's lane scale intact.
    if (settleShouldersSinceRef.current !== null) {
      if (mode === 'playing') settleShouldersSinceRef.current = null
      else if (mode === 'menu' || mode === 'countdown') {
        const armsDown = [15, 16].every((index) => {
          const wrist = landmarks[index]
          return wrist && (wrist.visibility ?? 1) >= .53 && wrist.y > shoulderY + torsoSize * .30
        })
        if (armsDown && Math.abs(filtered.x - baseline.centerX) < .035 &&
          Math.abs(filtered.y - baseline.shoulderY) < baseline.torsoSize * .28) {
          if (settleShouldersSinceRef.current === 0) settleShouldersSinceRef.current = now
          if (now - settleShouldersSinceRef.current >= 110) {
            baseline.shoulderY = filtered.y
            settleShouldersSinceRef.current = null
          }
        } else settleShouldersSinceRef.current = 0
      }
    }

    const rawDeltaX = filtered.x - baseline.centerX
    const deltaX = applyHorizontalSensitivity(
      rawDeltaX,
      horizontalSensitivityRef.current,
    )
    const deltaY = normalizeVerticalDisplacement(
      filtered.y - baseline.shoulderY,
      baseline.torsoSize,
    )
    const previousLane = laneRef.current
    const nextLane = resolveAbsoluteLane(deltaX, previousLane)
    const laneChanged = nextLane !== previousLane
    laneRef.current = nextLane

    const gesture = mode ? gesturesRef.current.update(landmarks, aspect, torsoSize, now, mode) : null
    if (gesture?.command) onCommandRef.current(gesture.command)
    const movementEnabled = mode === 'playing' || mode === 'countdown'
    if (movementEnabled) onLaneTargetRef.current(nextLane)

    const wasCrouching = crouchingRef.current
    if (gesture?.engaged) gestureSuppressedUntilRef.current = now + 120
    const suppressed = reacquired || now < gestureSuppressedUntilRef.current || mode !== 'playing'
    const verticalIntent = suppressed
      ? { state: { ...createVerticalIntentState(now), previousDisplacement: deltaY }, crouching: false, jumpTriggered: false }
      : updateVerticalIntent(deltaY, now, verticalIntentRef.current)
    verticalIntentRef.current = verticalIntent.state
    crouchingRef.current = verticalIntent.crouching
    const crouchChanged = crouchingRef.current !== wasCrouching

    // Clear the held crouch before sending a jump to the runner.
    if (movementEnabled || crouchChanged) onCrouchChangeRef.current(crouchingRef.current)
    if (verticalIntent.jumpTriggered) onJumpRef.current()

    const urgentUiUpdate = laneChanged || crouchChanged || verticalIntent.jumpTriggered
    if (urgentUiUpdate || now - lastUiUpdateRef.current > 66) {
      lastUiUpdateRef.current = now
      setMessage(
        mode === 'menu'
          ? 'Raise both arms to start'
          : verticalIntent.jumpTriggered
          ? 'JUMP'
          : crouchingRef.current
            ? 'CROUCH'
            : LANE_LABELS[nextLane],
      )
      setSignal({
        x: deltaX,
        y: deltaY,
        confidence,
        lane: nextLane,
        crouching: crouchingRef.current,
        jumpTriggered: verticalIntent.jumpTriggered,
      })
    }
  }, [beginCalibration, publishTrackingLoss, setStatus])

  const poseLoop = useCallback(() => {
    let lastVideoTime = -1
    const runFrame = () => {
      const detector = detectorRef.current
      const video = videoRef.current
      if (detector && video && video.readyState >= 2 && !video.paused && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime
        const now = performance.now()
        try {
          const result = detector.detectForVideo(video, now)
          const landmarks = result.landmarks[0] as PoseLandmark[] | undefined
          drawPose(landmarks)
          interpretPose(landmarks, now)
        } catch {
          publishTrackingLoss(0, now)
        }
      }
      frameRef.current = requestAnimationFrame(runFrame)
    }
    cancelAnimationFrame(frameRef.current)
    frameRef.current = requestAnimationFrame(runFrame)
  }, [drawPose, interpretPose, publishTrackingLoss])

  const createDetector = useCallback(async () => {
    const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
    const vision = await FilesetResolver.isSimdSupported()
      ? { wasmLoaderPath: simdLoader, wasmBinaryPath: simdBinary }
      : { wasmLoaderPath: scalarLoader, wasmBinaryPath: scalarBinary }
    const options = {
      baseOptions: { modelAssetPath: poseModel, delegate: 'GPU' as const },
      runningMode: 'VIDEO' as const,
      numPoses: 1,
      minPoseDetectionConfidence: 0.52,
      minPosePresenceConfidence: 0.52,
      minTrackingConfidence: 0.5,
    }
    try {
      return await PoseLandmarker.createFromOptions(vision, options)
    } catch {
      return PoseLandmarker.createFromOptions(vision, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: 'CPU' },
      })
    }
  }, [])

  const enableCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot access a camera. Swipe controls still work.')
      setStatus('error')
      return false
    }

    const request = ++cameraRequestRef.current
    setError(null)
    setStatus('requesting')
    setMessage('Starting camera and pose model…')
    try {
      const [streamResult, detectorResult] = await Promise.allSettled([
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30, max: 30 },
          },
        }),
        createDetector(),
      ])
      const stream = streamResult.status === 'fulfilled' ? streamResult.value : null
      const detector = detectorResult.status === 'fulfilled' ? detectorResult.value : null
      if (request !== cameraRequestRef.current || !stream || !detector) {
        stream?.getTracks().forEach((track) => track.stop())
        detector?.close()
        if (request !== cameraRequestRef.current) return false
        if (streamResult.status === 'rejected') throw streamResult.reason
        if (detectorResult.status === 'rejected') throw detectorResult.reason
        return false
      }
      streamRef.current = stream
      detectorRef.current = detector
      const video = videoRef.current
      if (!video) throw new Error('Camera preview is not available')
      video.srcObject = stream
      video.muted = true
      video.playsInline = true
      await video.play()
      if (request !== cameraRequestRef.current) return false
      filteredRef.current = null
      unreliableFramesRef.current = 0
      setStatus('ready')
      setMessage('Stretch both arms sideways to calibrate')
      poseLoop()
      return true
    } catch (caught) {
      if (request !== cameraRequestRef.current) return false
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      detectorRef.current?.close()
      detectorRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
      const name = caught instanceof DOMException ? caught.name : ''
      const friendly =
        name === 'NotAllowedError'
          ? 'Camera permission was blocked. Allow it in Safari settings, or keep playing with swipes.'
          : 'Camera tracking could not start. Check your connection, then try again.'
      setError(friendly)
      setMessage('Camera unavailable')
      setStatus('error')
      return false
    }
  }, [createDetector, poseLoop, setStatus])

  const stopCamera = useCallback(() => {
    cameraRequestRef.current += 1
    cancelAnimationFrame(frameRef.current)
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    detectorRef.current?.close()
    detectorRef.current = null
    baselineRef.current = null
    filteredRef.current = null
    calibrationRef.current = null
    tCalibrationLatchedRef.current = false
    tPoseSinceRef.current = null
    settleShouldersSinceRef.current = null
    distanceScaleRef.current = 1
    gesturesRef.current.reset()
    laneRef.current = 1
    crouchingRef.current = false
    verticalIntentRef.current = createVerticalIntentState()
    unreliableFramesRef.current = 0
    onCrouchChangeRef.current(false)
    const video = videoRef.current
    if (video) video.srcObject = null
    const canvas = canvasRef.current
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
    setSignal({
      x: 0,
      y: 0,
      confidence: 0,
      lane: 1,
      crouching: false,
      jumpTriggered: false,
    })
    setCalibrationProgress(0)
    setError(null)
    setMessage('Camera is off')
    setStatus('off')
  }, [setStatus])

  useEffect(() => stopCamera, [stopCamera])

  return {
    videoRef,
    canvasRef,
    status,
    message,
    error,
    signal,
    calibrationProgress,
    enableCamera,
    calibrate,
    stopCamera,
  }
}
