import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";

export const APPS = ["finance", "home", "notes", "recipes", "tasks"];
export const LIBRARY = "ui";
export const TARGETS = [...APPS, LIBRARY];

export const NATIVE_ALLOWLIST = new Set([
  "AccessibilityInfo",
  "AppRegistry",
  "AppState",
  "Appearance",
  "BackHandler",
  "DeviceEventEmitter",
  "Dimensions",
  "I18nManager",
  "InteractionManager",
  "Keyboard",
  "Linking",
  "NativeEventEmitter",
  "NativeModules",
  "PermissionsAndroid",
  "PixelRatio",
  "Platform",
  "Share",
  "TurboModuleRegistry",
  "Vibration",
  "useColorScheme",
  "useWindowDimensions",
]);

export const DEVICE_DATA = new Map([
  ["home/lib/colors.ts", "LED colour presets are values sent to the light controller, not theme colours (0011/d34)"],
]);

const VISUAL_MODULES = [
  /^react-native-svg($|\/)/,
  /^@react-native-community\/datetimepicker($|\/)/,
  /^@react-native-community\/date-picker($|\/)/,
  /^react-native-date-picker($|\/)/,
  /^react-native-modal-datetime-picker($|\/)/,
];

const LIBRARY_FORBIDDEN = [
  /^@fm\/api($|\/)/,
  /^@fm\/sdk($|\/)/,
  /^@bufbuild\//,
  /^@connectrpc\//,
  /^expo-router($|\/)/,
  /^@react-navigation\//,
  /(^|\/)sdk\/typescript($|\/)/,
  /(^|\/)packages\/api($|\/)/,
];

const SKIP_DIRS = new Set(["node_modules", ".expo", ".turbo", "dist", "build", "android", "ios", "desktop"]);
const SKIP_FILES = /^(babel\.config|metro\.config|eslint\.config)\.|\.d\.ts$|\.(test|spec)\.[cm]?[jt]sx?$/;
const SOURCE = /\.[cm]?[jt]sx?$/;

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const EMBEDDED_COLOUR = /\[#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\]|\b(?:rgba?|hsla?)\(\s*[\d.]/i;

const require = createRequire(import.meta.url);
const presetColours = ["tailwind.preset.cjs", "organic.preset.cjs"].flatMap((name) =>
  Object.keys(require(`../../packages/config/${name}`).theme.extend.colors),
);
const STOCK_COLOURS =
  "white black transparent current inherit slate gray zinc stone red orange amber yellow lime green emerald teal cyan sky blue indigo violet purple fuchsia pink rose";
const COLOUR_NAMES = [...new Set([...presetColours, ...STOCK_COLOURS.split(" ")])].sort((a, b) => b.length - a.length);
const COLOUR_UTILITY =
  "(?:bg|text|border(?:-[trblxyse])?|divide|ring(?:-offset)?|outline|decoration|accent|caret|fill|stroke|placeholder|shadow|from|via|to)";
const ARBITRARY_COLOUR = "\\[(?!-?[\\d.]|(?:calc|min|max|clamp|url)\\(|length:|(?:center|top|right|bottom|left|auto|cover|contain)(?![a-z]))[^\\]]*\\]";
const COLOUR_NAME = `(?:${COLOUR_NAMES.join("|")})(?:-(?:\\d{2,3}|fg|muted))?`;
const COLOUR_CLASS = new RegExp(`^!?-?${COLOUR_UTILITY}-(?:${COLOUR_NAME}|${ARBITRARY_COLOUR})(?:/\\S+)?$`);
const COLOUR_SHADOW = /^!?shadow-\[.*(?:#|\(|_(?!inset)[a-z]+\])/;
const COLOUR_PROPERTY = /^!?\[(?:[a-z-]*color|background|border(?:-(?:top|right|bottom|left))?|outline(?!:none)|box-shadow|fill|stroke):/;
const OPEN_COLOUR_CLASS = new RegExp(`^!?${COLOUR_UTILITY}-(?:${COLOUR_NAME}(?:-|/\\S*)?|(?:${COLOUR_NAMES.join("|")})-|\\[[^\\]]*)?$`);

const RENDERLESS_TAGS = /(^|\.)(Provider|Redirect|Slot)$|Provider$/;

export function targetDir(root, target) {
  return target === LIBRARY ? path.join(root, "packages/ui/src") : path.join(root, "apps", target);
}

export function listSources(dir) {
  if (!fs.existsSync(dir)) return [];
  if (fs.statSync(dir).isFile()) {
    const name = path.basename(dir);
    return SOURCE.test(name) && !SKIP_FILES.test(name) ? [dir] : [];
  }
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...listSources(full));
    } else if (entry.isFile() && SOURCE.test(entry.name) && !SKIP_FILES.test(entry.name)) {
      out.push(full);
    }
  }
  return out.sort();
}

function parse(file, text) {
  const kind = /\.tsx$/.test(file)
    ? ts.ScriptKind.TSX
    : /\.[cm]?ts$/.test(file)
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JSX;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  if (source.parseDiagnostics.length > 0) {
    const first = ts.flattenDiagnosticMessageText(source.parseDiagnostics[0].messageText, " ");
    throw new Error(`${file}: cannot parse: ${first}`);
  }
  return source;
}

function moduleReferences(node) {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    const names = [];
    let whole = false;
    if (clause) {
      if (clause.name) whole = true;
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) whole = true;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          if (!element.isTypeOnly) names.push((element.propertyName ?? element.name).text);
        }
      }
    } else {
      whole = true;
    }
    return { specifier: node.moduleSpecifier.text, typeOnly: Boolean(clause?.isTypeOnly), names, whole };
  }
  if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
    const named = node.exportClause && ts.isNamedExports(node.exportClause);
    return {
      specifier: node.moduleSpecifier.text,
      typeOnly: node.isTypeOnly,
      names: named
        ? node.exportClause.elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text)
        : [],
      whole: !named,
    };
  }
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require")) &&
    node.arguments.length === 1 &&
    ts.isStringLiteralLike(node.arguments[0])
  ) {
    return { specifier: node.arguments[0].text, typeOnly: false, names: [], whole: true };
  }
  return null;
}

function visualImports(ref) {
  if (ref.typeOnly) return [];
  if (ref.specifier === "react-native") {
    if (ref.whole) return ["react-native"];
    return ref.names.filter((name) => !NATIVE_ALLOWLIST.has(name)).map((name) => `react-native:${name}`);
  }
  if (VISUAL_MODULES.some((pattern) => pattern.test(ref.specifier))) {
    return ref.whole || ref.names.length > 0 ? [ref.specifier] : [];
  }
  return [];
}

function unwrap(node) {
  while (
    node &&
    (ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node))
  ) {
    node = node.expression;
  }
  return node;
}

function jsxIn(expression) {
  const node = unwrap(expression);
  if (!node) return [];
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return [node];
  if (ts.isConditionalExpression(node)) return [...jsxIn(node.whenTrue), ...jsxIn(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return [...jsxIn(node.left), ...jsxIn(node.right)];
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(jsxIn);
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ["map", "flatMap"].includes(node.expression.name.text)
  ) {
    const callback = node.arguments[0];
    return callback && ts.isFunctionLike(callback) ? returnedJsx(callback) : [];
  }
  if (ts.isCallExpression(node) && /(^|\.)createElement$|(^|\.)createPortal$/.test(node.expression.getText())) {
    return [node];
  }
  return [];
}

function returnedJsx(fn) {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return jsxIn(fn.body);
  const found = [];
  const visit = (node) => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node)) found.push(...jsxIn(node.expression));
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);
  return found;
}

function classJsx(node) {
  return node.members
    .filter((member) => ts.isMethodDeclaration(member) || ts.isPropertyDeclaration(member))
    .flatMap((member) => {
      if (ts.isMethodDeclaration(member)) return returnedJsx(member);
      const value = unwrap(member.initializer);
      return value && ts.isFunctionLike(value) ? returnedJsx(value) : [];
    });
}

function functionOf(expression) {
  const node = unwrap(expression);
  if (!node) return null;
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isClassExpression(node)) return node;
  if (ts.isCallExpression(node)) {
    const wrapper = node.expression.getText().split(".").pop();
    if (["memo", "forwardRef", "useCallback", "observer"].includes(wrapper)) {
      return functionOf(node.arguments[0]);
    }
  }
  return null;
}

function components(source) {
  const out = [];
  const add = (name, node, anchor) => {
    const jsx = ts.isClassLike(node) ? classJsx(node) : returnedJsx(node);
    if (jsx.length > 0) out.push({ name, anchor, jsx });
  };
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node)) {
      add(node.name?.text ?? "default", node, node);
    } else if (ts.isClassDeclaration(node)) {
      add(node.name?.text ?? "default", node, node);
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const fn = functionOf(node.initializer);
      if (fn) add(node.name.text, fn, node);
    } else if (ts.isExportAssignment(node)) {
      const fn = functionOf(node.expression);
      if (fn) add("default", fn, node);
    } else if (
      (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node)) &&
      ts.isObjectLiteralExpression(node.parent) &&
      /^[A-Z]/.test(node.name.getText())
    ) {
      const fn = ts.isMethodDeclaration(node) ? node : functionOf(node.initializer);
      if (fn) add(node.name.getText(), fn, node);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

function defaultExportNames(source) {
  const names = new Set();
  for (const statement of source.statements) {
    const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : [];
    if (modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) {
      names.add(statement.name?.text ?? "default");
    }
    if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      names.add("default");
      let node = unwrap(statement.expression);
      while (node && ts.isCallExpression(node)) node = unwrap(node.arguments[0]);
      if (node && ts.isIdentifier(node)) names.add(node.text);
    }
    if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) {
        if (element.name.text === "default" && element.propertyName) names.add(element.propertyName.text);
      }
    }
  }
  return names;
}

function importedFromLibrary(source) {
  const names = new Set();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    if (!/^@fm\/ui($|\/)/.test(statement.moduleSpecifier.text)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) names.add(element.name.text);
    }
  }
  return names;
}

function drawsNothing(jsx, library) {
  let ok = true;
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      if (!RENDERLESS_TAGS.test(tag) && !library.has(tag.split(".")[0])) ok = false;
    }
    if (ts.isCallExpression(node) && /createElement$|createPortal$/.test(node.expression.getText())) ok = false;
    ts.forEachChild(node, visit);
  };
  jsx.forEach(visit);
  return ok;
}

export function checkApp(file, text, relative, app) {
  const deviceData = app !== undefined && DEVICE_DATA.has(`${app}/${relative}`);
  const source = parse(file, text);
  const violations = [];
  const report = (rule, node, detail) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    violations.push({ rule, line: line + 1, detail });
  };

  const visit = (node) => {
    const ref = moduleReferences(node);
    if (ref) {
      for (const name of visualImports(ref)) report("visual-import", node, name);
    }
    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(source);
      if (name === "className" || name.endsWith("ClassName")) report("class-name", node, name);
      if (name === "style" || name.endsWith("Style")) report("style", node, name);
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node) || ts.isJsxText(node)) {
      const value = node.text.trim();
      if (!deviceData && (HEX.test(value) || EMBEDDED_COLOUR.test(value))) report("colour-literal", node, value.slice(0, 40));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  const segments = relative.split("/");
  const isRoute = segments[0] === "app";
  const isProvider = segments[0] === "providers";
  const defaults = defaultExportNames(source);
  const library = importedFromLibrary(source);
  for (const component of components(source)) {
    if (isRoute && defaults.has(component.name)) continue;
    if (isProvider && drawsNothing(component.jsx, library)) continue;
    report("component", component.anchor, component.name);
  }
  return violations;
}

function withoutVariants(token) {
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i += 1) {
    if (token[i] === "[") depth += 1;
    else if (token[i] === "]") depth -= 1;
    else if (token[i] === ":" && depth === 0) start = i + 1;
  }
  return token.slice(start);
}

export function colourClasses(text, continues = false) {
  const tokens = text.split(/\s+/);
  return tokens.filter((token, i) => {
    const utility = withoutVariants(token);
    if ([COLOUR_CLASS, COLOUR_SHADOW, COLOUR_PROPERTY].some((pattern) => pattern.test(utility))) return true;
    return continues && i === tokens.length - 1 && OPEN_COLOUR_CLASS.test(utility);
  });
}

export function checkLibrary(file, text) {
  const source = parse(file, text);
  const violations = [];
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      const joined = ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.PlusToken;
      const continues = ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || joined;
      for (const name of colourClasses(node.text, continues)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        violations.push({ rule: "colour-class", line: line + 1, detail: name });
      }
    }
    const ref =
      moduleReferences(node) ??
      (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
        ? { specifier: node.argument.literal.text }
        : null);
    if (ref && LIBRARY_FORBIDDEN.some((pattern) => pattern.test(ref.specifier))) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      violations.push({ rule: "library-import", line: line + 1, detail: ref.specifier });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return violations;
}

export function scan(root, target, only) {
  const base = targetDir(root, target);
  const files = listSources(only ?? base);
  const violations = [];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const inTarget = path.relative(base, file).split(path.sep).join("/");
    const shown = path.relative(root, file).split(path.sep).join("/");
    const found = target === LIBRARY ? checkLibrary(file, text) : checkApp(file, text, inTarget, target);
    violations.push(...found.map((v) => ({ ...v, file: shown, key: inTarget })));
  }
  return { files: files.length, violations };
}

export function count(violations) {
  const out = {};
  for (const v of violations) {
    out[v.key] ??= {};
    out[v.key][v.rule] = (out[v.key][v.rule] ?? 0) + 1;
  }
  return Object.fromEntries(
    Object.keys(out)
      .sort()
      .map((file) => [file, Object.fromEntries(Object.entries(out[file]).sort())]),
  );
}

export function compare(baseline, current) {
  const grown = [];
  const shrunk = [];
  const files = new Set([...Object.keys(baseline), ...Object.keys(current)]);
  for (const file of [...files].sort()) {
    const before = baseline[file] ?? {};
    const after = current[file] ?? {};
    for (const rule of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
      const was = before[rule] ?? 0;
      const is = after[rule] ?? 0;
      if (is > was) grown.push({ file, rule, was, is });
      if (is < was) shrunk.push({ file, rule, was, is });
    }
  }
  return { grown, shrunk };
}
