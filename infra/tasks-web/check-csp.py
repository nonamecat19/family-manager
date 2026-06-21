import base64
import hashlib
import pathlib
import re
import sys

INLINE = re.compile(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", re.S)


def main() -> int:
    site, caddyfile = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]).read_text()
    pages = sorted(site.rglob("*.html"))
    if not pages:
        print(f"check-csp: no HTML under {site}", file=sys.stderr)
        return 1
    missing = {}
    for page in pages:
        for body in INLINE.findall(page.read_text(encoding="utf-8")):
            digest = base64.b64encode(hashlib.sha256(body.encode()).digest()).decode()
            pages_with = missing.setdefault(f"'sha256-{digest}'", [])
            pages_with.append(str(page.relative_to(site)))
    missing = {source: where for source, where in missing.items() if source not in caddyfile}
    for source, where in missing.items():
        print(f"check-csp: {source} is not in the Caddyfile CSP (inline script in {where[0]})", file=sys.stderr)
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
