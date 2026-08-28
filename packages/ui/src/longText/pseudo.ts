const ACCENTED: Record<string, string> = {
  a: "å",
  c: "ç",
  e: "é",
  i: "î",
  n: "ñ",
  o: "ö",
  s: "š",
  u: "ü",
  y: "ý",
  z: "ž",
  A: "Å",
  C: "Ç",
  E: "É",
  I: "Î",
  N: "Ñ",
  O: "Ö",
  S: "Š",
  U: "Ü",
  Y: "Ý",
  Z: "Ž",
};

export const PSEUDO_GROWTH = 0.4;

function stretch(word: string): string {
  const letters = [...word];
  const extra = Math.ceil(letters.length * PSEUDO_GROWTH);
  const every = letters.length / extra;
  let out = "";
  let added = 0;
  letters.forEach((letter, index) => {
    const accented = ACCENTED[letter] ?? letter;
    out += accented;
    if (added < extra && index + 1 >= Math.round((added + 1) * every)) {
      out += accented.toLowerCase();
      added += 1;
    }
  });
  return out;
}

export function pseudo(text: string): string {
  const body = text
    .split(/(\{\w+\})/)
    .map((part) => (/^\{\w+\}$/.test(part) ? part : part.replace(/\p{L}+/gu, stretch)))
    .join("");
  return `[${body}]`;
}
