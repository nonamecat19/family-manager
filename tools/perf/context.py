import json
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / "docs/performance/budgets-v1.json"
PROBE = "FROM scratch\nCOPY . /context\n"


def measure():
    if shutil.which("docker") is None:
        raise ValueError("docker is not installed; the build context cannot be measured")
    with tempfile.TemporaryDirectory(prefix="fm-context-") as temporary:
        archive = Path(temporary) / "context.tar"
        process = subprocess.run(
            ["docker", "build", "-q", "-f", "-", "--output", f"type=tar,dest={archive}", "."],
            cwd=ROOT, input=PROBE, capture_output=True, text=True,
        )
        if process.returncode != 0:
            raise ValueError(f"docker context export failed:\n{process.stderr[-4000:]}")
        with tarfile.open(archive) as stream:
            files = [member for member in stream if member.isfile() and member.name.startswith("context/")]
    if not files:
        raise ValueError("docker context export contained no files")
    return len(files), sum(member.size for member in files)


def check():
    budget = json.loads(MANIFEST.read_text(encoding="utf-8"))["metrics"]["docker_context_mb"]["max"]
    count, size = measure()
    megabytes = size / (1024 * 1024)
    print(f"docker_context_mb: candidate={megabytes:.1f} max={budget:g} files={count} bytes={size} n=1")
    if megabytes > budget:
        print(f"FAIL: docker context {megabytes:.1f} MB exceeds {budget:g} MB")
        return 1
    print("docker-context: PASS")
    return 0
