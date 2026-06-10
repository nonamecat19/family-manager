const TOKEN =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|`[^`]*`|'(?:[^'\\\n]|\\.)*'|[\p{L}_][\p{L}\p{N}_]*|\s+|[\s\S]/gu;

export function tokenize(text) {
  const out = [];
  let line = 1;
  for (const [value] of text.matchAll(TOKEN)) {
    if (!/^(\s|\/\/|\/\*)/.test(value)) out.push({ value, line });
    line += value.split("\n").length - 1;
  }
  return out;
}

function unquote(token, where) {
  if (token.startsWith("`")) return token.slice(1, -1);
  const escapes = { n: "\n", t: "\t", r: "\r", '"': '"', "'": "'", "\\": "\\" };
  return token.slice(1, -1).replace(/\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|x[0-9a-fA-F]{2}|.)/g, (_, e) => {
    if (e.length > 1) return String.fromCodePoint(parseInt(e.slice(1), 16));
    if (!(e in escapes)) throw new Error(`${where}: unsupported escape \\${e}`);
    return escapes[e];
  });
}

const isString = (t) => t !== undefined && (t.value.startsWith('"') || t.value.startsWith("`"));

export function catalogEntries(text, name, file) {
  const tokens = tokenize(text);
  const v = (i) => tokens[i]?.value;
  let i = tokens.findIndex(
    (_, at) =>
      v(at) === "var" && v(at + 1) === name && v(at + 2) === "=" && v(at + 3) === "map" && v(at + 4) === "[",
  );
  if (i < 0) return null;
  while (i < tokens.length && v(i) !== "{") i += 1;
  i += 1;
  const entries = new Map();
  while (i < tokens.length && v(i) !== "}") {
    const where = `${file}:${tokens[i].line}`;
    let key = v(i);
    if (isString(tokens[i])) key = unquote(key, where);
    else if (v(i + 1) === ".") {
      i += 2;
      key = v(i);
    }
    const line = tokens[i].line;
    i += 1;
    if (v(i) !== ":") throw new Error(`${where}: cannot read catalog entry`);
    i += 1;
    let value = "";
    for (;;) {
      if (!isString(tokens[i])) throw new Error(`${where}: catalog value is not a string literal`);
      value += unquote(v(i), where);
      i += 1;
      if (v(i) !== "+") break;
      i += 1;
    }
    entries.set(key, { forms: value, line });
    if (v(i) === ",") i += 1;
  }
  return entries;
}

export function keyConstants(text) {
  const tokens = tokenize(text);
  const out = new Map();
  for (let i = 0; i + 3 < tokens.length; i += 1) {
    if (tokens[i + 1].value === "Key" && tokens[i + 2].value === "=" && isString(tokens[i + 3])) {
      out.set(tokens[i].value, { value: tokens[i + 3].value.slice(1, -1), line: tokens[i].line });
    }
  }
  return out;
}

export function verbs(text) {
  return [...text.replaceAll("%%", "").matchAll(/%(?:\[\d+\])?[-+# 0-9.*]*[a-zA-Z]/g)].map((m) => m[0]);
}
