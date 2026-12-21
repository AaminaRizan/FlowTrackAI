
from pathlib import Path
import time
import numpy as np
import openvino as ov
import psutil

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "models"

CONFIGS = [
    ("yolo26n_640", 384, 640),
    ("yolo26n_960", 544, 960),
    ("yolo26s_640", 384, 640),
]

core = ov.Core()
process = psutil.Process()

print("Available devices:", core.available_devices)

for name, height, width in CONFIGS:
    print("\n" + "=" * 50)
    print("Testing:", name)
    print("=" * 50)

    try:
        xml_path = next((MODELS / name).glob("*.xml"))

        model = core.read_model(str(xml_path))
        model.reshape([1, 3, height, width])

        compiled = core.compile_model(
            model,
            "CPU",
            {
                "PERFORMANCE_HINT": "LATENCY",
                "INFERENCE_NUM_THREADS": 2,
            },
        )

        image = np.zeros(
            (1, 3, height, width),
            dtype=np.float32,
        )

        compiled([image])

        timings = []

        for _ in range(5):
            start = time.perf_counter()
            result = compiled([image])
            timings.append(
                (time.perf_counter() - start) * 1000
            )

        output = result[compiled.output(0)]
        median_ms = float(np.median(timings))
        memory_mb = process.memory_info().rss / (1024 ** 2)

        print("Input shape:", image.shape)
        print("Output shape:", output.shape)
        print("Output dtype:", output.dtype)
        print("Valid values:", np.isfinite(output).all())
        print(f"Median inference: {median_ms:.2f} ms")
        print(f"Inference FPS: {1000 / median_ms:.2f}")
        print(f"Process RAM: {memory_mb:.2f} MB")
        print("STATUS: SUCCESS")

        del output, result, compiled, model

    except Exception as error:
        print("STATUS: FAILED")
        print(type(error).__name__, str(error))

print("\nVerification finished.")
