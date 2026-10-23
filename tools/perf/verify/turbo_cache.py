import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
TURBO = ROOT / "node_modules/.bin/turbo"
TASKS = ("lint", "typecheck", "test", "build")

SCENARIOS = [
    {
        "name": "app-only source",
        "append": "apps/tasks/app/_layout.tsx",
        "changed": ["@fm/app-tasks#lint", "@fm/app-tasks#typecheck", "@fm/app-tasks#test", "@fm/app-tasks#build"],
        "unchanged": ["@fm/app-finance#typecheck", "@fm/api#test", "@fm/ui#lint", "@fm/sdk#build"],
    },
    {
        "name": "shared package source",
        "append": "packages/ui/src/index.ts",
        "changed": ["@fm/ui#typecheck", "@fm/app-tasks#lint", "@fm/app-tasks#typecheck", "@fm/app-finance#test"],
        "unchanged": ["@fm/api#typecheck", "@fm/theme#typecheck", "@fm/sdk#build"],
    },
    {
        "name": "shared lint config",
        "append": "packages/config/eslint.config.mjs",
        "changed": ["@fm/ui#lint", "@fm/api#lint", "@fm/app-tasks#lint", "@fm/orchestrator#lint"],
        "unchanged": ["@fm/sdk#build"],
    },
    {
        "name": "proto source without regeneration",
        "append": "libs/proto/tasks/v1/tasks.proto",
        "changed": [],
        "unchanged": "all",
    },
    {
        "name": "generated sdk",
        "append": "sdk/typescript/src/tasks/v1/tasks_pb.ts",
        "changed": ["@fm/sdk#typecheck", "@fm/api#typecheck", "@fm/app-tasks#typecheck"],
        "unchanged": ["@fm/theme#test", "@fm/ui#typecheck", "@fm/auth#lint"],
    },
    {
        "name": "app tailwind config read by the theme test",
        "append": "apps/finance/tailwind.config.js",
        "changed": ["@fm/theme#test"],
        "unchanged": ["@fm/theme#typecheck", "@fm/app-tasks#typecheck"],
    },
    {
        "name": "root env file",
        "append": ".env",
        "changed": [],
        "unchanged": "all",
    },
    {
        "name": "app env file",
        "append": "apps/tasks/.env",
        "changed": ["@fm/app-tasks#build"],
        "unchanged": ["@fm/app-tasks#typecheck", "@fm/app-finance#build"],
    },
    {
        "name": "public environment variable",
        "environment": {"EXPO_PUBLIC_API_ENV": "local"},
        "changed": ["@fm/app-tasks#build", "@fm/app-finance#build", "@fm/app-tasks#typecheck"],
        "unchanged": ["@fm/api#test", "@fm/ui#typecheck", "@fm/sdk#build"],
    },
]


def copy_tree(target):
    listing = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=ROOT, capture_output=True, check=True,
    ).stdout.decode()
    for relative in filter(None, listing.split("\0")):
        source = ROOT / relative
        name = Path(relative).name
        if not source.is_file() or source.is_symlink() or (name.startswith(".env") and name != ".env.example"):
            continue
        destination = target / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, destination)
    subprocess.run(["git", "init", "-q"], cwd=target, check=True)


def hashes(directory, extra):
    environment = {key: value for key, value in os.environ.items() if not key.startswith(("EXPO_PUBLIC_", "TURBO_"))}
    environment.update({"TURBO_TELEMETRY_DISABLED": "1", **extra})
    process = subprocess.run(
        [str(TURBO), "run", *TASKS, "--dry=json", f"--cwd={directory}"],
        cwd=directory, env=environment, capture_output=True, text=True,
    )
    if process.returncode != 0:
        raise ValueError(f"turbo dry run failed: {process.stderr[-2000:]}")
    plan = json.loads(process.stdout[process.stdout.index("{"):])
    return {
        task["taskId"]: task["hash"]
        for task in plan["tasks"]
        if task["command"] != "<NONEXISTENT>"
    }


def evaluate(scenario, before, after):
    changed = {task for task in before if before[task] != after.get(task)}
    problems = [f"{task} should be a cache miss" for task in scenario["changed"] if task not in changed]
    must_hit = before if scenario["unchanged"] == "all" else scenario["unchanged"]
    problems += [f"{task} should be a cache hit" for task in must_hit if task in changed]
    problems += [f"{task} is not in the task graph" for task in [*scenario["changed"], *must_hit] if task not in before]
    return changed, problems


def run():
    if not TURBO.exists():
        raise ValueError("node_modules is missing; run: pnpm install --frozen-lockfile")
    failures = []
    hit_rates = []
    with tempfile.TemporaryDirectory(prefix="fm-turbo-") as temporary:
        directory = Path(temporary)
        copy_tree(directory)
        before = hashes(directory, {})
        if hashes(directory, {}) != before:
            raise ValueError("turbo hashes differ between two identical dry runs")
        for scenario in SCENARIOS:
            path = directory / scenario["append"] if "append" in scenario else None
            original = path.read_bytes() if path and path.exists() else None
            if path:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes((original or b"") + b"\n")
            after = hashes(directory, scenario.get("environment", {}))
            if path:
                if original is None:
                    path.unlink()
                else:
                    path.write_bytes(original)
            changed, problems = evaluate(scenario, before, after)
            hit_rates.append(1 - len(changed) / len(before))
            print(f"{scenario['name']}: miss={len(changed)} hit={len(before) - len(changed)} of {len(before)} {'FAIL' if problems else 'ok'}")
            failures += [f"{scenario['name']}: {problem}" for problem in problems]
    print(f"turbo_cache_hit_rate median={sorted(hit_rates)[len(hit_rates) // 2]:.2f} across {len(hit_rates)} change scenarios")
    for failure in failures:
        print(f"FAIL: {failure}", file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    try:
        sys.exit(run())
    except (OSError, ValueError, KeyError, json.JSONDecodeError, subprocess.CalledProcessError) as error:
        print(f"error: {error}", file=sys.stderr)
        sys.exit(2)
