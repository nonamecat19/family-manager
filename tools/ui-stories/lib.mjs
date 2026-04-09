import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export const EXEMPT_COMPONENTS = new Set(["ThemeProvider", "UiLabelsProvider"]);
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
  const attributes = new Map();
  const visit = (node, tags) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source);
      const names = attributes.get(tag) ?? new Set();
      for (const attribute of node.attributes.properties) if (ts.isJsxAttribute(attribute)) names.add(attribute.name.getText(source));
      attributes.set(tag, names);
      tags.add(tag);
    }
    ts.forEachChild(node, (child) => visit(child, tags));
  };
  const objectOf = (node) => {
    let value = node;
    while (value && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value) || ts.isParenthesizedExpression(value))) value = value.expression;
    return value && ts.isObjectLiteralExpression(value) ? value : null;
  };
  const nameOf = (property) => (property.name && (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) ? property.name.text : null);
  const propertyOf = (object, key) => object?.properties.find((property) => nameOf(property) === key);
  const valueOf = (object, key) => {
    const property = propertyOf(object, key);
    return property && ts.isPropertyAssignment(property) ? property.initializer : undefined;
  };
  const keysOf = (node) => (objectOf(node)?.properties ?? []).map(nameOf).filter(Boolean);

  const constants = new Map();
  const stories = [];
  let exported;
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement)) exported = statement.expression;
    if (!ts.isVariableStatement(statement)) continue;
    const isExported = statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    for (const declaration of statement.declarationList.declarations) {
      const object = objectOf(declaration.initializer);
      if (!object) continue;
      constants.set(declaration.name.getText(source), object);
      if (isExported) stories.push(object);
    }
  }
  const meta = exported && ts.isIdentifier(exported) ? constants.get(exported.text) : objectOf(exported);
  const filtered = meta?.properties.some((property) => ["includeStories", "excludeStories"].includes(nameOf(property)));
  const covered = new Set();
  const documented = new Set();
  let component = null;
  if (meta && stories.length > 0 && !filtered) {
    const main = valueOf(meta, "component");
    if (main && ts.isIdentifier(main)) component = main.text;
    const shown = stories.filter((story) => {
      const render = propertyOf(story, "render") ?? propertyOf(meta, "render");
      if (!render) return true;
      const tags = new Set();
      visit(render, tags);
      return tags.has(component);
    });
    if (component && shown.length > 0) covered.add(component);
    for (const property of objectOf(valueOf(meta, "subcomponents"))?.properties ?? []) {
      const name = ts.isPropertyAssignment(property) ? property.initializer.getText(source) : nameOf(property);
      if (attributes.has(name)) covered.add(name);
    }
    if (shown.length > 0) for (const object of [meta, ...shown]) for (const name of keysOf(valueOf(object, "args"))) documented.add(name);
  }
  return { component, covered, documented, attributes };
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
    if (!moduleSymbol) throw new Error(`${entry} is not part of the @fm/ui program`);
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      const name = exported.getName();
      if (!/^[A-Z][A-Za-z0-9]*$/.test(name) || EXEMPT_COMPONENTS.has(name) || found.has(name)) continue;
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
        const members = propsType.isUnion() ? propsType.types : [propsType];
        for (const prop of members.flatMap((member) => checker.getPropertiesOfType(member))) {
          const own = (prop.declarations ?? []).some((d) => isOwn(d, packageDir));
          if (own && !SKIPPED_PROPS.has(prop.getName()) && !props.includes(prop.getName())) props.push(prop.getName());
        }
      }
      found.set(name, { name, source: path.relative(root, declaration.getSourceFile().fileName).split(path.sep).join("/"), props: props.sort() });
    }
  }
  if (found.size === 0) throw new Error("no exported component found in @fm/ui");
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function check(root) {
  const stories = storyFiles(path.join(root, "packages/ui/src")).map((file) => ({
    file,
    ...readStory(file, fs.readFileSync(file, "utf8")),
  }));
  const findings = [];
  for (const component of components(root)) {
    const covering = stories.filter((story) => story.covered.has(component.name));
    if (covering.length === 0) {
      findings.push({ key: component.name, rule: "no-story", detail: component.source });
      continue;
    }
    for (const prop of component.props) {
      if (!covering.some((story) => (story.component === component.name && story.documented.has(prop)) || story.attributes.get(component.name)?.has(prop))) {
        findings.push({ key: component.name, rule: `undocumented-prop:${prop}`, detail: prop });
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
