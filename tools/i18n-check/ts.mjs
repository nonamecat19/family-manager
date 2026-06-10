import ts from "typescript";

const TEXT_NAME =
  /^(label|title|body|hint|placeholder|message|subtitle|description|alt|caption|aria-label)$|[a-z](Label|Title|Body|Hint|Placeholder|Message|Text|Description|Subtitle)$/;

const PLURAL_KEYS = new Set(["zero", "one", "two", "few", "many", "other"]);

export function parse(file, text) {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  if (source.parseDiagnostics.length > 0) {
    const first = ts.flattenDiagnosticMessageText(source.parseDiagnostics[0].messageText, " ");
    throw new Error(`${file}: cannot parse: ${first}`);
  }
  return source;
}

const lineOf = (source, node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

function unwrap(node) {
  while (
    node &&
    (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node))
  ) {
    node = node.expression;
  }
  return node;
}

function constantString(node, where) {
  node = unwrap(node);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return constantString(node.left, where) + constantString(node.right, where);
  }
  throw new Error(`${where}: catalog value is not a string literal`);
}

export function catalogEntries(file, text, name) {
  const source = parse(file, text);
  let literal = null;
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const value = unwrap(declaration.initializer);
      if (declaration.name.getText(source) === name && value && ts.isObjectLiteralExpression(value)) literal = value;
    }
  }
  if (!literal) return null;

  const entries = new Map();
  const read = (object, prefix) => {
    for (const property of object.properties) {
      const where = `${file}:${lineOf(source, property)}`;
      if (!ts.isPropertyAssignment(property)) throw new Error(`${where}: catalog entry cannot be read`);
      const key = prefix + (property.name.text ?? property.name.getText(source));
      const value = unwrap(property.initializer);
      if (!ts.isObjectLiteralExpression(value)) {
        entries.set(key, { forms: constantString(value, where), line: lineOf(source, property) });
        continue;
      }
      const names = value.properties.map((p) => p.name?.text);
      if (names.length > 0 && names.every((n) => PLURAL_KEYS.has(n))) {
        const forms = Object.fromEntries(
          value.properties.map((p) => [p.name.text, constantString(p.initializer, where)]),
        );
        entries.set(key, { forms, line: lineOf(source, property) });
      } else {
        read(value, `${key}.`);
      }
    }
  };
  read(literal, "");
  return entries;
}

export function placeholders(text) {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
}

function literalParts(node) {
  node = unwrap(node);
  if (!node) return [];
  if (ts.isStringLiteralLike(node)) return [{ node, text: node.text }];
  if (ts.isTemplateExpression(node)) {
    const text = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" ");
    return [{ node, text }, ...node.templateSpans.flatMap((s) => literalParts(s.expression))];
  }
  if (ts.isConditionalExpression(node)) return [...literalParts(node.whenTrue), ...literalParts(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.PlusToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
      return [...literalParts(node.left), ...literalParts(node.right)];
    }
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return literalParts(node.right);
    return [];
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(literalParts);
  return namedParts(node);
}

function namedParts(node) {
  node = unwrap(node);
  if (!node) return [];
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(namedParts);
  if (!ts.isObjectLiteralExpression(node)) return [];
  return node.properties.flatMap((property) => {
    if (!ts.isPropertyAssignment(property)) return [];
    return TEXT_NAME.test(property.name.text ?? "")
      ? literalParts(property.initializer)
      : namedParts(property.initializer);
  });
}

export function sourceFindings(file, text, isText) {
  const source = parse(file, text);
  const typed = [];
  const locale = [];
  const calls = [];
  const seen = new Set();

  const type = (node, value) => {
    const clean = value.replace(/\s+/g, " ").trim();
    if (seen.has(node) || !isText(clean)) return;
    seen.add(node);
    typed.push({ detail: clean.slice(0, 60), line: lineOf(source, node) });
  };

  const visit = (node) => {
    if (ts.isJsxText(node)) type(node, node.text);
    if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      for (const part of literalParts(node.expression)) type(part.node, part.text);
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(source);
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      const parts = TEXT_NAME.test(name) ? literalParts(value) : namedParts(value);
      for (const part of parts) type(part.node, part.text);
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isPropertyAccessExpression(callee)) {
        const method = callee.name.text;
        if (/^toLocale(Date|Time)?String$|^toLocale(Lower|Upper)Case$/.test(method)) {
          const first = node.arguments[0];
          const missing =
            !first ||
            (ts.isIdentifier(first) && first.text === "undefined") ||
            (ts.isArrayLiteralExpression(first) && first.elements.length === 0);
          if (missing) locale.push({ detail: method, line: lineOf(source, node) });
        }
        if (callee.getText(source) === "Alert.alert") {
          for (const argument of node.arguments) {
            for (const part of literalParts(argument)) type(part.node, part.text);
          }
        }
      }
      if (ts.isIdentifier(callee) && (callee.text === "t" || callee.text === "bootT")) {
        const first = node.arguments[0];
        if (first && ts.isStringLiteralLike(first)) calls.push({ detail: first.text, line: lineOf(source, node) });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { typed, locale, calls };
}

export function keyReferences(file, text, into) {
  const source = parse(file, text);
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isStringLiteralLike(node) && node.text.includes(".")) {
      into.exact.add(node.text);
      into.prefixes.add(node.text.endsWith(".") ? node.text : `${node.text}.`);
    }
    if (ts.isTemplateExpression(node)) {
      const parts = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)];
      if (parts.some((p) => p.includes(".") && /\p{L}/u.test(p))) {
        into.patterns.push(new RegExp(`^${parts.map(escape).join(".+")}$`));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
