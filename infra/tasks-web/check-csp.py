import base64
import hashlib
import pathlib
import re
import sys

INLINE = re.compile(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", re.S)
SITE = re.compile(r"^\{\$TASKS_WEB_HOST\} \{$(.*?)^\}$", re.S | re.M)
CSP = re.compile(r'^\s*Content-Security-Policy "([^"]*)"$', re.M)


def script_sources(caddyfile: str) -> set[str] | None:
    site = SITE.search(caddyfile)
    policy = CSP.search(site.group(1)) if site else None
    if not policy:
        return None
    for directive in policy.group(1).split(";"):
        name, *sources = directive.split() or [""]
        if name == "script-src":
            return set(sources)
    return None


def main() -> int:
    site, caddyfile = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]).read_text()
    allowed = script_sources(caddyfile)
    if allowed is None:
        print("check-csp: no script-src in the Content-Security-Policy of the {$TASKS_WEB_HOST} site", file=sys.stderr)
        return 1
    pages = sorted(site.rglob("*.html"))
    if not pages:
        print(f"check-csp: no HTML under {site}", file=sys.stderr)
        return 1
    found = {}
    for page in pages:
        for body in INLINE.findall(page.read_text(encoding="utf-8")):
            digest = base64.b64encode(hashlib.sha256(body.encode()).digest()).decode()
            found.setdefault(f"'sha256-{digest}'", []).append(str(page.relative_to(site)))
    missing = {source: where for source, where in found.items() if source not in allowed}
    for source, where in missing.items():
        print(
            f"check-csp: {source} is not in the script-src of the {{$TASKS_WEB_HOST}} site (inline script in {where[0]})",
            file=sys.stderr,
        )
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
