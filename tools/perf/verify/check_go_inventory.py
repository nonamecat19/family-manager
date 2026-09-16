import os
import subprocess
import sys
import tempfile
from pathlib import Path


SCRIPT = Path(__file__).resolve().parent / "check-go.sh"
SHIM = """#!/usr/bin/env bash
if [ "$1" = list ]; then
  printf '%s\\n' "$SHIM_ROOT/one" "$SHIM_ROOT/two" "$SHIM_ROOT/three"
  exit 0
fi
echo "$(basename "$PWD") $*" >>"$SHIM_ROOT/calls"
case "$(basename "$PWD") $1" in
  "$SHIM_FAIL") echo "injected failure in $(basename "$PWD")"; exit 1 ;;
esac
"""
MODULES = ("one", "two", "three")
STEPS = ("build ./...", "vet ./...", "test -race -shuffle=on ./...")


def scenario(fail, jobs, modules=()):
    with tempfile.TemporaryDirectory(prefix="fm-check-go-") as temporary:
        root = Path(temporary)
        for module in MODULES:
            (root / module).mkdir()
        shim = root / "go"
        shim.write_text(SHIM, encoding="utf-8")
        shim.chmod(0o755)
        environment = dict(os.environ, PATH=f"{root}:{os.environ['PATH']}", SHIM_ROOT=str(root), SHIM_FAIL=fail, CHECK_GO_JOBS=str(jobs))
        arguments = [str(root / module) for module in modules]
        for module in modules:
            (root / module / "go.mod").write_text("module example.test/" + module + "\n", encoding="utf-8")
        process = subprocess.run(["bash", str(SCRIPT), *arguments], env=environment, capture_output=True, text=True, timeout=60)
        return process, (root / "calls").read_text(encoding="utf-8").splitlines()


def run():
    problems = []
    for jobs in (1, 4):
        process, calls = scenario("none", jobs)
        if process.returncode != 0:
            problems.append(f"jobs={jobs}: clean run exited {process.returncode}: {process.stderr}")
        missing = [f"{module} {step}" for module in MODULES for step in STEPS if f"{module} {step}" not in calls]
        problems += [f"jobs={jobs}: did not run {call}" for call in missing]
        for step in ("build", "vet", "test"):
            process, calls = scenario(f"two {step}", jobs)
            if process.returncode == 0:
                problems.append(f"jobs={jobs}: a failing {step} did not fail the run")
            if "FAIL " not in process.stderr or "/two" not in process.stderr or "injected failure in two" not in process.stdout:
                problems.append(f"jobs={jobs}: a failing {step} was not reported")
            for module in ("one", "three"):
                if f"{module} {STEPS[-1]}" not in calls:
                    problems.append(f"jobs={jobs}: a failing {step} stopped module {module}")
    for jobs in (1, 4):
        process, calls = scenario("none", jobs, ("one", "three"))
        if process.returncode != 0:
            problems.append(f"jobs={jobs}: an explicit module list exited {process.returncode}: {process.stderr}")
        problems += [f"jobs={jobs}: explicit list did not run {module} {step}" for module in ("one", "three") for step in STEPS if f"{module} {step}" not in calls]
        problems += [f"jobs={jobs}: explicit list ran {call}" for call in calls if call.startswith("two ")]
    for problem in problems:
        print(f"FAIL: {problem}", file=sys.stderr)
    if not problems:
        print("check-go inventory: build, vet, race and shuffle run per module; every failure is reported: ok")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(run())
