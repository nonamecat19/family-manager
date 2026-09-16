import hashlib
import json
import os
import platform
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
CACHE_FORMAT = 1
ROOT_INPUT_PATTERNS = (
    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc", "turbo.json", ".nvmrc", ".node-version",
    "tsconfig*.json", "babel.config.*", "metro.config.*", "tailwind.config.*", "postcss.config.*", "patches/**",
)
ENV_PREFIXES = ("EXPO_", "NODE_", "BABEL_", "METRO_", "REACT_NATIVE_", "RN_", "TAILWIND", "NATIVEWIND", "BROWSERSLIST", "HERMES")
ENV_NAMES = ("CI",)
ENV_READ = re.compile(r"process\.env\.([A-Za-z_][A-Za-z0-9_]*)")


DEVELOPER_TOOL_APPS = ("storybook",)


def app_names():
    return sorted(path.parent.name for path in ROOT.glob("apps/*/app.config.js") if path.parent.name not in DEVELOPER_TOOL_APPS)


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


def build_export_sizes(name):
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


def cache_enabled():
    return not os.environ.get("CI") and os.environ.get("FM_PERF_CACHE", "on") != "off"


def cache_directory():
    return Path(os.environ.get("FM_PERF_CACHE_DIR") or Path.home() / ".cache/fm-perf")


def workspace_directories():
    globs = []
    inside = False
    for line in (ROOT / "pnpm-workspace.yaml").read_text(encoding="utf-8").splitlines():
        if line and not line.startswith((" ", "\t", "-")):
            inside = line.strip() == "packages:"
            continue
        if inside and line.strip().startswith("- "):
            globs.append(line.strip()[2:].strip().strip("\"'"))
    directories = {}
    for pattern in globs:
        for path in sorted(ROOT.glob(pattern)):
            manifest = path / "package.json"
            if manifest.is_file():
                directories[json.loads(manifest.read_text(encoding="utf-8"))["name"]] = path
    return directories


def dependency_closure(name):
    directories = workspace_directories()
    start = ROOT / "apps" / name
    seen = {start}
    pending = [start]
    while pending:
        manifest = json.loads((pending.pop() / "package.json").read_text(encoding="utf-8"))
        for field in ("dependencies", "devDependencies", "peerDependencies", "optionalDependencies"):
            for dependency, version in (manifest.get(field) or {}).items():
                path = directories.get(dependency)
                if path is not None and str(version).startswith("workspace:") and path not in seen:
                    seen.add(path)
                    pending.append(path)
    return sorted(path.relative_to(ROOT).as_posix() for path in seen)


def listed_files(pathspecs):
    listing = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", *pathspecs],
        cwd=ROOT, capture_output=True, check=True,
    ).stdout.decode()
    return sorted(set(filter(None, listing.split("\0"))))


def tool_version(command, directory=ROOT):
    process = subprocess.run(command, cwd=directory, capture_output=True, text=True)
    return process.stdout.strip() if process.returncode == 0 else f"unavailable: exit {process.returncode}"


def environment_inputs(name, files):
    names = set(ENV_NAMES)
    for relative in files:
        if relative.endswith((".js", ".cjs", ".mjs")) and relative.startswith((f"apps/{name}/", "packages/config/")):
            path = ROOT / relative
            if path.is_file():
                names.update(ENV_READ.findall(path.read_text(encoding="utf-8", errors="replace")))
    return {key: value for key, value in sorted(export_environment().items()) if key in names or key.startswith(ENV_PREFIXES)}


def export_key(name):
    directories = dependency_closure(name)
    roots = listed_files([f":(glob){pattern}" for pattern in ROOT_INPUT_PATTERNS])
    files = sorted(set(listed_files(directories) + roots + ["tools/perf/apps.py"]))
    digest = hashlib.sha256()

    def feed(label, value):
        encoded = value if isinstance(value, bytes) else str(value).encode()
        digest.update(f"{label}\0{len(encoded)}\0".encode())
        digest.update(encoded)

    feed("format", CACHE_FORMAT)
    feed("app", name)
    feed("closure", "\n".join(directories))
    for relative in files:
        path = ROOT / relative
        if path.is_symlink():
            feed(f"link:{relative}", os.readlink(path))
        elif path.is_file():
            feed(f"file:{relative}", path.read_bytes())
        else:
            feed(f"missing:{relative}", "")
    feed("environment", json.dumps(environment_inputs(name, files), sort_keys=True))
    feed("node", tool_version(["node", "--version"]))
    feed("pnpm", tool_version(["pnpm", "--version"]))
    feed("expo", tool_version(["node", "-p", "require(require.resolve('expo/package.json', { paths: [process.cwd()] })).version"], ROOT / "apps" / name))
    feed("platform", f"{platform.system()} {platform.machine()}")
    return digest.hexdigest()


def store(entry, record):
    entry.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=entry.parent, prefix=f".{entry.stem}-", suffix=".tmp", delete=False, encoding="utf-8") as stream:
        json.dump(record, stream, sort_keys=True)
    os.replace(stream.name, entry)


def export_sizes(name):
    if not cache_enabled():
        print(f"{name} export: fresh build, cache disabled")
        return build_export_sizes(name)
    key = export_key(name)
    entry = cache_directory() / f"{name}-{key}.json"
    if entry.is_file():
        cached = json.loads(entry.read_text(encoding="utf-8"))
        sizes = cached.get("sizes", {})
        if cached.get("format") == CACHE_FORMAT and cached.get("key") == key and all(isinstance(sizes.get(metric), int) for metric in SIZE_METRICS):
            print(f"{name} export: cache hit key={key[:16]} built_at={cached.get('commit', '')[:12]}")
            return {metric: sizes[metric] for metric in SIZE_METRICS}
    sizes = build_export_sizes(name)
    if export_key(name) != key:
        print(f"{name} export: fresh build; inputs changed during the build, not cached")
        return sizes
    commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    store(entry, {"format": CACHE_FORMAT, "key": key, "app": name, "sizes": sizes, "commit": commit})
    print(f"{name} export: fresh build, cached key={key[:16]}")
    return sizes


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
    sizes = build_export_sizes(name)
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
