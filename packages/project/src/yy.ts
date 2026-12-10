/**
 * Tolerant reader for GameMaker's .yy / .yyp JSON dialect: strips a BOM and
 * trailing commas (`{"a":1,}`, `[1,2,]`) outside strings, then JSON.parse.
 */

const QUOTE = 0x22; // "
const BACKSLASH = 0x5c; // \
const COMMA = 0x2c; // ,
const COLON = 0x3a; // :
const LBRACE = 0x7b; // {
const LBRACKET = 0x5b; // [
const RBRACE = 0x7d; // }
const RBRACKET = 0x5d; // ]
const SPACE = 0x20;
const TAB = 0x09;
const LF = 0x0a;
const CR = 0x0d;

function isWs(c: number): boolean {
  return c === SPACE || c === LF || c === CR || c === TAB;
}

/** The index after the string literal that starts at `start`. */
function skipString(text: string, start: number): number {
  let i = start + 1;
  while (i < text.length) {
    const s = text.charCodeAt(i);
    if (s === BACKSLASH) {
      i += 2;
      continue;
    }
    i++;
    if (s === QUOTE) break;
  }
  return i;
}

/** Removes trailing commas outside strings. Returns the input unchanged if there are none. */
function stripTrailingCommas(text: string): string {
  const len = text.length;
  let out: string[] | null = null;
  let chunkStart = 0;
  let i = 0;
  while (i < len) {
    const c = text.charCodeAt(i);
    if (c === QUOTE) {
      i = skipString(text, i);
      continue;
    }
    if (c === COMMA) {
      let j = i + 1;
      while (j < len && isWs(text.charCodeAt(j))) j++;
      const n = j < len ? text.charCodeAt(j) : -1;
      if (n === RBRACE || n === RBRACKET) {
        (out ??= []).push(text.slice(chunkStart, i));
        chunkStart = i + 1;
      }
    }
    i++;
  }
  if (out === null) return text;
  out.push(text.slice(chunkStart));
  return out.join("");
}

/** Parses GameMaker .yy/.yyp text. Throws a SyntaxError if it is not valid even after cleanup. */
export function readYY(text: string): unknown {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return JSON.parse(stripTrailingCommas(body));
}

/**
 * The string properties of a .yy's top-level object, with the range of each
 * value inside its quotes, e.g. `name` and `resourceType`. Skips over the rest
 * without parsing it.
 */
export function readYYStrings(text: string): Map<string, { value: string; range: [number, number] }> {
  const out = new Map<string, { value: string; range: [number, number] }>();
  let depth = 0;
  let key: string | null = null;
  let inValue = false;
  let i = 0;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c === QUOTE) {
      const end = skipString(text, i);
      if (depth === 1) {
        let s: string | null = null;
        try {
          s = JSON.parse(text.slice(i, end)) as string;
        } catch {
          // malformed escape
        }
        if (!inValue) key = s;
        else if (key !== null && s !== null) out.set(key, { value: s, range: [i + 1, end - 1] });
      }
      i = end;
      continue;
    }
    if (c === LBRACE || c === LBRACKET) depth++;
    else if (c === RBRACE || c === RBRACKET) depth--;
    else if (depth === 1 && c === COLON) inValue = true;
    else if (depth === 1 && c === COMMA) {
      key = null;
      inValue = false;
    }
    i++;
  }
  return out;
}
