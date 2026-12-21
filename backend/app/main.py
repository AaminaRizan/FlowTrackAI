
import asyncio
import json
import logging
import math
import shutil
import tempfile
import threading

from pathlib import Path

from fastapi import (
    FastAPI,
    UploadFile,
    File,
    Form,
    HTTPException,
)

from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles

from .pipeline.detector import (
    PersonDetector,
    DetectorConfig,
)

from .pipeline.focus import FocusDetector, FocusRegion
from .pipeline.tracking import TrackerConfig
from .pipeline.counting import CountingLine, POLICIES, DEFAULT_PROFILE
from .pipeline.limits import MAX_DURATION, MAX_FRAMES, MAX_RECOUNT_BYTES, MAX_WIDTH, MAX_HEIGHT
from .pipeline.annotations import installed_model, VisualAnnotator
import os
import platform

from .pipeline.processor import (
    VideoProcessor,
    ProcessorConfig,
    ProcessingCancelled,
    ProcessingTimeout,
)

from .pipeline.video import (
    VideoReader,
    VideoValidationError,
    MAX_FILE_SIZE,
)


logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("flowtrack")

app = FastAPI(
    title="FlowTrackAI API",
    description=(
        "People detection, tracking and "
        "bidirectional counting."
    ),
    version="1.5.0",
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"

MODEL_CONFIGS = {
    "yolo26n_640": {
        "name": "YOLO26 Nano 640",
        "height": 384,
        "width": 640,
        "description": "Fast baseline model",
    },
    "yolo26n_960": {
        "name": "YOLO26 Nano 960",
        "height": 544,
        "width": 960,
        "description": "Higher resolution model",
    },
    "yolo26s_640": {
        "name": "YOLO26 Small 640",
        "height": 384,
        "width": 640,
        "description": "Larger detection model",
    },
}


# Only one video-processing job at a time.
job_lock = threading.Lock()

# Cache one compiled model to limit memory use.
detector_cache = {}


def get_detector(model_name, confidence=0.15):
    cache_key = (model_name, confidence)

    if cache_key in detector_cache:
        return detector_cache[cache_key]

    config = MODEL_CONFIGS[model_name]

    detector_cache.clear()

    detector = PersonDetector(
        DetectorConfig(
            model_name=model_name,
            height=config["height"],
            width=config["width"],
            confidence=confidence,
            iou_threshold=0.7,
            threads=max(1,min(4,int(os.getenv("FLOWTRACK_INFERENCE_THREADS","2")))),
        )
    )

    detector.warmup()

    detector_cache[cache_key] = detector

    return detector


def encode_message(data):
    return (
        json.dumps(
            data,
            allow_nan=False,
            separators=(",", ":"),
        ) + "\n"
    )


@app.get("/")
def root():
    if (FRONTEND_DIST / "index.html").is_file():
        return FileResponse(FRONTEND_DIST / "index.html", headers={"Cache-Control":"no-cache"})
    return {
        "application": "FlowTrackAI",
        "version": "1.5.0",
        "documentation": "/docs",
    }


@app.get("/api/health")
def health():
    return {
        "status": "healthy",
        "version": "1.5.0",
        "busy": job_lock.locked(),
    }


@app.get("/api/models")
def models():
    return {
        "default": "yolo26n_960",
        "source_url": os.getenv("FLOWTRACK_SOURCE_URL",""),
        "limits": {"max_duration": MAX_DURATION, "max_bytes": MAX_FILE_SIZE, "max_frames": MAX_FRAMES, "recount_bytes": MAX_RECOUNT_BYTES, "max_width": MAX_WIDTH, "max_height": MAX_HEIGHT},
        "visuals": {kind: installed_model(kind) is not None for kind in ("mask","pose")},
        "models": [
            {
                "id": model_id,
                **config,
            }
            for model_id, config in MODEL_CONFIGS.items()
        ],
    }


@app.post("/api/process")
async def process_video(
    video: UploadFile = File(...),
    model: str = Form("yolo26n_960"),
    confidence: float = Form(0.15),
    focus_region: str = Form(""),
    track_activation: float = Form(0.25),
    masks: bool = Form(False),
    pose: bool = Form(False),
    x1: float = Form(0.1),
    y1: float = Form(0.5),
    x2: float = Form(0.9),
    y2: float = Form(0.5),
    band: float = Form(10.0),
    entry_side: int = Form(1),
    counter_profile: str = Form(DEFAULT_PROFILE),
    anchor_mode: str = Form("bottom"),
):

    if model not in MODEL_CONFIGS:
        await video.close()
        raise HTTPException(
            status_code=400,
            detail="Unknown detection model.",
        )

    if not math.isfinite(confidence) or not 0.05 <= confidence <= 0.5:
        await video.close()
        raise HTTPException(status_code=400, detail="Confidence must be between 0.05 and 0.50.")
    if not math.isfinite(track_activation) or not .15 <= track_activation <= .7:
        await video.close()
        raise HTTPException(status_code=400, detail="Track activation must be between 0.15 and 0.70.")
    region = None
    if focus_region:
        try:
            values = json.loads(focus_region)
            if not isinstance(values,list) or len(values)!=4 or any(type(v) not in (int,float) for v in values):
                raise ValueError("Expected four numeric focus coordinates.")
            region = FocusRegion(*values)
        except (ValueError,TypeError,OverflowError) as error:
            await video.close()
            raise HTTPException(status_code=400, detail=f"Invalid focus region: {error}") from error
    kinds = [kind for kind, enabled in (("mask",masks),("pose",pose)) if enabled]
    for kind in kinds:
        if installed_model(kind) is None:
            await video.close()
            raise HTTPException(status_code=400, detail=f"Optional {kind} model has not been installed.")

    if counter_profile not in POLICIES or anchor_mode not in ("bottom","center"):
        await video.close()
        raise HTTPException(status_code=400, detail="Unknown crossing profile or anchor.")

    coordinates = [x1, y1, x2, y2]

    if not all(
        math.isfinite(value)
        and 0 <= value <= 1
        for value in coordinates
    ):
        await video.close()
        raise HTTPException(
            status_code=400,
            detail="Invalid counting line coordinates.",
        )

    if x1 == x2 and y1 == y2:
        await video.close()
        raise HTTPException(
            status_code=400,
            detail="Counting line must have two distinct points.",
        )

    if not math.isfinite(band) or not 1 <= band <= 100:
        await video.close()
        raise HTTPException(
            status_code=400,
            detail="Invalid counting band.",
        )

    if entry_side not in (-1, 1):
        await video.close()
        raise HTTPException(
            status_code=400,
            detail="Invalid entry direction.",
        )

    filename = video.filename or ""

    if not filename.lower().endswith(".mp4"):
        await video.close()
        raise HTTPException(
            status_code=400,
            detail="Only MP4 videos are supported.",
        )

    if not job_lock.acquire(blocking=False):
        await video.close()
        raise HTTPException(
            status_code=429,
            detail=(
                "Another video is being processed. "
                "Please try again shortly."
            ),
        )

    temp_dir = None

    try:
        temp_dir = Path(
            tempfile.mkdtemp(prefix="flowtrack_")
        )

        video_path = temp_dir / "upload.mp4"

        total_bytes = 0

        with video_path.open("wb") as output:

            while True:

                chunk = await video.read(
                    1024 * 1024
                )

                if not chunk:
                    break

                total_bytes += len(chunk)

                if total_bytes > MAX_FILE_SIZE:
                    raise HTTPException(
                        status_code=413,
                        detail=f"Video exceeds {MAX_FILE_SIZE // (1024 * 1024)} MB.",
                    )

                output.write(chunk)

        reader = await asyncio.to_thread(
            VideoReader,
            video_path,
        )

        metadata = reader.metadata

        if region:
            a,b,c,d = region.pixels(metadata.width,metadata.height)
            if c-a<32 or d-b<32:
                raise HTTPException(status_code=400, detail="Focus region must be at least 32 pixels wide and tall.")
        line = CountingLine(
            start=(
                x1 * metadata.width,
                y1 * metadata.height,
            ),
            end=(
                x2 * metadata.width,
                y2 * metadata.height,
            ),
            band=band,
            entry_side=entry_side,
        )

    except BaseException as error:

        if temp_dir is not None:
            shutil.rmtree(
                temp_dir,
                ignore_errors=True,
            )

        job_lock.release()

        if isinstance(error, VideoValidationError):
            raise HTTPException(
                status_code=400,
                detail=str(error),
            ) from error

        raise

    finally:
        await video.close()

    loop = asyncio.get_running_loop()

    queue = asyncio.Queue()

    cancel_event = threading.Event()

    def send(data):
        loop.call_soon_threadsafe(
            queue.put_nowait,
            data,
        )

    def worker():

        try:
            send({
                "type": "status",
                "status": "loading_model",
                "message": "Loading detection model.",
            })

            if cancel_event.is_set():
                return

            detector = get_detector(model, confidence)
            if region is not None:
                detector = FocusDetector(detector,region)
            annotator = VisualAnnotator(kinds) if kinds else None

            processing_limit=max(300,float(os.getenv("FLOWTRACK_MAX_PROCESSING_SECONDS","3600")), metadata.total_frames*(4.0 if region else 2.0)+120)
            host_limit=float(os.getenv("FLOWTRACK_HARD_TIMEOUT_SECONDS","0"))
            if host_limit>0:
                processing_limit=min(processing_limit,host_limit)
            processor = VideoProcessor(
                detector=detector,
                tracker_config=TrackerConfig(activation_threshold=track_activation,high_confidence_threshold=track_activation),
                annotator=annotator,
                config=ProcessorConfig(
                    max_processing_seconds=processing_limit,
                    enforce_video_limits=True,
                    counter_profile=counter_profile,
                    anchor_mode=anchor_mode,
                ),
            )

            result = processor.process(
                video_path,
                line,
                progress_callback=send,
                cancel_event=cancel_event,
            )

            result["model"] = model
            result["confidence"] = confidence
            result["visuals"] = kinds
            result["focus_region"] = region.as_list() if region else None
            result["track_activation"] = track_activation
            result["hardware"] = {"device":"CPU","processor":platform.processor() or platform.machine(),"logical_cpus":os.cpu_count()}

            send({
                "type": "result",
                "data": result,
            })

        except ProcessingCancelled:
            logger.info("Processing cancelled.")

        except ProcessingTimeout:
            send({
                "type": "error",
                "message": (
                    "Processing timed out. "
                    "Try a shorter video."
                ),
            })

        except VideoValidationError as error:
            send({
                "type": "error",
                "message": str(error),
            })

        except Exception:
            logger.exception("Processing failed.")

            send({
                "type": "error",
                "message": "Video processing failed.",
            })

        finally:
            shutil.rmtree(
                temp_dir,
                ignore_errors=True,
            )

            job_lock.release()

            send(None)

    async def stream():

        worker_task = asyncio.create_task(
            asyncio.to_thread(worker)
        )

        try:
            while True:

                try:
                    message = await asyncio.wait_for(
                        queue.get(),
                        timeout=10,
                    )

                except asyncio.TimeoutError:
                    yield encode_message({
                        "type": "heartbeat",
                    })

                    continue

                if message is None:
                    break

                yield encode_message(message)

        finally:
            cancel_event.set()

            # The worker owns temporary file cleanup
            # and releases the processing lock.
            if worker_task.done():
                worker_task.result()

    return StreamingResponse(
        stream(),
        media_type="application/x-ndjson",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
from backend.app.api.recount import router as recount_router
app.include_router(recount_router)

# Serve the compiled React app and API under the same origin in production.
# Development continues to use the Vite proxy; no second production process.
if FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="web")
