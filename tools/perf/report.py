import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

import apps


ROOT = Path(__file__).resolve().parents[2]
PERF = Path(__file__).resolve().parent
BLOCKING_TIMEOUT_SECONDS = 900
REPORTED_TIMEOUT_SECONDS = 300
TIMEOUT_EXIT = 124


def plan():
    blocking = [["smoke"], ["check", "telemetry-go"], ["check", "verify"], ["check", "docker-context"]]
    blocking += [["check", f"app-{name}"] for name in apps.app_names()]
    reported = [["check", "workers"]]
    return [(command, True) for command in blocking] + [(command, False) for command in reported]


def run_process(arguments, timeout):
    started = time.monotonic()
    process = subprocess.Popen(
        arguments, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True,
    )
    try:
        output, _ = process.communicate(timeout=timeout)
        code = process.returncode
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        output, _ = process.communicate()
        output += f"\ntimed out after {timeout:g} s\n"
        code = TIMEOUT_EXIT
    return {"exit": code, "seconds": round(time.monotonic() - started, 1), "output": output}


def run_one(command, blocking):
    timeout = BLOCKING_TIMEOUT_SECONDS if blocking else REPORTED_TIMEOUT_SECONDS
    return run_process([sys.executable, "-B", str(PERF / "perf.py"), *command], timeout)


def outcome(result):
    if result["exit"] == 0:
        return "pass"
    return "FAIL" if result["blocking"] else "failed (reported only)"


def markdown(results):
    lines = ["# Performance budgets", "", "| check | blocking | result | seconds |", "|---|---|---|---|"]
    for result in results:
        lines.append(f"| {result['name']} | {'yes' if result['blocking'] else 'no'} | {outcome(result)} | {result['seconds']} |")
    for result in results:
        lines += ["", f"## {result['name']}", "", "```", result["output"].rstrip(), "```"]
    return "\n".join(lines) + "\n"


def save(results):
    directory = os.environ.get("PERF_REPORT_DIR")
    if directory:
        target = Path(directory)
        target.mkdir(parents=True, exist_ok=True)
        (target / "budgets.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
        (target / "budgets.md").write_text(markdown(results), encoding="utf-8")


def summarize(results):
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as stream:
            stream.write(markdown(results))


def run(commands=None, runner=run_one):
    results = []
    for command, blocking in commands or plan():
        name = command[-1]
        print(f"=== {name} ({'blocking' if blocking else 'reported only'})", flush=True)
        result = {"name": name, "blocking": blocking, **runner(command, blocking)}
        print(result["output"].rstrip())
        print(f"=== {name}: {outcome(result)} in {result['seconds']} s", flush=True)
        results.append(result)
        save(results)
    summarize(results)
    failed = [result["name"] for result in results if result["blocking"] and result["exit"] != 0]
    if failed:
        print(f"FAIL: blocking checks failed: {', '.join(failed)}", file=sys.stderr)
        return 1
    print("all: PASS")
    return 0
