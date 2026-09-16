import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

import apps


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class ExportCacheTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="fm-perf-cache-test-")
        self.root = Path(self.temporary.name) / "repo"
        self.cache = Path(self.temporary.name) / "cache"
        write(self.root / "pnpm-workspace.yaml", 'packages:\n  - "apps/*"\n  - "packages/*"\n\noverrides:\n  react: 1.0.0\n')
        write(self.root / "package.json", '{"name": "root"}\n')
        write(self.root / "pnpm-lock.yaml", "lockfileVersion: 9\n")
        write(self.root / "apps/one/package.json", json.dumps({"name": "@t/app-one", "dependencies": {"@t/used": "workspace:*", "left-pad": "1.0.0"}}))
        write(self.root / "apps/one/app.config.js", "module.exports = { extra: process.env.ONE_FLAG };\n")
        write(self.root / "apps/one/app/index.tsx", "export default 1;\n")
        write(self.root / "packages/used/package.json", json.dumps({"name": "@t/used", "devDependencies": {"@t/deep": "workspace:*"}}))
        write(self.root / "packages/used/index.ts", "export const used = 1;\n")
        write(self.root / "packages/deep/package.json", json.dumps({"name": "@t/deep"}))
        write(self.root / "packages/deep/index.ts", "export const deep = 1;\n")
        write(self.root / "packages/unused/package.json", json.dumps({"name": "@t/unused"}))
        write(self.root / "packages/unused/index.ts", "export const unused = 1;\n")
        write(self.root / "tools/perf/apps.py", "")
        subprocess.run(["git", "init", "-q"], cwd=self.root, check=True)
        self.saved_root = apps.ROOT
        self.saved_build = apps.build_export_sizes
        self.saved_environment = {name: os.environ.get(name) for name in ("CI", "FM_PERF_CACHE", "FM_PERF_CACHE_DIR", "EXPO_TEST_FLAG", "ONE_FLAG", "UNRELATED_FLAG")}
        for name in self.saved_environment:
            os.environ.pop(name, None)
        os.environ["FM_PERF_CACHE_DIR"] = str(self.cache)
        apps.ROOT = self.root
        self.builds = 0

        def build(name):
            self.builds += 1
            return {"android_hbc_bytes": 100 + self.builds, "web_js_bytes": 200}

        apps.build_export_sizes = build

    def tearDown(self):
        apps.ROOT = self.saved_root
        apps.build_export_sizes = self.saved_build
        for name, value in self.saved_environment.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value
        self.temporary.cleanup()

    def key(self):
        return apps.export_key("one")

    def sizes(self):
        with contextlib.redirect_stdout(io.StringIO()) as output:
            sizes = apps.export_sizes("one")
        return sizes, output.getvalue()

    def assert_changes_key(self, relative, text):
        before = self.key()
        path = self.root / relative
        original = path.read_text(encoding="utf-8") if path.exists() else None
        write(path, (original or "") + text)
        self.assertNotEqual(before, self.key(), relative)
        if original is None:
            path.unlink()
        else:
            path.write_text(original, encoding="utf-8")
        self.assertEqual(before, self.key(), relative)

    def test_key_is_stable(self):
        self.assertEqual(self.key(), self.key())

    def test_closure_follows_workspace_dependencies(self):
        self.assertEqual(apps.dependency_closure("one"), ["apps/one", "packages/deep", "packages/used"])

    def test_every_input_changes_the_key(self):
        for relative in (
            "apps/one/app/index.tsx", "apps/one/new-untracked.ts", "packages/used/index.ts", "packages/deep/index.ts",
            "pnpm-lock.yaml", "package.json", "pnpm-workspace.yaml", ".npmrc", "turbo.json", "tsconfig.json",
            "babel.config.js", "metro.config.js", "tailwind.config.js", "postcss.config.mjs", "tools/perf/apps.py",
        ):
            self.assert_changes_key(relative, "\n// changed\n")

    def test_files_outside_the_closure_do_not_change_the_key(self):
        before = self.key()
        write(self.root / "packages/unused/index.ts", "export const unused = 2;\n")
        write(self.root / "docs/notes.md", "changed\n")
        self.assertEqual(before, self.key())

    def test_environment_that_reaches_the_export_changes_the_key(self):
        before = self.key()
        os.environ["UNRELATED_FLAG"] = "1"
        self.assertEqual(before, self.key())
        os.environ["EXPO_TEST_FLAG"] = "1"
        self.assertNotEqual(before, self.key())
        del os.environ["EXPO_TEST_FLAG"]
        os.environ["ONE_FLAG"] = "1"
        self.assertNotEqual(before, self.key())

    def test_public_variables_are_pinned_by_the_export_environment(self):
        before = self.key()
        os.environ["EXPO_PUBLIC_API_ENV"] = "local"
        try:
            self.assertEqual(before, self.key())
        finally:
            del os.environ["EXPO_PUBLIC_API_ENV"]

    def test_second_run_is_a_cache_hit_with_identical_sizes(self):
        fresh, first = self.sizes()
        cached, second = self.sizes()
        self.assertEqual(self.builds, 1)
        self.assertEqual(fresh, cached)
        self.assertIn("fresh build, cached", first)
        self.assertIn("cache hit", second)

    def test_changed_input_rebuilds(self):
        self.sizes()
        write(self.root / "packages/deep/index.ts", "export const deep = 2;\n")
        self.sizes()
        self.assertEqual(self.builds, 2)

    def test_no_cache_and_ci_always_build_fresh(self):
        self.sizes()
        os.environ["FM_PERF_CACHE"] = "off"
        _, output = self.sizes()
        self.assertEqual(self.builds, 2)
        self.assertIn("cache disabled", output)
        del os.environ["FM_PERF_CACHE"]
        os.environ["CI"] = "true"
        self.sizes()
        self.assertEqual(self.builds, 3)
        del os.environ["CI"]
        entries = list(self.cache.glob("one-*.json"))
        self.assertEqual(len(entries), 1)

    def test_corrupt_entry_is_rebuilt(self):
        self.sizes()
        entry = next(self.cache.glob("one-*.json"))
        entry.write_text(json.dumps({"format": apps.CACHE_FORMAT, "key": "other", "sizes": {}}), encoding="utf-8")
        self.sizes()
        self.assertEqual(self.builds, 2)



class ProductAppsTest(unittest.TestCase):
    def test_only_product_apps_are_measured(self):
        self.assertEqual(apps.app_names(), ["finance", "home", "notes", "recipes", "tasks"])

if __name__ == "__main__":
    unittest.main(verbosity=1)
