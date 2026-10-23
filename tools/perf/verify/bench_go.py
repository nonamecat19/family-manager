import json
import os
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
SCRIPT = Path(__file__).resolve().parent / "check-go.sh"


def timed(jobs, cache):
    environment = dict(os.environ, CHECK_GO_JOBS=str(jobs))
    if cache:
        environment["GOCACHE"] = cache
    load = os.getloadavg()[0]
    started = time.monotonic()
    process = subprocess.run(["bash", str(SCRIPT)], cwd=ROOT, env=environment, capture_output=True, text=True)
    seconds = round(time.monotonic() - started, 1)
    if process.returncode != 0:
        raise ValueError(f"check-go failed with jobs={jobs}:\n{(process.stdout + process.stderr)[-4000:]}")
    return seconds, round(load, 1)


def run(samples):
    results = {}
    for kind in ("cold", "warm"):
        for index in range(samples):
            order = (1, 4) if index % 2 == 0 else (4, 1)
            for jobs in order:
                if kind == "cold":
                    with tempfile.TemporaryDirectory(prefix="fm-gocache-") as cache:
                        seconds, load = timed(jobs, cache)
                else:
                    seconds, load = timed(jobs, None)
                results.setdefault(f"{kind}_jobs{jobs}", []).append(seconds)
                print(f"{kind} jobs={jobs} seconds={seconds} load_before={load}", flush=True)
    for name, values in sorted(results.items()):
        print(f"{name}: median={statistics.median(values)} samples={json.dumps(values)}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(run(int(sys.argv[1]) if len(sys.argv) > 1 else 3))
    except ValueError as error:
        print(f"error: {error}", file=sys.stderr)
        sys.exit(1)
