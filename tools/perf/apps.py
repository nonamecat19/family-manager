import json
import os
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
BASELINE = ROOT / "docs/performance/app-baseline-v1.json"
MANIFEST = ROOT / "docs/performance/budgets-v1.json"
SIZE_METRICS = ("android_hbc_bytes", "web_js_bytes")
COLD_START_SAMPLES = 10


def app_names():
    return sorted(path.parent.name for path in ROOT.glob("apps/*/app.config.js"))


def app_name(target):
    name = target.removeprefix("app-")
    if name not in app_names():
        raise ValueError(f"unknown app: {name}; expected one of {', '.join(app_names())}")
    return name


def export_environment():
    environment = {key: value for key, value in os.environ.items() if not key.startswith("EXPO_PUBLIC_")}
    environment.update({
        "CI": "1",
        "EXPO_OFFLINE": "1",
        "EXPO_NO_DOTENV": "1",
        "EXPO_NO_TELEMETRY": "1",
        "EXPO_PUBLIC_API_ENV": "production",
        "NODE_ENV": "production",
    })
    return environment


def total_bytes(directory, pattern):
    files = list(directory.rglob(pattern))
    if not files:
        raise ValueError(f"export produced no {pattern} under {directory}")
    return sum(path.stat().st_size for path in files)


def export_sizes(name):
    with tempfile.TemporaryDirectory(prefix=f"fm-export-{name}-") as output:
        command = [
            "pnpm", "exec", "expo", "export",
            "--platform", "android", "--platform", "web",
            "--output-dir", output, "--clear",
        ]
        process = subprocess.run(command, cwd=ROOT / "apps" / name, env=export_environment(), capture_output=True, text=True)
        if process.returncode != 0:
            raise ValueError(f"expo export failed for {name}:\n{(process.stdout + process.stderr)[-4000:]}")
        bundles = Path(output) / "_expo/static/js"
        return {
            "android_hbc_bytes": total_bytes(bundles / "android", "*.hbc"),
            "web_js_bytes": total_bytes(bundles / "web", "*.js"),
        }


def package_id(name):
    config = (ROOT / "apps" / name / "app.config.js").read_text(encoding="utf-8")
    match = re.search(r"android:\s*\{.*?\bpackage:\s*[\"']([\w.]+)[\"']", config, re.DOTALL)
    return match.group(1) if match else None


def adb(*arguments):
    return subprocess.run(["adb", *arguments], capture_output=True, text=True, timeout=60)


def cold_start(name):
    if shutil.which("adb") is None:
        return "skipped: adb is not installed"
    try:
        listing = adb("devices").stdout.splitlines()[1:]
        serials = [line.split()[0] for line in listing if line.split()[1:] == ["device"]]
        if not serials:
            return "skipped: no Android device or emulator"
        serial = serials[0]
        package = package_id(name)
        if package is None:
            return "skipped: no Android package in app.config.js"
        if not adb("-s", serial, "shell", "pm", "path", package).stdout.strip():
            return f"skipped: {package} is not installed on the device"
        samples = []
        for _ in range(COLD_START_SAMPLES):
            adb("-s", serial, "shell", "am", "force-stop", package)
            started = adb("-s", serial, "shell", "am", "start", "-W", "-n", f"{package}/.MainActivity")
            match = re.search(r"^TotalTime:\s*(\d+)", started.stdout, re.MULTILINE)
            if match is None:
                return "skipped: am start reported no TotalTime"
            samples.append(int(match.group(1)))
    except (OSError, subprocess.TimeoutExpired) as error:
        return f"skipped: {error}"
    return f"median={statistics.median(samples):g} ms n={len(samples)} (reported only; the installed build is not verified against HEAD)"


def read_baseline():
    if not BASELINE.exists():
        return {"baseline_version": 1, "apps": {}}
    return json.loads(BASELINE.read_text(encoding="utf-8"))


def allowed_growth_percent():
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    return manifest["metrics"]["release_export_mb"]["max_regression_percent"]


def record(target):
    name = app_name(target)
    head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
    sizes = export_sizes(name)
    baseline = read_baseline()
    baseline["apps"][name] = {"commit": head, **sizes}
    BASELINE.write_text(json.dumps(baseline, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"{name}: recorded {sizes} at {head}")
    return 0


def check(target):
    name = app_name(target)
    recorded = read_baseline()["apps"].get(name)
    if recorded is None:
        raise ValueError(f"no recorded baseline for {name}; run: perf.py record app-{name}")
    sizes = export_sizes(name)
    limit = allowed_growth_percent()
    failures = []
    for metric in SIZE_METRICS:
        base, value = recorded[metric], sizes[metric]
        delta = value - base
        percent = delta / base * 100
        print(f"{name} {metric}: baseline={base} candidate={value} delta={delta:+d} ({percent:+.2f}%) limit=+{limit}% n=1 baseline_commit={recorded['commit'][:12]}")
        if percent > limit:
            failures.append(f"{name} {metric}: growth {percent:.2f}% exceeds {limit}%")
    print(f"{name} android_cold_start: {cold_start(name)}")
    if failures:
        for failure in failures:
            print(f"FAIL: {failure}", file=sys.stderr)
        return 1
    print(f"app-{name}: PASS")
    return 0
