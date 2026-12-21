"""Configurable local resource ceilings; not the assessment's minimum."""
import os

MAX_FILE_SIZE = int(os.getenv("FLOWTRACK_MAX_UPLOAD_MB", "500")) * 1024 * 1024
MAX_DURATION = float(os.getenv("FLOWTRACK_MAX_DURATION_SECONDS", "600"))
MAX_FRAMES = int(os.getenv("FLOWTRACK_MAX_FRAMES", "18000"))
# The detector resizes every frame to its own input size, so 1080p only costs decode time.
MAX_WIDTH = int(os.getenv("FLOWTRACK_MAX_WIDTH", "1920"))
MAX_HEIGHT = int(os.getenv("FLOWTRACK_MAX_HEIGHT", "1080"))
MAX_RECOUNT_BYTES = int(os.getenv("FLOWTRACK_MAX_RECOUNT_MB", "128")) * 1024 * 1024
