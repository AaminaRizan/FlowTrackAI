
import json
import time

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, ValidationError
from typing import Literal

from backend.app.pipeline.recount import recount_video


router = APIRouter(prefix="/api")

from backend.app.pipeline.limits import MAX_RECOUNT_BYTES, MAX_FRAMES
MAX_PAYLOAD_BYTES = MAX_RECOUNT_BYTES


class PersonData(BaseModel):

    track_id: int
    xyxy: tuple[float, float, float, float]
    confidence: float = Field(ge=0, le=1)
    anchor: tuple[float, float]


class FrameData(BaseModel):

    frame_index: int = Field(ge=0)
    timestamp: float = Field(ge=0)
    people: list[PersonData]


class RecountRequest(BaseModel):

    width: int = Field(gt=0, le=1920)
    height: int = Field(gt=0, le=1920)

    x1: float = Field(ge=0, le=1)
    y1: float = Field(ge=0, le=1)
    x2: float = Field(ge=0, le=1)
    y2: float = Field(ge=0, le=1)

    band: float = Field(default=10, gt=0, le=100)
    entry_side: Literal[-1, 1] = 1
    counter_profile: Literal["baseline","balanced","strict","occlusion"] = "occlusion"
    anchor_mode: Literal["bottom","center"] = "bottom"

    frames: list[FrameData] = Field(
        min_length=1,
        max_length=MAX_FRAMES,
    )


@router.post("/recount")
async def recount(request: Request):

    body = bytearray()

    async for chunk in request.stream():

        if len(body) + len(chunk) > MAX_PAYLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Recount payload exceeds the configured size limit.",
            )

        body.extend(chunk)

    try:
        payload = RecountRequest.model_validate(
            json.loads(body)
        )

    except (ValueError, ValidationError):
        raise HTTPException(
            status_code=422,
            detail="Invalid recount request data.",
        )

    start = time.perf_counter()

    try:
        result = recount_video(
            frames=[
                frame.model_dump()
                for frame in payload.frames
            ],
            width=payload.width,
            height=payload.height,
            x1=payload.x1,
            y1=payload.y1,
            x2=payload.x2,
            y2=payload.y2,
            band=payload.band,
            entry_side=payload.entry_side,
            counter_profile=payload.counter_profile,
            anchor_mode=payload.anchor_mode,
        )

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )

    result["processing_seconds"] = round(
        time.perf_counter() - start,
        4,
    )

    return result
