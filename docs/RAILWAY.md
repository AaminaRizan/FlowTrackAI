# Deploy FlowTrackAI on Railway

## 1. One public source repository

This project uses Ultralytics YOLO26 exported weights. The candidate chose to publish the application source under AGPL-3.0. The LICENSE file is provided; retain package-specific notices and review the upstream licensing conditions at https://www.ultralytics.com/license. The assessment's private reference footage and raw private evidence must never be committed.

For a fresh setup, create an empty public GitHub repository named FlowTrackAI. If the repository is already deployed, use the existing remote and commit only the changed source or documentation; do not recreate it. From the existing project in PowerShell, first inspect your git status and remote. If there is an existing repository with private footage in its commit history, create a fresh clean repository instead of pushing that history. Do not overwrite an unrelated remote.

```powershell
cd C:\FlowTrackAI
git init
git status --short
git remote -v
git add .
git add -f models/yolo26n_640/yolo26n.xml models/yolo26n_640/yolo26n.bin models/yolo26n_640/metadata.yaml
git add -f models/yolo26n_960/yolo26n.xml models/yolo26n_960/yolo26n.bin models/yolo26n_960/metadata.yaml
git add -f models/yolo26s_640/yolo26s.xml models/yolo26s_640/yolo26s.bin models/yolo26s_640/metadata.yaml
git status --short
git ls-files
```

Inspect the staged file list. It must not contain footage, private stills, personal or assessment-private files, model research samples, .venv, node_modules, credentials, or raw ground-truth/track exports. The three exact detection model directories are intentionally tracked; the exported model metadata is included. Ignore optional visual models unless you intentionally publish those too. If you see an unexpected file, unstage it and correct .gitignore before committing; do not push private history.

For the new empty repository:

```powershell
git commit -m "FlowTrackAI assessment release"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/FlowTrackAI.git
git push -u origin main
```

For this assessment the existing repository is https://github.com/AaminaRizan/FlowTrackAI. Replace YOUR-USERNAME for a different account. If origin already exists, check that it is the correct repository before pushing (do not blindly add or replace it).

## 2. Deploy in Railway, no local Docker

1. Connect Railway to GitHub and select **New Project → Deploy from GitHub repo**. Choose your FlowTrackAI repository.
2. Railway detects the root Dockerfile. It builds the React frontend and Python runtime remotely. A single Uvicorn process serves both the API and static frontend on the platform-assigned PORT. Do not make a separate frontend service.
3. In service Variables, add FLOWTRACK_SOURCE_URL with the actual public repository HTTPS URL. This adds a source link to the web app.
4. Keep one replica. Check the actual trial/resource allowance. Use two inference threads on the trial; on a service limited to one CPU, set FLOWTRACK_INFERENCE_THREADS to 1.
5. The included railway.toml configures /api/health. Wait for a successful deployment. Open Settings → Networking → Public Networking → Generate Domain.
6. Open the generated HTTPS domain in a browser. Verify Engine ready · V5.1, then process your own 10–15 second MP4 and confirm live progress, visible boxes/IDs, line edit, updated IN/OUT totals, and source link. Open /api/health to check version 1.5.1. Test a second video and verify fresh counters. Inspect deployment logs and resource usage.

Official references:
- https://docs.railway.com/builds/dockerfiles
- https://docs.railway.com/networking/public-networking
- https://docs.railway.com/networking/public-networking/specs-and-limits
- https://docs.railway.com/pricing/plans
- https://docs.railway.com/pricing/free-plan

Research during development reported a trial with up to 1 GB RAM, 2 vCPU and a one-time $5 grant, and a limited ongoing Free plan. Hosting terms can change; use the actual account dashboard to confirm current limits and free credit. Confirm actual account limits, usage, expiration, and service sleep behavior; the app must remain available to reviewers, and a trial can stop when credits run out. No hosting cost or runtime guarantee is implied. Leave the dashboard/application closed when not testing. If Railway reports an out-of-memory error, first try one inference thread, no focus or optional overlays, and Nano 640 if appropriate; don't exceed your budget without a decision.

The public Docker configuration accepts up to 1080p and caps uploads at 150 MiB, duration at 300 s (5 minutes), decoded frames at 9,000, recount payloads at 64 MiB, and processing at 840 s after decode/processing begins. Claude reported a development measurement with these settings on 2 vCPU: a 299 s, 7,475-frame 720p video took 334 s (45 ms/frame), peaked at 464 MB RAM, returned a 25.6 MB result, and recounted a 14.4 MB payload in 5.2 s. Railway's CPU may be slower, so 9,000 frames leaves room under the 15-minute stream limit. Requests must also finish uploading within 5 minutes, which a 150 MiB file needs about 4 Mbit/s to meet. The host may still have additional upload/proxy limits. Railway documents an HTTP stream limit of 15 minutes with heartbeats; the app's 10-second heartbeats and hard timeout leave a margin. Local development permits 600 s / 500 MiB / 18,000 frames by default. Long videos may be too slow on the host. Docker build and actual deployment have not been run in the development environment; verify real inference through the hosted domain.

If hosted deployment is blocked, notify recruiters before the deadline with a clear explanation and local demo/fallback. Never claim successful hosting until the link actually processes a fresh video.
