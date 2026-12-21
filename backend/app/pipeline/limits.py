"""Configurable local resource ceilings; not the assessment's minimum."""
import os

MAX_FILE_SIZE = int(os.getenv("FLOWTRACK_MAX_UPLOAD_MB", "150")) * 1024 * 1024
MAX_DURATION = float(os.getenv("FLOWTRACK_MAX_DURATION_SECONDS", "180"))
MAX_FRAMES = int(os.getenv("FLOWTRACK_MAX_FRAMES", "12000"))
MAX_WIDTH = 1280
MAX_HEIGHT = 720
MAX_RECOUNT_BYTES = int(os.getenv("FLOWTRACK_MAX_RECOUNT_MB", "32")) * 1024 * 1024
