import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export const SKIPPED_PROPS = new Set(["children", "key", "ref"]);
const STORY = /\.stories\.[tj]sx?$/;
const IGNORED_DIRS = new Set(["node_modules", "dist", ".storybook"]);

export function storyFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) out.push(...storyFiles(full));
    } else if (STORY.test(entry.name)) {
      out.push(full);
    }
  }
  return out.sort();
}

export function readStory(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const imported = new Set();
  const mentioned = new Set();
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
      for (const element of node.importClause.namedBindings.elements) imported.add((element.propertyName ?? element.name).text);
    }
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isMethodDeclaration(node)) {
      const name = node.name;
      if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) mentioned.add(name.text);
    }
    if (ts.isJsxAttribute(node)) mentioned.add(node.name.getText(source));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { imported, mentioned };
}

function isOwn(declaration, packageDir) {
  const file = path.resolve(declaration.getSourceFile().fileName);
  return file.startsWith(packageDir + path.sep) && !file.includes(`${path.sep}node_modules${path.sep}`);
}

export function components(root) {
  const packageDir = path.join(root, "packages/ui");
  const configPath = path.join(packageDir, "tsconfig.json");
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, packageDir);
  const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
  const checker = program.getTypeChecker();
  const pkg = JSON.parse(fs.readFileSync(path.join(packageDir, "package.json"), "utf8"));
  const entries = Object.entries(pkg.exports)
    .filter(([key]) => key !== "./fonts")
    .map(([, target]) => path.join(packageDir, target));

  const found = new Map();
  for (const entry of entries) {
    const source = program.getSourceFile(entry);
    const moduleSymbol = source && checker.getSymbolAtLocation(source);
    if (!moduleSymbol) continue;
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      const name = exported.getName();
      if (!/^[A-Z][A-Za-z0-9]*$/.test(name) || /Provider$/.test(name) || found.has(name)) continue;
      const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      if (!(symbol.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.Variable | ts.SymbolFlags.Class))) continue;
      const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
      if (!declaration || !isOwn(declaration, packageDir)) continue;
      const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
      const signatures = [...type.getCallSignatures(), ...type.getConstructSignatures()];
      if (signatures.length === 0) continue;
      const parameter = signatures[0].getParameters()[0];
      const props = [];
      if (parameter) {
        const propsType = checker.getTypeOfSymbolAtLocation(parameter, parameter.valueDeclaration ?? declaration);
        for (const prop of checker.getPropertiesOfType(propsType)) {
          const own = (prop.declarations ?? []).some((d) => isOwn(d, packageDir));
          if (own && !SKIPPED_PROPS.has(prop.getName())) props.push(prop.getName());
        }
      }
      found.set(name, { name, source: path.relative(root, declaration.getSourceFile().fileName).split(path.sep).join("/"), props: props.sort() });
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function check(root) {
  const stories = storyFiles(path.join(root, "packages/ui/src")).map((file) => ({
    file,
    ...readStory(file, fs.readFileSync(file, "utf8")),
  }));
  const findings = [];
  for (const component of components(root)) {
    const covering = stories.filter((story) => story.imported.has(component.name));
    if (covering.length === 0) {
      findings.push({ key: component.name, rule: "no-story", detail: component.source });
      continue;
    }
    for (const prop of component.props) {
      if (!covering.some((story) => story.mentioned.has(prop))) {
        findings.push({ key: component.name, rule: "undocumented-prop", detail: prop });
      }
    }
  }
  return findings;
}

export function count(findings) {
  const out = {};
  for (const finding of findings) {
    out[finding.key] ??= {};
    out[finding.key][finding.rule] = (out[finding.key][finding.rule] ?? 0) + 1;
  }
  return Object.fromEntries(
    Object.keys(out)
      .sort()
      .map((key) => [key, Object.fromEntries(Object.entries(out[key]).sort())]),
  );
}

export function compare(baseline, current) {
  const grown = [];
  const shrunk = [];
  for (const key of [...new Set([...Object.keys(baseline), ...Object.keys(current)])].sort()) {
    const before = baseline[key] ?? {};
    const after = current[key] ?? {};
    for (const rule of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
      const was = before[rule] ?? 0;
      const is = after[rule] ?? 0;
      if (is > was) grown.push({ key, rule, was, is });
      if (is < was) shrunk.push({ key, rule, was, is });
    }
  }
  return { grown, shrunk };
}
