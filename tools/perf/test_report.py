import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

import report


def fake(exits):
    return lambda command, blocking: {"exit": exits.get(command[-1], 0), "seconds": 0.0, "output": command[-1]}


def run(commands, exits):
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return report.run(commands, fake(exits))


class ReportTest(unittest.TestCase):
    def setUp(self):
        self.saved = {name: os.environ.pop(name, None) for name in ("PERF_REPORT_DIR", "GITHUB_STEP_SUMMARY")}

    def tearDown(self):
        for name, value in self.saved.items():
            os.environ.pop(name, None)
            if value is not None:
                os.environ[name] = value

    def test_a_blocking_failure_fails_the_run_after_every_check_ran(self):
        with tempfile.TemporaryDirectory() as directory:
            os.environ["PERF_REPORT_DIR"] = directory
            code = run([(["check", "first"], True), (["check", "second"], True)], {"first": 2})
            results = json.loads((Path(directory) / "budgets.json").read_text())
        self.assertEqual(code, 1)
        self.assertEqual([item["name"] for item in results], ["first", "second"])

    def test_a_reported_failure_does_not_block(self):
        self.assertEqual(run([(["check", "noisy"], False)], {"noisy": 1}), 0)

    def test_a_hung_check_times_out_with_its_children(self):
        hang = "import subprocess, sys; subprocess.run([sys.executable, '-c', 'import time; time.sleep(60)'])"
        result = report.run_process([sys.executable, "-c", hang], 0.5)
        self.assertEqual(result["exit"], report.TIMEOUT_EXIT)
        self.assertLess(result["seconds"], 30)

    def test_the_step_summary_is_written_once(self):
        with tempfile.TemporaryDirectory() as directory:
            summary = Path(directory) / "summary.md"
            os.environ["GITHUB_STEP_SUMMARY"] = str(summary)
            run([(["check", "first"], True), (["check", "second"], True)], {})
            self.assertEqual(summary.read_text().count("# Performance budgets"), 1)

    def test_only_worker_timings_are_reported_without_blocking(self):
        self.assertEqual([command[-1] for command, blocking in report.plan() if not blocking], ["workers"])


if __name__ == "__main__":
    unittest.main()
