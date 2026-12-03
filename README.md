# Motion Rush: North Quay

Potato3090’s mobile endless runner. Play with Swipe, keyboard, or Body Cam in Third Person or Runner POV.

**Play the current release:** [Motion Rush: North Quay](https://motion-rush-north-quay-3090.netlify.app/)

## Install and play offline

- **iPhone:** Open the link in Safari, tap **Share → Add to Home Screen**, then enable **Open as Web App** and tap **Add**.
- **Android:** Open the link in Chrome, then choose **⋮ → Install app** or **Install and create shortcut → Install**.
- Open the installed app once while connected. Wait for **Offline ready** in the main menu before going offline. Both Swipe and Body Cam work from local files, and Body Cam needs camera permission.
- Share the same production link with friends. They can play directly in the browser without signing in.
- If you installed the game from the previous v6.1 address, install again from the current production link. High scores are saved per site on the device.

## V6.1 baseline

V6.1 is an independent release based on [`Potato3090/motion-rush-body-controlled-runner-v6`](https://github.com/Potato3090/motion-rush-body-controlled-runner-v6), branch `motion-rush-v6-visual-polish`, at commit `ea68ab9939e3e9d72ebcd98983dc0b801056406a`. The original V6 repository, branch, tag, history, and deployment remain unchanged.

The mechanical phase is considered complete for now. Unless a critical regression is discovered, future work must not redesign or alter:

- the three-lane structure
- body-tracking controls and calibration
- absolute left/center/right lane mapping
- jump and crouch detection
- sensitivity settings
- ramps and train-roof traversal
- scoring, collision, and core gameplay flow

Development from this point should focus on visual polish only: environment art, trains, buildings, character presentation, animation feel, lighting, materials, HUD, effects, audio presentation, scene composition, and mobile performance. Visual improvements must preserve the current mechanics and responsiveness.

V7 remains separate and must not be modified as part of V6 polishing.

## Run it on Replit

1. Create a new Replit app and import this folder/repository.
2. Replit will install the packages from `package.json`.
3. Press **Run**. The included `.replit` file serves the game on port 3000.
4. Publish with an Autoscale Deployment so the camera runs on HTTPS.

On iPhone, open the published HTTPS URL in Safari. Use **Share → Add to Home Screen** to install the PWA.

## Controls

- Swipe or arrow keys / WASD: move left, right, jump, and slide.
- Body camera: your horizontal position maps directly to the left, center, or right lane; pop upward to jump and stay ducked to remain crouched.
- Horizontal Sensitivity: adjust the camera dock slider from `0.50x` to `2.00x` in `0.05x` steps. The value immediately controls both the yellow tracking dot and absolute lane selection, and is saved on this device.
- `P` or `Escape`: pause.

## Camera notes

- Camera access requires HTTPS on iPhone; Replit's published URL provides it.
- Stand the phone upright and step back until your shoulders and hips fit in the preview.
- Calibrate in a relaxed neutral stance.
- After calibration, choose Third Person or Runner POV and whether the existing body-tracking dock remains visible during the run.
- Pose landmarks are processed locally in the browser. No camera frames are sent to this app or stored.
- The PWA caches the MediaPipe runtime and model during setup. [Google MediaPipe Pose Landmarker Lite](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker) is distributed with the [Apache 2.0 license](public/licenses/mediapipe.txt). The bundled model is the [version 1 float16 model](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task).

## Production build

```bash
npm run build
npm start
```

## Blender model overhaul

The December 1, 2026 starting point is the annotated tag
[`motion-rush-2026-12-01-start`](https://github.com/Potato3090/motion-rush-body-controlled-runner-v6-1/tree/motion-rush-2026-12-01-start),
at commit `4528e0933e63ee69525f46c4ba1c430bf977ee6d`. To inspect that version
without moving the asset branch, run `git switch --detach motion-rush-2026-12-01-start`.
The asset overhaul is on `blender-assets-2026-12-01`.

`art/motion-rush-transit.blend` contains the editable models, organized as
named Blender collections, and the packed texture sources. The browser uses
the compressed GLB and PNG exports in `public/assets`. The avatar's Blender
parts use the game's existing animation pivots. Rail and city geometry is
batched, and the foreground switches to simpler track and building geometry
as it moves away from the camera.

To regenerate the distributed assets from the model sources, run from the
repository root with Blender 5.2, Node.js, Python 3, FFmpeg and macOS `sips`
available:

```sh
blender --background --factory-startup --python-exit-code 1 --python art/build_assets.py
python3 art/pack_assets.py
blender --background --factory-startup --python-exit-code 1 --python art/render_icon.py
sips -z 192 192 public/icon-512.png --out public/icon-192.png
python3 art/build_sounds.py
npm run build
```

The Blender generator replaces its output when run again. For hand edits,
retain the named collection roots and their local origins when exporting.

## North Quay lighting and materials

The pre-lighting checkpoint is `motion-rush-2026-12-01-pre-lighting` at
`f8207c5b1269e973c9d813b51f85e4354be56c9d`. Inspect it locally with
`git switch --detach motion-rush-2026-12-01-pre-lighting`.

The Blender source keeps the procedural surface projection, material nodes,
and three packed images. The exported surface atlas contains eight periodic
material tiles with colour variation, roughness and height in RGB. Each
exported glTF material carries its tile index. The engine batches the models
and projects that same atlas in a single material to preserve instancing and
the existing geometry budget.

Each tree silhouette has a detailed near model and a separate distant model.
Shrubs, planted pots, individually shaped paving stones, drainage slots,
tactile markers and diagnostic clearance boxes are authored in Blender
and imported from the same GLB. The renderer only places and batches the
paving over the original platform footprint.

## Curved world and pacing

The playable checkpoint before the camera, terrain, audio and runner changes is
`motion-rush-2026-12-01-pre-curved-world` at
`a298336deadc81461ba679a96beab1490cb9937b`.

The camera looks farther down the track. A single projected curve starts beyond
the immediate play space and affects rendered positions and shadows. Lanes,
ramp surfaces and collisions remain in the original coordinates. Foreground
buildings and trees share overlapping detail bands. Track dressing blends in
over a continuous base, with fog covering the distant recycle boundary. Blender
track spans are sectioned along their length to follow the same curve as adjacent
pieces.

The forward pace eases from 15.25 to the 19 cruise target through a 7.5-second
entry. Difficulty then builds by distance, in increments of one speed unit
per 430 metres, with the original 35 ceiling. Track sections stay resident
until their forward edge has passed behind the chase camera. Dressing fades by
vertex depth, and a restart returns the track and city to their starting layout.

The short coin cue ascends through a bounded pitch range for rapid pickups.
Each collected coin schedules its own cue. The pitch resets after a gap or
at the start of a new run.
