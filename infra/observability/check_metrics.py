import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
CATALOGUE = ROOT / "infra/observability/metrics-external.txt"
DASHBOARDS = ROOT / "infra/observability/grafana/dashboards"
RULES = ROOT / "infra/prometheus/rules"

KEYWORDS = {
    "by", "without", "on", "ignoring", "group_left", "group_right", "and", "or", "unless",
    "bool", "offset", "inf", "nan",
}


def metric_names(expr):
    expr = re.sub(r'"(?:\\.|[^"\\])*"', '""', expr)
    expr = re.sub(r"\{[^{}]*\}", "", expr)
    expr = re.sub(r"\[[^\]]*\]", "", expr)
    expr = re.sub(r"\b(by|without|on|ignoring|group_left|group_right)\s*\([^()]*\)", " ", expr)
    names = set()
    for match in re.finditer(r"(?<![\w.$])[a-zA-Z_:][a-zA-Z0-9_:]*", expr):
        word = match.group(0)
        if word.lower() in KEYWORDS or expr[match.end():].lstrip().startswith("("):
            continue
        names.add(word)
    return names


def queried():
    used = {}
    for path in sorted(DASHBOARDS.glob("*.json")):
        for panel in json.loads(path.read_text())["panels"]:
            for target in panel["targets"]:
                if target["datasource"]["type"] != "prometheus":
                    continue
                for name in metric_names(target["expr"]):
                    used.setdefault(name, f"{path.name}: {panel['title']}")
    for path in sorted(RULES.glob("*.yml")):
        lines = path.read_text().splitlines()
        for number, line in enumerate(lines):
            match = re.match(r"^(\s*)expr:\s*(.*)$", line)
            if not match:
                continue
            indent, expr = len(match.group(1)), match.group(2)
            if expr in ("|", ">", "|-", ">-"):
                block = []
                for follow in lines[number + 1:]:
                    if follow.strip() and len(follow) - len(follow.lstrip()) <= indent:
                        break
                    block.append(follow)
                expr = " ".join(block)
            elif expr.startswith('"'):
                expr = json.loads(expr)
            elif expr.startswith("'"):
                expr = expr[1:-1].replace("''", "'")
            for name in metric_names(expr):
                used.setdefault(name, f"{path.name}:{number + 1}")
    return used


def declared_in_go():
    names = set()
    for path in (ROOT / "libs/go").rglob("*.go"):
        if path.name.endswith("_test.go"):
            continue
        text = path.read_text()
        for kind, body in re.findall(r"(Counter|Gauge|Histogram|Summary)Opts\{(.*?)\}", text, re.S):
            match = re.search(r'Name:\s*"([a-zA-Z0-9_:]+)"', body)
            if not match:
                continue
            name = match.group(1)
            if kind == "Histogram":
                names.update(f"{name}{suffix}" for suffix in ("_bucket", "_sum", "_count"))
            else:
                names.add(name)
        names.update(re.findall(r'NewDesc\(\s*"([a-zA-Z0-9_:]+)"', text))
    return names


def main():
    known = declared_in_go()
    known.update(line.strip() for line in CATALOGUE.read_text().splitlines() if line.strip())
    if len(sys.argv) > 1:
        known.update(json.loads(pathlib.Path(sys.argv[1]).read_text())["data"])
    used = queried()
    missing = sorted(name for name in used if name not in known)
    for name in missing:
        print(f"unknown metric {name} used by {used[name]}", file=sys.stderr)
    if missing or not used:
        return 1
    print(f"{len(used)} queried metrics exist")
    return 0


sys.exit(main())
