/**
 * Small, forgiving tokenizers. They never throw and never need balanced input: anything unknown is
 * plain text. Tokens are [start, end) UTF-16 offsets into the source, sorted and non-overlapping.
 */
import {
  BASH_BUILTINS,
  BASH_KEYWORDS,
  CLIKE,
  SQL_KEYWORDS,
  SQL_LITERALS,
  SQL_TYPES,
  type CLikeDef,
  type LanguageId,
} from './languages';

export type TokenType =
  | 'keyword'
  | 'type'
  | 'string'
  | 'number'
  | 'comment'
  | 'function'
  | 'property'
  | 'tag'
  | 'attr'
  | 'variable'
  | 'literal'
  | 'meta'
  | 'operator'
  | 'punct';

export interface Token {
  type: TokenType;
  start: number;
  end: number;
}

const IDENT_START = /[A-Za-z_$À-￿]/;
const IDENT_PART = /[\w$À-￿]/;
const NUMBER_RE =
  /^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*)?\.?\d[\d_]*(?:[eE][+-]?\d+)?)[a-zA-Z]{0,4}/;
const OPERATORS = '+-*/%=<>!&|^~?:';
/** The identifier after these keywords is a function name, even with generics before the "(". */
const DEFINE_KEYWORDS = new Set(['fn', 'func', 'def', 'function', 'fun']);

class Out {
  tokens: Token[] = [];
  add(type: TokenType, start: number, end: number): void {
    if (end <= start) return;
    const last = this.tokens[this.tokens.length - 1];
    if (last && last.type === type && last.end === start) last.end = end;
    else this.tokens.push({ type, start, end });
  }
}

/** Index of the next non-space character at or after i on the same line (or src.length). */
function skipSpaces(src: string, i: number): number {
  while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i++;
  return i;
}

function readIdent(src: string, i: number, extra = ''): number {
  let j = i;
  while (j < src.length && (IDENT_PART.test(src[j]!) || extra.includes(src[j]!))) j++;
  return j;
}

/** End of a quoted string starting at i (after the opening delimiter of length openLen). */
function readString(
  src: string,
  i: number,
  openLen: number,
  close: string,
  multiline: boolean,
  escape: boolean,
): number {
  let j = i + openLen;
  while (j < src.length) {
    if (escape && src[j] === '\\') {
      j += 2;
      continue;
    }
    if (src.startsWith(close, j)) return j + close.length;
    if (!multiline && src[j] === '\n') return j;
    j++;
  }
  return src.length;
}

function readNumber(src: string, i: number): number {
  const m = NUMBER_RE.exec(src.slice(i, i + 64));
  return m && m[0].length > 0 ? i + m[0].length : i;
}

/* ---------- C-like languages ---------- */

function tokenizeCLike(src: string, def: CLikeDef): Token[] {
  const out = new Out();
  let i = 0;
  let prevSignificant = '';
  let prevWord = '';
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    // Comments
    const lc = def.lineComments.find((c) => src.startsWith(c, i));
    if (lc) {
      let j = src.indexOf('\n', i);
      if (j < 0) j = src.length;
      out.add('comment', i, j);
      i = j;
      continue;
    }
    const bc = def.blockComments.find(([o]) => src.startsWith(o, i));
    if (bc) {
      const j = src.indexOf(bc[1], i + bc[0].length);
      const end = j < 0 ? src.length : j + bc[1].length;
      out.add('comment', i, end);
      i = end;
      continue;
    }
    // Strings
    const sd = def.strings.find((s) => src.startsWith(s.open, i));
    if (sd) {
      const end = readString(src, i, sd.open.length, sd.close, sd.multiline, sd.escape);
      out.add('string', i, end);
      i = end;
      prevSignificant = 'str';
      continue;
    }
    if (def.rustChars && ch === "'") {
      const m = /^'(?:\\.|[^'\\\n])'/.exec(src.slice(i, i + 12));
      if (m) {
        out.add('string', i, i + m[0].length);
        i += m[0].length;
        continue;
      }
      // Lifetime: 'a
      const j = readIdent(src, i + 1);
      out.add('type', i, j > i + 1 ? j : i + 1);
      i = j > i + 1 ? j : i + 1;
      continue;
    }
    // Numbers
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(src[i + 1] ?? ''))) {
      const end = readNumber(src, i);
      if (end > i) {
        out.add('number', i, end);
        i = end;
        prevSignificant = 'num';
        continue;
      }
    }
    // Annotations / decorators
    if (ch === '@' && def.annotations && IDENT_START.test(src[i + 1] ?? '')) {
      const end = readIdent(src, i + 1, '.');
      out.add('meta', i, end);
      i = end;
      continue;
    }
    // Identifiers
    if (IDENT_START.test(ch)) {
      const end = readIdent(src, i);
      const word = src.slice(i, end);
      // String prefixes: f"..", r"..", b'..', $"..", r#"..."#
      if (def.stringPrefixes) {
        let k = end;
        let hashes = '';
        while (src[k] === '#') {
          hashes += '#';
          k++;
        }
        const quote = src[k];
        if ((quote === '"' || quote === "'") && def.stringPrefixes.test(word + hashes)) {
          const delim = def.strings.find((s) => src.startsWith(s.open, k)) ?? {
            open: quote,
            close: quote,
            multiline: false,
            escape: true,
          };
          const close = delim.close + hashes;
          const raw = /r/i.test(word) || word.includes('@');
          const sEnd = readString(src, k, delim.open.length, close, delim.multiline || !!hashes, !raw);
          out.add('string', i, sEnd);
          i = sEnd;
          continue;
        }
      }
      const after = skipSpaces(src, end);
      let type: TokenType | null = null;
      const defined = DEFINE_KEYWORDS.has(prevWord) && prevSignificant === 'id';
      prevWord = word;
      if (def.keywords.has(word)) type = 'keyword';
      else if (defined) type = 'function';
      else if (def.literals.has(word)) type = 'literal';
      else if (def.types.has(word)) type = 'type';
      else if (def.macros && src[end] === '!' && src[end + 1] !== '=') {
        out.add('function', i, end + 1);
        i = end + 1;
        continue;
      } else if (src[after] === '(') type = 'function';
      else if (def.capsTypes && /^[A-Z][A-Za-z0-9_]*[a-z][A-Za-z0-9_]*$/.test(word)) type = 'type';
      else if (prevSignificant === '.') type = 'property';
      else if (/^[A-Z][A-Z0-9_]{1,}$/.test(word)) type = 'literal';
      if (type) out.add(type, i, end);
      i = end;
      prevSignificant = 'id';
      continue;
    }
    if (OPERATORS.includes(ch)) {
      let j = i + 1;
      while (j < src.length && OPERATORS.includes(src[j]!) && j - i < 3) j++;
      out.add('operator', i, j);
      prevSignificant = src.slice(i, j);
      i = j;
      continue;
    }
    out.add('punct', i, i + 1);
    prevSignificant = ch;
    i++;
  }
  return out.tokens;
}

/* ---------- JSON ---------- */

function tokenizeJson(src: string): Token[] {
  const out = new Out();
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '"') {
      const end = readString(src, i, 1, '"', false, true);
      let k = end;
      while (k < src.length && /\s/.test(src[k]!)) k++;
      out.add(src[k] === ':' ? 'property' : 'string', i, end);
      i = end;
      continue;
    }
    if (ch === '-' || /\d/.test(ch)) {
      const end = readNumber(src, ch === '-' ? i + 1 : i);
      if (end > i + (ch === '-' ? 1 : 0)) {
        out.add('number', i, end);
        i = end;
        continue;
      }
    }
    if (/[a-z]/.test(ch)) {
      const end = readIdent(src, i);
      const w = src.slice(i, end);
      if (w === 'true' || w === 'false' || w === 'null') out.add('literal', i, end);
      i = end;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      // JSONC comments
      let j = src.indexOf('\n', i);
      if (j < 0) j = src.length;
      out.add('comment', i, j);
      i = j;
      continue;
    }
    if ('{}[],:'.includes(ch)) out.add('punct', i, i + 1);
    i++;
  }
  return out.tokens;
}

/* ---------- YAML ---------- */

const YAML_LITERALS = new Set(['true', 'false', 'yes', 'no', 'on', 'off', 'null', '~']);

function yamlScalar(src: string, from: number, to: number, out: Out): void {
  let i = from;
  while (i < to && src[i] === ' ') i++;
  if (i >= to) return;
  // Trailing comment (outside quotes).
  let end = to;
  for (let k = i; k < to; k++) {
    if (src[k] === '#' && (k === i || src[k - 1] === ' ')) {
      end = k;
      break;
    }
    if (src[k] === '"' || src[k] === "'") k = readString(src, k, 1, src[k]!, false, src[k] === '"') - 1;
  }
  let e = end;
  while (e > i && src[e - 1] === ' ') e--;
  if (e > i) yamlValue(src, i, e, out);
  if (end < to) out.add('comment', end, to);
}

function yamlValue(src: string, i: number, e: number, out: Out): void {
  const value = src.slice(i, e);
  const c = value[0]!;
  if (c === '"' || c === "'") out.add('string', i, e);
  else if (c === '&' || c === '*') out.add('variable', i, e);
  else if (c === '|' || c === '>') out.add('operator', i, i + 1);
  else if (YAML_LITERALS.has(value.toLowerCase())) out.add('literal', i, e);
  else if (/^[-+]?(\d[\d_]*\.?\d*(e[-+]?\d+)?|\.inf|\.nan|0x[\da-f]+)$/i.test(value)) out.add('number', i, e);
  else if (c === '[' || c === '{') {
    // Flow collections: color punctuation and quoted strings only.
    for (let k = i; k < e; k++) {
      const ch = src[k]!;
      if ('[]{},'.includes(ch)) out.add('punct', k, k + 1);
      else if (ch === '"' || ch === "'") {
        const se = readString(src, k, 1, ch, false, ch === '"');
        out.add('string', k, se);
        k = se - 1;
      }
    }
  } else out.add('string', i, e);
}

function tokenizeYaml(src: string): Token[] {
  const out = new Out();
  let lineStart = 0;
  while (lineStart <= src.length) {
    let lineEnd = src.indexOf('\n', lineStart);
    if (lineEnd < 0) lineEnd = src.length;
    let i = lineStart;
    while (i < lineEnd && (src[i] === ' ' || src[i] === '\t')) i++;
    const rest = src.slice(i, lineEnd);
    if (rest.startsWith('#')) out.add('comment', i, lineEnd);
    else if (/^(---|\.\.\.)\s*$/.test(rest) || rest.startsWith('%')) out.add('meta', i, lineEnd);
    else if (rest) {
      while (src[i] === '-' && (src[i + 1] === ' ' || i + 1 === lineEnd)) {
        out.add('punct', i, i + 1);
        i++;
        while (i < lineEnd && src[i] === ' ') i++;
      }
      const m = /^((?:"[^"]*"|'[^']*'|[^\s#:][^#:]*?))\s*:(?=\s|$)/.exec(src.slice(i, lineEnd));
      if (m) {
        out.add('property', i, i + m[1]!.length);
        out.add('punct', i + m[0].length - 1, i + m[0].length);
        yamlScalar(src, i + m[0].length, lineEnd, out);
      } else yamlScalar(src, i, lineEnd, out);
    }
    lineStart = lineEnd + 1;
  }
  return out.tokens;
}

/* ---------- Bash ---------- */

function tokenizeBash(src: string): Token[] {
  const out = new Out();
  let i = 0;
  let commandPos = true;
  const variable = (k: number): number => {
    // $VAR, ${...}, $(...), $1, $@
    if (src[k + 1] === '{') {
      const j = src.indexOf('}', k);
      return j < 0 ? src.length : j + 1;
    }
    if (src[k + 1] === '(') return k + 2;
    if (/[@#?$!*\d-]/.test(src[k + 1] ?? '')) return k + 2;
    const j = readIdent(src, k + 1);
    return j > k + 1 ? j : k + 1;
  };
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '\n' || ch === ';' || ch === '|' || ch === '&') {
      if (ch !== '\n') out.add('operator', i, i + 1);
      commandPos = true;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(src[i - 1]!))) {
      let j = src.indexOf('\n', i);
      if (j < 0) j = src.length;
      out.add(src.startsWith('#!', i) && i === 0 ? 'meta' : 'comment', i, j);
      i = j;
      continue;
    }
    if (ch === "'") {
      const end = readString(src, i, 1, "'", true, false);
      out.add('string', i, end);
      i = end;
      commandPos = false;
      continue;
    }
    if (ch === '"') {
      // Double quoted: variables inside stay highlighted.
      let j = i + 1;
      let segStart = i;
      while (j < src.length && src[j] !== '"') {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === '$') {
          out.add('string', segStart, j);
          const ve = variable(j);
          out.add('variable', j, ve);
          segStart = ve;
          j = ve;
          continue;
        }
        j++;
      }
      const end = Math.min(src.length, j + 1);
      out.add('string', segStart, end);
      i = end;
      commandPos = false;
      continue;
    }
    if (ch === '$') {
      const end = variable(i);
      out.add('variable', i, end);
      i = end;
      commandPos = false;
      continue;
    }
    if (ch === '-' && (i === 0 || /\s/.test(src[i - 1]!)) && /[\w-]/.test(src[i + 1] ?? '')) {
      const end = readIdent(src, i + 1, '-');
      out.add('attr', i, end);
      i = end;
      continue;
    }
    if (/\d/.test(ch) && (i === 0 || /[\s=]/.test(src[i - 1]!))) {
      let j = i;
      while (j < src.length && /[\d.]/.test(src[j]!)) j++;
      if (j === src.length || /[\s;)]/.test(src[j]!)) {
        out.add('number', i, j);
        i = j;
        continue;
      }
    }
    if (/[A-Za-z_./~]/.test(ch)) {
      let j = i;
      while (j < src.length && /[\w./~:@+-]/.test(src[j]!)) j++;
      const word = src.slice(i, j);
      if (src[j] === '=' && /^[A-Za-z_]\w*$/.test(word)) {
        out.add('variable', i, j);
        out.add('operator', j, j + 1);
        i = j + 1;
        continue;
      }
      if (BASH_KEYWORDS.has(word)) {
        out.add('keyword', i, j);
        // After then / do / else / if a command follows; after in / function a plain word does.
        commandPos = word !== 'in' && word !== 'function';
      } else if (commandPos || BASH_BUILTINS.has(word)) {
        out.add('function', i, j);
        commandPos = false;
      } else if (src[j] === '(' && src[j + 1] === ')') out.add('function', i, j);
      i = j;
      continue;
    }
    if ('(){}[]'.includes(ch)) out.add('punct', i, i + 1);
    else if ('<>=!'.includes(ch)) out.add('operator', i, i + 1);
    i++;
  }
  return out.tokens;
}

/* ---------- SQL ---------- */

function tokenizeSql(src: string): Token[] {
  const out = new Out();
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (src.startsWith('--', i) || ch === '#') {
      let j = src.indexOf('\n', i);
      if (j < 0) j = src.length;
      out.add('comment', i, j);
      i = j;
      continue;
    }
    if (src.startsWith('/*', i)) {
      const j = src.indexOf('*/', i + 2);
      const end = j < 0 ? src.length : j + 2;
      out.add('comment', i, end);
      i = end;
      continue;
    }
    if (ch === "'") {
      const end = readString(src, i, 1, "'", true, false);
      out.add('string', i, end);
      i = end;
      continue;
    }
    if (ch === '"' || ch === '`') {
      const end = readString(src, i, 1, ch, false, false);
      out.add('property', i, end);
      i = end;
      continue;
    }
    if (/\d/.test(ch) && !IDENT_PART.test(src[i - 1] ?? ' ')) {
      const end = readNumber(src, i);
      out.add('number', i, end);
      i = Math.max(end, i + 1);
      continue;
    }
    if ((ch === ':' || ch === '@' || ch === '$') && /[\w]/.test(src[i + 1] ?? '')) {
      const end = readIdent(src, i + 1);
      out.add('variable', i, end);
      i = end;
      continue;
    }
    if (IDENT_START.test(ch)) {
      const end = readIdent(src, i);
      const w = src.slice(i, end).toLowerCase();
      if (SQL_KEYWORDS.has(w)) out.add('keyword', i, end);
      else if (SQL_LITERALS.has(w)) out.add('literal', i, end);
      else if (SQL_TYPES.has(w)) out.add('type', i, end);
      else if (src[skipSpaces(src, end)] === '(') out.add('function', i, end);
      i = end;
      continue;
    }
    if ('=<>!+-*/%|'.includes(ch)) out.add('operator', i, i + 1);
    else if ('(),;.'.includes(ch)) out.add('punct', i, i + 1);
    i++;
  }
  return out.tokens;
}

/* ---------- CSS ---------- */

const stripCssComments = (s: string) => s.replace(/\/\*[\s\S]*?(\*\/|$)/g, '').trim();

function tokenizeCss(src: string): Token[] {
  const out = new Out();
  let i = 0;
  // Stack of block kinds: true = declarations, false = nested rules (@media).
  const stack: boolean[] = [];
  let preludeStart = 0;
  const inDecl = () => stack.length > 0 && stack[stack.length - 1]!;
  const add = (type: TokenType, a: number, b: number) => out.add(type, a, b);
  while (i < src.length) {
    const ch = src[i]!;
    if (src.startsWith('/*', i)) {
      const j = src.indexOf('*/', i + 2);
      const end = j < 0 ? src.length : j + 2;
      add('comment', i, end);
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = readString(src, i, 1, ch, false, true);
      add('string', i, end);
      i = end;
      continue;
    }
    if (ch === '{') {
      const prelude = stripCssComments(src.slice(preludeStart, i));
      stack.push(!/^@(media|supports|container|layer|document)\b/.test(prelude));
      add('punct', i, i + 1);
      i++;
      preludeStart = i;
      continue;
    }
    if (ch === '}') {
      stack.pop();
      add('punct', i, i + 1);
      i++;
      preludeStart = i;
      continue;
    }
    if (ch === ';') {
      add('punct', i, i + 1);
      i++;
      preludeStart = i;
      continue;
    }
    if (ch === '@') {
      const end = readIdent(src, i + 1, '-');
      add('keyword', i, end);
      i = Math.max(end, i + 1);
      continue;
    }
    if (inDecl()) {
      if (/[A-Za-z-]/.test(ch)) {
        const end = readIdent(src, i, '-');
        const after = skipSpaces(src, end);
        const prev = stripCssComments(src.slice(preludeStart, i));
        if (src[after] === ':' && prev === '') add('property', i, end);
        else if (src[end] === '(') add('function', i, end);
        else if (/^(important)$/.test(src.slice(i, end)) && src[i - 1] === '!') add('keyword', i - 1, end);
        else add('literal', i, end);
        i = Math.max(end, i + 1);
        continue;
      }
      if (ch === '#') {
        const end = readIdent(src, i + 1);
        add('number', i, end);
        i = Math.max(end, i + 1);
        continue;
      }
      if (
        /\d/.test(ch) ||
        (ch === '.' && /\d/.test(src[i + 1] ?? '')) ||
        (ch === '-' && /[\d.]/.test(src[i + 1] ?? ''))
      ) {
        let j = i + 1;
        while (j < src.length && /[\d.]/.test(src[j]!)) j++;
        while (j < src.length && /[a-z%]/i.test(src[j]!)) j++;
        add('number', i, j);
        i = j;
        continue;
      }
      if (ch === ':' || ch === ',' || ch === '(' || ch === ')') add('punct', i, i + 1);
      i++;
      continue;
    }
    // Selectors
    if (ch === '.' || ch === '#') {
      const end = readIdent(src, i + 1, '-');
      add('type', i, end);
      i = Math.max(end, i + 1);
      continue;
    }
    if (ch === ':') {
      let j = i + 1;
      if (src[j] === ':') j++;
      const end = readIdent(src, j, '-');
      add('keyword', i, end);
      i = Math.max(end, i + 1);
      continue;
    }
    if (/[A-Za-z*]/.test(ch)) {
      const end = ch === '*' ? i + 1 : readIdent(src, i, '-');
      add('tag', i, end);
      i = Math.max(end, i + 1);
      continue;
    }
    if (ch === '[') {
      const j = src.indexOf(']', i);
      const end = j < 0 ? src.length : j + 1;
      add('attr', i, end);
      i = end;
      continue;
    }
    if ('>+~,'.includes(ch)) add('operator', i, i + 1);
    i++;
  }
  return out.tokens;
}

/* ---------- HTML ---------- */

function tokenizeHtml(src: string): Token[] {
  const out = new Out();
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('<!--', i)) {
      const j = src.indexOf('-->', i + 4);
      const end = j < 0 ? src.length : j + 3;
      out.add('comment', i, end);
      i = end;
      continue;
    }
    if (src.startsWith('<!', i) || src.startsWith('<?', i)) {
      const j = src.indexOf('>', i);
      const end = j < 0 ? src.length : j + 1;
      out.add('meta', i, end);
      i = end;
      continue;
    }
    const ch = src[i]!;
    if (ch === '<' && /[A-Za-z/]/.test(src[i + 1] ?? '')) {
      const closing = src[i + 1] === '/';
      const nameStart = i + (closing ? 2 : 1);
      const nameEnd = readIdent(src, nameStart, '-:');
      const name = src.slice(nameStart, nameEnd).toLowerCase();
      out.add('punct', i, nameStart);
      out.add('tag', nameStart, nameEnd);
      let j = nameEnd;
      while (j < src.length && src[j] !== '>') {
        const c = src[j]!;
        if (c === '"' || c === "'") {
          const end = readString(src, j, 1, c, true, false);
          out.add('string', j, end);
          j = end;
          continue;
        }
        if (/[A-Za-z_:@#[(*-]/.test(c)) {
          let k = j;
          while (k < src.length && /[^\s=>/"']/.test(src[k]!)) k++;
          out.add('attr', j, k);
          j = k;
          continue;
        }
        if (c === '=' || c === '/') out.add('punct', j, j + 1);
        j++;
      }
      const tagEnd = Math.min(src.length, j + 1);
      out.add('punct', j, tagEnd);
      i = tagEnd;
      // Embedded script / style.
      if (!closing && (name === 'script' || name === 'style')) {
        const closeIdx = src.toLowerCase().indexOf(`</${name}`, i);
        const bodyEnd = closeIdx < 0 ? src.length : closeIdx;
        const body = src.slice(i, bodyEnd);
        const inner = name === 'style' ? tokenizeCss(body) : tokenizeCLike(body, CLIKE.javascript!);
        for (const tk of inner) out.add(tk.type, tk.start + i, tk.end + i);
        i = bodyEnd;
      }
      continue;
    }
    if (ch === '&') {
      const m = /^&(#\d+|#x[\da-f]+|\w+);/i.exec(src.slice(i, i + 12));
      if (m) {
        out.add('literal', i, i + m[0].length);
        i += m[0].length;
        continue;
      }
    }
    i++;
  }
  return out.tokens;
}

/* ---------- Entry ---------- */

/** Tokenize source code of a language. Unknown languages and 'plain' yield no tokens. */
export function tokenize(src: string, lang: LanguageId): Token[] {
  switch (lang) {
    case 'json':
      return tokenizeJson(src);
    case 'yaml':
      return tokenizeYaml(src);
    case 'bash':
      return tokenizeBash(src);
    case 'sql':
      return tokenizeSql(src);
    case 'css':
      return tokenizeCss(src);
    case 'html':
      return tokenizeHtml(src);
    case 'plain':
      return [];
    default: {
      const def = CLIKE[lang];
      return def ? tokenizeCLike(src, def) : [];
    }
  }
}
