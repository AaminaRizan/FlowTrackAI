# Evaluation protocol

The assessment's priority is accurate bidirectional crossings, not simply the number of boxes on screen. Ground truth must come from human review of actual footage, independently of the software's predictions.

## First run

1. Open FlowTrackAI and import a single continuous video, such as the pedestrian reference clip.
2. Put a line across a real walking route, away from major occlusions where possible. Confirm IN and OUT arrow meanings. For a controlled comparison to the previous run, keep its exact line and direction.
3. Open **Manual validation**. All predicted tracks, crossing markers and counts are hidden. Review the entire video at 0.5× or step through it. Count a person when their feet (or estimated floor position if hidden) complete a crossing of the finite segment from one side to the other. Don't count a person merely appearing on one side, standing on the line, turning back without crossing, or crossing an extension beyond the endpoints. A genuine return crossing is another event.
4. Pause/seek to the crossing time and press **+ Mark IN** or **+ Mark OUT** once per actual person. Multiple people can cross at the same time: mark each individually. Remove any mistakes with the X. Confirm you reviewed the entire clip, then **Save ground truth**.
5. Close Manual validation without changing the boundary or direction. Use Nano 960, confidence 15%, track activation 25%, Occlusion-aware, bottom-center and 10px for the first comparison (starting configuration only). Leave optional pose and silhouettes off.
6. Select **Count people**, and when complete expand **Crossings** and select **Export tracking JSON**. The files share the clip name. Recounting with another policy, tolerance or anchor needs no new inference.

## Compare cached tracks

Run in the project root (replace the paths if your browser saves downloads elsewhere).

```powershell
.\.venv\Scripts\python.exe tools\evaluate_tracks.py --truth "$HOME\Downloads\pedestrian.ground-truth.json" --tracks "$HOME\Downloads\pedestrian.tracks.json" --out eval\pedestrian_comparison.csv
```

The CLI checks video metadata, line/direction, full-clip temporal coverage and review status. The comparator evaluates the selected confirmation policies, pixel tolerances and anchors against the same tracks. The CSV includes manually expected and automatically actual IN/OUT counts, absolute count error, matched events, extra events, missed events, precision, recall and F1. The associated details JSON includes each match, missed label and extra crossing.

Events are matched one-to-one in the same direction within ±0.6 seconds. This matching is approximate: close crossings cannot be distinguished by person identity from timestamp alone. Review ambiguous matches against footage. A score of zero on a nonempty reference is not a passing result, and a score of one on an empty clip does not demonstrate counting ability.

## Model and holdout comparisons

First choose a confirmation policy and anchor/tolerance based on the tuning clip. If missed detections or lost IDs remain, process that *same* video with the other detection models or a hand-picked confidence threshold; export each run separately (rename the file so it isn't confused with the prior run). Compare on the same human labels, not on the number of boxes.

For an independent holdout video, record labels before running analysis. Use the chosen fixed settings, e.g., if the selected configuration is Confirmed, 10px, bottom-center:

```powershell
.\.venv\Scripts\python.exe tools\evaluate_tracks.py --truth "$HOME\Downloads\cctv.ground-truth.json" --tracks "$HOME\Downloads\cctv.tracks.json" --profile balanced --band 10 --anchor bottom --out eval\cctv_holdout.csv
```

Report expected vs actual IN/OUT on at least two clips, plus selected model, inference runtime/hardware, event error and limitations. Never publish private reference videos or stills. Review whether track exports contain any assessment-private information before publishing; aggregate results and necessary annotations are enough to demonstrate your work.

## V4 small-person experiments

Use the sampled-frame diagnostic in the main README first. For full counting verification, compare a run with no focus to one with the selected focus region on the same manually labeled boundary. Record model, detector confidence, track activation and region alongside counts. The evaluator includes those settings in its rows. Do not use the number of extra per-frame detections as evidence of counting accuracy, and retain the no-focus configuration for independent testing.
