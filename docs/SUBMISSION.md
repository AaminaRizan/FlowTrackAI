# Submission checklist

Prioritize the mandatory assessment over experiments. The supplied research is documented, and unit tests are not claimed as real count accuracy.

## Now: deploy and validate
- Extract this source update into C:\FlowTrackAI. Preserve .venv, existing models and samples.
- Stop old Vite/backend processes. Double-click run_local.bat or run it from PowerShell. Open http://127.0.0.1:8000.
- Confirm Engine ready · V5.1. Use the same configuration on the public host and local tests: Nano 960, detector confidence 15%, track activation 25%, Occlusion-aware, bottom-center, 10px tolerance, focus and visual models OFF. These are provisional choices, not proven optimal.
- Follow [RAILWAY.md](RAILWAY.md). Start the remote deployment build before labeling the clips.

## Next: two real-clip accuracy checks
Use two distinct, continuous shots. The suggested private clips are samples/cctv_08-23.mp4 (source 8–23 s) and samples/walking_16.6-31.mp4 (source 16.6–31 s). They contain different viewpoints and motion. The pedestrian clip remains useful for documenting heavy occlusion. Label the two chosen clips before examining their results. Place the finite line across actual pedestrian motion, not across a wall or foreground objects. Use the coordinate inputs if helpful, then select one of the entry-direction buttons. For the 1280×720 CCTV clip, a starting boundary to review visually is (370,380) to (1010,662), with the entry arrow pointing up/right; for the 1280×720 walking clip, try (80,540) to (1200,540), entry up. These are candidate virtual boundaries chosen from sampled frames, not automatic or verified optimal placements. Adjust before labeling if needed. Use two distinct file names. Do not commit the input clips.

For each:
1. Import the video; position the correct line and entry direction before analysis.
2. Open **Manual validation**. Play slowly, pause/step and mark every real completed IN or OUT crossing at its time. Do not count people who appear on the other side, turn back or cross beyond the ends of the segment. Mark review complete; Save ground truth.
3. Close manual mode. Keep the line/direction unchanged. Analyze once. Review counted events, note any misses (occlusion or lost ID) and extras (duplicate ID or anchor jitter).
4. Expand Crossings → Export tracking JSON. Keep both exports. Clear any selected track before exporting and do not change the line or entry direction after saving ground truth.

Use **two independent clips**. You may tune countdown parameters on the first (no extra detector inference required) but hold those settings fixed for the second; document the decision. No need for a broad grid search at this stage.

Put the four exported JSONs in one dedicated folder, for example Downloads/FlowTrackValidation. Run:

```powershell
cd C:\FlowTrackAI
.\.venv\Scripts\python.exe tools\submission_report.py --folder "$HOME\Downloads\FlowTrackValidation"
```

Use a dedicated folder if there are older exports with conflicting names. The script requires at least two complete reviewed pairs, matches metadata/boundary and events, and generates eval/TEST_SUMMARY.md. It also creates outputs/submission_report_details.json (private, ignored by Git); use that to inspect missed or extra events. Replace REVIEW REQUIRED comments in the report with your actual observations before committing the summary. Do not publish raw private tracks, private frames or videos.

## Record a 2–3 minute demonstration

Suggested recording outline, with real live footage:
- 0:00–0:15: Show public URL, import the video, explain counting line and entry direction.
- 0:15–0:45: Show actual processing progress and hardware/model details (if slow, record the start and edit only the intervening waiting time; clearly disclose the cut).
- 0:45–1:20: Annotated playback, per-person IDs, IN/OUT totals, seek backward and forward.
- 1:20–1:45: Move the boundary or swap direction; show recount without re-running inference.
- 1:45–2:15: Explain the deadband, confirmed side, median anchor and finite segment; show the actual test summary for two clips including failures.
- 2:15–2:40: New upload resets state. Mention limitations and AI assistance.

Use only authorized footage in a reviewer-accessible recording, not publicly shared reference footage. Verify the video link's permissions for the recruitment team.

## Email submission (replace labels with actual URLs)

Hi Webtezza Team,

Please find my AI Developer Intern assessment submission:

- Hosted application: [actual verified URL]
- Source repository and README: [actual public repo URL]
- Test summary: [actual report URL]
- Screen recording: [actual private/unlisted reviewer-accessible URL]

The application uses CPU-based YOLO26/OpenVINO detection, ByteTrack and a custom bidirectional crossing counter. I have included the measured results, known limitations and disclosure of AI assistance in the repository.

Thank you for the opportunity.

## Interview preparation

Know the purpose of each file:
- detector.py: letterbox, model execution, decode, person class and NMS.
- focus.py / dedup.py: optional crop, restore coordinates and merge.
- tracking.py: per-video ByteTrack instance, stable IDs.
- counting.py: signed distances, tolerance, pending side confirmation, finite line test, repeated genuine crossings.
- processor.py: per-frame orchestration, progress, timestamps, thumbnails.
- recount.py: same rule replayed on saved tracks.
- frontend: browser decodes local video; canvas uses timestamp and scales boxes to frames, and count totals follow the selected playhead.
- Dockerfile: frontend is built once, Uvicorn serves API + compiled static frontend, no second process.

Practice one live modification: change the confirmation observations or the tolerance in the UI, then modify the corresponding rule with a unit test. Be honest about AI-assisted implementation and about what you tested yourself.

## Checklist
- [ ] Hosted URL verified with new live inference, not merely an upload page
- [ ] Public repo verified with README, LICENSE, source and model files
- [ ] Real IN/OUT expected vs actual results for two clips + observations
- [ ] Recorded 2–3 minute demo, accessible to reviewer
- [ ] AI disclosure reviewed for accuracy
- [ ] All links in one response before deadline
- [ ] Railway availability/usage monitored through recruitment
