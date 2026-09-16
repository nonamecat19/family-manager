import argparse
import hashlib
import json
import os
import platform
import re
import statistics
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True

import apps
import context
import report


ROOT = Path(__file__).resolve().parents[2]
PERF = Path(__file__).resolve().parent
FIXTURES = PERF / "fixtures"
MANIFEST = ROOT / "docs/performance/budgets-v1.json"
BASELINE = ROOT / "docs/performance/baseline-v1.json"
GO_CHECKS = {
    "telemetry-go": [
        ("libs/go/database", "^TestTelemetry", "."),
        ("libs/go/events", "^TestTelemetry", "."),
        ("libs/go/rpc", "^TestTelemetry", "."),
    ],
    "workers": [
        ("libs/go/events", "^TestBacklog", "."),
        ("services/family", "^TestBacklog", "./internal/outbox"),
        ("services/notifications", "^TestBacklog", "./internal/notify"),
        ("services/tasks", "^TestBacklog", "./internal/schedule"),
        ("services/tasks", "^TestBacklog", "./internal/calsync"),
        ("services/telegram", "^TestBacklog", "./internal/scheduler"),
    ],
}
BACKLOG_LINE = re.compile(r"perf: (\w+) backlog=(\d+) seconds=([\d.]+) errors=(\d+)")


def read_json(path):
    with path.open(encoding="utf-8") as stream:
        return json.load(stream)


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def fixture_data(size, count):
    rows = []
    for index in range(count):
        rows.append({
            "id": f"{size}-{index:05d}",
            "title": f"Task {index:05d}",
            "state": "done" if index % 5 == 0 else "open",
            "updated_day": index % 365,
            "labels": [f"label-{index % 7}", f"label-{index % 11}"],
        })
    return {"fixture_version": 1, "name": size, "seed": 7001, "rows": rows}


def profile(android=False):
    memory_mb = None
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemTotal:"):
                memory_mb = int(line.split()[1]) // 1024
                break
    except OSError:
        pass
    result = {
        "profile_version": 1,
        "kind": "machine",
        "os": platform.platform(),
        "architecture": platform.machine(),
        "processor": platform.processor() or platform.machine(),
        "cpu_count": os.cpu_count(),
        "memory_mb": memory_mb,
        "python": platform.python_version(),
    }
    if android:
        devices = subprocess.run(["adb", "devices", "-l"], capture_output=True, text=True, check=True).stdout.splitlines()[1:]
        serial = next((line.split()[0] for line in devices if "\tdevice" in line), None)
        if serial:
            def adb_prop(name):
                return subprocess.run(["adb", "-s", serial, "shell", "getprop", name], capture_output=True, text=True, check=True).stdout.strip()
            result["android"] = {
                "serial_hash": hashlib.sha256(serial.encode()).hexdigest()[:12],
                "model": adb_prop("ro.product.model"),
                "manufacturer": adb_prop("ro.product.manufacturer"),
                "android_release": adb_prop("ro.build.version.release"),
                "sdk": adb_prop("ro.build.version.sdk"),
            }
        else:
            result["android"] = {"available": False}
    key_material = {key: result[key] for key in ("os", "architecture", "processor", "cpu_count", "memory_mb")}
    if "android" in result:
        key_material["android"] = {key: value for key, value in result["android"].items() if key != "serial_hash"}
    comparison_key = hashlib.sha256(json.dumps(key_material, sort_keys=True).encode()).hexdigest()[:16]
    result["comparison_key"] = comparison_key
    result["name"] = f"local-{comparison_key}"
    return result


def percentile(values, quantile):
    ordered = sorted(values)
    if len(ordered) == 1:
        return ordered[0]
    rank = (len(ordered) - 1) * quantile
    lower = int(rank)
    upper = min(lower + 1, len(ordered) - 1)
    return ordered[lower] + (ordered[upper] - ordered[lower]) * (rank - lower)


def summarize(result):
    summary = {}
    for name, values in result["samples"].items():
        if not values:
            raise ValueError(f"metric {name} has no samples")
        if len(values) < 10:
            raise ValueError(f"metric {name} has {len(values)} samples; minimum is 10")
        summary[name] = {"median": statistics.median(values), "p05": percentile(values, 0.05), "p95": percentile(values, 0.95), "count": len(values)}
    return summary


def check_result(result, manifest):
    failures = []
    summary = summarize(result)
    for name, budget in manifest["metrics"].items():
        if name not in summary:
            failures.append(f"{name}: missing samples")
            continue
        observed = summary[name][budget["statistic"]]
        if "max" in budget and observed > budget["max"]:
            failures.append(f"{name}: {observed:g} {budget['unit']} exceeds max {budget['max']:g}")
        if "min" in budget and observed < budget["min"]:
            failures.append(f"{name}: {observed:g} {budget['unit']} is below min {budget['min']:g}")
    return summary, failures


def command_smoke(_args):
    fixture_sizes = {"small": 10, "representative": 100, "stress": 1000}
    hashes = []
    for name, count in fixture_sizes.items():
        fixture = read_json(FIXTURES / f"{name}.json")
        expected = fixture_data(name, count)
        if fixture != expected:
            raise ValueError(f"fixture {name} differs from deterministic seed output")
        hashes.append(hashlib.sha256(json.dumps(fixture, sort_keys=True).encode()).hexdigest())
    if len(set(hashes)) != len(hashes):
        raise ValueError("fixture data unexpectedly duplicates across sizes")
    local_profile = profile()
    manifest = read_json(MANIFEST)
    baseline = read_json(BASELINE)
    summary, failures = check_result(baseline, manifest)
    if failures:
        raise ValueError("checked-in baseline is invalid: " + "; ".join(failures))
    print(f"fixtures=3 rows=1110 profile={local_profile['architecture']}/{local_profile['cpu_count']}cpu metrics={len(summary)}")
    print("smoke: PASS")


def command_profile(args):
    value = profile(args.android)
    print(json.dumps(value, indent=2, sort_keys=True))
    if args.output:
        write_json(Path(args.output), value)


def run_go_tests(module, pattern, package):
    command = ["go", "test", "-count=1", "-json", "-run", pattern, package]
    process = subprocess.run(command, cwd=ROOT / module, capture_output=True, text=True)
    counts = {"pass": 0, "fail": 0, "skip": 0}
    output = []
    for line in process.stdout.splitlines():
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            output.append(line + "\n")
            continue
        if event.get("Test") and event.get("Action") in counts:
            counts[event["Action"]] += 1
        if event.get("Action") in ("output", "build-output"):
            output.append(event.get("Output", ""))
    return process.returncode, counts, "".join(output) + process.stderr


def backlog_failures(line, metrics):
    match = BACKLOG_LINE.search(line)
    if match is None:
        return []
    worker, backlog, seconds, errors = match.group(1), int(match.group(2)), float(match.group(3)), int(match.group(4))
    observed = {"worker_backlog_10000_seconds": seconds * 10000 / backlog, "worker_errors_per_10000": errors * 10000 / backlog}
    return [
        f"{worker} {metric}: baseline_max={metrics[metric]['max']:g} candidate={value:g} delta={value - metrics[metric]['max']:+g} n=1"
        for metric, value in observed.items()
        if value > metrics[metric]["max"]
    ]


def check_go(name):
    metrics = read_json(MANIFEST)["metrics"]
    failures = []
    for module, pattern, package in GO_CHECKS[name]:
        code, counts, output = run_go_tests(module, pattern, package)
        print(f"{module} {package} {pattern}: passed={counts['pass']} failed={counts['fail']} skipped={counts['skip']}")
        for line in output.splitlines():
            if "perf:" in line:
                print(f"  {line.strip()}")
                failures.extend(backlog_failures(line, metrics))
        if code != 0 or counts["fail"] or counts["pass"] == 0:
            failures.append(f"{module} {package}: exit={code} {counts}")
            print(output, file=sys.stderr)
    if failures:
        for failure in failures:
            print(f"FAIL: {failure}", file=sys.stderr)
        return 1
    print(f"{name}: PASS")
    return 0


def command_record(args):
    return apps.record(args.name)


def check_verify():
    for script in ("test_report.py", "test_export_cache.py", "verify/check_go_inventory.py", "verify/turbo_cache.py"):
        code = subprocess.run([sys.executable, "-B", str(PERF / script)], cwd=ROOT).returncode
        if code != 0:
            return code
    print("verify: PASS")
    return 0


def command_check(args):
    if args.no_cache:
        os.environ["FM_PERF_CACHE"] = "off"
    if args.name == "all":
        sys.stdout.reconfigure(line_buffering=True)
        return report.run()
    if args.name == "docker-context":
        return context.check()
    if args.name == "verify":
        sys.stdout.reconfigure(line_buffering=True)
        return check_verify()
    if args.name.startswith("app-"):
        return apps.check(args.name)
    if args.name in GO_CHECKS:
        return check_go(args.name)
    if args.name != "baseline":
        raise ValueError(f"unknown named result: {args.name}")
    manifest = read_json(MANIFEST)
    result = read_json(BASELINE)
    summary, failures = check_result(result, manifest)
    print(f"profile={result['profile']['name']} sample_count={min(item['count'] for item in summary.values())}")
    for metric, values in summary.items():
        budget = manifest["metrics"][metric]
        print(f"{metric}: median={values['median']:g} p95={values['p95']:g} {budget['unit']}")
    if failures:
        for failure in failures:
            print(f"FAIL: {failure}", file=sys.stderr)
        return 1
    print("baseline: PASS")
    return 0


def command_compare(args):
    baseline = read_json(Path(args.baseline))
    candidate = read_json(Path(args.candidate))
    manifest = read_json(MANIFEST)
    baseline_summary = summarize(baseline)
    candidate_summary = summarize(candidate)
    if baseline["profile"].get("comparison_key") != candidate["profile"].get("comparison_key"):
        print(f"FAIL: profile mismatch baseline={baseline['profile'].get('name')} candidate={candidate['profile'].get('name')} baseline_key={baseline['profile'].get('comparison_key')} candidate_key={candidate['profile'].get('comparison_key')}", file=sys.stderr)
        return 1
    failures = []
    for name, budget in manifest["metrics"].items():
        if name not in baseline_summary or name not in candidate_summary:
            failures.append(f"{name}: missing baseline or candidate samples")
            continue
        base = baseline_summary[name][budget["statistic"]]
        value = candidate_summary[name][budget["statistic"]]
        delta = value - base
        ratio = (delta / base * 100) if base else (0 if value == 0 else float("inf"))
        print(f"{name}: baseline={base:g} candidate={value:g} delta={delta:+g} ({ratio:+.2f}%) n={candidate_summary[name]['count']} profile={candidate['profile']['name']}")
        degradation = -ratio if budget.get("direction") == "higher" else ratio
        if "max_regression_percent" in budget and degradation > budget["max_regression_percent"]:
            failures.append(f"{name}: regression {degradation:.2f}% exceeds {budget['max_regression_percent']:g}%")
        if "max" in budget and value > budget["max"]:
            failures.append(f"{name}: {value:g} exceeds absolute max {budget['max']:g}")
        if "min" in budget and value < budget["min"]:
            failures.append(f"{name}: {value:g} is below absolute min {budget['min']:g}")
    if failures:
        for failure in failures:
            print(f"FAIL: {failure}", file=sys.stderr)
        return 1
    print("comparison: PASS")
    return 0


def parser():
    root = argparse.ArgumentParser(prog="perf.py")
    sub = root.add_subparsers(dest="command", required=True)
    smoke = sub.add_parser("smoke")
    smoke.set_defaults(run=command_smoke)
    profile_parser = sub.add_parser("profile")
    profile_parser.add_argument("--android", action="store_true")
    profile_parser.add_argument("--output")
    profile_parser.set_defaults(run=command_profile)
    check = sub.add_parser("check")
    check.add_argument("name")
    check.add_argument("--no-cache", action="store_true")
    check.set_defaults(run=command_check)
    record = sub.add_parser("record")
    record.add_argument("name")
    record.set_defaults(run=command_record)
    compare = sub.add_parser("compare")
    compare.add_argument("baseline")
    compare.add_argument("candidate")
    compare.set_defaults(run=command_compare)
    return root


if __name__ == "__main__":
    args = parser().parse_args()
    try:
        sys.exit(args.run(args) or 0)
    except (OSError, ValueError, KeyError, json.JSONDecodeError, subprocess.CalledProcessError) as error:
        print(f"error: {error}", file=sys.stderr)
        sys.exit(2)
