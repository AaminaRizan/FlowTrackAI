# FlowTrackAI — People Detection, Tracking & Bidirectional Counting

A CPU-based people-counting application developed for the Webtezza AI Developer Intern assessment. It detects people in uploaded MP4 footage, tracks them, and counts completed crossings of a user-defined finite boundary in both directions. The hosted and local configurations support more than the assessment minimum of 15 seconds at 720p and 25 MB.

## Quick start

For this assessment release, follow [the submission checklist](docs/SUBMISSION.md) and [the Railway deployment guide](docs/RAILWAY.md). Stop older servers, extract into the project root, then double-click run_local.bat to build the frontend and run a single local server at http://127.0.0.1:8000. The alternative dev setup follows below.

## Install/update on Windows

Stop both running terminals, unzip into the existing `C:\FlowTrackAI` directory, and overwrite source files. Retain your existing `.venv`, `models`, `samples`, and installed dependencies. Keep private footage, raw tracking exports, virtual environments and node_modules out of the public repository. Model exports required for the Docker build should be present at the documented paths.

Terminal 1 (PowerShell):

```powershell
cd C:\FlowTrackAI
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

Terminal 2:

```powershell
cd C:\FlowTrackAI\frontend
npm ci
npm run dev
```

Open http://localhost:5173 (or hard refresh an old tab).

For a fresh Python environment only, install the tested dependency versions:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip install --no-deps -r requirements-tracking.txt
```

The second command intentionally avoids a redundant GUI OpenCV installation; the runtime uses headless OpenCV. These pins were tested in the Linux development environment; Windows wheel availability should be checked. If your existing Windows environment works, keep it.

## Longer footage

Default local safeguards: 600 seconds (10 minutes), 500 MiB, up to 1080p (1920×1080, set with FLOWTRACK_MAX_WIDTH / FLOWTRACK_MAX_HEIGHT), and 18,000 decoded frames. The detector resizes every frame to its own input size. In one Claude-reported six-second CCTV comparison, 720p and 1080p gave identical IN/OUT totals, events within 0.04 s and boxes within 1 px; 1080p cost about 14% more processing time. Other footage may differ. The hosted Docker image allows 300 seconds (5 minutes), 150 MiB and 9,000 frames, because Railway closes streaming requests after 15 minutes (Claude-reported development measurement: a 299 s, 7,475-frame video took 334 s on 2 vCPU with a 464 MB peak). The server advertises these limits to the browser, and the processing timeout scales with frame count and has a one-hour floor locally. Recount accepts up to 128 MiB locally (64 MiB hosted) and the configured frame ceiling. The limits are configurable, rather than hardcoded in the UI. A value of zero disables the duration limit only:

```powershell
$env:FLOWTRACK_MAX_DURATION_SECONDS = "0"
$env:FLOWTRACK_MAX_UPLOAD_MB = "500"
$env:FLOWTRACK_MAX_FRAMES = "36000"
$env:FLOWTRACK_MAX_RECOUNT_MB = "256"
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

Keep practical file and frame ceilings, especially on a 4 GB machine or a public host. Long clips are not faster merely because the limit is raised: your earlier 10.65 s clip took 91.2 s on Nano 640; a continuous two-minute clip at that same throughput could take about 17 minutes, and other models will vary. CPU-only optional visual models add cost. Use a continuous shot for counting; camera cuts can create tracking failures.

## Detector and tracker

New default: YOLO26n_960 (544x960 input), 0.15 confidence, NMS IoU 0.7. Select Nano 640 (fast), Nano 960 (balanced), or Small 640 (detail) in Analysis settings. The model name and confidence are attached to each result. Changing either requires new inference. These settings are hypotheses based on the supplied research, not validated accuracy winners.

ByteTrack activation and high-confidence thresholds default to 0.25 in the application (an experimental starting point); two consecutive frames are required, and the lost buffer is 45 frames. Unmatched detections appear as dashed candidates with confidence and no ID, and do not count. Tracking state is per video. Count only completed crossings by confirmed track IDs using a finite line segment and a tolerance band. Confirmed uses a three-point median anchor and three consecutive observations on the far side of the band spanning at least 60 ms. Baseline preserves the previous single-observation policy; Strict uses four observations spanning at least 120 ms and a five-point median. V5.1 defaults to Occlusion-aware (explained below), a provisional choice pending independent validation. Confirmation can delay events or miss a crossing right at the end of a video or a very rapid reversal. The center anchor is an experiment for occluded feet, not a universal replacement. Direction, line, anchor and confirmation changes use cached tracks.

### Occlusion-aware crossing confirmation (V5.1)

The development replay of a real pedestrian clip showed abrupt changes in the detected bottom edge while the box top barely moved. A shape guard is now available and is the provisional default. It uses the same three-observation, 60 ms confirmation rule, but reinitializes a track's side state when a raw anchor crosses the finite segment within 100 ms and its normal displacement is dominated by an abrupt change in box geometry (>20% of the smaller box height, at least 12 pixels, and >1.5 times top-centre displacement). This is symmetric for IN/OUT, does not change detection or track IDs, and never invents missing feet. Existing Baseline, Confirmed and Strict profiles remain available for comparison. The counter is shared by processing and recount. A signed net segment-crossing tally cancels a movement that crosses the finite segment and then returns through it: this avoids counting a later crossing beyond an endpoint. Duplicate and backwards timestamps are ignored; non-finite input is rejected. Track state expires after the configured maximum gap.

On the exact same cached tracking data (Nano 960; confidence .15, activation .25, bottom-centre, 10 px tolerance), Confirmed returned 27 IN / 30 OUT, Strict returned 21 IN / 19 OUT and Occlusion-aware returned 5 IN / 17 OUT. These **are predicted totals, not validated accuracy**. The profile was developed on this clip; compare event timestamps with reviewed labels, then test a separate clip. Guard resets are uncertain anchor discontinuities, not verified false events. The rule can suppress genuine crossings during occlusion or fast changes in scale; it is not camera stabilization and does not solve ID switches. Place a real boundary across the walking surface and label crossings using the same anchor convention.

## Small-person detection (V4)

The full-frame model runs first. Optionally draw a focus region in Analysis settings on the preview, around distant pedestrians. The **same** compiled detector then runs once on the original-resolution crop. The crop is upscaled in normal detector preprocessing, so small people occupy more input pixels. Include whole people, with space around them and the crossing line. A rectangle is defined in normalized coordinates and applies to all frames; it does not follow camera motion.

Crop boxes are translated back into the original frame. Boxes touching artificial crop borders are discarded to avoid partial detections. Cross-pass duplicates with IoU >= .55 are merged, preserving the full-frame box geometry and taking the higher confidence; nonmatching focus boxes are appended. V5 also applies a conservative nested-box guard to the focused result only (97% containment, similar top and horizontal alignment, comparable width and reasonable full-box confidence). It retains the larger geometry and can strengthen its confidence. It targets the partial duplicate observed in the sampled Nano 960 output, but can wrongly merge truly overlapping people. Full-frame-only inference is unchanged. ByteTrack receives one merged detection set per frame, not two trackers. The merge is a heuristic: crowded people with overlapping boxes may be incorrectly merged, or a duplicate with low IoU can survive. The optional feature does not guarantee improved counting. A second pass costs roughly another inference per frame and may not help moving-camera scenes. Do not use it by default on the public demo until evaluated.

Track activation is separate from detector confidence. The application defaults to 25% in V5 based on the initial distant-person observations; it is not a validated accuracy winner. Lower settings can increase false IDs. Both changes require new analysis; crossing rule/line changes can still be recounted. The result and tracking JSON include focus region, activation, and per-frame detection summaries. The focus HUD displays pre-guard added boxes and separately reports removed nested boxes, not uniquely counted people. The counters still use stable tracked crossings.

### Quick diagnostic on the actual missed doorway

Before processing another entire video, use the following command in the Windows project root. It decodes the frame at or just after 3.98 seconds and compares the full image with full + focus for each of the three existing model exports. The example region is based on the pedestrian screenshot, not a meaningful default for other videos.

```powershell
.\.venv\Scripts\python.exe tools\probe_recall.py samples\pedestrian.mp4 --time 3.98 --region 0.43 0.22 0.73 0.62
```

Inspect the three JPEG comparisons and results.json in outputs/recall_probe/. White boxes meet the reference activation threshold; orange boxes are weak. Neither implies a confirmed track. Count real people and look for duplicate or false boxes, rather than choosing the most boxes. The CLI runs both passes on sampled frames only, not the whole clip. Add `--confidence 0.10` or `--time 3.5 3.98 4.5` for additional comparisons. Timing excludes startup and warm-up, and is not full end-to-end processing time.

The V5.1 frontend displays the version reported by the backend. If you see the old screen, make sure the updated archive was extracted directly into the project root and restart both servers.

## Actual outlines and skeletons (requires two extra models)

The previous source update did not contain optional weights. This version implements real instance segmentation and pose decoding, IoU association, streamed annotation records, and canvas overlays without changing the counting pipeline.

Export on Google Colab (not on your laptop). Open a notebook and run:

```python
!pip install -q ultralytics==8.4.250 openvino==2026.5.1
from google.colab import files
files.upload()  # choose tools/export_visual_models.py from your project
!python export_visual_models.py
files.download("flowtrack_visual_models.zip")
```

Extract flowtrack_visual_models.zip directly into C:\FlowTrackAI. You should see:
- models/yolo26n-seg_384x640_openvino/*.xml and *.bin
- models/yolo26n-pose_static_openvino/*.xml and *.bin

Refresh the page. Analysis settings detects installed weights and leaves both optional visual models off by default; enable them only after the accuracy work is complete. Run analysis again if you change these selections. Layer controls can independently toggle the generated masks or pose without inference. The app never fakes body outlines or joints when models are missing or have no match. For overlapping people the models can miss or mistake joints and silhouettes; the confirmed-track boxes and counts remain independent. Optional exports are subject to Ultralytics licensing; follow the assessment's source-sharing rules.

## Workspace

- Main video with neutral boxes before a confirmed crossing; blue (#4FB3FF) IN and amber (#FFB547) OUT boxes and text labels reflect each track’s latest completed event at the playhead. Rewind, recount and IN/OUT swaps update the colors; candidates remain neutral and dashed. Selection uses a separate white outline. This changes visualization only, not counting.
- Black Field Monitor workspace: full-height layout, neutral panels and a video-first view. Entry direction is selected from two labeled arrows computed from the line angle. Exact pixel coordinate inputs are available for the finite boundary.
- Independent display controls, global current IN/OUT and final totals, selected-person inspection, real progress, cancellation, filmstrip thumbnails, crossing markers, and CSV.
- Pose uses gray torso, muted green anatomical left and muted mauve anatomical right. Mask fills are neutral translucent. IN/OUT retain distinct blue and amber.
- Recount does not reprocess video, discard masks, or replace candidate boxes.

## Accuracy workflow (V3)

Read [eval/README.md](eval/README.md) for the reproducible evaluation protocol. Use Manual validation before analysis: choose a sensible boundary, review the clip without predictions, mark every completed crossing, acknowledge the full-clip review and save ground truth. Close manual mode, keep the same line/direction, run analysis and use Crossings → Export tracking JSON. Both JSON exports are created locally. The offline comparator evaluates the selected counting configurations on the exact same stored trajectories, with no additional inference. Test at least two independent clips; don't tune on every clip and call the resulting score unseen-video accuracy.

## Verification and limitations

- 201 backend tests passed on the latest uploaded source (independently rerun in the Linux development environment), including crop translation, crop-edge rejection, cross-pass merge, focus statistics, synthetic API streaming, synthetic line oscillation, fast crossings, re-entry, track loss, finite endpoints, shared live/recount logic, matching and full-clip validation, real thumbnail encoding from a synthetic long video, and the original detector/tracker tests. Synthetic tests do not establish real footage accuracy.
- TypeScript production build and lint checks pass on the latest uploaded source. A fresh real-video smoke test in the development workspace was blocked by an unexpected analytics connection; its payload and necessity were not verified. This check does not establish an actual processing success or a new accuracy score. Verify the current deployment and dependency network behavior before using private footage.
- The candidate ran the V4 single-frame diagnostic on the pedestrian clip at 3.987s: Nano 640 full/focused 16/21 boxes, Nano 960 24/25, Small 640 18/24. At or above 35% confidence the merged sets had 15, 19 and 17 boxes respectively. The Nano 960 focused result also had a probable nested duplicate. These are box counts, not validated crossing accuracy. V5 defaults to full-frame-only Nano 960 with 25% tracker activation; focused mode remains optional. The V5.1 replay totals above are recorded; event-level real-clip accuracy still requires reviewed ground truth. Run the included local comparison tool to measure coverage, not labeled accuracy:

```powershell
cd C:\FlowTrackAI
.\.venv\Scripts\python.exe tools\compare_recall_profiles.py samples\pedestrian.mp4 --start 6 --frames 65 --output eval\coverage_comparison.json
```

- Claude benchmarked actual YOLO26n-seg and YOLO26n-pose exports on reference footage. Segmentation boxes matched 90–94% of detector boxes and pose matched 54–82% (IoU ≥0.5); those are match rates, not counting or keypoint accuracy. The optional weights are not bundled with this release; synthetic tests verify postprocessing math.
- The assessment still requires event-level ground truth for at least two clips, expected vs actual counts, and hosted availability. A higher detection count can include false positives. Do not report coverage as accuracy.
- Actual hardware is reported by the API. The 4 GB Windows CPU may be slow; no guarantee of realtime inference.
- Rotation metadata is rejected; use upright browser-playable MP4. Exact browser/PyAV timestamp alignment should still be checked for variable-frame-rate video.
- Keep reference footage, private renders, raw track/ground-truth files and credentials out of the public repository. The candidate chose public AGPL-3.0 licensing; see LICENSE and Ultralytics model metadata; review third-party notices. Set FLOWTRACK_SOURCE_URL on Railway for the public source link.

## AI assistance and external code

ChatGPT and Claude were both used during development. ChatGPT assisted with the initial architecture, Python/React implementation, debugging and regression tests, evaluation tools, deployment configuration, and iterative UI design. Claude researched model and tracker choices, benchmarked OpenVINO/ONNX and optional visual models, checked detector parity, tested streaming and memory, reviewed and helped fix counting edge cases, and contributed the black Field Monitor frontend, direction/coordinate controls, video validation and extended-upload experiments. The final detector/tracker use Ultralytics-exported pretrained YOLO26 weights, OpenVINO and the trackers ByteTrack implementation; the custom crossing state is implemented in backend/app/pipeline/counting.py and reused for recounting.

The candidate selected the design and deployment approach, ran local and hosted trials, reported observed limitations, and worked through the implementation step by step with the assistants. The candidate must independently review the final code and complete the manual event-label validation and recording. The two-clip accuracy report is not supplied as an assumed or fabricated result; include the actual reviewed report before submission. Update this disclosure if additional AI tools or external examples are used.

## License

AGPL-3.0. See [LICENSE](LICENSE) and [Ultralytics licensing](https://www.ultralytics.com/license). The exported YOLO26 model files originate from Ultralytics. See tools/export_detection_models.py for intended export configuration and metadata.yaml alongside each model. Third-party packages and model artifacts retain their respective notices.
